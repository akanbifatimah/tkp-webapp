import {
  CADENCES,
  kpiScore,
  TRACK_STATUSES,
  type ActionForm,
  type ActionItem,
  type ChecksResponse,
  type Facility,
  type FacilityForm,
  type Kpi,
  type KpiUpdate,
  type MonitoringItem,
  type MonitoringUpdate,
  type OpCheck,
  type OpCheckUpdate,
  type ProcessForm,
  type ProcessItem,
  type ScheduledCheck,
  type TrackStatus,
} from "@/features/mgt/tracker-types";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { allowed, deptName, nameOf, no, ok } from "./people-api";
import type { ActionRecord, FacilityRecord, KpiRecord, MonitoringRecord, OpCheckRecord, ProcessRecord, ScheduledCheckRecord } from "./seed/tracker";
import type { StaffRecord } from "./seed/staff";

/**
 * The 2027 management tracker pages (review, 18 Dec 2026): Facilities, KPIs,
 * the Process Register, operational checks, monitoring and the action log.
 * Everyone in Management 360 with the page's permission reads; the same people edit.
 */

const store = () => db.mgt;
const FORBIDDEN = "You don't have access to this.";
const isDate = (s: string | null | undefined) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isStatus = (s: unknown): s is TrackStatus => TRACK_STATUSES.includes(s as TrackStatus);
const clean = (s: unknown, max = 2000) => String(s ?? "").trim().slice(0, max);
const people = () =>
  db.staff
    .filter((s) => s.isActive && !(s.roles.length === 1 && (s.roles[0] === "tkp_member" || s.roles[0] === "hop_member")))
    .map((s) => ({ id: s.id, name: s.fullName }))
    .sort((a, b) => a.name.localeCompare(b.name));

/* ============================================================ Facilities */

export const facilityNames = () => store().facilities.map((f) => f.name);

function toFacility(f: FacilityRecord): Facility {
  return { id: f.id, name: f.name, type: f.type, departmentId: f.departmentId, departmentName: deptName(f.departmentId), assets: store().assets.filter((a) => a.location === f.name).length, createdAt: f.createdAt };
}

export function listFacilities(u: StaffRecord): Result<{ items: Facility[]; canEdit: boolean }> {
  if (!allowed(u, "mgt.view")) return no(403, "FORBIDDEN", FORBIDDEN);
  return ok({ items: store().facilities.map(toFacility).sort((a, b) => a.name.localeCompare(b.name)), canEdit: allowed(u, "mgt.facilities") });
}

function validateFacility(f: Partial<FacilityForm>, selfId: string | null): Result<FacilityForm> {
  const name = clean(f.name, 60).replace(/\s+/g, " ");
  const type = clean(f.type, 40) || "Other";
  const fields: Record<string, string[]> = {};
  if (name.length < 2) fields.name = ["Name the facility (2 to 60 characters)"];
  else if (store().facilities.some((x) => x.id !== selfId && x.name.toLowerCase() === name.toLowerCase())) fields.name = ["There is already a facility with this name"];
  if (f.departmentId && !store().departments.some((d) => d.id === f.departmentId)) fields.departmentId = ["Choose a department"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  return ok({ name, type, departmentId: f.departmentId || null });
}

/** Adds a facility; it is also a place assets and incidents can be at, and a "To where" for moving assets. */
export function addFacilityRecord(f: FacilityForm): FacilityRecord {
  const rec: FacilityRecord = { id: `fa-${crypto.randomUUID().slice(0, 8)}`, name: f.name, type: f.type, departmentId: f.departmentId, createdAt: new Date().toISOString() };
  store().facilities.push(rec);
  if (!store().places.some((p) => p.toLowerCase() === f.name.toLowerCase())) store().places.push(f.name);
  return rec;
}

export function createFacility(u: StaffRecord, b: Partial<FacilityForm>): Result<Facility> {
  if (!allowed(u, "mgt.facilities")) return no(403, "FORBIDDEN", FORBIDDEN);
  const v = validateFacility(b, null);
  if (!v.ok) return v;
  const rec = addFacilityRecord(v.body);
  audit(u.id, "mgt.facility.create", rec.id, { after: v.body });
  return ok(toFacility(rec), 201);
}

/** A rename follows the facility everywhere: assets, incidents and the places list. */
export function updateFacility(u: StaffRecord, id: string, b: Partial<FacilityForm>): Result<Facility> {
  if (!allowed(u, "mgt.facilities")) return no(403, "FORBIDDEN", FORBIDDEN);
  const rec = store().facilities.find((f) => f.id === id);
  if (!rec) return no(404, "NOT_FOUND", "That facility no longer exists.");
  const v = validateFacility(b, id);
  if (!v.ok) return v;
  const before = { ...rec };
  if (v.body.name !== rec.name) {
    for (const a of store().assets) if (a.location === rec.name) a.location = v.body.name;
    for (const i of store().incidents) if (i.location === rec.name) i.location = v.body.name;
    store().places = store().places.map((p) => (p === rec.name ? v.body.name : p));
  }
  Object.assign(rec, v.body);
  audit(u.id, "mgt.facility.update", rec.id, { before, after: v.body });
  return ok(toFacility(rec));
}

export function deleteFacility(u: StaffRecord, id: string): Result<{ deleted: true }> {
  if (!allowed(u, "mgt.facilities")) return no(403, "FORBIDDEN", FORBIDDEN);
  const rec = store().facilities.find((f) => f.id === id);
  if (!rec) return no(404, "NOT_FOUND", "That facility no longer exists.");
  const here = store().assets.filter((a) => a.location === rec.name).length;
  if (here) return no(409, "IN_USE", `${here} ${here === 1 ? "asset is" : "assets are"} at ${rec.name}. Move ${here === 1 ? "it" : "them"} first.`);
  store().facilities = store().facilities.filter((f) => f.id !== id);
  store().places = store().places.filter((p) => p !== rec.name);
  audit(u.id, "mgt.facility.delete", id, { before: { name: rec.name } });
  return ok({ deleted: true });
}

/* ============================================================ KPIs */

export function toKpi(k: KpiRecord): Kpi {
  const { score, note } = kpiScore(k);
  return { ...k, score, scoreNote: note };
}

export function listKpis(u: StaffRecord): Result<{ items: Kpi[]; canEdit: boolean }> {
  if (!allowed(u, "mgt.kpis")) return no(403, "FORBIDDEN", FORBIDDEN);
  return ok({ items: store().kpis.map(toKpi), canEdit: allowed(u, "mgt.kpis") && (allowed(u, "mgt.all") || u.roles.includes("mgt_subadmin")) });
}

const num = (v: unknown): number | null | "bad" => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : "bad";
};

