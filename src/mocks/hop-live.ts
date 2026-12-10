import { zoneDate } from "@/features/events/event-time";
import type { HopMemberRow, HopRole, LiveResponse, MinisterStatus, SlotView, TimeLogRow } from "@/features/hop/hop-types";
import type { Result } from "./connect-api";
import { audit, clock, isErr, load, nameOf, no, notify, ok, slotOf, slotView, summaryOf, memberRow, type Caller } from "./hop-core";
import { logRow, sweep } from "./hop-hours";
import { dutyBlocks, MIN, seatsOf, sortedSlots } from "./hop-model";
import type { HopEventRecord, HopSlotRecord, TimeLogRecord } from "./seed/hop";
import type { StaffRecord } from "./seed/staff";

/** The full roster, the Now and next board and event-day actions (docs/API.md §26 "The full roster and the Now and next board"). */

const ministersOnly = (role: HopRole) => role === "minister";
/** Protocol sees the ministers only; the Duty Managers and the director see everyone. */
const filterFor = (c: Caller) => (c.perms.has("hop.roster.all") ? undefined : ministersOnly);
const isDuty = (c: Caller) => !!c.me?.roles.includes("duty_manager");

export function getRoster(u: StaffRecord, id: string, q: { day?: string; memberId?: string; role?: HopRole | ""; bandId?: string; at?: string } = {}, now = Date.now()): Result<{ items: SlotView[] }> {
  const c = load(u, id);
  if (isErr(c)) return c.error;
  const all = c.perms.has("hop.roster.all");
  if (!all && !c.perms.has("hop.contacts.ministers")) return no(403, "FORBIDDEN", "The full roster is for the Choir Director, the Duty Managers and Protocol.");
  if (c.e.status === "draft" && !c.perms.has("hop.admin")) return no(403, "FORBIDDEN", "The schedule isn't published yet.");
  const t = clock(q.at, now);
  const items = sortedSlots(c.e)
    .filter((s) => all || Date.parse(s.endsAt) > t) // Protocol: upcoming only
    .filter((s) => !q.day || zoneDate(s.startsAt, c.e.timeZone) === q.day)
    .filter((s) => !q.bandId || s.bandId === q.bandId)
    .filter((s) => !q.memberId || seatsOf(s).some((x) => x.memberId === q.memberId))
    .filter((s) => !q.role || seatsOf(s).some((x) => x.role === q.role))
    .map((s) => slotView(c, s, filterFor(c)));
  return ok({ items });
}

/**
 * Everything a Duty Manager needs offline (brief: "Cache the roster and contacts
 * on the device"). The app keeps it encrypted and deletes it at sign-out or at `cacheUntil`.
 */
export function rosterOffline(u: StaffRecord, id: string): Result<{ event: ReturnType<typeof summaryOf>; members: HopMemberRow[]; slots: SlotView[]; cacheUntil: string }> {
  const c = load(u, id, "hop.roster.all");
  if (isErr(c)) return c.error;
  audit(u.id, "hop.roster.offline", c.e.id);
  return ok({
    event: summaryOf(c.e),
    members: c.e.members.filter((m) => m.active).map((m) => memberRow(c, m)),
    slots: sortedSlots(c.e).map((s) => slotView(c, s)),
    cacheUntil: new Date(Date.parse(c.e.endsAt) + 24 * 60 * MIN).toISOString(),
  });
}

const promptsSent = new Set<string>();
/** The next-minister call prompts (brief: 30 to 60 minutes ahead), sent once each to the Duty Manager and Protocol. */
function prompts(e: HopEventRecord, t: number) {
  const lead = Math.max(...e.settings.callPrompts, 0) * MIN;
  const out: LiveResponse["prompts"] = [];
  for (const s of sortedSlots(e).filter((x) => Date.parse(x.startsAt) > t && Date.parse(x.startsAt) - lead <= t)) {
    const id = `${s.id}:next_minister`;
    const ack = e.promptAcks[id];
    out.push({ id, slotId: s.id, kind: "next_minister", dueAt: new Date(Date.parse(s.startsAt) - lead).toISOString(), ackBy: ack ? nameOf(e, ack.by) : null, ackAt: ack?.at ?? null });
    if (!promptsSent.has(id)) {
      promptsSent.add(id);
      notify(e, "call_prompt", [s.dutyManagerId, s.protocolId].filter((x): x is string => !!x), new Date(t).toISOString());
    }
  }
  return out;
}

function openItems(e: HopEventRecord, slots: HopSlotRecord[]) {
  const out: LiveResponse["openItems"] = [];
  for (const s of slots) {
    const waiting = e.assignments.filter((a) => a.slotId === s.id && a.answer !== "confirmed");
    for (const a of waiting) out.push({ slotId: s.id, text: `${nameOf(e, a.memberId)} ${a.answer === "declined" ? "declined" : "hasn't confirmed"}.` });
    for (const l of s.lineup.filter((x) => x.state === "open" || (x.state === "assigned" && !x.memberId))) out.push({ slotId: s.id, text: `${e.positions.find((p) => p.id === l.positionId)?.label ?? "A position"} is open.` });
    if (!s.ministerId) out.push({ slotId: s.id, text: "No minister." });
  }
  return out;
}

