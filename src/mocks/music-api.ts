import { zoneRange } from "@/features/events/event-time";
import {
  BAND_COLOURS,
  BAND_ICON_LABEL,
  LINEUP_STATE_LABEL,
  type Band,
  type BandInput,
  type CoverResponse,
  type CoverShift,
  type LineupInput,
  type MusicResponse,
  type MusicSaved,
  type MusicSlot,
  type NameRef,
  type Revealed,
  type ShiftInput,
  type UnlinkedName,
} from "@/features/events/event-types";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { accessTo, daysOf, directoryAccess } from "./event-api";
import { coverGaps, covers, nameOf, overlapping } from "./music-core";
import { displayOf, nationalPhone, normalisePhone } from "./programme-api";
import type { BackupRecord, BandRecord, EventRecord, LineupRecord, NameRecord, ShiftRecord, SlotRecord } from "./seed/events";
import type { StaffRecord } from "./seed/staff";

/**
 * The mock music and cover server (M10 step 3, PRD EV-8 to EV-10;
 * docs/API.md §22): bands, each slot's line-up and backup singers, linking
 * typed names to the directory, and cover shifts with overlap and gap checks.
 */

const ok = <T,>(body: T, status = 200): Result<T> => ({ ok: true, status, body });
const no = (status: number, code: string, message: string, fields?: Record<string, string[]>): Result<never> => ({ ok: false, status, code, message, ...(fields ? { fields } : {}) });
const FORBIDDEN = "You don't have access to this.";
const SLOT_STALE = "Someone else changed this slot while you were editing. It's been reloaded with their change.";
export const MAX_BANDS = 12;
export const MAX_BACKUP = 12;

type Need = "see" | "music" | "schedule";
function load(u: StaffRecord, id: string, now: number, need: Need): { e: EventRecord; a: ReturnType<typeof accessTo> } | { error: Result<never> } {
  const e = db.events.find((x) => x.id === id);
  if (!e) return { error: no(404, "NOT_FOUND", "That event no longer exists.") };
  const a = accessTo(u, e, now);
  // Totals-only access (the Lead Pastor) never sees names.
  if (!a.sees || a.summary) return { error: no(403, "FORBIDDEN", FORBIDDEN) };
  if (e.type !== "programmed") return { error: no(409, "STANDARD", "Only a programmed event has bands and cover shifts.") };
  if (need === "music" && !a.music) return { error: no(403, "FORBIDDEN", "Only the event's owner or music coordinator can change the bands and line-ups.") };
  if (need === "schedule" && !a.schedule) return { error: no(403, "FORBIDDEN", "Only the event's owner or programme coordinator can change the cover shifts.") };
  return { e, a };
}

const sorted = (e: EventRecord) => [...e.slots].sort((x, y) => x.startsAt.localeCompare(y.startsAt));
const slotName = (e: EventRecord, s: { startsAt: string; endsAt: string }) => zoneRange(s.startsAt, s.endsAt, e.timeZone);
const key = (r: NameRecord) => (r.personId ? `p:${r.personId}` : `t:${(r.freeText ?? "").trim().toLowerCase()}`);
const person = (id: string) => db.eventPeople.find((p) => p.id === id);

/* ======================================================= views */

function toMusicSlot(e: EventRecord, s: SlotRecord): MusicSlot {
  return {
    id: s.id,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    type: s.type,
    status: s.status,
    display: displayOf(s),
    version: s.version,
    bandId: s.bandId,
    lineup: e.positions.map((p) => {
      const c = s.lineup.find((x) => x.positionId === p.id);
      return c ? { positionId: p.id, state: c.state, personId: c.personId, freeText: c.freeText, name: c.state === "assigned" ? nameOf(c) : null } : { positionId: p.id, state: "open", personId: null, freeText: null, name: null };
    }),
    backup: s.backup.map((b) => ({ id: b.id, personId: b.personId, freeText: b.freeText, name: nameOf(b) })),
  };
}

