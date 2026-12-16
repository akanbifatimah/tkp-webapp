import { hopPermissionsFor, shownInApp, type Answer, type MeResponse, type MyBlock, type TimeLogRow } from "@/features/hop/hop-types";
import type { Result } from "./connect-api";
import { db } from "./db";
import { audit, clock, isErr, load, nameOf, no, notify, ok, positionLabel, slotOf, summaryOf } from "./hop-core";
import { approversFor, logRow, sweep } from "./hop-hours";
import { dutyBlocks, MIN } from "./hop-model";
import type { HopEventRecord, TimeLogRecord } from "./seed/hop";
import type { StaffRecord } from "./seed/staff";

/** My schedule, answers, clock in and out, and the ministers' link (docs/API.md §26 "My schedule"). */

const CLOCK_ROLES = ["band", "backup", "duty_manager", "protocol"] as const;
const seen = new Map<string, Result<TimeLogRow>>(); // Idempotency-Key → first result

/** The event a person is on: the newest published one, or a draft they direct. */
function eventFor(u: StaffRecord) {
  const mine = db.hopEvents.filter((e) => e.members.some((m) => m.userId === u.id && m.active)).sort((a, b) => b.year - a.year);
  return mine.find((e) => e.status !== "draft" || e.members.some((m) => m.userId === u.id && m.roles.includes("choir_director"))) ?? null;
}

export function getMe(u: StaffRecord, q: { at?: string } = {}, now = Date.now()): Result<MeResponse> {
  const e = eventFor(u);
  const me = e?.members.find((m) => m.userId === u.id && m.active) ?? null;
  if (!e || !me) return ok({ event: null, member: null, roles: [], permissions: [], nextDuty: null, blocks: [], shownInApp: false });
  const t = clock(q.at, now);
  sweep(e, t);
  const visible = e.status !== "draft";
  const blocks: MyBlock[] = (visible ? dutyBlocks(e, me.id) : []).map((b) => ({
    ...b,
    clockInFrom: new Date(Date.parse(b.startsAt) - e.settings.clockInOpens * MIN).toISOString(),
    log: (() => {
      const l = e.timeLogs.find((x) => x.blockId === b.id && x.memberId === me.id);
      return l ? logRow(e, l) : null;
    })(),
    slots: b.slotIds.map((sid) => {
      const s = slotOf(e, sid)!;
      const a = e.assignments.find((x) => x.slotId === sid && x.memberId === me.id && x.role === b.role)!;
      return { slotId: sid, startsAt: s.startsAt, endsAt: s.endsAt, assignmentId: a.id, answer: a.answer, positionLabel: positionLabel(e, a.positionId), minister: s.ministerId ? nameOf(e, s.ministerId) : null };
    }),
  }));
  const next = blocks.find((b) => Date.parse(b.endsAt) > t) ?? null;
  return ok({
    event: summaryOf(e),
    member: { id: me.id, shortName: me.shortName, fullName: me.fullName },
    roles: me.roles,
    permissions: hopPermissionsFor(me.roles),
    nextDuty: next ? { blockId: next.id, startsAt: next.startsAt } : null,
    blocks,
    shownInApp: shownInApp(e, t),
  });
}

/** Who hears about a decline: the directors, and the Duty Manager on shift now (or on that slot). */
function declineAlert(e: HopEventRecord, slotId: string, t: number) {
  const onNow = e.slots.find((s) => Date.parse(s.startsAt) <= t && t < Date.parse(s.endsAt))?.dutyManagerId;
  const directors = e.members.filter((m) => m.active && m.roles.includes("choir_director")).map((m) => m.id);
  notify(e, "declined", [...directors, onNow ?? slotOf(e, slotId)?.dutyManagerId ?? ""].filter(Boolean), new Date(t).toISOString());
}