/** The live Now and next board. `at` is for practice in demo builds only. */
export function getLive(u: StaffRecord, id: string, q: { at?: string } = {}, now = Date.now()): Result<LiveResponse> {
  const c = load(u, id);
  if (isErr(c)) return c.error;
  // The Choir Director watches the board too; only hop.live may act on it.
  if (!c.perms.has("hop.live") && !c.perms.has("hop.roster.all")) return no(403, "FORBIDDEN", "The live view is for the Duty Managers, Protocol and the Choir Director.");
  if (c.e.status === "draft") return no(409, "CONFLICT", "The schedule isn't published yet.");
  const t = clock(q.at, now);
  sweep(c.e, t);
  const slots = sortedSlots(c.e);
  const cur = slots.find((s) => Date.parse(s.startsAt) <= t && t < Date.parse(s.endsAt)) ?? null;
  const next = slots.filter((s) => Date.parse(s.startsAt) > t).slice(0, 3);
  const phase: LiveResponse["phase"] = t < Date.parse(c.e.startsAt) ? "before" : t >= Date.parse(c.e.endsAt) ? "after" : "live";
  const shiftRole = c.me?.roles.includes("duty_manager") ? "duty_manager" : "protocol";
  const myShift = c.me ? (dutyBlocks(c.e, c.me.id).find((b) => b.role === shiftRole && Date.parse(b.startsAt) - 60 * MIN <= t && t < Date.parse(b.endsAt)) ?? null) : null;
  const only = filterFor(c);
  return ok({
    event: summaryOf(c.e),
    phase,
    now: cur ? slotView(c, cur, only) : null,
    next: next.map((s) => slotView(c, s, only)),
    myShift,
    handovers: c.e.handovers.slice(0, 5).map((h) => ({ ...h, by: nameOf(c.e, h.by) })),
    openItems: c.perms.has("hop.roster.all") ? openItems(c.e, [cur, ...next].filter((s): s is HopSlotRecord => !!s)) : [],
    pendingApprovals: c.perms.has("hop.approve") ? c.e.timeLogs.filter((l) => l.status === "pending" && l.memberId !== c.me?.id).length : 0,
    prompts: prompts(c.e, t),
  });
}

/** Contacted, En route, Arrived (Duty Manager or Protocol) and Ministering (Duty Manager). */
export function setMinisterStatus(u: StaffRecord, id: string, sid: string, b: { status: MinisterStatus; version: number; at?: string }, now = Date.now()): Result<SlotView> {
  const c = load(u, id, "hop.live");
  if (isErr(c)) return c.error;
  const s = slotOf(c.e, sid);
  if (!s) return no(404, "NOT_FOUND", "That slot no longer exists.");
  if ((b.status === "ministering" || b.status === "none") && !isDuty(c)) return no(403, "FORBIDDEN", "Only the Duty Manager marks a minister as ministering.");
  if (b.version !== s.statusVersion) return no(409, "CONFLICT", "Someone else just updated this minister. Here's the latest.");
  Object.assign(s, { ministerStatus: b.status, statusVersion: s.statusVersion + 1 });
  audit(u.id, "hop.minister.status", sid, { after: { status: b.status, at: new Date(clock(b.at, now)).toISOString() } });
  return ok(slotView(c, s, filterFor(c)));
}

/** The Duty Manager records the actual times; they become the minister's hours (TKP, 2026-12-08). */
export function setActual(u: StaffRecord, id: string, sid: string, b: { actualStart: string | null; actualEnd: string | null; note?: string }): Result<{ slot: SlotView; ministerLog: TimeLogRow | null }> {
  const c = load(u, id, "hop.live");
  if (isErr(c)) return c.error;
  if (!isDuty(c)) return no(403, "FORBIDDEN", "Only the Duty Manager records actual times.");
  const s = slotOf(c.e, sid);
  if (!s) return no(404, "NOT_FOUND", "That slot no longer exists.");
  const bad = (x: string | null) => x !== null && Number.isNaN(Date.parse(x));
  if (bad(b.actualStart) || bad(b.actualEnd) || (b.actualStart && b.actualEnd && Date.parse(b.actualEnd) <= Date.parse(b.actualStart))) return no(422, "VALIDATION_FAILED", "The end must be after the start.");
  Object.assign(s, { actualStart: b.actualStart, actualEnd: b.actualEnd, liveNote: b.note?.trim() ?? s.liveNote });
  let log: TimeLogRecord | undefined;
  if (s.ministerId && b.actualStart && b.actualEnd) {
    const blockId = `${s.ministerId}:minister:${s.id}`;
    log = c.e.timeLogs.find((l) => l.blockId === blockId && l.source === "minister_actual");
    if (log?.status === "approved") return no(409, "LOCKED", "The minister's hours for this slot are already approved.");
    if (!log) {
      log = { id: crypto.randomUUID(), memberId: s.ministerId, role: "minister", blockId, scheduledStart: s.startsAt, scheduledEnd: s.endsAt, clockIn: null, clockOut: null, source: "minister_actual", status: "pending", original: null, adjustment: null, approvedBy: null, approvedAt: null, backupApproval: false, rejectReason: null, flags: [], rowVer: 0 };
      c.e.timeLogs.push(log);
    }
    Object.assign(log, { clockIn: b.actualStart, clockOut: b.actualEnd, status: "pending", rowVer: log.rowVer + 1 });
  }
  audit(u.id, "hop.slot.actual", sid, { after: { actualStart: b.actualStart, actualEnd: b.actualEnd } });
  return ok({ slot: slotView(c, s), ministerLog: log ? logRow(c.e, log) : null });
}