function bandsOf(e: EventRecord): Band[] {
  return e.bands.map((b) => ({ ...b, slots: e.slots.filter((s) => s.bandId === b.id).length }));
}

/** Typed names not yet linked to the directory, with how often each is used (EV-8). */
function unlinkedOf(e: EventRecord): UnlinkedName[] {
  const m = new Map<string, UnlinkedName>();
  const add = (r: NameRecord) => {
    if (r.personId || !r.freeText?.trim()) return;
    const k = r.freeText.trim().toLowerCase();
    const x = m.get(k) ?? { name: r.freeText.trim(), uses: 0 };
    x.uses += 1;
    m.set(k, x);
  };
  for (const s of e.slots) {
    s.lineup.filter((c) => c.state === "assigned").forEach(add);
    s.backup.forEach(add);
  }
  e.coverShifts.forEach(add);
  return [...m.values()].sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
}

function music(u: StaffRecord, e: EventRecord, now: number): MusicResponse {
  const a = accessTo(u, e, now);
  const dir = directoryAccess(u, now);
  return {
    event: { id: e.id, name: e.name, timeZone: e.timeZone, showBand: e.sharing.showBand, showBackup: e.sharing.showBackup },
    positions: e.positions,
    bands: bandsOf(e),
    slots: sorted(e).map((s) => toMusicSlot(e, s)),
    days: daysOf(e).days,
    unlinked: unlinkedOf(e),
    can: { edit: a.music, directory: dir.view, editDirectory: dir.edit },
  };
}

export function getMusic(u: StaffRecord, id: string, now = Date.now()): Result<MusicResponse> {
  const g = load(u, id, now, "see");
  if ("error" in g) return g.error;
  return ok(music(u, g.e, now));
}

/* ======================================================= bands (EV-8) */

function checkBand(e: EventRecord, b: Partial<BandInput>, except: string | null) {
  const f: Record<string, string[]> = {};
  const name = (b.name ?? "").trim();
  const code = (b.code ?? "").trim().toUpperCase();
  const others = e.bands.filter((x) => x.id !== except);
  if (name.length < 2 || name.length > 40) f.name = ["Name the band (2 to 40 characters)."];
  else if (others.some((x) => x.name.toLowerCase() === name.toLowerCase())) f.name = ["Another band has this name."];
  if (!/^[A-Z0-9]{1,4}$/.test(code)) f.code = ["Use 1 to 4 letters or numbers, like GB."];
  else if (others.some((x) => x.code === code)) f.code = ["Another band uses this code."];
  if (!BAND_COLOURS.some((c) => c.id === b.colour)) f.colour = ["Choose a colour."];
  if (!b.icon || !(b.icon in BAND_ICON_LABEL)) f.icon = ["Choose an icon."];
  if ((b.label ?? "").trim().length > 60) f.label = ["Keep the label to 60 characters."];
  return { f, name, code, label: (b.label ?? "").trim() };
}

export function createBand(u: StaffRecord, id: string, b: Partial<BandInput>, now = Date.now()): Result<{ bands: Band[] }> {
  const g = load(u, id, now, "music");
  if ("error" in g) return g.error;
  const e = g.e;
  if (e.bands.length >= MAX_BANDS) return no(409, "TOO_MANY", `An event can have ${MAX_BANDS} bands at most.`);
  const { f, name, code, label } = checkBand(e, b, null);
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  const band: BandRecord = { id: `${e.id}-band-${crypto.randomUUID().slice(0, 6)}`, name, code, colour: b.colour!, icon: b.icon!, label, version: 1 };
  e.bands.push(band);
  e.updatedAt = new Date(now).toISOString();
  audit(u.id, "events.band.create", e.id, { after: { band: `${name} (${code})` } });
  return ok({ bands: bandsOf(e) }, 201);
}

