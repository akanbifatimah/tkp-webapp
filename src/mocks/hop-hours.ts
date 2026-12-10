import { toZoneLocal } from "@/features/events/event-time";
import { HOP_ROLE_LABEL, type DeliveryRow, type DeliveryStatus, type TimeLogFlag, type TimeLogRow, type TimeLogStatus, type TimeReport } from "@/features/hop/hop-types";
import type { Result } from "./connect-api";
import { audit, clock, isErr, load, nameOf, no, notify, ok, positionLabel, type Caller } from "./hop-core";
import { dutyBlocks, MIN } from "./hop-model";
import type { HopEventRecord, TimeLogRecord } from "./seed/hop";
import type { StaffRecord } from "./seed/staff";

/** Time logs, approvals, the time report and the delivery log (docs/API.md §26 "Approvals and the time report"). */

const CLOCK_ROLES = ["band", "backup", "duty_manager", "protocol"];

export function logRow(e: HopEventRecord, l: TimeLogRecord): TimeLogRow {
  const first = l.blockId.split(":")[2] ?? "";
  const a = e.assignments.find((x) => x.slotId === first && x.memberId === l.memberId && x.role === l.role);
  const minutes = l.clockIn && l.clockOut ? Math.round((Date.parse(l.clockOut) - Date.parse(l.clockIn)) / MIN) : null;
  const names = { approvedBy: l.approvedBy ? nameOf(e, l.approvedBy) : null, adjustedBy: l.adjustment ? nameOf(e, l.adjustment.by) : null };
  return { ...l, name: nameOf(e, l.memberId), positionLabel: positionLabel(e, a?.positionId ?? null), minutes, names };
}

/** Another Duty Manager on shift around this time; the directors when there's none (they approve as backup). */
export function approversFor(e: HopEventRecord, memberId: string, t: number): string[] {
  const near = e.slots.filter((s) => Math.abs(Date.parse(s.startsAt) - t) < 6 * 60 * MIN && s.dutyManagerId && s.dutyManagerId !== memberId).map((s) => s.dutyManagerId!);
  return near.length ? [...new Set(near)] : e.members.filter((m) => m.active && m.roles.includes("choir_director") && m.id !== memberId).map((m) => m.id);
}

const missedSent = new Set<string>();
/**
 * What the server's scheduler would do: flag a missing clock-out half an hour
 * after a duty ends, and tell the member and the Duty Manager about a missed
 * clock-in fifteen minutes after a duty starts. Runs when the mock is asked.
 */
export function sweep(e: HopEventRecord, t: number) {
  for (const l of e.timeLogs)
    if (l.status === "clocked_in" && t > Date.parse(l.scheduledEnd) + 30 * MIN && !l.flags.includes("missing_clock_out")) l.flags.push("missing_clock_out");
  if (e.status === "draft") return;
  for (const b of dutyBlocks(e)) {
    if (!CLOCK_ROLES.includes(b.role) || t < Date.parse(b.startsAt) + 15 * MIN || t > Date.parse(b.endsAt)) continue;
    const key = `${e.id}:${b.id}`;
    if (missedSent.has(key) || e.timeLogs.some((l) => l.blockId === b.id)) continue;
    missedSent.add(key);
    const dm = e.slots.find((s) => s.id === b.slotIds[0])?.dutyManagerId;
    notify(e, "missed_clock_in", [b.memberId, ...(dm && dm !== b.memberId ? [dm] : [])], new Date(t).toISOString());
  }
}

export function listLogs(u: StaffRecord, id: string, q: { status?: TimeLogStatus | ""; memberId?: string; day?: string; flag?: TimeLogFlag | ""; at?: string } = {}, now = Date.now()): Result<{ items: TimeLogRow[] }> {
  const c = load(u, id, "hop.roster.all");
  if (isErr(c)) return c.error;
  sweep(c.e, clock(q.at, now));
  const items = c.e.timeLogs
    .filter((l) => !q.status || l.status === q.status)
    .filter((l) => !q.memberId || l.memberId === q.memberId)
    .filter((l) => !q.flag || l.flags.includes(q.flag))
    .filter((l) => !q.day || toZoneLocal(l.scheduledStart, c.e.timeZone).startsWith(q.day))
    .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart) || a.memberId.localeCompare(b.memberId))
    .map((l) => logRow(c.e, l));
  return ok({ items });
}

