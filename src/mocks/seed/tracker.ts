import type { Cadence, ImportTarget, KpiRule, NameMatch, Scorecard, SheetPlan, TrackStatus } from "@/features/mgt/tracker-types";
import type { Cell } from "../import-parse";

/**
 * Seed data for the 2027 management tracker pages: a sample of what the
 * master workbook holds, so every page shows rows before anyone imports it.
 * Every record carries the import that made it (`importId`), so an import can be undone.
 */

const DAY = 86_400_000;
const day = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

export type FacilityRecord = { id: string; name: string; type: string; departmentId: string | null; createdAt: string; importId?: string };
export type KpiRecord = {
  id: string;
  scorecard: Scorecard;
  kra: string;
  resultArea: string;
  weight: number | null;
  indicator: string;
  quarter: 1 | 2 | 3 | 4;
  target: string;
  rule: KpiRule;
  numericTarget: number | null;
  actual: number | null;
  evidence: string;
  override: number | null;
  corrective: string;
  source: string;
  importId?: string;
};
export type ProcessRecord = {
  id: string;
  process: string;
  accountableId: string | null;
  accountableText: string;
  approvalMonth: string;
  implementationMonth: string;
  approvalStatus: TrackStatus;
  implementationStatus: TrackStatus;
  evidence: string;
  importId?: string;
};
export type OpCheckRecord = { id: string; dueDate: string; category: string; check: string; deadline: string; team: string; status: TrackStatus; completedOn: string | null; evidence: string; verifiedBy: string; importId?: string };
export type ActionRecord = { id: string; ref: string; ownerId: string | null; ownerText: string; issue: string; rootCause: string; corrective: string; due: string | null; status: TrackStatus; evidence: string; importId?: string };
export type MonitoringRecord = { id: string; ref: string; cadence: Cadence; ownerId: string | null; ownerText: string; trackable: string; standard: string; source: string; status: TrackStatus; actual: string; evidence: string; corrective: string; importId?: string };
export type ScheduledCheckRecord = { id: string; name: string; due: string; category: string; team: string; auditId: string | null; entryId: string | null; importId?: string };

const facilities = (): FacilityRecord[] =>
  (
    [
      ["Main auditorium", "Worship space", "d-facilities"],
      ["Fellowship hall", "Hall", "d-facilities"],
      ["Children's church", "Classroom", "d-children"],
      ["Church office", "Office", "d-office"],
      ["Car park", "Parking", "d-facilities"],
      ["Kitchen", "Kitchen", "d-welfare"],
      ["Media room", "Media", "d-media"],
      ["Grounds", "Outdoor", "d-facilities"],
    ] as const
  ).map(([name, type, departmentId], i) => ({ id: `fa-${i + 1}`, name, type, departmentId, createdAt: new Date(Date.now() - (300 - i) * DAY).toISOString() }));

/** A few indicators from each scorecard (COO KPIs, Admin KPIs, Services KPIs), Q1 and Q2. */
function kpis(): KpiRecord[] {
  const rows: [Scorecard, string, string, number, string, KpiRule, string, number | null, number | null, string][] = [
    ["coo", "A1", "Operational leadership and strategic execution", 15, "Operational deliverables on time", "Higher", "85%", 85, 88, "Q1 operational review minutes"],
    ["coo", "A2", "Process transformation", 20, "SOPs approved (cumulative)", "Higher", "8/13", 8, 6, "SOP register, March"],
    ["coo", "A3", "Audit readiness", 15, "Audit readiness by March 31", "Milestone", "Ready Mar 31", null, 90, "Auditor's checklist"],
    ["coo", "A4", "Risk and compliance", 10, "Critical compliance breaches", "Zero", "0", 0, 0, "Compliance log"],
    ["admin", "B1", "Office administration and service delivery", 15, "Administrative requests completed within SLA", "Higher", "90%", 90, 93, "Request log, Q1"],
    ["admin", "B2", "Records and correspondence", 20, "Priority archive digitised (cumulative)", "Higher", "20%", 20, null, ""],
    ["admin", "B3", "Membership records", 15, "New members entered within 2 business days", "Higher", "95%", 95, 97, "Membership database report"],
    ["services", "C1", "Offering and donation posting", 25, "Records posted within SLA", "Higher", "95%", 95, 100, "Posting log"],
    ["services", "C2", "Facilities and maintenance", 20, "Open facility defects older than 30 days", "Lower", "5", 5, 3, "Facility walk reports"],
    ["services", "C3", "Vendor and stock control", 15, "Stock counts completed on schedule", "Higher", "100%", 100, 80, "Stock count sheets"],
  ];
  const out: KpiRecord[] = [];
  for (const [scorecard, kra, resultArea, weight, indicator, rule, target, numericTarget, actual, evidence] of rows) {
    for (const quarter of [1, 2] as const) {
      out.push({
        id: `kpi-${out.length + 1}`,
        scorecard,
        kra,
        resultArea,
        weight,
        indicator,
        quarter,
        target,
        rule,
        numericTarget,
        // Q1 has results; Q2 is still to come.
        actual: quarter === 1 ? actual : null,
        evidence: quarter === 1 ? evidence : "",
        override: null,
        corrective: quarter === 1 && kra === "C3" ? "Second count team for the welfare store from April" : "",
        source: `Manual p. ${scorecard === "coo" ? 2 : scorecard === "admin" ? 7 : 11}`,
      });
    }
  }
  return out;
}