export function updateBand(u: StaffRecord, id: string, bandId: string, b: Partial<BandInput> & { version?: number }, now = Date.now()): Result<{ bands: Band[] }> {
  const g = load(u, id, now, "music");
  if ("error" in g) return g.error;
  const e = g.e;
  const band = e.bands.find((x) => x.id === bandId);
  if (!band) return no(404, "NOT_FOUND", "That band no longer exists.");
  if (b.version !== band.version) return no(409, "STALE", "Someone else changed this band. Reload and try again.");
  const { f, name, code, label } = checkBand(e, b, band.id);
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  const before = { band: `${band.name} (${band.code})`, colour: band.colour, label: band.label };
  Object.assign(band, { name, code, colour: b.colour, icon: b.icon, label });
  band.version += 1;
  e.updatedAt = new Date(now).toISOString();
  audit(u.id, "events.band.edit", e.id, { before, after: { band: `${name} (${code})`, colour: band.colour, label } });
  return ok({ bands: bandsOf(e) });
}

/** A band that's on slots can't be deleted; take it off those slots first. */
export function deleteBand(u: StaffRecord, id: string, bandId: string, b: { version?: number }, now = Date.now()): Result<{ bands: Band[] }> {
  const g = load(u, id, now, "music");
  if ("error" in g) return g.error;
  const e = g.e;
  const band = e.bands.find((x) => x.id === bandId);
  if (!band) return no(404, "NOT_FOUND", "That band no longer exists.");
  if (b.version !== band.version) return no(409, "STALE", "Someone else changed this band. Reload and try again.");
  const used = e.slots.filter((s) => s.bandId === band.id).length;
  if (used) return no(409, "IN_USE", `${band.name} plays in ${used} ${used === 1 ? "slot" : "slots"}. Give ${used === 1 ? "that slot" : "those slots"} another band first.`);
  e.bands = e.bands.filter((x) => x.id !== band.id);
  e.updatedAt = new Date(now).toISOString();
  audit(u.id, "events.band.delete", e.id, { before: { band: `${band.name} (${band.code})` } });
  return ok({ bands: bandsOf(e) });
}

/* ======================================================= a slot's line-up and backup (EV-8, EV-9) */

function checkName(r: Partial<NameRef>, keep: Set<string>): string | null {
  if (r.personId) {
    const p = person(r.personId);
    if (!p) return "That person is no longer in the directory.";
    if (!p.active && !keep.has(`p:${p.id}`)) return `${nameOf(r as NameRecord)} is marked inactive in the directory.`;
    return null;
  }
  const t = (r.freeText ?? "").trim();
  if (t.length < 2 || t.length > 60) return "Choose someone from the directory or type a name (2 to 60 characters).";
  return null;
}

const ref = (r: Partial<NameRef>): NameRecord => (r.personId ? { personId: r.personId, freeText: null } : { personId: null, freeText: (r.freeText ?? "").trim() });

const lineupText = (e: EventRecord, s: SlotRecord) => {
  const b = e.bands.find((x) => x.id === s.bandId);
  const filled = s.lineup.filter((c) => c.state === "assigned").length;
  return `${b ? b.name : "No band"}; ${filled} of ${e.positions.filter((p) => !p.hidden).length} positions filled; ${s.backup.length} backup`;
};