function answerOn(e: HopEventRecord, assignmentId: string, memberId: string | null, b: { answer: "confirm" | "decline"; reason?: string }, t: number): Result<{ answer: Answer }> {
  const a = e.assignments.find((x) => x.id === assignmentId && (!memberId || x.memberId === memberId));
  if (!a) return no(404, "NOT_FOUND", "That place is no longer yours. Ask the Choir Director.");
  const s = slotOf(e, a.slotId)!;
  if (a.answer !== "pending") return no(409, "ALREADY_ANSWERED", "You've already answered for this slot. Ask the Choir Director to change it.");
  if (t >= Date.parse(s.startsAt)) return no(409, "STARTED", "This slot has already started.");
  if (b.answer === "decline" && !b.reason?.trim()) return no(422, "VALIDATION_FAILED", "Tell the Choir Director why you can't make it.", { reason: ["Enter a reason."] });
  Object.assign(a, { answer: b.answer === "confirm" ? "confirmed" : "declined", reason: b.reason?.trim() || null, answeredAt: new Date(t).toISOString() });
  if (b.answer === "decline") declineAlert(e, s.id, t);
  return ok({ answer: a.answer });
}

export function answerAssignment(u: StaffRecord, aid: string, b: { answer: "confirm" | "decline"; reason?: string; at?: string }, now = Date.now()): Result<{ answer: Answer }> {
  const e = db.hopEvents.find((x) => x.assignments.some((a) => a.id === aid));
  if (!e) return no(404, "NOT_FOUND", "That place is no longer yours. Ask the Choir Director.");
  const c = load(u, e.id);
  if (isErr(c)) return c.error;
  const r = answerOn(e, aid, c.me?.id ?? "-", b, clock(b.at, now));
  if (r.ok) audit(u.id, "hop.answer", aid, { after: { answer: r.body.answer } });
  return r;
}

/* ============================================================ clock in and out */

type ClockIn = { blockId: string; clientTime?: string; offline?: boolean; at?: string; idempotencyKey?: string };

export function clockIn(u: StaffRecord, eventId: string, b: ClockIn, now = Date.now()): Result<TimeLogRow> {
  if (b.idempotencyKey && seen.has(b.idempotencyKey)) return seen.get(b.idempotencyKey)!;
  const c = load(u, eventId, "hop.clock");
  if (isErr(c)) return c.error;
  const t = clock(b.at, now);
  const block = c.me ? dutyBlocks(c.e, c.me.id).find((x) => x.id === b.blockId && (CLOCK_ROLES as readonly string[]).includes(x.role)) : undefined;
  if (!block) return no(404, "NOT_FOUND", "That duty isn't yours.");
  const claimed = b.offline && b.clientTime ? Date.parse(b.clientTime) : t;
  if (claimed < Date.parse(block.startsAt) - c.e.settings.clockInOpens * MIN) return no(422, "CLOCK_IN_NOT_OPEN", `Clock-in opens ${c.e.settings.clockInOpens} minutes before your duty.`);
  if (c.e.timeLogs.some((l) => l.blockId === block.id && l.memberId === c.me!.id)) return no(409, "ALREADY_CLOCKED_IN", "You've already clocked in for this duty.");
  const log: TimeLogRecord = {
    id: crypto.randomUUID(), memberId: c.me!.id, role: block.role, blockId: block.id, scheduledStart: block.startsAt, scheduledEnd: block.endsAt,
    clockIn: new Date(claimed).toISOString(), clockOut: null, source: "self", status: "clocked_in", original: null, adjustment: null,
    approvedBy: null, approvedAt: null, backupApproval: false, rejectReason: null, flags: b.offline ? ["offline_review"] : [], rowVer: 1,
  };
  c.e.timeLogs.push(log);
  audit(u.id, "hop.clock.in", log.id, { after: { blockId: block.id, offline: !!b.offline } });
  const r = ok(logRow(c.e, log), 201);
  if (b.idempotencyKey) seen.set(b.idempotencyKey, r);
  return r;
}

export function clockOut(u: StaffRecord, eventId: string, b: { timeLogId: string; clientTime?: string; offline?: boolean; at?: string }, now = Date.now()): Result<TimeLogRow> {
  const c = load(u, eventId, "hop.clock");
  if (isErr(c)) return c.error;
  const log = c.e.timeLogs.find((l) => l.id === b.timeLogId && l.memberId === c.me?.id);
  if (!log) return no(404, "NOT_FOUND", "That time log isn't yours.");
  if (log.status !== "clocked_in") return no(409, "CONFLICT", "You've already clocked out.");
  const t = b.offline && b.clientTime ? Date.parse(b.clientTime) : clock(b.at, now);
  if (t <= Date.parse(log.clockIn!)) return no(422, "VALIDATION_FAILED", "Clock-out must be after clock-in.");
  Object.assign(log, { clockOut: new Date(t).toISOString(), status: "pending", flags: [...log.flags.filter((f) => f !== "missing_clock_out"), ...(b.offline && !log.flags.includes("offline_review") ? (["offline_review"] as const) : [])], rowVer: log.rowVer + 1 });
  notify(c.e, "approval_waiting", approversFor(c.e, log.memberId, t), new Date(t).toISOString());
  audit(u.id, "hop.clock.out", log.id, { after: { offline: !!b.offline } });
  return ok(logRow(c.e, log));
}

