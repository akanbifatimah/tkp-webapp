import { zoneDay, zoneSlot } from "@/features/events/event-time";
import {
  CHANNEL_LABEL,
  PARTICIPANT_ROLE_LABEL,
  BUILT_IN_TAGS,
  SLOT_STATUS_LABEL,
  SLOT_TYPE_LABEL,
  type BulkResult,
  type Channel,
  type DirectoryPerson,
  type DirectoryLists,
  type DirectoryResponse,
  type ParticipantInput,
  type PersonInput,
  type PersonTag,
  type ProgrammeResponse,
  type ProgrammeSlot,
  type Revealed,
  type SlotPatch,
  type SlotSaved,
  type SlotStatus,
} from "@/features/events/event-types";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { accessTo, daysOf, directoryAccess } from "./event-api";
import { slotCover, slotMusic } from "./music-core";
import { changeGate, teamOf } from "./publish-api";
import type { ChangeInput } from "@/features/events/publish-types";

const SLOT_FIELDS = { title: 1, type: 1, status: 1, isPublic: 1, publicNote: 1, internalNote: 1 };
const FIELD_WORD: Record<string, string> = { title: "title", type: "type", status: "status", isPublic: "public setting", publicNote: "public note", internalNote: "internal note" };
import { checksFor, clashesFor, levelsBySlot, personName, personOf } from "./programme-checks";
import type { PersonRecord } from "./seed/event-people";
import type { EventRecord, SlotRecord } from "./seed/events";
import type { StaffRecord } from "./seed/staff";

/**
 * The mock programme server (M10 step 2, PRD EV-4 to EV-7, EV-11 to EV-13,
 * EV-34, EV-35; docs/API.md §21): the programme grid, slot edits with a
 * version check, people in slots, bulk changes, split and merge, and the
 * directory of programme people with masked contacts.
 */

const ok = <T,>(body: T, status = 200): Result<T> => ({ ok: true, status, body });
const no = (status: number, code: string, message: string, fields?: Record<string, string[]>): Result<never> => ({ ok: false, status, code, message, ...(fields ? { fields } : {}) });
const FORBIDDEN = "You don't have access to this.";
const GONE = "That event no longer exists.";
const SLOT_STALE = "Someone else changed this slot while you were editing. It's been reloaded with their change.";
/** Statuses that name someone: a slot needs a person first. */
const NEEDS_PERSON = new Set<SlotStatus>(["pencilled", "invited", "confirmed", "declined"]);
const STATUSES = Object.keys(SLOT_STATUS_LABEL) as SlotStatus[];
const TYPES = Object.keys(SLOT_TYPE_LABEL);
export const MAX_PEOPLE_PER_SLOT = 6;

/* ======================================================= views */

/** The slot's line in the programme. A label on the first person stands for the slot (e.g. "Min. A / Min. B"). */
export function displayOf(s: SlotRecord): string {
  if (!s.participants.length) return "";
  if (s.participants[0]!.label) return s.participants[0]!.label;
  return s.participants.map((x) => x.label ?? personName(personOf(x.personId))).join(" / ");
}

function toSlot(e: EventRecord, s: SlotRecord, levels: Map<string, ProgrammeSlot["level"]>): ProgrammeSlot {
  return {
    id: s.id,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    title: s.title,
    type: s.type,
    status: s.status,
    isPublic: s.isPublic,
    version: s.version,
    internalNote: s.internalNote,
    publicNote: s.publicNote,
    invitedAt: s.invitedAt,
    participants: s.participants.map((x) => {
      const p = personOf(x.personId);
      return { id: x.id, personId: x.personId, name: p?.name ?? "Removed", title: p?.title ?? "", role: x.role, label: x.label, hasContact: !!(p?.email || p?.phone), group: !!p?.youth };
    }),
    display: displayOf(s),
    level: levels.get(s.id) ?? null,
    minutes: Math.round((Date.parse(s.endsAt) - Date.parse(s.startsAt)) / 60000),
    music: slotMusic(e, s),
    cover: slotCover(e, s),
  };
}

