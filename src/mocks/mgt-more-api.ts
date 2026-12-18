import {
  CATEGORY_LABEL,
  CHECK_LABEL,
  CONDITION_LABEL,
  DESTINATION_LABEL,
  DESTINATION_OF,
  INCIDENT_CATEGORY_LABEL,
  INCIDENT_STATUS_LABEL,
  OFFER_STATUS_LABEL,
  REPORT_LABEL,
  SEVERITY_LABEL,
  TASK_STATUS_LABEL,
  type Announcement,
  type AnnouncementForm,
  type AnnouncementsResponse,
  type AssetAudit,
  type AuditsResponse,
  type CheckResult,
  type DonorStatement,
  type ReportKind,
  type ReportResult,
  type TaskCounts,
  type ReportSchedule,
  type ScheduleForm,
  type MgtSchedulesResponse,
  type StatementsResponse,
  type Transfer,
  type TransferForm,
} from "@/features/mgt/mgt-types";
import { ROLE_LABEL, ROLES, type Role } from "@/lib/permissions";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { allowed, deptName, findStaff, headOf, nameOf, no, notify, ok } from "./people-api";
import { addFacilityRecord, toScheduled } from "./mgt-tracker-api";
import { attachmentsProblem } from "@/lib/attachments";
import { plainText } from "@/lib/richtext";
import type { AnnouncementRecord, AuditRecord, EntryRecord, ScheduleRecord, TransferRecord } from "./seed/mgt";

/** Same rule as the Tasks page: open, one-off and past its due time. */
const isOverdue = (e: EntryRecord, now = Date.now()) => e.status === "open" && e.repeat === "none" && Date.parse(e.startsAt) < now;
import type { StaffRecord } from "./seed/staff";

/**
 * Management 360, the rest of the PRD (Dec 2026 §8.3, §8.6): asset transfers
 * with approval, the yearly asset check with its deadline, reports with
 * schedules (email by Brevo in production), announcements, and giving
 * statements with tax receipts.
 */

const store = () => db.mgt;
const DAY = 86_400_000;
const FORBIDDEN = "You don't have access to this.";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const assetsAdmin = (u: StaffRecord) => allowed(u, "mgt.assets") || allowed(u, "mgt.all");

/* ===================================================== asset transfers */

function toTransfer(t: TransferRecord, u: StaffRecord): Transfer {
  const a = store().assets.find((x) => x.id === t.assetId);
  return {
    id: t.id,
    ref: t.ref,
    assetId: t.assetId,
    assetName: a?.name ?? "Removed asset",
    assetTag: a?.tag ?? "",
    fromDepartment: deptName(t.fromDepartmentId),
    toDepartmentId: t.toDepartmentId,
    toDepartment: deptName(t.toDepartmentId),
    fromLocation: t.fromLocation,
    toLocation: t.toLocation,
    reason: t.reason,
    status: t.status,
    requestedBy: nameOf(t.requestedById) ?? "—",
    requestedAt: t.requestedAt,
    decidedBy: nameOf(t.decidedById),
    decidedAt: t.decidedAt,
    decisionNote: t.decisionNote,
    canDecide: t.status === "pending" && (assetsAdmin(u) || (!!t.toDepartmentId && headOf(u).includes(t.toDepartmentId))),
  };
}

export function listTransfers(u: StaffRecord): Result<{ items: Transfer[]; canRequest: boolean }> {
  const heads = headOf(u);
  if (!assetsAdmin(u) && !heads.length) return no(403, "FORBIDDEN", FORBIDDEN);
  const items = store()
    .transfers.filter((t) => assetsAdmin(u) || heads.includes(t.fromDepartmentId ?? "") || heads.includes(t.toDepartmentId ?? "") || t.requestedById === u.id)
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
    .map((t) => toTransfer(t, u));
  return ok({ items, canRequest: true });
}