/** After a rejection: the member corrects their times. The first times are kept. */
export function resubmit(u: StaffRecord, eventId: string, lid: string, b: { clockIn: string; clockOut: string; note?: string; at?: string }, now = Date.now()): Result<TimeLogRow> {
  const c = load(u, eventId, "hop.clock");
  if (isErr(c)) return c.error;
  const log = c.e.timeLogs.find((l) => l.id === lid && l.memberId === c.me?.id);
  if (!log) return no(404, "NOT_FOUND", "That time log isn't yours.");
  if (log.status !== "rejected") return no(409, "CONFLICT", "Only rejected hours can be corrected.");
  if (Number.isNaN(Date.parse(b.clockIn)) || Number.isNaN(Date.parse(b.clockOut)) || Date.parse(b.clockOut) <= Date.parse(b.clockIn)) return no(422, "VALIDATION_FAILED", "Clock-out must be after clock-in.");
  Object.assign(log, {
    original: log.original ?? { clockIn: log.clockIn, clockOut: log.clockOut },
    clockIn: b.clockIn, clockOut: b.clockOut, status: "pending", rejectReason: null,
    adjustment: { by: log.memberId, at: new Date(clock(b.at, now)).toISOString(), reason: b.note?.trim() || "Corrected after rejection." },
    rowVer: log.rowVer + 1,
  });
  notify(c.e, "approval_waiting", approversFor(c.e, log.memberId, clock(b.at, now)));
  audit(u.id, "hop.hours.resubmit", log.id);
  return ok(logRow(c.e, log));
}

/* ======================================================= the ministers' link */

export type ConfirmView = { eventName: string; minister: string; startsAt: string; endsAt: string; timeZone: string; answer: Answer; reason: string | null };

function byToken(token: string, now: number): { e: HopEventRecord; t: HopEventRecord["confirmTokens"][number] } | Result<never> {
  for (const e of db.hopEvents) {
    const t = e.confirmTokens.find((x) => x.token === token);
    if (!t) continue;
    if (Date.parse(t.expiresAt) < now) return no(410, "EXPIRED", "This link has expired. Ask the Choir Director for a new one.");
    if (!e.assignments.some((a) => a.id === t.assignmentId)) return no(410, "WITHDRAWN", "This slot has changed. The Choir Director will send you the new details.");
    return { e, t };
  }
  return no(404, "NOT_FOUND", "This link isn't valid.");
}

const confirmView = (e: HopEventRecord, assignmentId: string): ConfirmView => {
  const a = e.assignments.find((x) => x.id === assignmentId)!;
  const s = slotOf(e, a.slotId)!;
  return { eventName: e.name, minister: e.members.find((m) => m.id === a.memberId)?.fullName ?? "", startsAt: s.startsAt, endsAt: s.endsAt, timeZone: e.timeZone, answer: a.answer, reason: a.reason };
};

export function readConfirm(token: string, now = Date.now()): Result<ConfirmView & { used: boolean }> {
  const r = byToken(token, now);
  if ("ok" in r) return r;
  return ok({ ...confirmView(r.e, r.t.assignmentId), used: !!r.t.usedAt });
}

export function answerConfirm(token: string, b: { answer: "confirm" | "decline"; reason?: string }, now = Date.now()): Result<ConfirmView> {
  const r = byToken(token, now);
  if ("ok" in r) return r;
  if (r.t.usedAt) return no(409, "USED", "You've already answered. Contact the Choir Director to change it.");
  const a = answerOn(r.e, r.t.assignmentId, null, b, now);
  if (!a.ok) return a;
  r.t.usedAt = new Date(now).toISOString();
  audit(null, "hop.confirm.link", r.t.assignmentId, { after: { answer: a.body.answer } });
  return ok(confirmView(r.e, r.t.assignmentId));
}