function programme(u: StaffRecord, e: EventRecord, now: number): ProgrammeResponse {
  const a = accessTo(u, e, now);
  const checks = checksFor(e, now);
  const levels = levelsBySlot(checks);
  const dir = directoryAccess(u, now);
  return {
    event: { id: e.id, name: e.name, timeZone: e.timeZone, slotMinutes: e.slotMinutes, visibility: e.visibility, consecutiveLimit: e.rules.consecutiveLimit, unconfirmedDays: e.rules.unconfirmedDays, teamCount: teamOf(e, now).length },
    slots: [...e.slots].sort((x, y) => x.startsAt.localeCompare(y.startsAt)).map((s) => toSlot(e, s, levels)),
    days: daysOf(e).days,
    checks,
    can: { edit: a.schedule, contacts: a.contacts, directory: dir.view, editDirectory: dir.edit, music: a.music },
  };
}

function load(u: StaffRecord, id: string, now: number, edit: boolean): { e: EventRecord } | { error: Result<never> } {
  const e = db.events.find((x) => x.id === id);
  if (!e) return { error: no(404, "NOT_FOUND", GONE) };
  const a = accessTo(u, e, now);
  // Totals-only access (the Lead Pastor) never sees names (event.view_summary).
  if (!a.sees || a.summary) return { error: no(403, "FORBIDDEN", FORBIDDEN) };
  if (e.type !== "programmed") return { error: no(409, "STANDARD", "Only a programmed event has a programme.") };
  if (edit && !a.schedule) return { error: no(403, "FORBIDDEN", "Only the event's owner or programme coordinator can change the programme.") };
  return { e };
}

const saved = (e: EventRecord, s: SlotRecord, now: number): SlotSaved => {
  const checks = checksFor(e, now);
  return { slot: toSlot(e, s, levelsBySlot(checks)), checks, days: daysOf(e).days };
};
const slotName = (e: EventRecord, s: SlotRecord) => `${zoneDay(s.startsAt, e.timeZone)}, ${zoneSlot(s.startsAt, s.endsAt, e.timeZone)}`;
const bump = (e: EventRecord, s: SlotRecord, now: number) => {
  s.version += 1;
  e.updatedAt = new Date(now).toISOString();
};

export function getProgramme(u: StaffRecord, id: string, now = Date.now()): Result<ProgrammeResponse> {
  const g = load(u, id, now, false);
  if ("error" in g) return g.error;
  return ok(programme(u, g.e, now));
}

/* ======================================================= one slot (EV-5, EV-11 row-level autosave) */

/** The screen reloads the programme on 409 STALE, so the row shows the other person's change. */
function findSlot(e: EventRecord, slotId: string, version: number | undefined): { s: SlotRecord } | { error: Result<never> } {
  const s = e.slots.find((x) => x.id === slotId);
  if (!s) return { error: no(404, "NOT_FOUND", "That slot no longer exists. Reload the programme.") };
  if (version !== s.version) return { error: no(409, "STALE", SLOT_STALE) };
  return { s };
}

function checkPatch(p: SlotPatch, s: SlotRecord): Record<string, string[]> {
  const f: Record<string, string[]> = {};
  if (p.title !== undefined && p.title.trim().length > 80) f.title = ["Keep the title to 80 characters."];
  if (p.type !== undefined && !TYPES.includes(p.type)) f.type = ["Choose a slot type."];
  if (p.status !== undefined && !STATUSES.includes(p.status)) f.status = ["Choose a status."];
  else if (p.status && NEEDS_PERSON.has(p.status) && !s.participants.length) f.status = [`Add who's in this slot before marking it ${SLOT_STATUS_LABEL[p.status]}.`];
  if (p.internalNote !== undefined && p.internalNote.length > 500) f.internalNote = ["Keep the note to 500 characters."];
  if (p.publicNote !== undefined && p.publicNote.length > 300) f.publicNote = ["Keep the public note to 300 characters."];
  return f;
}

/** Apply a patch; returns what changed (for the audit's old and new values, EV-34). */
function apply(s: SlotRecord, p: SlotPatch, now: number) {
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const set = <K extends keyof SlotPatch>(k: K, v: SlotRecord[K] | undefined) => {
    if (v === undefined || s[k] === v) return;
    before[k] = s[k];
    after[k] = v;
    (s as Record<string, unknown>)[k] = v;
  };
  set("title", p.title?.trim());
  set("type", p.type);
  if (p.status !== undefined && p.status !== s.status) {
    if (p.status === "invited") s.invitedAt = new Date(now).toISOString();
    else if (p.status === "open") s.invitedAt = null;
  }
  set("status", p.status);
  set("isPublic", p.isPublic);
  set("internalNote", p.internalNote);
  set("publicNote", p.publicNote);
  return { before, after };
}