export function setLineup(
  u: StaffRecord,
  id: string,
  slotId: string,
  b: { bandId?: string | null; lineup?: LineupInput[]; backup?: NameRef[]; version?: number },
  now = Date.now(),
): Result<MusicSaved> {
  const g = load(u, id, now, "music");
  if ("error" in g) return g.error;
  const e = g.e;
  const s = e.slots.find((x) => x.id === slotId);
  if (!s) return no(404, "NOT_FOUND", "That slot no longer exists. Reload the board.");
  if (b.version !== s.version) return no(409, "STALE", SLOT_STALE);
  const f: Record<string, string[]> = {};
  const bandId = b.bandId ?? null;
  if (bandId && !e.bands.some((x) => x.id === bandId)) f.bandId = ["That band no longer exists."];
  const keep = new Set([...s.lineup.filter((c) => c.state === "assigned"), ...s.backup].map(key));
  const seen = new Map<string, string>();
  const dup = (r: NameRecord, where: string) => {
    const k = key(r);
    const first = seen.get(k);
    if (first) return `${nameOf(r)} is already in this slot (${first}).`;
    seen.set(k, where);
    return null;
  };
  const lineup = b.lineup ?? [];
  lineup.forEach((c, i) => {
    const pos = e.positions.find((p) => p.id === c.positionId);
    if (!pos) f[`lineup.${i}`] = ["That position no longer exists."];
    else if (lineup.findIndex((x) => x.positionId === c.positionId) !== i) f[`lineup.${i}`] = [`${pos.label} is listed twice.`];
    else if (!(c.state in LINEUP_STATE_LABEL)) f[`lineup.${i}`] = ["Choose someone, Open or Not needed."];
    else if (c.state === "assigned") {
      const m = checkName(c, keep) ?? dup(ref(c), pos.label);
      if (m) f[`lineup.${i}`] = [m];
    }
  });
  const backup = b.backup ?? [];
  if (backup.length > MAX_BACKUP) f.backup = [`${MAX_BACKUP} backup singers at most.`];
  backup.forEach((x, i) => {
    const m = checkName(x, keep) ?? dup(ref(x), "backup");
    if (m) f[`backup.${i}`] = [m];
  });
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted names.", f);

  const before = lineupText(e, s);
  s.bandId = bandId;
  // Positions not sent (hidden ones) keep what they had.
  const sent = new Set(lineup.map((c) => c.positionId));
  s.lineup = [
    ...s.lineup.filter((c) => !sent.has(c.positionId)),
    ...lineup.map((c): LineupRecord => (c.state === "assigned" ? { positionId: c.positionId, state: "assigned", ...ref(c) } : { positionId: c.positionId, state: c.state, personId: null, freeText: null })),
  ];
  const oldIds = new Map(s.backup.map((x) => [key(x), x.id]));
  s.backup = backup.map((x): BackupRecord => {
    const r = ref(x);
    return { id: oldIds.get(key(r)) ?? `bk-${crypto.randomUUID().slice(0, 8)}`, ...r };
  });
  s.version += 1;
  e.updatedAt = new Date(now).toISOString();
  audit(u.id, "events.slot.music", e.id, { before: { slot: slotName(e, s), music: before }, after: { slot: slotName(e, s), music: lineupText(e, s) } });
  return ok({ slot: toMusicSlot(e, s), bands: bandsOf(e), unlinked: unlinkedOf(e) });
}

type Items = { id: string; version: number }[];
type BulkMusic = { music: MusicResponse; changed: number; skipped: { id: string; reason: string }[] };

function eachSlot(e: EventRecord, items: Items, fn: (s: SlotRecord) => string | null): { changed: number; skipped: BulkMusic["skipped"] } {
  const skipped: BulkMusic["skipped"] = [];
  let changed = 0;
  for (const it of items) {
    const s = e.slots.find((x) => x.id === it.id);
    if (!s) skipped.push({ id: it.id, reason: "No longer exists" });
    else if (s.version !== it.version) skipped.push({ id: it.id, reason: `${slotName(e, s)}: changed by someone else` });
    else {
      const why = fn(s);
      if (why) skipped.push({ id: it.id, reason: `${slotName(e, s)}: ${why}` });
      else {
        s.version += 1;
        changed += 1;
      }
    }
  }
  return { changed, skipped };
}

