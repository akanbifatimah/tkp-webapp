import { zoneDate, zoneRange } from "@/features/events/event-time";
import { PARTICIPANT_ROLE_LABEL, type Channel } from "@/features/events/event-types";
import type { CoverOptions, LiveContact, LiveResponse, LiveSlot, LiveState, NowNext, SummaryGroup, SummaryResponse } from "@/features/events/live-types";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { accessTo, readiness } from "./event-api";
import { coverGaps, covers, nameOf as refName, slotMusic } from "./music-core";
import { clashesFor } from "./programme-checks";
import { displayOf, nationalPhone } from "./programme-api";
import { post, publicSlot, slugOf, teamOf, tickPublishing } from "./publish-api";
import { channelsOf } from "./seed/confirmations";
import type { EventRecord, SlotRecord } from "./seed/events";
import type { StaffRecord } from "./seed/staff";

/**
 * The live view, now and next, and the leadership summary (M10 step 6, PRD
 * EV-17, EV-21; docs/API.md §25). "Now" is worked out on the server in UTC.
 * In the mock, `at` lets the team rehearse at another time; the real backend
 * uses its own clock.
 */

const ok = <T,>(body: T, status = 200): Result<T> => ({ ok: true, status, body });
const no = (status: number, code: string, message: string, fields?: Record<string, string[]>): Result<never> => ({ ok: false, status, code, message, ...(fields ? { fields } : {}) });
const staffName = (id: string | null) => (id ? (db.staff.find((s) => s.id === id)?.fullName ?? "Former staff") : "TKP Hub");
const person = (id: string) => db.eventPeople.find((p) => p.id === id);
const pname = (id: string) => {
  const p = person(id);
  return p ? [p.title, p.name].filter(Boolean).join(" ") : "Someone removed";
};
const sorted = (e: EventRecord) => [...e.slots].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
const label = (e: EventRecord, s: { startsAt: string; endsAt: string }) => zoneRange(s.startsAt, s.endsAt, e.timeZone);

/** The time to work with: the server's, or a rehearsal time in the mock. */
const clock = (at: string | undefined, now: number) => (at && !Number.isNaN(Date.parse(at)) ? Date.parse(at) : now);

export function nowNextOf(e: EventRecord, t: number) {
  const slots = sorted(e).filter((s) => s.status !== "cancelled");
  const now = slots.find((s) => Date.parse(s.startsAt) <= t && t < Date.parse(s.endsAt)) ?? null;
  const next = slots.find((s) => Date.parse(s.startsAt) >= (now ? Date.parse(now.endsAt) : t)) ?? null;
  const phase: LiveResponse["phase"] = !e.startsAt || t < Date.parse(e.startsAt) ? "before" : e.endsAt && t >= Date.parse(e.endsAt) ? "after" : "live";
  const index = now ? slots.indexOf(now) + 1 : 0;
  return { now, next, slots, phase, position: now ? { index, total: slots.length } : null };
}

type Loaded = { e: EventRecord; a: ReturnType<typeof accessTo> };
function load(u: StaffRecord, id: string, now: number, need: "see" | "ops"): Loaded | { error: Result<never> } {
  tickPublishing(now);
  const e = db.events.find((x) => x.id === id);
  if (!e) return { error: no(404, "NOT_FOUND", "That event no longer exists.") };
  const a = accessTo(u, e, now);
  if (!a.sees) return { error: no(403, "FORBIDDEN", "You don't have access to this.") };
  if (need === "ops" && (!a.ops || a.summary)) return { error: no(403, "FORBIDDEN", "The live view is for the duty managers and the event's coordinators.") };
  if (e.type !== "programmed") return { error: no(409, "STANDARD", "Only a programmed event has a live view.") };
  return { e, a };
}

/* ======================================================= the live view (EV-21) */

function liveSlot(e: EventRecord, s: SlotRecord): LiveSlot {
  const music = slotMusic(e, s);
  return {
    id: s.id,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    title: s.title,
    type: s.type,
    status: s.status,
    display: displayOf(s),
    people: s.participants.map((x) => {
      const p = person(x.personId);
      return { personId: x.personId, name: pname(x.personId), role: PARTICIPANT_ROLE_LABEL[x.role], hasPhone: !!p?.phone, hasEmail: !!p?.email, channels: channelsOf(p) };
    }),
    band: music.band,
    lineup: music.lineup,
    backup: music.backup,
    cover: e.coverRoles.map((r) => {
      const sh = e.coverShifts.find((x) => x.roleId === r.id && covers(x, s));
      return { role: r.label, name: sh ? refName(sh) : "", personId: sh?.personId ?? null, hasPhone: !!(sh && (sh.phone || (sh.personId && person(sh.personId)?.phone))) };
    }),
    live: s.live ? { state: s.live.state, lateMinutes: s.live.lateMinutes, at: s.live.at, by: staffName(s.live.byId) } : null,
    notes: s.opsNotes.map((n) => ({ at: n.at, by: staffName(n.byId), text: n.text })),
    version: s.version,
  };
}