export function patchSlot(u: StaffRecord, id: string, slotId: string, b: SlotPatch & { version?: number; change?: Partial<ChangeInput> }, now = Date.now()): Result<SlotSaved> {
  const g = load(u, id, now, true);
  if ("error" in g) return g.error;
  const e = g.e;
  const f0 = findSlot(e, slotId, b.version);
  if ("error" in f0) return f0.error;
  const s = f0.s;
  const f = checkPatch(b, s);
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  // EV-22: on a published programme, a change people would notice says who to tell (and why, close to the time).
  const touched = (Object.keys(b) as (keyof SlotPatch)[]).filter((k) => k in SLOT_FIELDS && b[k] !== undefined && b[k] !== s[k]);
  const gate = changeGate(u, e, [s], touched, b.change, now);
  if ("error" in gate) return gate.error;
  const { before, after } = apply(s, b, now);
  if (Object.keys(after).length) gate.after(Object.keys(after).map((k) => `${FIELD_WORD[k] ?? k} changed`).join(", "));
  if (Object.keys(after).length) {
    bump(e, s, now);
    audit(u.id, "events.slot.edit", e.id, { before: { slot: slotName(e, s), ...before }, after: { slot: slotName(e, s), ...after } });
  }
  return ok(saved(e, s, now));
}

/** EV-6: who is in the slot, in order, each with a role and an optional display label. */
export function setParticipants(u: StaffRecord, id: string, slotId: string, b: { participants?: ParticipantInput[]; version?: number; change?: Partial<ChangeInput> }, now = Date.now()): Result<SlotSaved> {
  const g = load(u, id, now, true);
  if ("error" in g) return g.error;
  const e = g.e;
  const f0 = findSlot(e, slotId, b.version);
  if ("error" in f0) return f0.error;
  const s = f0.s;
  const list = b.participants ?? [];
  const f: Record<string, string[]> = {};
  if (list.length > MAX_PEOPLE_PER_SLOT) f.participants = [`${MAX_PEOPLE_PER_SLOT} people in a slot at most.`];
  list.forEach((x, i) => {
    const p = personOf(x.personId);
    if (!p) f[`participants.${i}`] = ["That person is no longer in the directory."];
    else if (!p.active && !s.participants.some((y) => y.personId === p.id)) f[`participants.${i}`] = [`${personName(p)} is marked inactive in the directory.`];
    else if (list.findIndex((y) => y.personId === x.personId) !== i) f[`participants.${i}`] = [`${personName(p)} is in this slot twice.`];
    else if (!(x.role in PARTICIPANT_ROLE_LABEL)) f[`participants.${i}`] = ["Choose their role."];
    else if ((x.label ?? "").length > 80) f[`participants.${i}`] = ["Keep the label to 80 characters."];
    else if (s.status !== "cancelled") {
      // EV-13: the same person in overlapping slots is an error, so it isn't saved.
      const c = clashesFor(x.personId, s)[0];
      if (c) f[`participants.${i}`] = [`${personName(p)} is already in ${c.event.id === e.id ? "this programme" : c.event.name} at ${slotName(c.event, c.slot)}.`];
    }
  });
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted people.", f);
  const gate = changeGate(u, e, [s], ["people"], b.change, now);
  if ("error" in gate) return gate.error;
  const before = displayOf(s) || "Nobody";
  const kept = new Map(s.participants.map((x) => [x.personId, x.id]));
  s.participants = list.map((x) => ({
    id: kept.get(x.personId) ?? `pa-${crypto.randomUUID().slice(0, 8)}`,
    personId: x.personId,
    role: x.role,
    label: x.label?.trim() ? x.label.trim() : null,
  }));
  // A slot with nobody in it goes back to Open.
  if (!s.participants.length && NEEDS_PERSON.has(s.status)) {
    s.status = "open";
    s.invitedAt = null;
  }
  bump(e, s, now);
  gate.after(`now ${displayOf(s) || "nobody"} (was ${before})`);
  audit(u.id, "events.slot.people", e.id, { before: { slot: slotName(e, s), people: before }, after: { slot: slotName(e, s), people: displayOf(s) || "Nobody" } });
  return ok(saved(e, s, now));
}