/** Copy one slot's band and line-up (and, if asked, its backup singers) to other slots. Stale slots are skipped. */
export function copyLineup(u: StaffRecord, id: string, b: { fromSlotId?: string; items?: Items; backup?: boolean }, now = Date.now()): Result<BulkMusic> {
  const g = load(u, id, now, "music");
  if ("error" in g) return g.error;
  const e = g.e;
  const from = e.slots.find((x) => x.id === b.fromSlotId);
  if (!from) return no(404, "NOT_FOUND", "The slot to copy from no longer exists.");
  const items = (b.items ?? []).filter((x) => x.id !== from.id);
  if (!items.length) return no(422, "VALIDATION_FAILED", "Choose at least one slot to copy to.");
  const { changed, skipped } = eachSlot(e, items, (s) => {
    s.bandId = from.bandId;
    s.lineup = from.lineup.map((c) => ({ ...c }));
    if (b.backup) s.backup = from.backup.map((x) => ({ ...x, id: `bk-${crypto.randomUUID().slice(0, 8)}` }));
    return null;
  });
  if (changed) {
    e.updatedAt = new Date(now).toISOString();
    audit(u.id, "events.music.copy", e.id, { after: { from: slotName(e, from), slots: changed, backup: b.backup ? "Copied" : "Not copied" } });
  }
  return ok({ music: music(u, e, now), changed, skipped });
}

/** Set the band on many slots at once; line-ups stay as they are. */
export function setBandBulk(u: StaffRecord, id: string, b: { items?: Items; bandId?: string | null }, now = Date.now()): Result<BulkMusic> {
  const g = load(u, id, now, "music");
  if ("error" in g) return g.error;
  const e = g.e;
  const band = b.bandId ? e.bands.find((x) => x.id === b.bandId) : null;
  if (b.bandId && !band) return no(422, "VALIDATION_FAILED", "That band no longer exists.");
  if (!(b.items ?? []).length) return no(422, "VALIDATION_FAILED", "Choose at least one slot.");
  const { changed, skipped } = eachSlot(e, b.items ?? [], (s) => {
    s.bandId = band?.id ?? null;
    return null;
  });
  if (changed) {
    e.updatedAt = new Date(now).toISOString();
    audit(u.id, "events.music.band", e.id, { after: { band: band ? band.name : "No band", slots: changed } });
  }
  return ok({ music: music(u, e, now), changed, skipped });
}

/**
 * EV-8: link a typed name to a directory person, everywhere it's used in this
 * event: line-ups, backup singers and cover shifts. The names are compared
 * without case or extra spaces.
 */
export function linkName(u: StaffRecord, id: string, b: { freeText?: string; personId?: string }, now = Date.now()): Result<{ linked: number; unlinked: UnlinkedName[] }> {
  const g = load(u, id, now, "see");
  if ("error" in g) return g.error;
  const { e, a } = g;
  if (!a.music && !a.schedule) return no(403, "FORBIDDEN", "Only the event's owner, programme coordinator or music coordinator can link names.");
  const t = (b.freeText ?? "").trim().toLowerCase();
  const p = b.personId ? person(b.personId) : undefined;
  if (!t) return no(422, "VALIDATION_FAILED", "Choose the name to link.");
  if (!p) return no(422, "VALIDATION_FAILED", "Choose who it is in the directory.", { personId: ["Choose who it is in the directory."] });
  const match = (r: NameRecord) => !r.personId && (r.freeText ?? "").trim().toLowerCase() === t;
  let linked = 0;
  const clash: string[] = [];
  for (const s of e.slots) {
    let touched = false;
    const inSlot = new Set([...s.lineup.filter((c) => c.state === "assigned"), ...s.backup].map(key));
    for (const r of [...s.lineup.filter((c) => c.state === "assigned"), ...s.backup]) {
      if (!match(r)) continue;
      // Already in this slot under their directory entry: keep the typed name and say so.
      if (inSlot.has(`p:${p.id}`)) {
        clash.push(slotName(e, s));
        continue;
      }
      r.personId = p.id;
      r.freeText = null;
      inSlot.add(`p:${p.id}`);
      linked += 1;
      touched = true;
    }
    if (touched) s.version += 1;
  }
  for (const sh of e.coverShifts)
    if (match(sh)) {
      sh.personId = p.id;
      sh.freeText = null;
      sh.version += 1;
      linked += 1;
    }
  if (!linked && !clash.length) return no(404, "NOT_FOUND", "That name isn't used in this event any more.");
  e.updatedAt = new Date(now).toISOString();
  audit(u.id, "events.music.link", e.id, { before: { name: b.freeText!.trim() }, after: { person: nameOf({ personId: p.id, freeText: null }), uses: linked } });
  return ok({ linked, unlinked: unlinkedOf(e) });
}