export function getLive(u: StaffRecord, id: string, q: { at?: string } = {}, now = Date.now()): Result<LiveResponse> {
  const g = load(u, id, now, "ops");
  if ("error" in g) return g.error;
  const { e, a } = g;
  const t = clock(q.at, now);
  const nn = nowNextOf(e, t);
  const from = nn.next ? nn.slots.indexOf(nn.next) + 1 : nn.slots.length;
  const mine = e.grants.filter((x) => x.staffId === u.id && (!x.expiresAt || Date.parse(x.expiresAt) > now));
  return ok({
    event: { id: e.id, name: e.name, timeZone: e.timeZone, startsAt: e.startsAt, endsAt: e.endsAt, visibility: e.visibility },
    serverNow: new Date(t).toISOString(),
    phase: nn.phase,
    now: nn.now ? liveSlot(e, nn.now) : null,
    next: nn.next ? liveSlot(e, nn.next) : null,
    later: nn.slots.slice(from, from + 4).map((s) => ({ id: s.id, startsAt: s.startsAt, endsAt: s.endsAt, display: displayOf(s), title: s.title, status: s.status })),
    handover: [...e.handover].reverse().slice(0, 6).map((h) => ({ id: h.id, at: h.at, by: staffName(h.byId), text: h.text })),
    access: { role: mine.some((x) => x.role === "duty") ? "Duty manager" : mine.some((x) => x.role === "programme") ? "Programme coordinator" : mine.some((x) => x.role === "owner") ? "Event owner" : "Admin", until: mine.find((x) => x.role === "duty")?.expiresAt ?? null },
    can: { ops: a.ops, contactsAll: a.contacts },
  });
}

/** Statuses are for the slot on now or next: Started, Running late (by how much), Finished, Minister absent. */
export function setLiveStatus(u: StaffRecord, id: string, slotId: string, b: { state?: LiveState; lateMinutes?: number; version?: number; at?: string }, now = Date.now()): Result<LiveResponse> {
  const g = load(u, id, now, "ops");
  if ("error" in g) return g.error;
  const { e } = g;
  const t = clock(b.at, now);
  const nn = nowNextOf(e, t);
  const s = e.slots.find((x) => x.id === slotId);
  if (!s) return no(404, "NOT_FOUND", "That slot no longer exists.");
  if (s !== nn.now && s !== nn.next) return no(409, "NOT_LIVE", "Statuses are for the slot on now, or the one up next.");
  if (b.version !== s.version) return no(409, "STALE", "Someone else changed this slot meanwhile. The live view has been reloaded.");
  if (!b.state || !["started", "late", "finished", "absent"].includes(b.state)) return no(422, "VALIDATION_FAILED", "Choose a status.");
  if (b.state === "late" && !(Number(b.lateMinutes) > 0 && Number(b.lateMinutes) <= 120)) return no(422, "VALIDATION_FAILED", "Say how late, up to 2 hours.", { lateMinutes: ["Say how late, up to 2 hours."] });
  const at = new Date(now).toISOString();
  s.live = { state: b.state, lateMinutes: b.state === "late" ? Number(b.lateMinutes) : null, at, byId: u.id };
  if (b.state === "finished" && ["confirmed", "invited", "pencilled"].includes(s.status)) s.status = "completed";
  s.version += 1;
  const what = b.state === "late" ? `Running ${b.lateMinutes} minutes late` : b.state === "absent" ? "Minister absent" : b.state === "started" ? "Started" : "Finished";
  e.history.push({ at, byId: u.id, action: `${label(e, s)}: ${what}`, note: null });
  if (b.state === "absent" || b.state === "late")
    for (const m of teamOf(e, now)) if (m.id !== u.id) post({ eventId: e.id, at, kind: "change", channel: "in_app", toName: m.fullName, toAddress: m.email, subject: `${e.name}: ${what}`, body: `${label(e, s)}${s.participants.length ? ` (${displayOf(s)})` : ""}: ${what.toLowerCase()}. Reported by ${u.fullName}.`, status: "sent", reason: null, slotId: s.id, open: null });
  audit(u.id, "events.live.status", e.id, { after: { slot: label(e, s), status: what } });
  return getLive(u, id, { at: b.at }, now);
}