/** EV-11 bulk actions: status, type or public for many slots. Slots changed by someone else are skipped and listed. */
export function bulkSlots(u: StaffRecord, id: string, b: { items?: { id: string; version: number }[]; patch?: Pick<SlotPatch, "status" | "type" | "isPublic">; change?: Partial<ChangeInput> }, now = Date.now()): Result<BulkResult> {
  const g = load(u, id, now, true);
  if ("error" in g) return g.error;
  const e = g.e;
  const items = b.items ?? [];
  const patch = { status: b.patch?.status, type: b.patch?.type, isPublic: b.patch?.isPublic };
  if (!items.length) return no(422, "VALIDATION_FAILED", "Choose at least one slot.");
  if (patch.status === undefined && patch.type === undefined && patch.isPublic === undefined) return no(422, "VALIDATION_FAILED", "Choose what to change.");
  const gate = changeGate(u, e, e.slots.filter((s) => items.some((it) => it.id === s.id)), Object.keys(patch).filter((k) => patch[k as keyof typeof patch] !== undefined), b.change, now);
  if ("error" in gate) return gate.error;
  const skipped: BulkResult["skipped"] = [];
  let changed = 0;
  for (const it of items) {
    const s = e.slots.find((x) => x.id === it.id);
    if (!s) {
      skipped.push({ id: it.id, reason: "No longer exists" });
      continue;
    }
    if (s.version !== it.version) {
      skipped.push({ id: it.id, reason: `${slotName(e, s)}: changed by someone else` });
      continue;
    }
    const f = checkPatch(patch, s);
    if (Object.keys(f).length) {
      skipped.push({ id: it.id, reason: `${slotName(e, s)}: ${Object.values(f)[0]![0]}` });
      continue;
    }
    if (Object.keys(apply(s, patch, now).after).length) {
      bump(e, s, now);
      changed += 1;
    }
  }
  const what = [patch.status && `status ${SLOT_STATUS_LABEL[patch.status]}`, patch.type && `type ${SLOT_TYPE_LABEL[patch.type]}`, patch.isPublic !== undefined && (patch.isPublic ? "shown in public" : "hidden from public")].filter(Boolean).join(", ");
  if (changed) {
    gate.after(`${changed} slots: ${what}`);
    audit(u.id, "events.slot.bulk", e.id, { after: { slots: changed, change: what } });
  }
  return ok({ programme: programme(u, e, now), changed, skipped });
}

/** EV-4: split a slot into two halves. The second half starts open, with nobody in it. */
export function splitSlot(u: StaffRecord, id: string, slotId: string, b: { version?: number }, now = Date.now()): Result<ProgrammeResponse> {
  const g = load(u, id, now, true);
  if ("error" in g) return g.error;
  const e = g.e;
  const f0 = findSlot(e, slotId, b.version);
  if ("error" in f0) return f0.error;
  const s = f0.s;
  const mins = (Date.parse(s.endsAt) - Date.parse(s.startsAt)) / 60000;
  if (mins < 30) return no(409, "TOO_SHORT", "A slot under 30 minutes can't be split.");
  const half = Math.round(mins / 2 / 5) * 5;
  const mid = new Date(Date.parse(s.startsAt) + half * 60000).toISOString();
  // The band plays on into the second half, with the same line-up and backup.
  const second: SlotRecord = {
    ...s,
    id: `${s.id}-b${crypto.randomUUID().slice(0, 4)}`,
    startsAt: mid,
    participants: [],
    status: "open",
    invitedAt: null,
    internalNote: "",
    publicNote: "",
    version: 1,
    lineup: s.lineup.map((x) => ({ ...x })),
    backup: s.backup.map((x) => ({ ...x, id: `bk-${crypto.randomUUID().slice(0, 8)}` })),
    live: null,
    opsNotes: [],
  };
  const label = slotName(e, s);
  s.endsAt = mid;
  bump(e, s, now);
  e.slots.splice(e.slots.indexOf(s) + 1, 0, second);
  e.history.push({ at: new Date(now).toISOString(), byId: u.id, action: `Split the ${label} slot in two`, note: null });
  audit(u.id, "events.slot.split", e.id, { before: { slot: label }, after: { slots: `${slotName(e, s)} and ${slotName(e, second)}` } });
  return ok(programme(u, e, now));
}

