import { fromZoneLocal, zoneDate } from "@/features/events/event-time";
import { DEFAULT_POSITIONS, DEFAULT_SETTINGS, type Band, type Check, type HopEventDetail, type HopEventSummary, type HopSettings, type Position, type SlotInput, type SlotView } from "@/features/hop/hop-types";
import { permissionsFor } from "@/lib/permissions";
import type { Result } from "./connect-api";
import { db } from "./db";
import { audit, isErr, load, no, notify, ok, slotView, stripLiveJson, summaryOf, unpublishedOf } from "./hop-core";
import { checksOf, fullLineup, HOUR, seatsOf, sortedSlots, syncAssignments } from "./hop-model";
import type { HopEventRecord, HopSlotRecord } from "./seed/hop";
import type { StaffRecord } from "./seed/staff";

/** Setup, the schedule, checks, publishing and copying a year (docs/API.md §26). */

const CHANGED = "Someone else changed this. Reload to see their changes.";

export function listEvents(u: StaffRecord): Result<{ items: HopEventSummary[]; canCreate: boolean }> {
  const canCreate = permissionsFor(u.roles).has("hop.create");
  const items = db.hopEvents.filter((e) => canCreate || e.members.some((m) => m.userId === u.id && m.active)).map(summaryOf);
  return ok({ items: items.sort((a, b) => b.year - a.year), canCreate });
}

export function getEvent(u: StaffRecord, id: string): Result<HopEventDetail> {
  const c = load(u, id);
  if (isErr(c)) return c.error;
  const e = c.e;
  const my = { memberId: c.me?.id ?? null, roles: c.me?.roles ?? [], permissions: [...c.perms] };
  return ok({ ...summaryOf(e), settings: e.settings, positions: [...e.positions].sort((a, b) => a.order - b.order), bands: e.bands, my, rowVer: e.rowVer });
}

/** A new year starts as a draft with the eight positions and the default settings. */
export function createEvent(u: StaffRecord, b: { name: string; year: number; startsLocal: string; timeZone?: string }): Result<HopEventSummary> {
  if (!permissionsFor(u.roles).has("hop.create")) return no(403, "FORBIDDEN", "Only the Tech Admin or Church Admin can start a 168HOP year.");
  return makeEvent(u, b);
}

function makeEvent(u: StaffRecord, b: { name: string; year: number; startsLocal: string; timeZone?: string }): Result<HopEventSummary> {
  if (!b.name?.trim() || !b.year || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(b.startsLocal ?? "")) return no(422, "VALIDATION_FAILED", "Enter a name, year and start.");
  const id = `hop-${b.year}`;
  if (db.hopEvents.some((e) => e.id === id)) return no(409, "CONFLICT", `There is already a 168HOP for ${b.year}.`);
  const tz = b.timeZone ?? "America/Chicago";
  const startsAt = fromZoneLocal(b.startsLocal, tz);
  const e: HopEventRecord = {
    id, name: b.name.trim(), year: b.year, timeZone: tz, startsAt, endsAt: new Date(Date.parse(startsAt) + 168 * HOUR).toISOString(),
    status: "draft", publishedAt: null, published: {}, settings: structuredClone(DEFAULT_SETTINGS),
    positions: DEFAULT_POSITIONS.map((p) => ({ ...p, id: `pos-${p.key}` })), bands: [], members: [], slots: [], assignments: [], timeLogs: [], deliveries: [], handovers: [], promptAcks: {}, confirmTokens: [], rowVer: 1,
  };
  db.hopEvents.push(e);
  audit(u.id, "hop.event.create", id, { after: { name: e.name, startsAt } });
  return ok(summaryOf(e), 201);
}

export function updateEvent(u: StaffRecord, id: string, b: { name?: string; startsAt?: string; endsAt?: string; settings?: Partial<HopSettings>; rowVer: number }): Result<HopEventDetail> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  const e = c.e;
  if (b.rowVer !== e.rowVer) return no(409, "CONFLICT", CHANGED);
  const s = { ...e.settings, ...b.settings };
  const visibility = (["showInApp", "hideAfterEnd"] as const).some((k) => b.settings?.[k] !== undefined && b.settings[k] !== (e.settings[k] ?? true));
  if (visibility && !permissionsFor(u.roles).has("hop.create")) return no(403, "FORBIDDEN", "Only the Super Admin or Church Admin can show or hide 168 in the app.");
  const bad = (xs: number[]) => !Array.isArray(xs) || xs.some((n) => !Number.isFinite(n) || n < 0 || n > 10_080);
  if (bad(s.memberReminders) || bad(s.callPrompts) || bad([s.clockInOpens]) || !(s.tempPasswordDays >= 1 && s.tempPasswordDays <= 30))
    return no(422, "VALIDATION_FAILED", "Check the settings: minutes from 0 to 10,080, and a password lifetime of 1 to 30 days.");
  if (b.startsAt && b.endsAt && Date.parse(b.endsAt) <= Date.parse(b.startsAt)) return no(422, "VALIDATION_FAILED", "The end must be after the start.");
  Object.assign(e, { name: b.name?.trim() || e.name, startsAt: b.startsAt ?? e.startsAt, endsAt: b.endsAt ?? e.endsAt, settings: s, rowVer: e.rowVer + 1 });
  audit(u.id, "hop.event.edit", e.id, { after: { name: e.name, settings: s } });
  return getEvent(u, id);
}