/** Actual, evidence, an approved override and the corrective action. The score is worked out, never typed. */
export function updateKpi(u: StaffRecord, id: string, b: Partial<KpiUpdate>): Result<Kpi> {
  if (!allowed(u, "mgt.kpis") || !(allowed(u, "mgt.all") || u.roles.includes("mgt_subadmin"))) return no(403, "FORBIDDEN", FORBIDDEN);
  const k = store().kpis.find((x) => x.id === id);
  if (!k) return no(404, "NOT_FOUND", "That indicator no longer exists.");
  const actual = num(b.actual);
  const override = num(b.override);
  const fields: Record<string, string[]> = {};
  if (actual === "bad") fields.actual = ["Enter a number (85 for 85%)"];
  if (override === "bad" || (typeof override === "number" && (override < 0 || override > 100))) fields.override = ["Enter a score from 0 to 100"];
  const evidence = clean(b.evidence, 500);
  if (typeof actual === "number" && !evidence) fields.evidence = ["Add the evidence for this actual"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  const before = { actual: k.actual, evidence: k.evidence, override: k.override, corrective: k.corrective };
  Object.assign(k, { actual, evidence, override, corrective: clean(b.corrective, 1000) });
  audit(u.id, "mgt.kpi.update", k.id, { before, after: { actual, evidence, override } });
  return ok(toKpi(k));
}

/* ============================================================ Process Register */

const toProcess = (p: ProcessRecord): ProcessItem => ({
  id: p.id,
  process: p.process,
  accountableId: p.accountableId,
  accountable: nameOf(p.accountableId) ?? p.accountableText,
  approvalMonth: p.approvalMonth,
  implementationMonth: p.implementationMonth,
  approvalStatus: p.approvalStatus,
  implementationStatus: p.implementationStatus,
  evidence: p.evidence,
});

export function listProcesses(u: StaffRecord): Result<{ items: ProcessItem[]; canEdit: boolean; people: { id: string; name: string }[] }> {
  if (!allowed(u, "mgt.reports")) return no(403, "FORBIDDEN", FORBIDDEN);
  return ok({ items: store().processes.map(toProcess), canEdit: allowed(u, "mgt.reports"), people: people() });
}

function validateProcess(b: Partial<ProcessForm>): Result<ProcessForm> {
  const process = clean(b.process, 200);
  const fields: Record<string, string[]> = {};
  if (process.length < 3) fields.process = ["Name the process"];
  if (b.accountableId && !db.staff.some((s) => s.id === b.accountableId)) fields.accountableId = ["Choose a person"];
  if (!isStatus(b.approvalStatus)) fields.approvalStatus = ["Choose the approval status"];
  if (!isStatus(b.implementationStatus)) fields.implementationStatus = ["Choose the implementation status"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  return ok({
    process,
    accountableId: b.accountableId || null,
    approvalMonth: clean(b.approvalMonth, 20),
    implementationMonth: clean(b.implementationMonth, 20),
    approvalStatus: b.approvalStatus as TrackStatus,
    implementationStatus: b.implementationStatus as TrackStatus,
    evidence: clean(b.evidence, 1000),
  });
}

export function createProcess(u: StaffRecord, b: Partial<ProcessForm>): Result<ProcessItem> {
  if (!allowed(u, "mgt.reports")) return no(403, "FORBIDDEN", FORBIDDEN);
  const v = validateProcess(b);
  if (!v.ok) return v;
  const rec: ProcessRecord = { id: `pr-${crypto.randomUUID().slice(0, 8)}`, ...v.body, accountableText: nameOf(v.body.accountableId) ?? "" };
  store().processes.push(rec);
  audit(u.id, "mgt.process.create", rec.id, { after: { process: rec.process } });
  return ok(toProcess(rec), 201);
}

export function updateProcess(u: StaffRecord, id: string, b: Partial<ProcessForm>): Result<ProcessItem> {
  if (!allowed(u, "mgt.reports")) return no(403, "FORBIDDEN", FORBIDDEN);
  const rec = store().processes.find((p) => p.id === id);
  if (!rec) return no(404, "NOT_FOUND", "That process no longer exists.");
  const v = validateProcess(b);
  if (!v.ok) return v;
  const before = { approvalStatus: rec.approvalStatus, implementationStatus: rec.implementationStatus };
  Object.assign(rec, v.body, { accountableText: nameOf(v.body.accountableId) ?? rec.accountableText });
  audit(u.id, "mgt.process.update", rec.id, { before, after: { approvalStatus: rec.approvalStatus, implementationStatus: rec.implementationStatus } });
  return ok(toProcess(rec));
}

export function deleteProcess(u: StaffRecord, id: string): Result<{ deleted: true }> {
  if (!allowed(u, "mgt.reports")) return no(403, "FORBIDDEN", FORBIDDEN);
  const rec = store().processes.find((p) => p.id === id);
  if (!rec) return no(404, "NOT_FOUND", "That process no longer exists.");
  store().processes = store().processes.filter((p) => p.id !== id);
  audit(u.id, "mgt.process.delete", id, { before: { process: rec.process } });
  return ok({ deleted: true });
}

/* ============================================================ Checks and monitoring */

const toOpCheck = (c: OpCheckRecord): OpCheck => ({ ...c });
const toAction = (a: ActionRecord): ActionItem => ({ id: a.id, ref: a.ref, ownerId: a.ownerId, owner: nameOf(a.ownerId) ?? a.ownerText, issue: a.issue, rootCause: a.rootCause, corrective: a.corrective, due: a.due, status: a.status, evidence: a.evidence });
const toMonitoring = (m: MonitoringRecord): MonitoringItem => ({ id: m.id, ref: m.ref, cadence: m.cadence, ownerId: m.ownerId, owner: nameOf(m.ownerId) ?? m.ownerText, trackable: m.trackable, standard: m.standard, source: m.source, status: m.status, actual: m.actual, evidence: m.evidence, corrective: m.corrective });

export function getChecks(u: StaffRecord): Result<ChecksResponse> {
  if (!allowed(u, "mgt.checks")) return no(403, "FORBIDDEN", FORBIDDEN);
  const cadence = (c: string) => CADENCES.indexOf(c as (typeof CADENCES)[number]);
  return ok({
    opChecks: [...store().opChecks].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map(toOpCheck),
    monitoring: [...store().monitoring].sort((a, b) => cadence(a.cadence) - cadence(b.cadence) || a.ref.localeCompare(b.ref)).map(toMonitoring),
    actions: [...store().actions].sort((a, b) => Number(a.ref) - Number(b.ref) || a.ref.localeCompare(b.ref)).map(toAction),
    canEdit: allowed(u, "mgt.checks"),
    people: people(),
  });
}

export function updateOpCheck(u: StaffRecord, id: string, b: Partial<OpCheckUpdate>): Result<OpCheck> {
  if (!allowed(u, "mgt.checks")) return no(403, "FORBIDDEN", FORBIDDEN);
  const c = store().opChecks.find((x) => x.id === id);
  if (!c) return no(404, "NOT_FOUND", "That check no longer exists.");
  const fields: Record<string, string[]> = {};
  if (!isStatus(b.status)) fields.status = ["Choose the status"];
  if (b.completedOn && !isDate(b.completedOn)) fields.completedOn = ["Choose the date it was done"];
  if (b.status === "complete" && !b.completedOn) fields.completedOn = ["Choose the date it was done"];
  if (b.status === "complete" && !clean(b.verifiedBy, 80)) fields.verifiedBy = ["Who checked it?"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  const before = { status: c.status };
  Object.assign(c, { status: b.status, completedOn: b.completedOn || null, evidence: clean(b.evidence, 1000), verifiedBy: clean(b.verifiedBy, 80) });
  audit(u.id, "mgt.check.update", c.id, { before, after: { status: c.status } });
  return ok(toOpCheck(c));
}

export function updateMonitoring(u: StaffRecord, id: string, b: Partial<MonitoringUpdate>): Result<MonitoringItem> {
  if (!allowed(u, "mgt.checks")) return no(403, "FORBIDDEN", FORBIDDEN);
  const m = store().monitoring.find((x) => x.id === id);
  if (!m) return no(404, "NOT_FOUND", "That item no longer exists.");
  if (!isStatus(b.status)) return no(422, "VALIDATION_FAILED", "Choose the status", { status: ["Choose the status"] });
  const before = { status: m.status };
  Object.assign(m, { status: b.status, actual: clean(b.actual, 200), evidence: clean(b.evidence, 1000), corrective: clean(b.corrective, 1000) });
  audit(u.id, "mgt.monitoring.update", m.id, { before, after: { status: m.status } });
  return ok(toMonitoring(m));
}

function validateAction(b: Partial<ActionForm>): Result<ActionForm> {
  const fields: Record<string, string[]> = {};
  const issue = clean(b.issue, 500);
  if (issue.length < 3) fields.issue = ["Describe the issue or risk"];
  if (b.ownerId && !db.staff.some((s) => s.id === b.ownerId)) fields.ownerId = ["Choose a person"];
  if (b.due && !isDate(b.due)) fields.due = ["Choose a date"];
  if (!isStatus(b.status)) fields.status = ["Choose the status"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  return ok({ ownerId: b.ownerId || null, issue, rootCause: clean(b.rootCause, 500), corrective: clean(b.corrective, 1000), due: b.due || null, status: b.status as TrackStatus, evidence: clean(b.evidence, 1000) });
}

export function createAction(u: StaffRecord, b: Partial<ActionForm>): Result<ActionItem> {
  if (!allowed(u, "mgt.checks")) return no(403, "FORBIDDEN", FORBIDDEN);
  const v = validateAction(b);
  if (!v.ok) return v;
  const ref = String(++store().seqAction);
  const rec: ActionRecord = { id: `ac-${crypto.randomUUID().slice(0, 8)}`, ref, ...v.body, ownerText: nameOf(v.body.ownerId) ?? "" };
  store().actions.push(rec);
  audit(u.id, "mgt.action.create", rec.id, { after: { issue: rec.issue } });
  return ok(toAction(rec), 201);
}

export function updateAction(u: StaffRecord, id: string, b: Partial<ActionForm>): Result<ActionItem> {
  if (!allowed(u, "mgt.checks")) return no(403, "FORBIDDEN", FORBIDDEN);
  const rec = store().actions.find((a) => a.id === id);
  if (!rec) return no(404, "NOT_FOUND", "That action no longer exists.");
  const v = validateAction(b);
  if (!v.ok) return v;
  const before = { status: rec.status };
  Object.assign(rec, v.body, { ownerText: nameOf(v.body.ownerId) ?? rec.ownerText });
  audit(u.id, "mgt.action.update", rec.id, { before, after: { status: rec.status } });
  return ok(toAction(rec));
}

export function deleteAction(u: StaffRecord, id: string): Result<{ deleted: true }> {
  if (!allowed(u, "mgt.checks")) return no(403, "FORBIDDEN", FORBIDDEN);
  const rec = store().actions.find((a) => a.id === id);
  if (!rec) return no(404, "NOT_FOUND", "That action no longer exists.");
  store().actions = store().actions.filter((a) => a.id !== id);
  audit(u.id, "mgt.action.delete", id, { before: { issue: rec.issue } });
  return ok({ deleted: true });
}

/* ============================================================ scheduled asset checks */

export const toScheduled = (s: ScheduledCheckRecord): ScheduledCheck => ({ id: s.id, name: s.name, due: s.due, category: s.category, team: s.team, auditId: s.auditId });

export function listScheduledChecks(u: StaffRecord): Result<{ items: ScheduledCheck[] }> {
  if (!(allowed(u, "mgt.assets") || allowed(u, "mgt.all"))) return no(403, "FORBIDDEN", FORBIDDEN);
  return ok({ items: [...store().scheduledChecks].sort((a, b) => a.due.localeCompare(b.due)).map(toScheduled) });
}