/** EV-4: merge a slot with the one straight after it. The first keeps its details; the second's people join it. */
export function mergeSlot(u: StaffRecord, id: string, slotId: string, b: { version?: number; nextVersion?: number }, now = Date.now()): Result<ProgrammeResponse> {
  const g = load(u, id, now, true);
  if ("error" in g) return g.error;
  const e = g.e;
  const f0 = findSlot(e, slotId, b.version);
  if ("error" in f0) return f0.error;
  const s = f0.s;
  const next = e.slots.find((x) => x.startsAt === s.endsAt);
  if (!next) return no(409, "NO_NEXT", "There's no slot straight after this one to merge with.");
  if (next.version !== b.nextVersion) return no(409, "STALE", "Someone else changed the next slot. Reload and try again.");
  const people = [...s.participants];
  for (const x of next.participants) if (!people.some((y) => y.personId === x.personId)) people.push(x);
  if (people.length > MAX_PEOPLE_PER_SLOT) return no(409, "TOO_MANY", `Together they'd have ${people.length} people; a slot takes ${MAX_PEOPLE_PER_SLOT} at most.`);
  const label = `${slotName(e, s)} and ${slotName(e, next)}`;
  s.participants = people;
  s.endsAt = next.endsAt;
  e.slots = e.slots.filter((x) => x.id !== next.id);
  bump(e, s, now);
  e.history.push({ at: new Date(now).toISOString(), byId: u.id, action: `Merged the ${label} slots`, note: null });
  audit(u.id, "events.slot.merge", e.id, { before: { slots: label }, after: { slot: slotName(e, s) } });
  return ok(programme(u, e, now));
}

/* ======================================================= the directory (EV-7) */

const maskEmail = (v: string) => (v ? `${v[0]}•••@${v.split("@")[1] ?? ""}` : null);
const maskPhone = (v: string) => (v ? `•••-••${v.slice(-2)}` : null);
/** "+12815550128" → "(281) 555-0128"; other countries stay international. */
export const nationalPhone = (v: string) => (/^\+1\d{10}$/.test(v) ? `(${v.slice(2, 5)}) ${v.slice(5, 8)}-${v.slice(8)}` : v);

const upcoming = (pid: string, now: number) => db.events.reduce((n, e) => n + e.slots.filter((s) => Date.parse(s.endsAt) > now && s.participants.some((x) => x.personId === pid)).length, 0);

/** Splits an old one-line title ("Pastor Mrs") into the managed titles, longest first ("Mr and Mrs" before "Mr"). */
const TITLE_ALIAS: Record<string, string> = { pst: "Pastor", "rev.": "Rev", "dr.": "Dr", "prof.": "Prof", evang: "Evangelist" };
export function splitTitle(title: string): string[] {
  const known = [...db.directoryTitles].sort((a, b) => b.length - a.length);
  const out: string[] = [];
  let rest = title.trim();
  while (rest) {
    const hit = known.find((t) => rest.toLowerCase() === t.toLowerCase() || rest.toLowerCase().startsWith(`${t.toLowerCase()} `));
    const word = hit ?? rest.split(/\s+/)[0]!;
    const alias = TITLE_ALIAS[word.toLowerCase()];
    out.push(hit ?? (alias && db.directoryTitles.includes(alias) ? alias : word));
    rest = rest.slice(word.length).trim();
  }
  return out;
}
const titlesOf = (p: PersonRecord) => p.titles ?? splitTitle(p.title);

function toPerson(p: PersonRecord, now: number): DirectoryPerson {
  return {
    id: p.id,
    name: p.name,
    title: p.title,
    titles: titlesOf(p),
    organisation: p.organisation,
    country: p.country,
    notes: p.notes,
    tags: p.tags,
    youth: p.youth,
    active: p.active,
    email: maskEmail(p.email),
    phone: maskPhone(p.phone),
    hasEmail: !!p.email,
    hasPhone: !!p.phone,
    consent: p.consent,
    upcomingSlots: upcoming(p.id, now),
    rowVer: p.rowVer,
  };
}

export function listPeople(u: StaffRecord, q: { q?: string; tag?: string; inactive?: boolean } = {}, now = Date.now()): Result<DirectoryResponse> {
  const a = directoryAccess(u, now);
  if (!a.view) return no(403, "FORBIDDEN", FORBIDDEN);
  const term = (q.q ?? "").trim().toLowerCase();
  const items = db.eventPeople
    .filter((p) => q.inactive || p.active)
    .filter((p) => !q.tag || p.tags.includes(q.tag as PersonTag))
    // Search by name, title or church; never by contact details.
    .filter((p) => !term || `${p.title} ${p.name} ${p.organisation}`.toLowerCase().includes(term))
    .sort((x, y) => x.name.localeCompare(y.name))
    .map((p) => toPerson(p, now));
  return ok({ items, total: items.length, can: { edit: a.edit, reveal: a.reveal } });
}