export function addSlotNote(u: StaffRecord, id: string, slotId: string, b: { text?: string; at?: string }, now = Date.now()): Result<LiveResponse> {
  const g = load(u, id, now, "ops");
  if ("error" in g) return g.error;
  const { e } = g;
  const s = e.slots.find((x) => x.id === slotId);
  if (!s) return no(404, "NOT_FOUND", "That slot no longer exists.");
  const text = (b.text ?? "").trim();
  if (text.length < 2 || text.length > 300) return no(422, "VALIDATION_FAILED", "Write a note of up to 300 characters.", { text: ["Write a note of up to 300 characters."] });
  s.opsNotes.push({ id: `on-${crypto.randomUUID().slice(0, 8)}`, at: new Date(now).toISOString(), byId: u.id, text });
  audit(u.id, "events.live.note", e.id, { after: { slot: label(e, s) } });
  return getLive(u, id, { at: b.at }, now);
}

/** A handover note from one duty manager to the next. The team sees it too. */
export function addHandover(u: StaffRecord, id: string, b: { text?: string; at?: string }, now = Date.now()): Result<LiveResponse> {
  const g = load(u, id, now, "ops");
  if ("error" in g) return g.error;
  const { e } = g;
  const text = (b.text ?? "").trim();
  if (text.length < 2 || text.length > 1000) return no(422, "VALIDATION_FAILED", "Write a handover note of up to 1,000 characters.", { text: ["Write a handover note of up to 1,000 characters."] });
  const at = new Date(now).toISOString();
  e.handover.push({ id: `ho-${crypto.randomUUID().slice(0, 8)}`, at, byId: u.id, text });
  for (const m of teamOf(e, now)) if (m.id !== u.id) post({ eventId: e.id, at, kind: "change", channel: "in_app", toName: m.fullName, toAddress: m.email, subject: `${e.name}: handover note`, body: text, status: "sent", reason: null, slotId: null, open: null });
  audit(u.id, "events.live.handover", e.id);
  return getLive(u, id, { at: b.at }, now);
}

/**
 * One-tap Call, Text and WhatsApp (C-4). PRD 8.4 answer 6: a duty manager
 * sees only the contacts for the slot on now, the next slot and who's on
 * cover now. Admins and team members with contact access see anyone's.
 * Every lookup is written to the access log.
 */
export function liveContact(u: StaffRecord, id: string, b: { personId?: string; at?: string }, now = Date.now()): Result<LiveContact> {
  const g = load(u, id, now, "ops");
  if ("error" in g) return g.error;
  const { e, a } = g;
  const p = b.personId ? person(b.personId) : undefined;
  if (!p) return no(404, "NOT_FOUND", "That person isn't in the directory.");
  if (!a.contacts) {
    const nn = nowNextOf(e, clock(b.at, now));
    const near = [nn.now, nn.next].filter(Boolean) as SlotRecord[];
    const inNear = near.some((s) => s.participants.some((x) => x.personId === p.id) || s.lineup.some((x) => x.personId === p.id) || s.backup.some((x) => x.personId === p.id));
    const onCover = nn.now ? e.coverShifts.some((x) => x.personId === p.id && covers(x, nn.now!)) : false;
    if (!inNear && !onCover) return no(403, "FORBIDDEN", "You can reach the people on now, next and on cover now. Ask the coordinator for anyone else.");
  }
  audit(u.id, "events.contacts.reveal", p.id, { after: { name: pname(p.id), via: "Live view" } });
  const digits = p.phone.replace(/\D/g, "");
  return ok({ name: pname(p.id), phone: p.phone ? nationalPhone(p.phone) : null, tel: p.phone ? `tel:${p.phone}` : null, sms: p.phone ? `sms:${p.phone}` : null, whatsapp: p.phone ? `https://wa.me/${digits}` : null, email: p.email || null, channels: channelsOf(p) as Channel[] });
}