/** Positions are data (acceptance criterion 8). A new position joins every slot as "not used". */
export function savePositions(u: StaffRecord, id: string, list: (Omit<Position, "id" | "order"> & { id?: string })[]): Result<Position[]> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  const keys = list.map((p) => p.key);
  if (list.some((p) => !/^[a-z][a-z0-9_]*$/.test(p.key) || !p.label.trim()) || new Set(keys).size !== keys.length)
    return no(422, "VALIDATION_FAILED", "Each position needs a label and a unique column name in lower case (piano_1).");
  c.e.positions = list.map((p, i) => ({ id: p.id ?? `pos-${p.key}`, key: p.key, label: p.label.trim(), order: i + 1, active: p.active }));
  for (const s of c.e.slots) s.lineup = fullLineup(c.e, s.lineup);
  audit(u.id, "hop.positions.save", c.e.id, { after: { positions: c.e.positions.map((p) => p.label) } });
  return ok(c.e.positions);
}

export function saveBand(u: StaffRecord, id: string, b: Omit<Band, "id"> & { id?: string }): Result<Band> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  if (!b.code?.trim() || !b.name?.trim()) return no(422, "VALIDATION_FAILED", "Enter the band's code and name.");
  if (c.e.bands.some((x) => x.id !== b.id && x.code.toLowerCase() === b.code.trim().toLowerCase())) return no(409, "CONFLICT", "Another band already uses that code.");
  const band: Band = { id: b.id ?? `band-${b.code.trim().toLowerCase()}`, code: b.code.trim(), name: b.name.trim(), defaultLineup: b.defaultLineup ?? {} };
  c.e.bands = [...c.e.bands.filter((x) => x.id !== band.id), band];
  audit(u.id, "hop.band.save", band.id, { after: { code: band.code, name: band.name } });
  return ok(band);
}

export function deleteBand(u: StaffRecord, id: string, bandId: string): Result<{ removed: true }> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  if (c.e.slots.some((s) => s.bandId === bandId)) return no(409, "CONFLICT", "Slots still use this band. Change them first.");
  c.e.bands = c.e.bands.filter((b) => b.id !== bandId);
  audit(u.id, "hop.band.delete", bandId);
  return ok({ removed: true });
}

/* ================================================================== slots */

/** The director sees drafts; the roster sees the schedule once it's published. */
export function listSlots(u: StaffRecord, id: string, q: { day?: string } = {}): Result<{ items: SlotView[] }> {
  const c = load(u, id);
  if (isErr(c)) return c.error;
  if (!c.perms.has("hop.admin") && (!c.perms.has("hop.roster.all") || c.e.status === "draft")) return no(403, "FORBIDDEN", "The full schedule is for the Choir Director and the Duty Managers.");
  const items = sortedSlots(c.e)
    .filter((s) => !q.day || zoneDate(s.startsAt, c.e.timeZone) === q.day)
    .map((s) => slotView(c, s));
  return ok({ items });
}