/** A ten-digit number is taken as American (and the screen says so); "+" numbers keep their country code. */
export function normalisePhone(raw: string): { phone: string; assumedUs: boolean } | null {
  const t = raw.trim();
  if (!t) return { phone: "", assumedUs: false };
  const d = t.replace(/\D/g, "");
  if (t.startsWith("+") || t.startsWith("00")) {
    const x = t.startsWith("00") ? d.slice(2) : d;
    return x.length >= 8 && x.length <= 15 ? { phone: `+${x}`, assumedUs: false } : null;
  }
  if (d.length === 10) return { phone: `+1${d}`, assumedUs: true };
  if (d.length === 11 && d.startsWith("1")) return { phone: `+${d}`, assumedUs: false };
  return null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function checkPerson(b: Partial<PersonInput>) {
  const f: Record<string, string[]> = {};
  const name = (b.name ?? "").trim();
  if (name.length < 2 || name.length > 80) f.name = ["Enter their name (2 to 80 characters)."];
  const titles = titlesFrom(b);
  if (titles.some((t) => !db.directoryTitles.some((x) => x.toLowerCase() === t.toLowerCase()))) f.title = ["Choose from the titles listed, or add the title first."];
  if (titles.join(" ").length > 60) f.title = ["Choose fewer titles (60 characters at most)."];
  if ((b.organisation ?? "").length > 120) f.organisation = ["Keep it to 120 characters."];
  const email = (b.email ?? "").trim().toLowerCase();
  if (email && !EMAIL.test(email)) f.email = ["Enter an email address like name@example.com."];
  const phone = normalisePhone(b.phone ?? "");
  if (!phone) f.phone = ["Enter a phone number with its area code, or with + and the country code."];
  if ((b.tags ?? []).some((t) => !db.directoryTags.some((x) => x.key === t))) f.tags = ["Choose from the tags listed."];
  if ((b.notes ?? "").length > 500) f.notes = ["Keep the notes to 500 characters."];
  if (b.consent && Object.keys(b.consent).some((c) => !(c in CHANNEL_LABEL))) f.consent = ["Choose from the channels listed."];
  return { f, email, phone, name, titles };
}

/** `titles` wins; an older client's one-line `title` is split into the managed titles. Kept in the list's order. */
function titlesFrom(b: Partial<PersonInput>): string[] {
  const raw = b.titles ?? (b.title ? splitTitle(b.title) : []);
  const canon = raw.map((t) => db.directoryTitles.find((x) => x.toLowerCase() === t.trim().toLowerCase()) ?? t.trim()).filter(Boolean);
  const order = (t: string) => {
    const i = db.directoryTitles.indexOf(t);
    return i < 0 ? 999 : i;
  };
  return [...new Set(canon)].sort((x, y) => order(x) - order(y));
}

/** A-1: duplicates are found by email or phone, never by name alone. */
function duplicateOf(email: string, phone: string, except: string | null) {
  return db.eventPeople.find((p) => p.id !== except && ((email && p.email === email) || (phone && p.phone === phone)));
}

const consentFrom = (u: StaffRecord, want: Partial<Record<Channel, boolean>> | undefined, old: PersonRecord["consent"] | null, now: number): PersonRecord["consent"] => {
  const out = {} as PersonRecord["consent"];
  for (const c of Object.keys(CHANNEL_LABEL) as Channel[]) {
    const given = !!want?.[c];
    const prev = old?.[c];
    out[c] = prev && prev.given === given ? prev : given ? { given: true, at: new Date(now).toISOString(), source: `Entered by ${u.fullName}` } : { given: false, at: null, source: null };
  }
  return out;
};

export function createPerson(u: StaffRecord, b: Partial<PersonInput>, now = Date.now()): Result<{ person: DirectoryPerson; assumedUs: boolean }> {
  if (!directoryAccess(u, now).edit) return no(403, "FORBIDDEN", FORBIDDEN);
  const { f, email, phone, name, titles } = checkPerson(b);
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  const dup = duplicateOf(email, phone!.phone, null);
  if (dup) return no(409, "DUPLICATE", `${personName(dup)} already has this ${dup.email === email && email ? "email" : "phone number"} in the directory. Use that entry instead.`);
  const p: PersonRecord = {
    id: `pp-${crypto.randomUUID().slice(0, 8)}`,
    name,
    title: titles.join(" "),
    titles,
    organisation: (b.organisation ?? "").trim(),
    email,
    phone: phone!.phone,
    country: phone!.phone.startsWith("+1") || !phone!.phone ? (b.country || "US") : (b.country || ""),
    notes: (b.notes ?? "").trim(),
    tags: [...new Set(b.tags ?? [])],
    youth: !!b.youth,
    personId: null,
    consent: consentFrom(u, b.consent, null, now),
    active: true,
    createdAt: new Date(now).toISOString(),
    createdById: u.id,
    rowVer: 1,
  };
  db.eventPeople.push(p);
  audit(u.id, "events.person.create", p.id, { after: { name: personName(p), tags: p.tags.join(", ") } });
  return ok({ person: toPerson(p, now), assumedUs: phone!.assumedUs }, 201);
}

export function updatePerson(u: StaffRecord, pid: string, b: Partial<PersonInput> & { rowVer?: number }, now = Date.now()): Result<{ person: DirectoryPerson; assumedUs: boolean }> {
  if (!directoryAccess(u, now).edit) return no(403, "FORBIDDEN", FORBIDDEN);
  const p = db.eventPeople.find((x) => x.id === pid);
  if (!p) return no(404, "NOT_FOUND", "That person is no longer in the directory.");
  if (b.rowVer !== p.rowVer) return no(409, "STALE", "Someone else changed this person while you were editing. Reload and try again.");
  // Contacts aren't sent back to the screen; leaving them blank keeps them (use "remove" to clear).
  const keepEmail = b.email === undefined || b.email === "";
  const keepPhone = b.phone === undefined || b.phone === "";
  const { f, email, phone, name, titles } = checkPerson({ ...b, email: keepEmail ? p.email : b.email, phone: keepPhone ? p.phone : b.phone });
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  const dup = duplicateOf(email, phone!.phone, p.id);
  if (dup) return no(409, "DUPLICATE", `${personName(dup)} already has this ${dup.email === email && email ? "email" : "phone number"} in the directory.`);
  const before = { name: personName(p), active: p.active, tags: p.tags.join(", ") };
  Object.assign(p, {
    name,
    title: titles.join(" "),
    titles,
    organisation: (b.organisation ?? "").trim(),
    email,
    phone: phone!.phone,
    country: b.country ?? p.country,
    notes: (b.notes ?? "").trim(),
    tags: [...new Set(b.tags ?? [])],
    youth: !!b.youth,
    active: b.active ?? p.active,
    consent: consentFrom(u, b.consent, p.consent, now),
  });
  p.rowVer += 1;
  audit(u.id, "events.person.edit", p.id, { before, after: { name: personName(p), active: p.active, tags: p.tags.join(", "), contacts: keepEmail && keepPhone ? "Unchanged" : "Changed" } });
  return ok({ person: toPerson(p, now), assumedUs: !keepPhone && phone!.assumedUs });
}

/** EV-7: Reveal shows the full contact details. Every reveal is written to the access log. */
export function revealPerson(u: StaffRecord, pid: string, now = Date.now()): Result<Revealed> {
  if (!directoryAccess(u, now).reveal) return no(403, "FORBIDDEN", "You can't see contact details. Ask the event owner for access.");
  const p = db.eventPeople.find((x) => x.id === pid);
  if (!p) return no(404, "NOT_FOUND", "That person is no longer in the directory.");
  audit(u.id, "events.contacts.reveal", p.id, { after: { name: personName(p) } });
  return ok({ email: p.email || null, phone: p.phone ? nationalPhone(p.phone) : null });
}

/* ------------------------------------------------- managed tags and titles */

const tagCount = (key: string) => db.eventPeople.filter((p) => !p.mergedInto && p.tags.includes(key)).length;
const titleCount = (t: string) => db.eventPeople.filter((p) => !p.mergedInto && titlesOf(p).includes(t)).length;

/** GET /events/people/lists: the tags and titles the person form offers, with how many people use each. */
export function directoryLists(u: StaffRecord, now = Date.now()): Result<DirectoryLists> {
  const a = directoryAccess(u, now);
  if (!a.view) return no(403, "FORBIDDEN", FORBIDDEN);
  return ok({
    tags: db.directoryTags.map((t) => ({ ...t, builtIn: (BUILT_IN_TAGS as readonly string[]).includes(t.key), people: tagCount(t.key) })),
    titles: db.directoryTitles.map((label) => ({ label, people: titleCount(label) })),
    canManage: a.edit,
  });
}

const cleanLabel = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ");

export function addTag(u: StaffRecord, b: { label?: string }, now = Date.now()): Result<DirectoryLists> {
  if (!directoryAccess(u, now).edit) return no(403, "FORBIDDEN", FORBIDDEN);
  const label = cleanLabel(b.label);
  if (label.length < 2 || label.length > 30) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", { label: ["Name the tag (2 to 30 characters)."] });
  if (db.directoryTags.some((t) => t.label.toLowerCase() === label.toLowerCase())) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", { label: [`There's already a tag called ${label}.`] });
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "tag";
  let key = base;
  for (let i = 2; db.directoryTags.some((t) => t.key === key); i++) key = `${base}_${i}`;
  db.directoryTags.push({ key, label });
  audit(u.id, "events.tag.create", key, { after: { label } });
  return directoryLists(u, now);
}

export function renameTag(u: StaffRecord, key: string, b: { label?: string }, now = Date.now()): Result<DirectoryLists> {
  if (!directoryAccess(u, now).edit) return no(403, "FORBIDDEN", FORBIDDEN);
  const t = db.directoryTags.find((x) => x.key === key);
  if (!t) return no(404, "NOT_FOUND", "That tag is no longer there.");
  const label = cleanLabel(b.label);
  if (label.length < 2 || label.length > 30) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", { label: ["Name the tag (2 to 30 characters)."] });
  if (db.directoryTags.some((x) => x.key !== key && x.label.toLowerCase() === label.toLowerCase())) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", { label: [`There's already a tag called ${label}.`] });
  const before = t.label;
  t.label = label;
  audit(u.id, "events.tag.rename", key, { before: { label: before }, after: { label } });
  return directoryLists(u, now);
}

/** Deleting a tag takes it off everyone who has it. The built-in tags can't be deleted. */
export function deleteTag(u: StaffRecord, key: string, now = Date.now()): Result<DirectoryLists> {
  if (!directoryAccess(u, now).edit) return no(403, "FORBIDDEN", FORBIDDEN);
  const t = db.directoryTags.find((x) => x.key === key);
  if (!t) return no(404, "NOT_FOUND", "That tag is no longer there.");
  if ((BUILT_IN_TAGS as readonly string[]).includes(key)) return no(409, "BUILT_IN", `${t.label} is used by programmes and cover shifts, so it can be renamed but not deleted.`);
  const n = tagCount(key);
  for (const p of db.eventPeople) if (p.tags.includes(key)) (p.tags = p.tags.filter((x) => x !== key)), (p.rowVer += 1);
  db.directoryTags = db.directoryTags.filter((x) => x.key !== key);
  audit(u.id, "events.tag.delete", key, { before: { label: t.label, people: n } });
  return directoryLists(u, now);
}

export function addTitle(u: StaffRecord, b: { label?: string }, now = Date.now()): Result<DirectoryLists> {
  if (!directoryAccess(u, now).edit) return no(403, "FORBIDDEN", FORBIDDEN);
  const label = cleanLabel(b.label);
  if (label.length < 2 || label.length > 20) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", { label: ["Enter the title (2 to 20 characters)."] });
  if (db.directoryTitles.some((t) => t.toLowerCase() === label.toLowerCase())) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", { label: [`${label} is already on the list.`] });
  db.directoryTitles.push(label);
  audit(u.id, "events.title.create", label, { after: { label } });
  return directoryLists(u, now);
}

/** Removing a title takes it off the list and off everyone who has it. */
export function deleteTitle(u: StaffRecord, label: string, now = Date.now()): Result<DirectoryLists> {
  if (!directoryAccess(u, now).edit) return no(403, "FORBIDDEN", FORBIDDEN);
  const t = db.directoryTitles.find((x) => x === label);
  if (!t) return no(404, "NOT_FOUND", "That title is no longer on the list.");
  const n = titleCount(t);
  for (const p of db.eventPeople) {
    const ts = titlesOf(p);
    if (ts.includes(t)) {
      p.titles = ts.filter((x) => x !== t);
      p.title = p.titles.join(" ");
      p.rowVer += 1;
    }
  }
  db.directoryTitles = db.directoryTitles.filter((x) => x !== t);
  audit(u.id, "events.title.delete", t, { before: { label: t, people: n } });
  return directoryLists(u, now);
}