/** Find cover: people free at that time (no clash), those already at church that day first, and the open slots later on. */
export function coverOptions(u: StaffRecord, id: string, q: { slotId?: string }, now = Date.now()): Result<CoverOptions> {
  const g = load(u, id, now, "ops");
  if ("error" in g) return g.error;
  const { e } = g;
  const s = e.slots.find((x) => x.id === q.slotId);
  if (!s) return no(404, "NOT_FOUND", "That slot no longer exists.");
  const day = zoneDate(s.startsAt, e.timeZone);
  const inSlot = new Set(s.participants.map((x) => x.personId));
  const people = db.eventPeople
    .filter((p) => p.active && !p.mergedInto && !inSlot.has(p.id) && p.tags.some((t) => t === "minister" || t === "singer" || t === "group") && !clashesFor(p.id, s).length)
    .map((p) => {
      const same = sorted(e).find((x) => zoneDate(x.startsAt, e.timeZone) === day && x.participants.some((y) => y.personId === p.id));
      return { personId: p.id, name: pname(p.id), organisation: p.organisation, tags: p.tags, hasPhone: !!p.phone, sameDay: same ? label(e, same) : null };
    })
    .sort((x, y) => Number(!!y.sameDay) - Number(!!x.sameDay) || Number(y.hasPhone) - Number(x.hasPhone) || x.name.localeCompare(y.name));
  const openLater = sorted(e)
    .filter((x) => x.startsAt > s.startsAt && zoneDate(x.startsAt, e.timeZone) === day && !x.participants.length && x.type !== "prayer")
    .map((x) => ({ id: x.id, startsAt: x.startsAt, endsAt: x.endsAt }));
  return ok({ slot: { id: s.id, startsAt: s.startsAt, endsAt: s.endsAt, display: displayOf(s) }, people, openLater });
}

/** Put someone in a slot whose minister is absent (or that's open). The team is told. */
export function coverSlot(u: StaffRecord, id: string, slotId: string, b: { personId?: string; version?: number; at?: string }, now = Date.now()): Result<LiveResponse> {
  const g = load(u, id, now, "ops");
  if ("error" in g) return g.error;
  const { e } = g;
  const s = e.slots.find((x) => x.id === slotId);
  if (!s) return no(404, "NOT_FOUND", "That slot no longer exists.");
  if (b.version !== s.version) return no(409, "STALE", "Someone else changed this slot meanwhile. The live view has been reloaded.");
  const p = b.personId ? person(b.personId) : undefined;
  if (!p || !p.active) return no(422, "VALIDATION_FAILED", "Choose who's covering.");
  const clash = clashesFor(p.id, s)[0];
  if (clash) return no(422, "VALIDATION_FAILED", `${pname(p.id)} is already on at ${label(clash.event, clash.slot)}.`);
  const at = new Date(now).toISOString();
  const before = displayOf(s) || "nobody";
  s.participants = [{ id: `pa-${crypto.randomUUID().slice(0, 8)}`, personId: p.id, role: p.tags.includes("group") ? "host" : "minister", label: null }];
  s.status = "confirmed";
  if (s.live?.state === "absent") s.live = null;
  s.version += 1;
  e.history.push({ at, byId: u.id, action: `${label(e, s)}: covered by ${pname(p.id)}`, note: `Was ${before}` });
  for (const m of teamOf(e, now)) if (m.id !== u.id) post({ eventId: e.id, at, kind: "change", channel: "in_app", toName: m.fullName, toAddress: m.email, subject: `${e.name}: cover found`, body: `${label(e, s)}: ${pname(p.id)} is covering (was ${before}).`, status: "sent", reason: null, slotId: s.id, open: null });
  audit(u.id, "events.live.cover", e.id, { before: { slot: label(e, s), people: before }, after: { people: pname(p.id) } });
  return getLive(u, id, { at: b.at }, now);
}

/* ======================================================= now and next (EV-17) */

function nowNext(e: EventRecord, t: number, names: boolean): NowNext {
  const nn = nowNextOf(e, t);
  const who = (s: SlotRecord) => (names ? publicSlot(e, s).who : null);
  const st = nn.now?.live && nn.now.live.state !== "absent" ? nn.now.live.state : null;
  return {
    live: nn.phase === "live",
    phase: nn.phase,
    now: nn.now ? { startsAt: nn.now.startsAt, endsAt: nn.now.endsAt, title: nn.now.title, who: who(nn.now), state: st, lateMinutes: st === "late" ? (nn.now.live?.lateMinutes ?? null) : null } : null,
    next: nn.next ? { startsAt: nn.next.startsAt, endsAt: nn.next.endsAt, title: nn.next.title, who: who(nn.next) } : null,
    position: nn.position,
    maxAge: nn.phase === "live" ? 30 : 300,
  };
}

/** GET /public/events/{slug}/now: no sign-in, a Public event, a short cache. "Minister absent" is never shown publicly. */
export function getPublicNow(slug: string, q: { at?: string } = {}, now = Date.now()): Result<NowNext> {
  tickPublishing(now);
  const e = db.events.find((x) => slugOf(x) === slug && x.visibility === "public" && x.type === "programmed");
  if (!e) return no(404, "NOT_FOUND", "That programme isn't published.");
  return ok(nowNext(e, clock(q.at, now), true));
}