export function ackPrompt(u: StaffRecord, id: string, pid: string, b: { at?: string } = {}, now = Date.now()): Result<{ ackAt: string }> {
  const c = load(u, id, "hop.live");
  if (isErr(c)) return c.error;
  if (!slotOf(c.e, pid.split(":")[0] ?? "")) return no(404, "NOT_FOUND", "That call prompt no longer exists.");
  const at = new Date(clock(b.at, now)).toISOString();
  c.e.promptAcks[pid] ??= { by: c.me?.id ?? u.id, at };
  audit(u.id, "hop.prompt.ack", pid);
  return ok({ ackAt: c.e.promptAcks[pid]!.at });
}

/** The Duty Manager clocks someone in (and out) for them. Not for their own hours. */
/** Give `blockId`, or `slotId` for the duty that includes that slot (the live board knows the slot, not the block). */
export function clockOnBehalf(u: StaffRecord, id: string, b: { memberId: string; blockId?: string; slotId?: string; clockIn: string; clockOut?: string | null }): Result<TimeLogRow> {
  const c = load(u, id, "hop.live");
  if (isErr(c)) return c.error;
  if (!isDuty(c)) return no(403, "FORBIDDEN", "Only a Duty Manager clocks people in for them.");
  if (b.memberId === c.me!.id) return no(403, "SELF_APPROVAL", "Clock yourself in from My schedule.");
  const block = dutyBlocks(c.e, b.memberId).find((x) => (b.blockId ? x.id === b.blockId : !!b.slotId && x.slotIds.includes(b.slotId) && x.role !== "minister" && x.role !== "choir_director"));
  if (!block || block.role === "minister" || block.role === "choir_director") return no(404, "NOT_FOUND", "That duty isn't theirs.");
  if (c.e.timeLogs.some((l) => l.blockId === block.id && l.memberId === b.memberId)) return no(409, "ALREADY_CLOCKED_IN", "They're already clocked in for this duty.");
  if (Number.isNaN(Date.parse(b.clockIn)) || (b.clockOut && Date.parse(b.clockOut) <= Date.parse(b.clockIn))) return no(422, "VALIDATION_FAILED", "Clock-out must be after clock-in.");
  const log: TimeLogRecord = {
    id: crypto.randomUUID(), memberId: b.memberId, role: block.role, blockId: block.id, scheduledStart: block.startsAt, scheduledEnd: block.endsAt,
    clockIn: b.clockIn, clockOut: b.clockOut ?? null, source: "on_behalf", status: b.clockOut ? "pending" : "clocked_in",
    original: null, adjustment: { by: c.me!.id, at: new Date().toISOString(), reason: "Clocked in by the Duty Manager." },
    approvedBy: null, approvedAt: null, backupApproval: false, rejectReason: null, flags: [], rowVer: 1,
  };
  c.e.timeLogs.push(log);
  audit(u.id, "hop.clock.on_behalf", log.id, { after: { memberId: b.memberId, blockId: block.id } });
  return ok(logRow(c.e, log), 201);
}

export function addHandover(u: StaffRecord, id: string, b: { text: string; at?: string }, now = Date.now()): Result<LiveResponse["handovers"]> {
  const c = load(u, id, "hop.live");
  if (isErr(c)) return c.error;
  if (!isDuty(c)) return no(403, "FORBIDDEN", "Handover notes are for the Duty Managers.");
  if (!b.text?.trim()) return no(422, "VALIDATION_FAILED", "Write the handover note.", { text: ["Enter a note."] });
  c.e.handovers.unshift({ id: crypto.randomUUID(), by: c.me!.id, at: new Date(clock(b.at, now)).toISOString(), text: b.text.trim() });
  audit(u.id, "hop.handover", c.e.id);
  return ok(c.e.handovers.slice(0, 5).map((h) => ({ ...h, by: nameOf(c.e, h.by) })));
}