/** Checks a slot's times and people; fills the band's default line-up where positions are empty. */
function shape(e: HopEventRecord, x: Partial<SlotInput>): { slot: SlotInput } | { fields: Record<string, string[]> } {
  const f: Record<string, string[]> = {};
  const add = (k: string, m: string) => (f[k] ??= []).push(m);
  if (!x.startsAt || !x.endsAt || Number.isNaN(Date.parse(x.startsAt)) || Number.isNaN(Date.parse(x.endsAt))) add("startsAt", "Enter the start and end.");
  else if (Date.parse(x.endsAt) <= Date.parse(x.startsAt)) add("endsAt", "The end must be after the start.");
  const band = x.bandId ? e.bands.find((b) => b.id === x.bandId) : null;
  if (x.bandId && !band) add("bandId", "Unknown band.");
  const lineup = fullLineup(e, x.lineup ?? []).map((l) => (l.state !== "na" && !l.memberId && band?.defaultLineup[l.positionId] ? { ...l, memberId: band.defaultLineup[l.positionId]!, state: "assigned" as const } : l));
  const slot: SlotInput = {
    startsAt: x.startsAt ?? "", endsAt: x.endsAt ?? "", ministerId: x.ministerId ?? null, bandId: x.bandId ?? null, lineup,
    backupIds: [...new Set(x.backupIds ?? [])], choirDirectorId: x.choirDirectorId ?? null, dutyManagerId: x.dutyManagerId ?? null, protocolId: x.protocolId ?? null, note: x.note ?? "",
  };
  const needs: [string | null, string, string][] = [
    [slot.ministerId, "minister", "ministerId"], [slot.choirDirectorId, "choir_director", "choirDirectorId"],
    [slot.dutyManagerId, "duty_manager", "dutyManagerId"], [slot.protocolId, "protocol", "protocolId"],
    ...slot.backupIds.map((b) => [b, "backup", "backupIds"] as [string, string, string]),
    ...slot.lineup.filter((l) => l.memberId).map((l) => [l.memberId, "band", "lineup"] as [string, string, string]),
  ];
  for (const [mid, role, key] of needs) {
    const m = mid ? e.members.find((y) => y.id === mid) : null;
    if (mid && (!m || !m.active)) add(key, "Someone chosen is no longer on the roster.");
    else if (m && !m.roles.includes(role as never)) add(key, `${m.shortName} doesn't have that role.`);
  }
  return Object.keys(f).length ? { fields: f } : { slot };
}

export function createSlot(u: StaffRecord, id: string, x: Partial<SlotInput>): Result<SlotView> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  const r = shape(c.e, x);
  if ("fields" in r) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", r.fields);
  const s: HopSlotRecord = { ...r.slot, id: `hs-${crypto.randomUUID().slice(0, 8)}`, rowVer: 1, ministerStatus: "none", statusVersion: 1, actualStart: null, actualEnd: null, liveNote: "" };
  c.e.slots.push(s);
  syncAssignments(c.e, s);
  audit(u.id, "hop.slot.create", s.id, { after: { startsAt: s.startsAt, endsAt: s.endsAt } });
  return ok(slotView(c, s), 201);
}

export function updateSlot(u: StaffRecord, id: string, sid: string, x: Partial<SlotInput> & { rowVer: number }): Result<SlotView> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  const s = c.e.slots.find((y) => y.id === sid);
  if (!s) return no(404, "NOT_FOUND", "That slot no longer exists.");
  if (x.rowVer !== s.rowVer) return no(409, "CONFLICT", CHANGED);
  const r = shape(c.e, { ...s, ...x });
  if ("fields" in r) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", r.fields);
  Object.assign(s, r.slot, { rowVer: s.rowVer + 1 });
  syncAssignments(c.e, s);
  audit(u.id, "hop.slot.edit", s.id, { after: { startsAt: s.startsAt, endsAt: s.endsAt } });
  return ok(slotView(c, s));
}

export function deleteSlot(u: StaffRecord, id: string, sid: string, rowVer: number): Result<{ removed: true }> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  const s = c.e.slots.find((y) => y.id === sid);
  if (!s) return no(404, "NOT_FOUND", "That slot no longer exists.");
  if (rowVer !== s.rowVer) return no(409, "CONFLICT", CHANGED);
  c.e.slots = c.e.slots.filter((y) => y.id !== sid);
  c.e.assignments = c.e.assignments.filter((a) => a.slotId !== sid);
  audit(u.id, "hop.slot.delete", sid, { before: { startsAt: s.startsAt, endsAt: s.endsAt } });
  return ok({ removed: true });
}

export function getChecks(u: StaffRecord, id: string): Result<{ items: Check[] }> {
  const c = load(u, id);
  if (isErr(c)) return c.error;
  if (!c.perms.has("hop.admin") && !c.perms.has("hop.roster.all")) return no(403, "FORBIDDEN", "You don't have access to this.");
  return ok({ items: checksOf(c.e) });
}

/**
 * Publish (brief: "Nothing is visible to members until the director taps
 * Publish. Later edits notify only the people affected").
 */