/* ======================================================= cover shifts (EV-10) */

const maskPhone = (v: string) => (v ? `•••-••${v.slice(-2)}` : null);
const shiftPhone = (sh: ShiftRecord) => sh.phone || (sh.personId ? (person(sh.personId)?.phone ?? "") : "");

function toShift(e: EventRecord, sh: ShiftRecord): CoverShift {
  const phone = shiftPhone(sh);
  return {
    id: sh.id,
    roleId: sh.roleId,
    personId: sh.personId,
    freeText: sh.freeText,
    name: nameOf(sh),
    phone: maskPhone(phone),
    hasPhone: !!phone,
    phoneFromDirectory: !sh.phone,
    startsAt: sh.startsAt,
    endsAt: sh.endsAt,
    slots: e.slots.filter((s) => covers(sh, s)).length,
    version: sh.version,
  };
}

function cover(u: StaffRecord, e: EventRecord, now: number): CoverResponse {
  const a = accessTo(u, e, now);
  const dir = directoryAccess(u, now);
  return {
    event: { id: e.id, name: e.name, timeZone: e.timeZone },
    roles: e.coverRoles,
    shifts: [...e.coverShifts].sort((x, y) => x.startsAt.localeCompare(y.startsAt)).map((sh) => toShift(e, sh)),
    slots: sorted(e).map((s) => ({ id: s.id, startsAt: s.startsAt, endsAt: s.endsAt })),
    days: daysOf(e).days,
    gaps: coverGaps(e),
    can: { edit: a.schedule, contacts: a.contacts, directory: dir.view, editDirectory: dir.edit },
  };
}

export function getCover(u: StaffRecord, id: string, now = Date.now()): Result<CoverResponse> {
  const g = load(u, id, now, "see");
  if ("error" in g) return g.error;
  return ok(cover(u, g.e, now));
}

function checkShift(e: EventRecord, b: Partial<ShiftInput>, except: string | null) {
  const f: Record<string, string[]> = {};
  const role = e.coverRoles.find((r) => r.id === b.roleId);
  if (!role) f.roleId = ["Choose the cover role."];
  const m = checkName(b, new Set(except ? [key(e.coverShifts.find((x) => x.id === except)!)] : []));
  if (m) f.person = [m];
  const phone = normalisePhone(b.phone ?? "");
  if (!phone) f.phone = ["Enter a phone number with its area code, or with + and the country code."];
  // A shift spans whole slots: it starts when a slot starts and ends when one ends.
  const from = b.startsAt ?? "";
  const to = b.endsAt ?? "";
  if (!e.slots.some((s) => s.startsAt === from)) f.startsAt = ["Choose the slot the shift starts with."];
  if (!e.slots.some((s) => s.endsAt === to)) f.endsAt = ["Choose the slot the shift ends with."];
  else if (to <= from) f.endsAt = ["The shift has to end after it starts."];
  if (role && !f.startsAt && !f.endsAt) {
    const o = overlapping(e, role.id, from, to, except);
    if (o) f.startsAt = [`This overlaps ${nameOf(o)}'s ${role.label.toLowerCase()} shift, ${zoneRange(o.startsAt, o.endsAt, e.timeZone)}. Shifts in one role can't overlap.`];
  }
  return { f, phone, role };
}

type ShiftSaved = { cover: CoverResponse; assumedUs: boolean };

export function createShift(u: StaffRecord, id: string, b: Partial<ShiftInput>, now = Date.now()): Result<ShiftSaved> {
  const g = load(u, id, now, "schedule");
  if ("error" in g) return g.error;
  const e = g.e;
  const { f, phone, role } = checkShift(e, b, null);
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  const sh: ShiftRecord = { id: `sh-${crypto.randomUUID().slice(0, 8)}`, roleId: role!.id, ...ref(b), phone: phone!.phone, startsAt: b.startsAt!, endsAt: b.endsAt!, version: 1 };
  e.coverShifts.push(sh);
  e.updatedAt = new Date(now).toISOString();
  audit(u.id, "events.cover.create", e.id, { after: { role: role!.label, person: nameOf(sh), shift: zoneRange(sh.startsAt, sh.endsAt, e.timeZone) } });
  return ok({ cover: cover(u, e, now), assumedUs: phone!.assumedUs }, 201);
}