/**
 * Who approves (brief): Duty Managers; the Choir Director as backup, recorded on
 * each approval. Nobody approves their own hours.
 */
function approver(c: Caller, l: TimeLogRecord): { backup: boolean } | Result<never> {
  if (!c.perms.has("hop.approve") || !c.me) return no(403, "FORBIDDEN", "Only Duty Managers and the Choir Director approve hours.");
  if (c.me.id === l.memberId) return no(403, "SELF_APPROVAL", "You can't approve your own hours. Another Duty Manager or the Choir Director will.");
  return { backup: !c.me.roles.includes("duty_manager") };
}
const isResult = (x: unknown): x is Result<never> => typeof x === "object" && x !== null && "ok" in x;

export function approveLogs(u: StaffRecord, id: string, b: { ids: string[]; at?: string }, now = Date.now()): Result<{ approved: string[]; skipped: { id: string; reason: string }[] }> {
  const c = load(u, id, "hop.approve");
  if (isErr(c)) return c.error;
  const at = new Date(clock(b.at, now)).toISOString();
  const approved: string[] = [];
  const skipped: { id: string; reason: string }[] = [];
  for (const lid of b.ids ?? []) {
    const l = c.e.timeLogs.find((x) => x.id === lid);
    if (!l) skipped.push({ id: lid, reason: "Not found." });
    else if (l.status !== "pending") skipped.push({ id: lid, reason: `It's ${l.status.replace("_", " ")}, not pending.` });
    else {
      const who = approver(c, l);
      if (isResult(who)) skipped.push({ id: lid, reason: who.ok ? "" : who.message });
      else {
        Object.assign(l, { status: "approved", approvedBy: c.me!.id, approvedAt: at, backupApproval: who.backup, rowVer: l.rowVer + 1 });
        notify(c.e, "approval_result", [l.memberId], at);
        approved.push(lid);
      }
    }
  }
  if (!approved.length && skipped.length && skipped.every((s) => s.reason.startsWith("You can't approve your own"))) return no(403, "SELF_APPROVAL", skipped[0]!.reason);
  audit(u.id, "hop.hours.approve", c.e.id, { after: { approved: approved.length, skipped: skipped.length } });
  return ok({ approved, skipped });
}

function oneLog(u: StaffRecord, id: string, lid: string): { c: Caller; l: TimeLogRecord; backup: boolean } | Result<never> {
  const c = load(u, id, "hop.approve");
  if (isErr(c)) return c.error;
  const l = c.e.timeLogs.find((x) => x.id === lid);
  if (!l) return no(404, "NOT_FOUND", "That time log no longer exists.");
  if (l.status === "approved") return no(409, "LOCKED", "These hours are approved and locked.");
  const who = approver(c, l);
  if (isResult(who)) return who;
  return { c, l, backup: who.backup };
}

/** Adjust and approve. The first times stay in `original`, with who changed them and why. */
export function adjustLog(u: StaffRecord, id: string, lid: string, b: { clockIn: string; clockOut: string; reason: string; rowVer: number; at?: string }, now = Date.now()): Result<TimeLogRow> {
  const r = oneLog(u, id, lid);
  if (isResult(r)) return r;
  const { c, l, backup } = r;
  if (b.rowVer !== l.rowVer) return no(409, "CONFLICT", "Someone else changed these hours. Reload to see them.");
  if (!b.reason?.trim()) return no(422, "VALIDATION_FAILED", "Say why you're changing the times.", { reason: ["Enter a reason."] });
  if (Number.isNaN(Date.parse(b.clockIn)) || Number.isNaN(Date.parse(b.clockOut)) || Date.parse(b.clockOut) <= Date.parse(b.clockIn)) return no(422, "VALIDATION_FAILED", "Clock-out must be after clock-in.");
  const at = new Date(clock(b.at, now)).toISOString();
  Object.assign(l, {
    original: l.original ?? { clockIn: l.clockIn, clockOut: l.clockOut },
    clockIn: b.clockIn, clockOut: b.clockOut, adjustment: { by: c.me!.id, at, reason: b.reason.trim() },
    status: "approved", approvedBy: c.me!.id, approvedAt: at, backupApproval: backup,
    flags: l.flags.filter((f) => f !== "missing_clock_out"), rowVer: l.rowVer + 1,
  });
  notify(c.e, "approval_result", [l.memberId], at);
  audit(u.id, "hop.hours.adjust", l.id, { before: { clockIn: l.original!.clockIn, clockOut: l.original!.clockOut }, after: { clockIn: l.clockIn, clockOut: l.clockOut, reason: b.reason.trim() } });
  return ok(logRow(c.e, l));
}