export function publish(u: StaffRecord, id: string, now = new Date().toISOString()): Result<{ event: HopEventSummary; notified: number; changedSlots: number }> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  const e = c.e;
  if (!e.slots.length) return no(422, "VALIDATION_FAILED", "Add the schedule before publishing.");
  const first = e.status === "draft";
  const changed = first ? e.slots.map((s) => s.id) : unpublishedOf(e);
  if (!first && !changed.length) return no(409, "CONFLICT", "Nothing has changed since the last publish.");
  const affected = new Set<string>();
  const dutyOn = new Set<string>();
  for (const sid of changed) {
    const now_ = e.slots.find((s) => s.id === sid);
    const before = e.published[sid] ? (JSON.parse(e.published[sid]) as HopSlotRecord) : null;
    for (const s of [now_, before]) if (s) for (const x of seatsOf({ ...s, lineup: s.lineup ?? [], backupIds: s.backupIds ?? [] } as HopSlotRecord)) affected.add(x.memberId);
    if (now_?.dutyManagerId) dutyOn.add(now_.dutyManagerId);
  }
  notify(e, first ? "published" : "changed", [...affected], now);
  if (!first) notify(e, "changed", [...dutyOn].filter((m) => !affected.has(m)), now);
  // Ministers without the app answer through a single-use link.
  for (const a of e.assignments.filter((x) => x.role === "minister" && x.answer === "pending" && !e.confirmTokens.some((t) => t.assignmentId === x.id)))
    e.confirmTokens.push({ token: crypto.randomUUID(), assignmentId: a.id, usedAt: null, expiresAt: e.endsAt });
  e.published = Object.fromEntries(e.slots.map((s) => [s.id, stripLiveJson(s)]));
  Object.assign(e, { status: "published", publishedAt: now, rowVer: e.rowVer + 1 });
  audit(u.id, first ? "hop.publish" : "hop.publish.changes", e.id, { after: { changedSlots: changed.length, notified: affected.size } });
  return ok({ event: summaryOf(e), notified: affected.size, changedSlots: changed.length });
}

/** A new year from this one: positions, bands, members and settings; no answers and no time logs. */
export function duplicateEvent(u: StaffRecord, id: string, b: { year: number; startsLocal: string; withSlots?: boolean }): Result<HopEventSummary> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  const r = makeEvent(u, { name: c.e.name.replace(/\d{4}/, String(b.year)), year: b.year, startsLocal: b.startsLocal, timeZone: c.e.timeZone });
  if (!r.ok) return r;
  const e = db.hopEvents.find((x) => x.id === r.body.id)!;
  const shift = Date.parse(e.startsAt) - Date.parse(c.e.startsAt);
  const move = (iso: string) => new Date(Date.parse(iso) + shift).toISOString();
  Object.assign(e, {
    settings: structuredClone(c.e.settings),
    positions: structuredClone(c.e.positions),
    bands: structuredClone(c.e.bands),
    members: c.e.members.map((m) => ({ ...structuredClone(m), invite: { status: "not_sent", sentAt: null, failReason: null }, rowVer: 1 })),
  });
  if (b.withSlots)
    for (const s of c.e.slots) {
      const copy: HopSlotRecord = { ...structuredClone(s), id: `${s.id}-${b.year}`, startsAt: move(s.startsAt), endsAt: move(s.endsAt), rowVer: 1, ministerStatus: "none", statusVersion: 1, actualStart: null, actualEnd: null, liveNote: "", note: "" };
      e.slots.push(copy);
      syncAssignments(e, copy);
    }
  audit(u.id, "hop.event.duplicate", e.id, { after: { from: c.e.id, withSlots: !!b.withSlots } });
  return ok(summaryOf(e), 201);
}

/** After a decline: the director or the Duty Manager on shift names someone else for that place. */
export function replaceAssignment(u: StaffRecord, id: string, sid: string, b: { assignmentId: string; memberId: string }, now = new Date().toISOString()): Result<SlotView> {
  const c = load(u, id);
  if (isErr(c)) return c.error;
  if (!c.perms.has("hop.admin") && !c.perms.has("hop.approve")) return no(403, "FORBIDDEN", "Only the Choir Director or a Duty Manager can name a replacement.");
  const s = c.e.slots.find((y) => y.id === sid);
  const a = c.e.assignments.find((y) => y.id === b.assignmentId && y.slotId === sid);
  const m = c.e.members.find((y) => y.id === b.memberId && y.active);
  if (!s || !a) return no(404, "NOT_FOUND", "That place no longer exists.");
  if (!m || !m.roles.includes(a.role)) return no(422, "VALIDATION_FAILED", "Choose someone on the roster with that role.");
  const put = (old: string) => (old === a.memberId ? m.id : old);
  if (a.role === "minister") s.ministerId = m.id;
  else if (a.role === "band") s.lineup = s.lineup.map((l) => (l.positionId === a.positionId && l.memberId === a.memberId ? { ...l, memberId: m.id } : l));
  else if (a.role === "backup") s.backupIds = s.backupIds.map(put);
  else if (a.role === "choir_director") s.choirDirectorId = m.id;
  else if (a.role === "duty_manager") s.dutyManagerId = m.id;
  else s.protocolId = m.id;
  s.rowVer++;
  syncAssignments(c.e, s);
  const fresh = c.e.assignments.find((y) => y.slotId === sid && y.memberId === m.id && y.role === a.role);
  if (fresh) a.replacedById = fresh.id;
  notify(c.e, "changed", [m.id], now);
  audit(u.id, "hop.slot.replace", sid, { before: { memberId: a.memberId }, after: { memberId: m.id, role: a.role } });
  return ok(slotView(c, s));
}