/** Editing a shift changes the cover on every slot in its range, since slots read their cover from the shifts. */
export function updateShift(u: StaffRecord, id: string, shiftId: string, b: Partial<ShiftInput> & { version?: number; keepPhone?: boolean }, now = Date.now()): Result<ShiftSaved> {
  const g = load(u, id, now, "schedule");
  if ("error" in g) return g.error;
  const e = g.e;
  const sh = e.coverShifts.find((x) => x.id === shiftId);
  if (!sh) return no(404, "NOT_FOUND", "That shift no longer exists.");
  if (b.version !== sh.version) return no(409, "STALE", "Someone else changed this shift. It's been reloaded with their change.");
  // The phone isn't sent back to the screen; keepPhone leaves a typed number as it is.
  const samePerson = key(ref(b)) === key(sh);
  const { f, phone, role } = checkShift(e, { ...b, roleId: sh.roleId, phone: b.keepPhone && samePerson ? sh.phone : b.phone }, sh.id);
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  const before = { person: nameOf(sh), shift: zoneRange(sh.startsAt, sh.endsAt, e.timeZone) };
  Object.assign(sh, { ...ref(b), phone: phone!.phone, startsAt: b.startsAt, endsAt: b.endsAt });
  sh.version += 1;
  e.updatedAt = new Date(now).toISOString();
  audit(u.id, "events.cover.edit", e.id, { before: { role: role!.label, ...before }, after: { role: role!.label, person: nameOf(sh), shift: zoneRange(sh.startsAt, sh.endsAt, e.timeZone) } });
  return ok({ cover: cover(u, e, now), assumedUs: !b.keepPhone && phone!.assumedUs });
}

export function deleteShift(u: StaffRecord, id: string, shiftId: string, b: { version?: number }, now = Date.now()): Result<{ cover: CoverResponse }> {
  const g = load(u, id, now, "schedule");
  if ("error" in g) return g.error;
  const e = g.e;
  const sh = e.coverShifts.find((x) => x.id === shiftId);
  if (!sh) return no(404, "NOT_FOUND", "That shift no longer exists.");
  if (b.version !== sh.version) return no(409, "STALE", "Someone else changed this shift. Reload and try again.");
  e.coverShifts = e.coverShifts.filter((x) => x.id !== sh.id);
  e.updatedAt = new Date(now).toISOString();
  const role = e.coverRoles.find((r) => r.id === sh.roleId);
  audit(u.id, "events.cover.delete", e.id, { before: { role: role?.label ?? "", person: nameOf(sh), shift: zoneRange(sh.startsAt, sh.endsAt, e.timeZone) } });
  return ok({ cover: cover(u, e, now) });
}

/** The shift's phone number in full. Logged like a directory reveal. */
export function revealShift(u: StaffRecord, id: string, shiftId: string, now = Date.now()): Result<Revealed> {
  const g = load(u, id, now, "see");
  if ("error" in g) return g.error;
  if (!g.a.contacts) return no(403, "FORBIDDEN", "You can't see phone numbers. Ask the event owner for access.");
  const sh = g.e.coverShifts.find((x) => x.id === shiftId);
  if (!sh) return no(404, "NOT_FOUND", "That shift no longer exists.");
  const phone = shiftPhone(sh);
  audit(u.id, "events.contacts.reveal", sh.personId ?? g.e.id, { after: { name: nameOf(sh), shift: zoneRange(sh.startsAt, sh.endsAt, g.e.timeZone) } });
  return ok({ email: null, phone: phone ? nationalPhone(phone) : null });
}