/** An asset moves to another department or place. The receiving HOD or an assets admin approves. */
export function requestTransfer(u: StaffRecord, f: Partial<TransferForm>): Result<Transfer> {
  const a = store().assets.find((x) => x.id === f.assetId);
  const fields: Record<string, string[]> = {};
  if (!a) fields.assetId = ["Choose the asset"];
  else if (!assetsAdmin(u) && !(a.departmentId && headOf(u).includes(a.departmentId))) return no(403, "FORBIDDEN", "Only an assets admin or the HOD who holds this asset can move it.");
  else if (store().transfers.some((t) => t.assetId === a.id && t.status === "pending")) fields.assetId = ["This asset already has a transfer waiting for approval"];
  const toLocation = (f.toLocation ?? "").trim();
  if (!toLocation) fields.toLocation = ["Say where it's going"];
  if (a && f.toDepartmentId === a.departmentId && toLocation === a.location) fields.toLocation = ["That's where it is now"];
  if (f.toDepartmentId && !store().departments.some((d) => d.id === f.toDepartmentId && d.status === "active")) fields.toDepartmentId = ["Choose an active department"];
  if ((f.reason ?? "").trim().length < 5) fields.reason = ["Say why it's moving"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  const t: TransferRecord = {
    id: `tr-${crypto.randomUUID().slice(0, 8)}`,
    ref: `TRF-${++store().seq.transfer}`,
    assetId: a!.id,
    fromDepartmentId: a!.departmentId,
    toDepartmentId: f.toDepartmentId || null,
    fromLocation: a!.location,
    toLocation,
    reason: f.reason!.trim(),
    status: "pending",
    requestedById: u.id,
    requestedAt: new Date().toISOString(),
    decidedById: null,
    decidedAt: null,
    decisionNote: null,
  };
  store().transfers.unshift(t);
  audit(u.id, "asset.transfer.request", a!.id, { after: { to: deptName(t.toDepartmentId), location: toLocation } });
  notify("mgt.assets", "system", `Transfer to approve: ${a!.name}`, `${nameOf(u.id)} wants to move it to ${deptName(t.toDepartmentId) ?? toLocation}.`, "/mgt/assets/transfers");
  const hod = store().departments.find((d) => d.id === t.toDepartmentId)?.hodId;
  if (hod && hod !== u.id) notify(hod, "system", `An asset is coming to your department`, `${a!.name}: approve or turn down the transfer.`, "/mgt/assets/transfers");
  return ok(toTransfer(t, u), 201);
}

export function decideTransfer(u: StaffRecord, id: string, b: { approve?: boolean; note?: string }): Result<Transfer> {
  const t = store().transfers.find((x) => x.id === id);
  if (!t) return no(404, "NOT_FOUND", "That transfer no longer exists.");
  if (!toTransfer(t, u).canDecide) return no(403, "FORBIDDEN", "Only an assets admin or the receiving HOD decides this transfer.");
  const note = (b.note ?? "").trim();
  if (!b.approve && note.length < 3) return no(422, "VALIDATION_FAILED", "Say why you're turning it down.", { note: ["Say why you're turning it down"] });
  t.status = b.approve ? "approved" : "rejected";
  t.decidedById = u.id;
  t.decidedAt = new Date().toISOString();
  t.decisionNote = note || null;
  const a = store().assets.find((x) => x.id === t.assetId);
  if (b.approve && a) {
    a.departmentId = t.toDepartmentId;
    a.location = t.toLocation;
  }
  audit(u.id, b.approve ? "asset.transfer.approve" : "asset.transfer.reject", t.assetId, { after: { ref: t.ref, note } });
  notify(t.requestedById, "system", `Transfer ${b.approve ? "approved" : "turned down"}: ${a?.name ?? t.ref}`, b.approve ? `It's now recorded at ${t.toLocation}.` : note, "/mgt/assets/transfers");
  return ok(toTransfer(t, u));
}

/* ======================================================= asset audit */

const daysLeft = (deadline: string) => Math.ceil((Date.parse(`${deadline}T23:59:59`) - Date.now()) / DAY);

function toAudit(a: AuditRecord): AssetAudit {
  const list = a.closedAt ? store().assets.filter((x) => a.checks.some((c) => c.assetId === x.id) || Date.parse(x.acquiredOn) <= Date.parse(a.closedAt!)) : store().assets;
  const checks = list.map((x) => {
    const c = a.checks.find((k) => k.assetId === x.id);
    return { assetId: x.id, tag: x.tag, name: x.name, location: x.location, department: deptName(x.departmentId), result: c?.result ?? null, note: c?.note ?? "", checkedBy: nameOf(c?.byId), checkedAt: c?.at ?? null };
  });
  const left = daysLeft(a.deadline);
  return { id: a.id, name: a.name, deadline: a.deadline, startedBy: nameOf(a.startedById) ?? "—", startedAt: a.startedAt, closedAt: a.closedAt, checks, done: checks.filter((c) => c.result).length, total: checks.length, daysLeft: left, overdue: !a.closedAt && left < 0 };
}

export function getAudits(u: StaffRecord): Result<AuditsResponse> {
  if (!assetsAdmin(u)) return no(403, "FORBIDDEN", FORBIDDEN);
  const open = store().audits.find((a) => !a.closedAt);
  const past = store().audits.filter((a) => a.closedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const scheduled = store().scheduledChecks.filter((s) => !s.auditId).sort((a, b) => a.due.localeCompare(b.due)).map(toScheduled);
  return ok({ current: open ? toAudit(open) : null, past: past.map(toAudit), canRun: allowed(u, "mgt.assets"), scheduled });
}

/** §8.3 "audit deadline": the check goes on the TKP 360 calendar with reminders a week and a day before. */
/** A scheduled check (from the tracker's Operational checks) starts with its name and date; its calendar entry gives way to the check's own. */
export function startAudit(u: StaffRecord, b: { name?: string; deadline?: string; scheduledId?: string }): Result<AssetAudit> {
  if (!allowed(u, "mgt.assets")) return no(403, "FORBIDDEN", "Only an assets admin starts an asset check.");
  if (store().audits.some((a) => !a.closedAt)) return no(409, "OPEN", "Finish or close the current asset check first.");
  const name = (b.name ?? "").trim();
  const fields: Record<string, string[]> = {};
  if (name.length < 3) fields.name = ["Name the check"];
  if (!b.deadline || !/^\d{4}-\d{2}-\d{2}$/.test(b.deadline)) fields.deadline = ["Choose the deadline"];
  else if (daysLeft(b.deadline) < 0) fields.deadline = ["Choose a date from today on"];
  const planned = b.scheduledId ? store().scheduledChecks.find((s) => s.id === b.scheduledId && !s.auditId) : undefined;
  if (b.scheduledId && !planned) fields.scheduledId = ["That scheduled check has already started"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  const entryId = `ce-${crypto.randomUUID().slice(0, 8)}`;
  store().entries.push({
    id: entryId,
    kind: "deadline",
    title: `Asset check due: ${name}`,
    notes: "Every asset checked and marked found, damaged or missing.",
    startsAt: new Date(`${b.deadline}T17:00:00`).toISOString(),
    allDay: true,
    assigneeId: null,
    departmentId: "d-facilities",
    reminders: [10080, 1440],
    repeat: "none",
    status: "open",
    doneAt: null,
    approvedById: null,
    createdById: u.id,
    source: "calendar",
  });
  const a: AuditRecord = { id: `au-${crypto.randomUUID().slice(0, 8)}`, name, deadline: b.deadline!, startedById: u.id, startedAt: new Date().toISOString(), closedAt: null, deadlineEntryId: entryId, checks: [] };
  store().audits.unshift(a);
  if (planned) {
    planned.auditId = a.id;
    if (planned.entryId) store().entries = store().entries.filter((e) => e.id !== planned.entryId);
  }
  audit(u.id, "asset.audit.start", a.id, { after: { name, deadline: b.deadline } });
  notify("mgt.assets", "task", `Asset check started: ${name}`, `Check every asset by ${b.deadline}. It's on the TKP 360 calendar.`, "/mgt/assets/audit");
  return ok(toAudit(a), 201);
}

/** Missing or damaged opens an incident, so it is followed up. */
export function checkAsset(u: StaffRecord, id: string, b: { assetId?: string; result?: CheckResult; note?: string }): Result<AssetAudit> {
  if (!allowed(u, "mgt.assets")) return no(403, "FORBIDDEN", FORBIDDEN);
  const a = store().audits.find((x) => x.id === id);
  if (!a || a.closedAt) return no(409, "CLOSED", "This asset check is closed.");
  const asset = store().assets.find((x) => x.id === b.assetId);
  if (!asset) return no(422, "VALIDATION_FAILED", "Choose an asset.");
  if (!b.result || !(b.result in CHECK_LABEL)) return no(422, "VALIDATION_FAILED", "Choose what you found.");
  const note = (b.note ?? "").trim();
  if (b.result !== "found" && note.length < 3) return no(422, "VALIDATION_FAILED", b.result === "other" ? "Say what you found in the note." : "Add a short note: what's wrong, or where it was last seen.", { note: ["Add a short note"] });
  const before = a.checks.find((c) => c.assetId === asset.id);
  a.checks = [...a.checks.filter((c) => c.assetId !== asset.id), { assetId: asset.id, result: b.result, note, byId: u.id, at: new Date().toISOString() }];
  if ((b.result === "missing" || b.result === "damaged") && before?.result !== b.result) {
    const ref = `INC-${++store().seq.incident}`;
    store().incidents.unshift({
      id: `in-${crypto.randomUUID().slice(0, 8)}`,
      ref,
      title: `${b.result === "missing" ? "Missing" : "Damaged"} in the asset check: ${asset.name}`,
      category: b.result === "missing" ? "theft" : "breakage",
      location: asset.location,
      assetId: asset.id,
      severity: b.result === "missing" ? "high" : "medium",
      description: note,
      photos: [],
      status: "new",
      reportedById: u.id,
      departmentId: asset.departmentId,
      assigneeIds: [],
      notes: [],
      createdAt: new Date().toISOString(),
      closedAt: null,
    });
    notify("mgt.incidents", "incident", `Incident from the asset check: ${asset.name}`, `${CHECK_LABEL[b.result]} · ${ref}`, "/mgt/incidents");
  }
  audit(u.id, "asset.audit.check", asset.id, { after: { result: b.result, note } });
  return ok(toAudit(a));
}

export function closeAudit(u: StaffRecord, id: string): Result<AssetAudit> {
  if (!allowed(u, "mgt.assets")) return no(403, "FORBIDDEN", FORBIDDEN);
  const a = store().audits.find((x) => x.id === id);
  if (!a || a.closedAt) return no(409, "CLOSED", "This asset check is already closed.");
  a.closedAt = new Date().toISOString();
  const e = store().entries.find((x) => x.id === a.deadlineEntryId);
  if (e) Object.assign(e, { status: "approved", doneAt: a.closedAt, approvedById: u.id });
  audit(u.id, "asset.audit.close", a.id, { after: { checked: a.checks.length } });
  return ok(toAudit(a));
}

/* ============================================================ reports */

const inRange = (iso: string | null, from: string, to: string) => !!iso && iso.slice(0, 10) >= from && iso.slice(0, 10) <= to;
const d10 = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

/** §8.6: the Management 360 reports. Rows are plain text so they print, export and email the same. */
export function runReport(u: StaffRecord, b: { kind?: ReportKind; from?: string; to?: string }): Result<ReportResult> {
  if (!allowed(u, "mgt.reports")) return no(403, "FORBIDDEN", "Reports are for TKP 360 admins and the Reports sub-admins.");
  const kind = b.kind && b.kind in REPORT_LABEL ? b.kind : null;
  if (!kind) return no(422, "VALIDATION_FAILED", "Choose a report.");
  const to = b.to || new Date().toISOString().slice(0, 10);
  const from = b.from || new Date(Date.now() - 30 * DAY).toISOString().slice(0, 10);
  if (from > to) return no(422, "VALIDATION_FAILED", "The start date is after the end date.");
  const s = store();
  let columns: string[] = [];
  let rows: string[][] = [];
  let summary: [string, string][] = [];
  let charts: ReportResult["charts"];
  const donor = (o: (typeof s.offers)[number]) => (o.anonymous && !allowed(u, "mgt.donor.identity") ? "Anonymous donor" : o.donorName);
  if (kind === "donations") {
    const list = s.offers.filter((o) => inRange(o.createdAt, from, to));
    columns = ["Ref", "Date", "Item", "Quantity", "Category", "Went to", "From", "Status"];
    rows = list.map((o) => [o.ref, d10(o.createdAt), o.item, `${o.quantity} ${o.unit}`, CATEGORY_LABEL[o.category], DESTINATION_LABEL[DESTINATION_OF[o.category]], donor(o), OFFER_STATUS_LABEL[o.status]]);
    summary = [
      ["Gifts offered", String(list.length)],
      ["Received", String(list.filter((o) => o.status === "received").length)],
      ["Waiting for review", String(list.filter((o) => o.status === "offered" || o.status === "question").length)],
      ["Anonymous", String(list.filter((o) => o.anonymous).length)],
    ];
  } else if (kind === "stock") {
    const bal = (l: (typeof s.stock)[number]) => l.received + (l.adjusted ?? 0) - l.given;
    columns = ["Item", "Category", "Store", "Received", "Adjusted", "Given out", "In stock", "Best before"];
    rows = s.stock.map((l) => [l.item, CATEGORY_LABEL[l.category], l.location, `${l.received} ${l.unit}`, `${l.adjusted ? (l.adjusted > 0 ? "+" : "") + l.adjusted : 0} ${l.unit}`, `${l.given} ${l.unit}`, `${bal(l)} ${l.unit}`, l.expiresOn ?? ""]);
    const soon = s.stock.filter((l) => l.expiresOn && bal(l) > 0 && Date.parse(l.expiresOn) - Date.now() < 7 * DAY);
    summary = [["Stock lines", String(s.stock.length)], ["Empty", String(s.stock.filter((l) => bal(l) <= 0).length)], ["Food to give out within 7 days", String(soon.length)]];
  } else if (kind === "giveouts") {
    const list = s.distributions.filter((d) => inRange(d.on, from, to));
    columns = ["Date", "Item", "Quantity", "Given to", "Programme", "Logged by"];
    rows = list.map((d) => {
      const l = s.stock.find((x) => x.id === d.stockLineId);
      return [d.on, l?.item ?? "", `${d.quantity} ${l?.unit ?? ""}`, d.recipient, d.programme, nameOf(d.byId) ?? ""];
    });
    summary = [["Give-outs", String(list.length)], ["Items given", String(list.reduce((n, d) => n + d.quantity, 0))]];
  } else if (kind === "incidents") {
    const list = s.incidents.filter((i) => inRange(i.createdAt, from, to));
    columns = ["Ref", "Date", "Incident", "Category", "Severity", "Where", "Status", "With"];
    rows = list.map((i) => [i.ref, d10(i.createdAt), i.title, INCIDENT_CATEGORY_LABEL[i.category], SEVERITY_LABEL[i.severity], i.location, INCIDENT_STATUS_LABEL[i.status], i.assigneeIds.map((a) => nameOf(a)).filter(Boolean).join(", ")]);
    summary = [
      ["Reported", String(list.length)],
      ["Still open", String(list.filter((i) => i.status !== "closed" && i.status !== "resolved").length)],
      ["High or critical", String(list.filter((i) => i.severity === "high" || i.severity === "critical").length)],
    ];
  } else if (kind === "tasks") {
    const list = s.entries.filter((e) => e.kind === "task" && inRange(e.startsAt, from, to));
    columns = ["Due", "Task", "Who", "Department", "Status", "Approved by"];
    rows = list.map((e) => [d10(e.startsAt), e.title, nameOf(e.assigneeId) ?? "", deptName(e.departmentId) ?? "", TASK_STATUS_LABEL[e.status], nameOf(e.approvedById) ?? ""]);
    const finished = list.filter((e) => e.status === "approved").length;
    summary = [["Tasks due", String(list.length)], ["Approved", String(finished)], ["Waiting for approval", String(list.filter((e) => e.status === "done").length)], ["Completion", list.length ? `${Math.round((finished / list.length) * 100)}%` : "—"]];
    const count = (l: typeof list): TaskCounts => ({
      approved: l.filter((e) => e.status === "approved").length,
      waiting: l.filter((e) => e.status === "done").length,
      open: l.filter((e) => e.status === "open" && !isOverdue(e)).length,
      overdue: l.filter((e) => isOverdue(e)).length,
    });
    const depts = [...new Set(list.map((e) => deptName(e.departmentId) ?? "No department"))].sort();
    charts = { status: count(list), departments: depts.map((department) => ({ department, ...count(list.filter((e) => (deptName(e.departmentId) ?? "No department") === department)) })) };
  } else if (kind === "assets") {
    columns = ["Tag", "Asset", "Category", "Condition", "Location", "Department", "Funding", "Looked after by", "Acquired"];
    rows = s.assets.map((a) => [a.tag, a.name, CATEGORY_LABEL[a.category], CONDITION_LABEL[a.condition], a.location, deptName(a.departmentId) ?? "", a.fundingSource, a.maintainedBy, a.acquiredOn]);
    summary = [["Assets", String(s.assets.length)], ["Transfers waiting", String(s.transfers.filter((t) => t.status === "pending").length)]];
  } else {
    const latest = s.audits[0];
    const a = latest ? toAudit(latest) : null;
    columns = ["Tag", "Asset", "Location", "Department", "Result", "Note", "Checked by", "Checked"];
    rows = (a?.checks ?? []).map((c) => [c.tag, c.name, c.location, c.department ?? "", c.result ? CHECK_LABEL[c.result] : "Not checked yet", c.note, c.checkedBy ?? "", d10(c.checkedAt)]);
    summary = a
      ? [["Check", a.name], ["Deadline", a.deadline], ["Checked", `${a.done} of ${a.total}`], ["Missing", String(a.checks.filter((c) => c.result === "missing").length)], ["Damaged", String(a.checks.filter((c) => c.result === "damaged").length)], ["Other", String(a.checks.filter((c) => c.result === "other").length)]]
      : [["Check", "None yet"]];
  }
  audit(u.id, "mgt.report.run", null, { after: { kind, from, to } });
  return ok({ kind, title: REPORT_LABEL[kind], from, to, columns, rows, summary, ...(charts ? { charts } : {}) });
}

function nextRun(s: ScheduleRecord, now = new Date()): string {
  const d = new Date(now);
  d.setHours(s.hour, 0, 0, 0);
  if (s.frequency === "weekly") {
    let add = (s.day - d.getDay() + 7) % 7;
    if (add === 0 && d <= now) add = 7;
    d.setDate(d.getDate() + add);
  } else {
    d.setDate(s.day);
    if (d <= now) d.setMonth(d.getMonth() + 1, s.day);
  }
  return d.toISOString();
}

const toSchedule = (s: ScheduleRecord): ReportSchedule => ({ ...s, recipients: [...s.recipients], nextRun: nextRun(s), createdBy: nameOf(s.createdById) ?? "—" });

export function listSchedules(u: StaffRecord): Result<MgtSchedulesResponse> {
  if (!allowed(u, "mgt.reports")) return no(403, "FORBIDDEN", FORBIDDEN);
  return ok({
    items: store().schedules.map(toSchedule),
    log: store().sendLog.slice(0, 50).map((l) => ({ id: l.id, kind: l.kind, to: [...l.to], at: l.at, by: nameOf(l.byId) ?? "—", via: l.via })),
  });
}

function validateSchedule(f: Partial<ScheduleForm>): Result<ScheduleForm> {
  const fields: Record<string, string[]> = {};
  const recipients = [...new Set((f.recipients ?? []).map((r) => r.trim().toLowerCase()).filter(Boolean))];
  if (!f.kind || !(f.kind in REPORT_LABEL)) fields.kind = ["Choose a report"];
  if (f.frequency !== "weekly" && f.frequency !== "monthly") fields.frequency = ["Choose how often"];
  const day = Number(f.day);
  if (f.frequency === "weekly" && !(day >= 0 && day <= 6)) fields.day = ["Choose a weekday"];
  if (f.frequency === "monthly" && !(day >= 1 && day <= 28)) fields.day = ["Choose a day from 1 to 28"];
  const hour = Number(f.hour);
  if (!(hour >= 0 && hour <= 23)) fields.hour = ["Choose a time"];
  if (!recipients.length) fields.recipients = ["Add at least one email address"];
  else if (recipients.some((r) => !EMAIL_RE.test(r))) fields.recipients = [`Check this address: ${recipients.find((r) => !EMAIL_RE.test(r))}`];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  return ok({ kind: f.kind!, frequency: f.frequency!, day, hour, recipients });
}

export function createSchedule(u: StaffRecord, f: Partial<ScheduleForm>): Result<ReportSchedule> {
  if (!allowed(u, "mgt.reports")) return no(403, "FORBIDDEN", FORBIDDEN);
  const v = validateSchedule(f);
  if (!v.ok) return v;
  const s: ScheduleRecord = { id: `rs-${crypto.randomUUID().slice(0, 8)}`, ...v.body, active: true, lastSent: null, createdById: u.id };
  store().schedules.push(s);
  audit(u.id, "mgt.report.schedule", s.id, { after: { kind: s.kind, frequency: s.frequency, recipients: s.recipients } });
  return ok(toSchedule(s), 201);
}

export function updateSchedule(u: StaffRecord, id: string, f: Partial<ScheduleForm> & { active?: boolean }): Result<ReportSchedule> {
  if (!allowed(u, "mgt.reports")) return no(403, "FORBIDDEN", FORBIDDEN);
  const s = store().schedules.find((x) => x.id === id);
  if (!s) return no(404, "NOT_FOUND", "That schedule no longer exists.");
  if (f.kind) {
    const v = validateSchedule(f);
    if (!v.ok) return v;
    Object.assign(s, v.body);
  }
  if (typeof f.active === "boolean") s.active = f.active;
  audit(u.id, "mgt.report.schedule.update", s.id, { after: { active: s.active } });
  return ok(toSchedule(s));
}

export function deleteSchedule(u: StaffRecord, id: string): Result<{ deleted: true }> {
  if (!allowed(u, "mgt.reports")) return no(403, "FORBIDDEN", FORBIDDEN);
  const before = store().schedules.length;
  store().schedules = store().schedules.filter((x) => x.id !== id);
  if (store().schedules.length === before) return no(404, "NOT_FOUND", "That schedule no longer exists.");
  audit(u.id, "mgt.report.schedule.delete", id);
  return ok({ deleted: true });
}

/** Mock: production emails the report through Brevo. Here it's logged and the sender is notified. */
export function sendReport(u: StaffRecord, b: { scheduleId?: string; kind?: ReportKind; recipients?: string[] }): Result<{ sentTo: string[] }> {
  if (!allowed(u, "mgt.reports")) return no(403, "FORBIDDEN", FORBIDDEN);
  const s = b.scheduleId ? store().schedules.find((x) => x.id === b.scheduleId) : null;
  const kind = s?.kind ?? b.kind;
  const to = s?.recipients ?? [...new Set((b.recipients ?? []).map((r) => r.trim().toLowerCase()).filter(Boolean))];
  if (!kind || !(kind in REPORT_LABEL)) return no(422, "VALIDATION_FAILED", "Choose a report.");
  if (!to.length || to.some((r) => !EMAIL_RE.test(r))) return no(422, "VALIDATION_FAILED", "Add valid email addresses.", { recipients: ["Add valid email addresses"] });
  const at = new Date().toISOString();
  if (s) s.lastSent = at;
  store().sendLog.unshift({ id: `sl-${crypto.randomUUID().slice(0, 8)}`, kind, to, at, byId: u.id, via: "manual" });
  audit(u.id, "mgt.report.send", s?.id ?? null, { after: { kind, to } });
  notify(u.id, "system", `${REPORT_LABEL[kind]} report sent`, `Emailed to ${to.join(", ")}.`, "/mgt/reports/schedules");
  return ok({ sentTo: to });
}

/* ======================================================= announcements */

function audienceLabel(a: AnnouncementRecord["audience"]) {
  if (a.kind === "all") return "Everyone in Management 360";
  if (a.kind === "departments") return a.ids.map((id) => deptName(id) ?? id).join(", ");
  return a.ids.map((r) => ROLE_LABEL[r as Role] ?? r).join(", ");
}

const reaches = (a: AnnouncementRecord, s: StaffRecord) =>
  a.audience.kind === "all" ||
  (a.audience.kind === "departments" && a.audience.ids.some((id) => s.departmentId === id || s.otherDepartmentIds?.includes(id) || headOf(s).includes(id))) ||
  (a.audience.kind === "roles" && a.audience.ids.some((r) => s.roles.includes(r as Role)));

const stateOf = (a: AnnouncementRecord, now = Date.now()) => (Date.parse(a.publishAt) > now ? "scheduled" : a.expiresAt && Date.parse(a.expiresAt) <= now ? "expired" : "live");

/** A scheduled announcement tells its audience when it goes live (checked whenever anyone reads the list). */
function sweepAnnouncements() {
  for (const a of store().announcements) {
    if (a.notified || stateOf(a) !== "live") continue;
    a.notified = true;
    const people = db.staff.filter((s) => s.isActive && s.id !== a.authorId && allowed(s, "mgt.view") && reaches(a, s));
    for (const s of people) notify(s.id, "system", `Announcement: ${a.title}`, plainText(a.body).slice(0, 120), "/mgt/announcements");
    // By email too when asked (Brevo in production): to everyone it's for who has an address.
    if (a.sendEmail) {
      a.emailedTo = people.filter((s) => s.email).length;
      a.emailedAt = new Date().toISOString();
    }
  }
}

function toAnnouncement(a: AnnouncementRecord, u: StaffRecord): Announcement {
  return {
    id: a.id,
    title: a.title,
    body: a.body,
    audience: { kind: a.audience.kind, ids: [...a.audience.ids] },
    audienceLabel: audienceLabel(a.audience),
    pinned: a.pinned,
    publishAt: a.publishAt,
    expiresAt: a.expiresAt,
    state: stateOf(a),
    author: nameOf(a.authorId) ?? "—",
    createdAt: a.createdAt,
    read: a.readBy.includes(u.id) || a.authorId === u.id,
    readCount: a.readBy.length,
    canEdit: allowed(u, "mgt.announce") && (a.authorId === u.id || allowed(u, "mgt.all")),
    attachments: (a.attachments ?? []).map((x) => ({ ...x })),
    sendEmail: !!a.sendEmail,
    emailedTo: a.emailedTo ?? null,
    emailedAt: a.emailedAt ?? null,
  };
}

export function listAnnouncements(u: StaffRecord): Result<AnnouncementsResponse> {
  if (!allowed(u, "mgt.view")) return no(403, "FORBIDDEN", FORBIDDEN);
  sweepAnnouncements();
  const sorted = [...store().announcements].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.publishAt.localeCompare(a.publishAt));
  const feed = sorted.filter((a) => stateOf(a) === "live" && (reaches(a, u) || a.authorId === u.id)).map((a) => toAnnouncement(a, u));
  const manage = allowed(u, "mgt.announce") ? sorted.map((a) => toAnnouncement(a, u)) : null;
  return ok({ feed, manage });
}

function validateAnnouncement(f: Partial<AnnouncementForm>): Result<Omit<AnnouncementRecord, "id" | "authorId" | "createdAt" | "readBy" | "notified" | "emailedTo" | "emailedAt">> {
  const fields: Record<string, string[]> = {};
  const title = (f.title ?? "").trim();
  const body = (f.body ?? "").trim();
  const kind = f.audience?.kind;
  const ids = [...new Set(f.audience?.ids ?? [])];
  if (title.length < 3) fields.title = ["Give it a title"];
  if (plainText(body).length < 10) fields.body = ["Write the announcement (a sentence or two)"];
  else if (body.length > 20000) fields.body = ["Keep it under 20,000 characters"];
  const files = attachmentsProblem(f.attachments);
  if (files) fields.attachments = [files];
  if (kind !== "all" && kind !== "departments" && kind !== "roles") fields.audience = ["Choose who sees it"];
  else if (kind === "departments" && (!ids.length || ids.some((id) => !store().departments.some((d) => d.id === id)))) fields.audience = ["Choose at least one department"];
  else if (kind === "roles" && (!ids.length || ids.some((r) => !(ROLES as readonly string[]).includes(r)))) fields.audience = ["Choose at least one role"];
  const publishAt = f.publishAt ? new Date(f.publishAt) : new Date();
  if (Number.isNaN(publishAt.getTime())) fields.publishAt = ["Choose when it goes out"];
  const expiresAt = f.expiresAt ? new Date(f.expiresAt) : null;
  if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt <= publishAt)) fields.expiresAt = ["Take it down after it goes out"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  return ok({ title, body, audience: { kind: kind!, ids: kind === "all" ? [] : ids }, pinned: !!f.pinned, publishAt: publishAt.toISOString(), expiresAt: expiresAt?.toISOString() ?? null, attachments: (f.attachments ?? []).map((x) => ({ name: x.name, size: x.size, type: x.type, url: x.url })), sendEmail: !!f.sendEmail });
}

export function createAnnouncement(u: StaffRecord, f: Partial<AnnouncementForm>): Result<Announcement> {
  if (!allowed(u, "mgt.announce")) return no(403, "FORBIDDEN", "Only TKP 360 admins post announcements.");
  const v = validateAnnouncement(f);
  if (!v.ok) return v;
  const a: AnnouncementRecord = { id: `an-${crypto.randomUUID().slice(0, 8)}`, ...v.body, authorId: u.id, createdAt: new Date().toISOString(), readBy: [], notified: false };
  store().announcements.unshift(a);
  audit(u.id, "mgt.announcement.create", a.id, { after: { title: a.title, audience: audienceLabel(a.audience) } });
  sweepAnnouncements();
  return ok(toAnnouncement(a, u), 201);
}

export function updateAnnouncement(u: StaffRecord, id: string, f: Partial<AnnouncementForm>): Result<Announcement> {
  const a = store().announcements.find((x) => x.id === id);
  if (!a) return no(404, "NOT_FOUND", "That announcement no longer exists.");
  if (!toAnnouncement(a, u).canEdit) return no(403, "FORBIDDEN", "Only its author or a TKP 360 admin changes it.");
  const v = validateAnnouncement(f);
  if (!v.ok) return v;
  Object.assign(a, v.body);
  audit(u.id, "mgt.announcement.update", a.id, { after: { title: a.title } });
  sweepAnnouncements();
  return ok(toAnnouncement(a, u));
}

export function deleteAnnouncement(u: StaffRecord, id: string): Result<{ deleted: true }> {
  const a = store().announcements.find((x) => x.id === id);
  if (!a) return no(404, "NOT_FOUND", "That announcement no longer exists.");
  if (!toAnnouncement(a, u).canEdit) return no(403, "FORBIDDEN", "Only its author or a TKP 360 admin deletes it.");
  store().announcements = store().announcements.filter((x) => x.id !== id);
  audit(u.id, "mgt.announcement.delete", id, { before: { title: a.title } });
  return ok({ deleted: true });
}

export function readAnnouncement(u: StaffRecord, id: string): Result<{ read: true }> {
  const a = store().announcements.find((x) => x.id === id);
  if (!a) return no(404, "NOT_FOUND", "That announcement no longer exists.");
  if (!a.readBy.includes(u.id)) a.readBy.push(u.id);
  return ok({ read: true });
}

/* ============================== giving statements and tax receipts (§8.6) */

const yearOf = (iso: string) => Number(iso.slice(0, 4));

/** Every donor's received gifts for a year. Anonymous gifts are included: the receipt goes to the giver, never to staff. */
export function listStatements(u: StaffRecord, yearParam?: string): Result<StatementsResponse> {
  if (!allowed(u, "mgt.statements")) return no(403, "FORBIDDEN", "Giving statements show who gave, so only the Super Admin sends them.");
  const received = store().offers.filter((o) => o.status === "received" && o.receivedAt && o.donorId);
  const years = [...new Set(received.map((o) => yearOf(o.receivedAt!)))].sort((a, b) => b - a);
  const year = Number(yearParam) || years[0] || new Date().getFullYear();
  const byDonor = new Map<string, DonorStatement>();
  for (const o of received.filter((x) => yearOf(x.receivedAt!) === year)) {
    const s = findStaff(o.donorId);
    const row = byDonor.get(o.donorId!) ?? { donorId: o.donorId!, donor: s?.fullName ?? o.donorName, email: s?.email ?? "", year, gifts: [], anonymous: 0, lastSent: null };
    row.gifts.push({ ref: o.ref, date: o.receivedAt!.slice(0, 10), item: o.item, quantity: o.quantity, unit: o.unit, condition: o.condition, destination: DESTINATION_OF[o.category] });
    if (o.anonymous) row.anonymous++;
    byDonor.set(o.donorId!, row);
  }
  for (const row of byDonor.values()) {
    row.gifts.sort((a, b) => a.date.localeCompare(b.date));
    row.lastSent = store().statementSends.filter((x) => x.donorId === row.donorId && x.year === year).map((x) => x.at).sort().pop() ?? null;
  }
  return ok({ year, years: years.length ? years : [year], items: [...byDonor.values()].sort((a, b) => a.donor.localeCompare(b.donor)) });
}

/** Mock: production emails the PDF through Brevo. The donor also finds it in My Donations. */
export function sendStatements(u: StaffRecord, b: { year?: number; donorIds?: string[] }): Result<{ sent: number }> {
  const list = listStatements(u, String(b.year ?? ""));
  if (!list.ok) return list;
  const targets = list.body.items.filter((s) => !b.donorIds?.length || b.donorIds.includes(s.donorId)).filter((s) => s.email);
  const at = new Date().toISOString();
  for (const s of targets) {
    store().statementSends.push({ donorId: s.donorId, year: list.body.year, at, byId: u.id });
    notify(s.donorId, "donation", `Your ${list.body.year} Giving Statement`, "Your statement and tax receipt for gifts in kind is ready. It was emailed to you too.", "/give/mine");
  }
  audit(u.id, "mgt.statements.send", null, { after: { year: list.body.year, donors: targets.length } });
  return ok({ sent: targets.length });
}

/* ================================================================== places */

/** GET /mgt/places: the rooms and grounds assets and incidents can be at (TKP review, Dec 2026). */
export function listPlaces(u: StaffRecord): Result<{ items: string[] }> {
  if (!allowed(u, "mgt.view")) return no(403, "FORBIDDEN", FORBIDDEN);
  // Facilities first (they are the places), then any place added before the Facilities list existed.
  const names = [...store().facilities.map((f) => f.name), ...store().places];
  return ok({ items: [...new Set(names)] });
}

/** POST /mgt/places: anyone in Management 360 adds a place the list is missing. */
export function addPlace(u: StaffRecord, b: { name?: string }): Result<{ items: string[]; name: string }> {
  if (!allowed(u, "mgt.view")) return no(403, "FORBIDDEN", FORBIDDEN);
  const name = String(b.name ?? "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 60) return no(422, "VALIDATION_FAILED", "Name the place (2 to 60 characters).", { name: ["Name the place (2 to 60 characters)"] });
  const same = store().places.find((x) => x.toLowerCase() === name.toLowerCase());
  if (same) return no(422, "VALIDATION_FAILED", `${same} is already on the list.`, { name: [`${same} is already on the list`] });
  if (store().facilities.some((f) => f.name.toLowerCase() === name.toLowerCase())) return no(422, "VALIDATION_FAILED", `${name} is already on the list.`, { name: [`${name} is already on the list`] });
  addFacilityRecord({ name, type: "Other", departmentId: null });
  audit(u.id, "mgt.place.create", null, { after: { name } });
  return ok({ items: [...new Set([...store().facilities.map((f) => f.name), ...store().places])], name }, 201);
}