const processes = (): ProcessRecord[] =>
  (
    [
      ["Offering and donation posting and database management", "January", "January", "complete", "in_progress", "Approved SOP v1, 9 Jan"],
      ["Incoming correspondence", "January", "February", "complete", "not_started", "Approved SOP v1, 16 Jan"],
      ["Audit readiness", "January", "February", "in_progress", "not_started", ""],
      ["First-time guest management", "February", "March", "not_started", "not_started", ""],
      ["Asset register and transfers", "March", "April", "not_started", "not_started", ""],
    ] as const
  ).map(([process, approvalMonth, implementationMonth, approvalStatus, implementationStatus, evidence], i) => ({
    id: `pr-${i + 1}`,
    process,
    accountableId: "u51",
    accountableText: "COO",
    approvalMonth,
    implementationMonth,
    approvalStatus,
    implementationStatus,
    evidence,
  }));

const opChecks = (): OpCheckRecord[] =>
  (
    [
      [-3, "Facility walk", "Conduct routine facility walk; document defects and corrective actions.", "End of day", "Facilities / Operations", "complete", -3, "Two loose tiles in the fellowship hall; logged", "Ngozi Uche"],
      [-2, "Website", "Check church website availability, key pages and functionality; log issues.", "End of day", "IT / Media", "complete", -2, "All pages up", "Kola Ibrahim"],
      [-1, "Equipment shutdown", "All equipment turned off by 5:00 PM; exclude essential systems.", "5:00 PM", "Technical / Facilities", "blocked", null, "Media room amplifier left on; reminder sent", ""],
      [0, "Website", "Check church website availability, key pages and functionality; log issues.", "End of day", "IT / Media", "not_started", null, "", ""],
      [2, "Church calendar", "Confirm the week's church calendar is published and correct.", "End of day", "Administration", "not_started", null, "", ""],
      [4, "Offering and donation", "Post the Sunday offering and donations; reconcile with the count sheet.", "End of day", "Finance", "not_started", null, "", ""],
      [11, "Staff records", "Review staff records for changes, leave and expiring documents.", "End of day", "Administration / HR", "not_started", null, "", ""],
    ] as const
  ).map(([d, category, check, deadline, team, status, done, evidence, verifiedBy], i) => ({
    id: `oc-${i + 1}`,
    dueDate: day(d),
    category,
    check,
    deadline,
    team,
    status,
    completedOn: done === null ? null : day(done),
    evidence,
    verifiedBy,
  }));