/** GET /events/{id}/now: the Live Now strip for staff. Totals-only viewers get no names. */
export function getNow(u: StaffRecord, id: string, q: { at?: string } = {}, now = Date.now()): Result<NowNext> {
  const g = load(u, id, now, "see");
  if ("error" in g) return g.error;
  const { e, a } = g;
  return ok(nowNext(e, clock(q.at, now), !a.summary));
}

/* ======================================================= the leadership summary */

const groupOf = (s: SlotRecord): SummaryGroup => (s.status === "confirmed" || s.status === "completed" ? "confirmed" : s.status === "pencilled" || s.status === "invited" ? "waiting" : s.status === "declined" ? "declined" : "open");

function counts(slots: SlotRecord[]) {
  const c: Record<SummaryGroup, number> = { confirmed: 0, waiting: 0, open: 0, declined: 0 };
  for (const s of slots) c[groupOf(s)] += 1;
  return c;
}

/** Totals and trends only, never names or phone numbers (PRD 7.2, event.view_summary). */
export function getSummary(u: StaffRecord, id: string, q: { at?: string } = {}, now = Date.now()): Result<SummaryResponse> {
  const g = load(u, id, now, "see");
  if ("error" in g) return g.error;
  const { e } = g;
  if (e.type !== "programmed") return no(409, "STANDARD", "Only a programmed event has a summary.");
  const t = clock(q.at, now);
  const slots = sorted(e).filter((s) => s.status !== "cancelled");
  const days = [...new Set(slots.map((s) => zoneDate(s.startsAt, e.timeZone)))];
  const conf = db.confirmations.filter((c) => c.eventId === e.id && c.status !== "withdrawn");
  const replied = conf.filter((c) => c.repliedAt);
  const hours = replied.map((c) => (Date.parse(c.repliedAt!) - Date.parse(c.askedAt)) / 3_600_000).sort((a, b) => a - b);
  const gaps = coverGaps(e);
  const nn = nowNextOf(e, t);
  const lives = slots.map((s) => s.live?.state).filter(Boolean);
  const prev = db.events
    .filter((x) => x.id !== e.id && x.seriesId && x.seriesId === e.seriesId && x.startsAt && e.startsAt && x.startsAt < e.startsAt)
    .sort((a, b) => (b.startsAt ?? "").localeCompare(a.startsAt ?? ""))[0];
  const r = readiness(e, now);
  const c = counts(slots);
  return ok({
    event: { id: e.id, name: e.name, timeZone: e.timeZone, startsAt: e.startsAt, endsAt: e.endsAt, visibility: e.visibility, publishedAt: e.publishedAt },
    phase: nn.phase,
    totals: { ...c, slots: slots.length, filled: slots.filter((s) => s.participants.length || s.type === "prayer").length },
    byDay: days.map((d) => ({ date: d, ...counts(slots.filter((s) => zoneDate(s.startsAt, e.timeZone) === d)) })),
    confirmations: {
      asked: conf.length,
      replied: replied.length,
      confirmed: conf.filter((x) => x.status === "confirmed").length,
      declined: conf.filter((x) => x.status === "declined").length,
      waiting: conf.filter((x) => x.status === "pending").length,
      medianReplyHours: hours.length ? Math.round(hours[Math.floor(hours.length / 2)]!) : null,
    },
    cover: e.coverRoles.map((role) => {
      const mine = gaps.filter((x) => x.roleId === role.id);
      const gapHours = mine.reduce((n, x) => n + (Date.parse(x.endsAt) - Date.parse(x.startsAt)) / 3_600_000, 0);
      const total = slots.reduce((n, s) => n + (Date.parse(s.endsAt) - Date.parse(s.startsAt)) / 3_600_000, 0);
      return { role: role.label, coveredHours: Math.round(total - gapHours), totalHours: Math.round(total), gaps: mine.length };
    }),
    music: { withBand: slots.filter((s) => s.bandId).length, openPositions: slots.reduce((n, s) => n + slotMusic(e, s).lineup.filter((x) => x.text === "Open").length, 0) },
    live: { position: nn.position, started: lives.filter((x) => x === "started").length, late: lives.filter((x) => x === "late").length, finished: lives.filter((x) => x === "finished").length, absent: lives.filter((x) => x === "absent").length },
    readiness: { done: r.filter((x) => x.done).length, total: r.length },
    previous: prev
      ? (() => {
          const ps = prev.slots.filter((s) => s.status !== "cancelled");
          const pc = counts(ps);
          return { name: prev.name, filled: ps.filter((s) => s.participants.length || s.type === "prayer").length, confirmed: pc.confirmed, slots: ps.length };
        })()
      : null,
  });
}