export function rejectLog(u: StaffRecord, id: string, lid: string, b: { reason: string; at?: string }, now = Date.now()): Result<TimeLogRow> {
  const r = oneLog(u, id, lid);
  if (isResult(r)) return r;
  const { c, l } = r;
  if (l.status !== "pending") return no(409, "CONFLICT", "Only pending hours can be rejected.");
  if (!b.reason?.trim()) return no(422, "VALIDATION_FAILED", "Say what needs correcting.", { reason: ["Enter a reason."] });
  Object.assign(l, { status: "rejected", rejectReason: b.reason.trim(), rowVer: l.rowVer + 1 });
  notify(c.e, "approval_result", [l.memberId], new Date(clock(b.at, now)).toISOString());
  audit(u.id, "hop.hours.reject", l.id, { after: { reason: b.reason.trim() } });
  return ok(logRow(c.e, l));
}

export function timeReport(u: StaffRecord, id: string, q: { from?: string; to?: string; memberId?: string } = {}): Result<TimeReport> {
  const c = load(u, id, "hop.roster.all");
  if (isErr(c)) return c.error;
  const logs = c.e.timeLogs
    .filter((l) => (!q.from || l.scheduledStart >= q.from) && (!q.to || l.scheduledStart < q.to) && (!q.memberId || l.memberId === q.memberId))
    .map((l) => logRow(c.e, l));
  const totals = new Map<string, TimeReport["totals"][number]>();
  for (const l of logs) {
    const t = totals.get(l.memberId) ?? { memberId: l.memberId, name: l.name, approvedMinutes: 0, pendingMinutes: 0 };
    if (l.status === "approved") t.approvedMinutes += l.minutes ?? 0;
    else if (l.status === "pending") t.pendingMinutes += l.minutes ?? 0;
    totals.set(l.memberId, t);
  }
  return ok({ logs, totals: [...totals.values()].sort((a, b) => a.name.localeCompare(b.name)) });
}

/** The director's export: approved hours only (brief: name, role, position, date, in, out, total, approver). */
export function exportHours(u: StaffRecord, id: string): Result<{ fileName: string; csv: string; rows: number }> {
  const c = load(u, id, "hop.export");
  if (isErr(c)) return c.error;
  const tz = c.e.timeZone;
  const local = (iso: string | null) => (iso ? toZoneLocal(iso, tz).replace("T", " ") : "");
  const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
  const rows = c.e.timeLogs
    .filter((l) => l.status === "approved")
    .map((l) => logRow(c.e, l))
    .sort((a, b) => a.name.localeCompare(b.name) || (a.clockIn ?? "").localeCompare(b.clockIn ?? ""))
    .map((l) => [
      c.e.members.find((m) => m.id === l.memberId)?.fullName ?? l.name,
      HOP_ROLE_LABEL[l.role],
      l.positionLabel ?? "",
      local(l.clockIn).slice(0, 10),
      local(l.clockIn).slice(11),
      local(l.clockOut).slice(11),
      hm(l.minutes ?? 0),
      `${nameOf(c.e, l.approvedBy)}${l.backupApproval ? " (Choir Director, backup)" : ""}`,
    ]);
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const csv = [["name", "role", "position", "date", "in", "out", "total", "approver"], ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
  audit(u.id, "hop.hours.export", c.e.id, { after: { rows: rows.length } });
  return ok({ fileName: `${c.e.name} - approved hours.csv`, csv, rows: rows.length });
}

/** The delivery log: who couldn't be reached (brief: "show the director anyone who could not be reached"). */
export function listDeliveries(u: StaffRecord, id: string, q: { status?: DeliveryStatus | "" } = {}): Result<{ items: DeliveryRow[] }> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  const items = c.e.deliveries.filter((d) => !q.status || d.status === q.status).map((d) => ({ ...d, name: nameOf(c.e, d.memberId) }));
  return ok({ items });
}