const actions = (): ActionRecord[] => [
  { id: "ac-1", ref: "1", ownerId: "u51", ownerText: "COO", issue: "Departmental weekly reports arrive after Friday", rootCause: "No reminder before the deadline", corrective: "Calendar reminder to every HOD each Thursday at 4 PM", due: day(7), status: "in_progress", evidence: "" },
  { id: "ac-2", ref: "2", ownerId: "u52", ownerText: "Ngozi Uche", issue: "Equipment left on after services", rootCause: "No shutdown checklist at the media desk", corrective: "Laminated shutdown checklist at the desk; check at 5 PM", due: day(3), status: "not_started", evidence: "" },
  { id: "ac-3", ref: "3", ownerId: "u04", ownerText: "Admin", issue: "Membership entries take more than 2 business days", rootCause: "One person enters every form", corrective: "Second trained person on Mondays", due: day(-5), status: "complete", evidence: "Turnaround 1.4 days in the last month" },
];

function monitoring(): MonitoringRecord[] {
  const rows: [Cadence, string, string | null, string, string, string, string, TrackStatus][] = [
    ["Daily", "01-001", "u04", "Admin", "Official inbox review (working days)", "", "Manual pp. 7–10, 16–17", "in_progress"],
    ["Daily", "01-002", "u04", "Admin", "Acknowledge actionable correspondence", "", "Manual pp. 7–10, 16–17", "in_progress"],
    ["Weekly", "02-001", "u51", "COO", "Conduct operational review", "", "Manual pp. 2–5, 21", "complete"],
    ["Monthly", "03-002", "u51", "COO", "Submit consolidated report — fifth business day following month", "", "Manual pp. 3–5, 17, 21–22", "not_started"],
    ["Quarterly", "04-002", "u51", "COO", "Staff performance reviews — 100%", "", "Manual pp. 3–5", "not_started"],
    ["SLA", "05-001", "u04", "Admin", "Routine correspondence acknowledgment", "1 business day", "Manual pp. 16–17", "complete"],
    ["SLA", "05-003", "u04", "Admin", "New membership entry", "2 business days", "Manual pp. 16–17", "in_progress"],
    ["Annual milestone", "06-001", "u51", "COO", "January alignment and baselines", "Jan 31", "Manual pp. 1–5, 17–18, 21–23", "not_started"],
    ["Compliance", "08-001", "u04", "Admin", "Critical correspondence missed", "0", "Manual pp. 7–10", "complete"],
    ["Major event", "09-001", null, "COO / Admin / GSM", "21st Anniversary", "Per approved calendar", "Manual pp. 23", "not_started"],
  ];
  return rows.map(([cadence, ref, ownerId, ownerText, trackable, standard, source, status], i) => ({
    id: `mo-${i + 1}`,
    ref,
    cadence,
    ownerId,
    ownerText,
    trackable,
    standard,
    source,
    status,
    actual: status === "complete" ? "On time" : "",
    evidence: status === "complete" ? "Weekly log" : "",
    corrective: "",
  }));
}

const scheduledChecks = (): ScheduledCheckRecord[] => [
  { id: "sc-1", name: "Quarterly asset register reconciliation", due: day(45), category: "Asset register", team: "Facilities / Administration", auditId: null, entryId: null },
];

export function seedTracker() {
  return {
    facilities: facilities(),
    kpis: kpis(),
    processes: processes(),
    opChecks: opChecks(),
    actions: actions(),
    monitoring: monitoring(),
    scheduledChecks: scheduledChecks(),
    seqAction: 3,
  };
}

/* ----------------------------------------------------------------- imports */


export type TrackerCollection = "facilities" | "kpis" | "processes" | "opChecks" | "actions" | "monitoring" | "scheduledChecks" | "assets" | "entries" | "audits" | "places";
/** What an import changed, so it can be undone: records it made, records it changed (with their values before), people it invited. */
export type UndoLog = { created: { collection: TrackerCollection; id: string }[]; updated: { collection: TrackerCollection; id: string; before: unknown }[]; users: string[] };
export type MgtImportRecord = {
  id: string;
  fileName: string;
  fileSize: number;
  byId: string;
  createdAt: string;
  status: "review" | "imported" | "undone" | "discarded";
  year: number;
  raw: { name: string; data: Cell[][] }[];
  plans: SheetPlan[];
  names: NameMatch[];
  importedAt: string | null;
  undoneAt: string | null;
  result: { created: number; updated: number; skipped: number; problems: number; byTarget: { target: ImportTarget; created: number; updated: number }[] } | null;
  undo: UndoLog | null;
};
