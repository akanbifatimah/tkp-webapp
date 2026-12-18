/**
 * The 2027 management tracker in TKP Hub (review, 18 Dec 2026): Facilities,
 * KPIs, the Process Register, operational checks, monitoring and the action
 * log, and the import that fills them from TKP_2027_Management_Tracker_Master.xlsx.
 */

/* ------------------------------------------------------------ status */

export type TrackStatus = "not_started" | "in_progress" | "complete" | "blocked" | "na";
export const TRACK_STATUSES: TrackStatus[] = ["not_started", "in_progress", "complete", "blocked", "na"];
export const TRACK_STATUS_LABEL: Record<TrackStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  complete: "Complete",
  blocked: "Blocked",
  na: "Not applicable",
};

/** The status words the tracker and people use. Unknown words are a problem on the row. */
export function parseTrackStatus(raw: string): TrackStatus | null {
  const s = raw.trim().toLowerCase().replace(/[^a-z/ ]/g, "");
  if (!s || s === "not started" || s === "notstarted" || s === "open" || s === "to do" || s === "todo" || s === "pending") return "not_started";
  if (s === "in progress" || s === "inprogress" || s === "started" || s === "ongoing" || s === "on track" || s === "at risk") return "in_progress";
  if (s === "complete" || s === "completed" || s === "done" || s === "closed" || s === "approved" || s === "implemented") return "complete";
  if (s === "blocked" || s === "on hold" || s === "delayed" || s === "overdue" || s === "off track") return "blocked";
  if (s === "na" || s === "n/a" || s === "not applicable") return "na";
  return null;
}

/* ------------------------------------------------------------ Facilities */

export const FACILITY_TYPES = ["Worship space", "Hall", "Office", "Classroom", "Storage", "Kitchen", "Media", "Outdoor", "Parking", "Other"];
export type Facility = { id: string; name: string; type: string; departmentId: string | null; departmentName: string | null; assets: number; createdAt: string };
export type FacilityForm = { name: string; type: string; departmentId: string | null };

/* ------------------------------------------------------------ KPIs */

export type Scorecard = "coo" | "admin" | "services";
export const SCORECARDS: Scorecard[] = ["coo", "admin", "services"];
export const SCORECARD_LABEL: Record<Scorecard, string> = { coo: "COO", admin: "Admin", services: "Services" };
export type KpiRule = "Higher" | "Lower" | "Zero" | "Milestone" | "N/A";
export const KPI_RULES: KpiRule[] = ["Higher", "Lower", "Zero", "Milestone", "N/A"];
export const KPI_RULE_HINT: Record<KpiRule, string> = {
  Higher: "Higher is better: actual ÷ target, capped at 100",
  Lower: "Lower is better: 100 at or under the limit; above it needs an approved score",
  Zero: "Zero tolerance: 100 when the actual is 0, otherwise 0",
  Milestone: "Milestone: the acceptance score, 0 to 100",
  "N/A": "Not scored",
};

export type Kpi = {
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
  score: number | null;
  scoreNote: string;
};
export type KpiUpdate = { actual: number | null; evidence: string; override: number | null; corrective: string };

/**
 * The tracker's scoring (Start here › Scoring and Missing evidence): no score
 * until the actual and its evidence are in; an approved override wins.
 */
export function kpiScore(k: Pick<Kpi, "rule" | "numericTarget" | "actual" | "evidence" | "override">): { score: number | null; note: string } {
  if (k.rule === "N/A") return { score: null, note: "Not scored" };
  if (k.override !== null) return { score: Math.max(0, Math.min(100, k.override)), note: "Approved override" };
  if (k.actual === null || !k.evidence.trim()) return { score: null, note: "Waiting for the actual and its evidence" };
  const a = k.actual;
  const t = k.numericTarget;
  switch (k.rule) {
    case "Higher":
      if (t === null || t <= 0) return { score: a > 0 ? 100 : 0, note: "Higher is better" };
      return { score: Math.min(100, Math.round((a / t) * 100)), note: "Higher is better" };
    case "Zero":
      return { score: a === 0 ? 100 : 0, note: "Zero tolerance" };
    case "Lower":
      if (t === null || a <= t) return { score: 100, note: "At or under the limit" };
      return { score: null, note: "Above the limit: needs an approved score" };
    case "Milestone":
      return { score: Math.max(0, Math.min(100, Math.round(a))), note: "Milestone acceptance score" };
  }
}

/** One quarter of a scorecard: the weighted score once every applicable indicator is scored (Start here › Missing evidence). */
export function quarterSummary(items: Kpi[], quarter: number): { scored: number; total: number; weighted: number | null } {
  const rows = items.filter((k) => k.quarter === quarter && k.rule !== "N/A");
  const scored = rows.filter((k) => k.score !== null).length;
  if (!rows.length || scored < rows.length) return { scored, total: rows.length, weighted: null };
  const byKra = new Map<string, { weight: number; scores: number[] }>();
  for (const k of rows) {
    const e = byKra.get(k.kra) ?? { weight: k.weight ?? 0, scores: [] };
    e.scores.push(k.score!);
    byKra.set(k.kra, e);
  }
  let sum = 0;
  let weights = 0;
  for (const { weight, scores } of byKra.values()) {
    sum += weight * (scores.reduce((a, b) => a + b, 0) / scores.length);
    weights += weight;
  }
  return { scored, total: rows.length, weighted: weights ? Math.round(sum / weights) : null };
}

/* ------------------------------------------------------------ Process Register */

export type ProcessItem = {
  id: string;
  process: string;
  accountableId: string | null;
  accountable: string;
  approvalMonth: string;
  implementationMonth: string;
  approvalStatus: TrackStatus;
  implementationStatus: TrackStatus;
  evidence: string;
};
export type ProcessForm = Omit<ProcessItem, "id" | "accountable">;

/* ------------------------------------------------------------ Checks and monitoring */

export type OpCheck = {
  id: string;
  dueDate: string;
  category: string;
  check: string;
  deadline: string;
  team: string;
  status: TrackStatus;
  completedOn: string | null;
  evidence: string;
  verifiedBy: string;
};
export type OpCheckUpdate = { status: TrackStatus; completedOn: string | null; evidence: string; verifiedBy: string };

export type ActionItem = {
  id: string;
  ref: string;
  ownerId: string | null;
  owner: string;
  issue: string;
  rootCause: string;
  corrective: string;
  due: string | null;
  status: TrackStatus;
  evidence: string;
};
export type ActionForm = { ownerId: string | null; issue: string; rootCause: string; corrective: string; due: string | null; status: TrackStatus; evidence: string };

export const CADENCES = ["Daily", "Weekly", "Monthly", "Quarterly", "SLA", "Annual milestone", "Annual total", "Compliance", "Major event", "Dashboard area"] as const;
export type Cadence = (typeof CADENCES)[number];
/** Sheet name (or a Cadence cell) → cadence. */
export function parseCadence(raw: string): Cadence | null {
  const s = raw.trim().toLowerCase();
  if (s.startsWith("daily")) return "Daily";
  if (s.startsWith("weekly")) return "Weekly";
  if (s.startsWith("monthly")) return "Monthly";
  if (s.startsWith("quarterly")) return "Quarterly";
  if (s.startsWith("sla")) return "SLA";
  if (s.startsWith("annual milestone")) return "Annual milestone";
  if (s.startsWith("annual total")) return "Annual total";
  if (s.startsWith("compliance")) return "Compliance";
  if (s.startsWith("major event")) return "Major event";
  if (s.includes("dashboard area")) return "Dashboard area";
  return null;
}

export type MonitoringItem = {
  id: string;
  ref: string;
  cadence: Cadence;
  ownerId: string | null;
  owner: string;
  trackable: string;
  standard: string;
  source: string;
  status: TrackStatus;
  actual: string;
  evidence: string;
  corrective: string;
};
export type MonitoringUpdate = { status: TrackStatus; actual: string; evidence: string; corrective: string };

/** Asset checks planned ahead (Operational checks › Asset register and Audit readiness rows). */
export type ScheduledCheck = { id: string; name: string; due: string; category: string; team: string; auditId: string | null };

export type ChecksResponse = { opChecks: OpCheck[]; monitoring: MonitoringItem[]; actions: ActionItem[]; canEdit: boolean; people: { id: string; name: string }[] };

/* ------------------------------------------------------------ the tracker on a task */

export type TrackerKind = "weekly" | "monthly" | "readiness";
export const TRACKER_LABEL: Record<TrackerKind, string> = { weekly: "Weekly tracker", monthly: "Monthly tracker", readiness: "January readiness" };
export type TaskTracker = { kind: TrackerKind; period: string; owner: string; goals: string; results: string; trackStatus: TrackStatus; evidence: string; nextAction: string };

/* ------------------------------------------------------------ import */

export type ImportTarget =
  | "users"
  | "facilities"
  | "assets"
  | "kpis"
  | "processes"
  | "weekly"
  | "monthly"
  | "readiness"
  | "keyDates"
  | "opChecks"
  | "actions"
  | "monitoring"
  | "assetChecks";

export type ImportFieldDef = { key: string; label: string; required?: boolean; aliases?: string[] };
export type TargetDef = { label: string; step: 1 | 2 | 3; lands: string; fields: ImportFieldDef[]; example: string[] };

/** What each kind of row needs, in the tracker's own column names. Step = the suggested import order. */
export const IMPORT_TARGETS: Record<ImportTarget, TargetDef> = {
  users: {
    label: "Users",
    step: 1,
    lands: "User Management › Users and roles (each person gets an invitation)",
    fields: [
      { key: "name", label: "Name", required: true, aliases: ["full name"] },
      { key: "email", label: "Email", required: true, aliases: ["email address"] },
      { key: "department", label: "Department" },
      { key: "role", label: "Role", required: true, aliases: ["roles"] },
    ],
    example: ["Tunde Alemeru", "tunde.alemeru@tkp.example", "Administration", "COO"],
  },
  facilities: {
    label: "Facilities",
    step: 1,
    lands: "Management 360 › Facilities (also the “To where” list for moving assets)",
    fields: [
      { key: "name", label: "Facility name", required: true, aliases: ["facility", "name"] },
      { key: "type", label: "Type" },
      { key: "department", label: "Department" },
    ],
    example: ["Main auditorium", "Worship space", "Facilities"],
  },
  assets: {
    label: "Assets",
    step: 1,
    lands: "Management 360 › Asset Register",
    fields: [
      { key: "tag", label: "Tag", required: true, aliases: ["asset tag"] },
      { key: "name", label: "Asset name", required: true, aliases: ["asset", "name"] },
      { key: "department", label: "Department" },
      { key: "location", label: "Location", required: true, aliases: ["facility"] },
      { key: "condition", label: "Condition" },
    ],
    example: ["TKP-0201", "Yamaha keyboard", "Music", "Main auditorium", "Good"],
  },
  kpis: {
    label: "KPIs",
    step: 1,
    lands: "Management 360 › KPIs (COO, Admin and Services tabs; the score is worked out by TKP Hub)",
    fields: [
      { key: "scorecard", label: "Scorecard" },
      { key: "kra", label: "KRA", required: true },
      { key: "resultArea", label: "Result area" },
      { key: "weight", label: "Weight %", aliases: ["weight"] },
      { key: "indicator", label: "Indicator", required: true },
      { key: "quarter", label: "Quarter", required: true },
      { key: "target", label: "Target", aliases: ["official target"] },
      { key: "rule", label: "Rule", required: true },
      { key: "numericTarget", label: "Numeric target" },
      { key: "actual", label: "Actual" },
      { key: "evidence", label: "Evidence", aliases: ["evidence reference"] },
      { key: "override", label: "Approved override" },
      { key: "corrective", label: "Corrective action" },
      { key: "source", label: "Source" },
      { key: "ignoredScore", label: "Score %" },
    ],
    example: ["COO", "A1", "Operational leadership and strategic execution", "15", "Operational deliverables on time", "1", "85%", "Higher", "85", "", "", "", "", "Manual p. 2", ""],
  },
  processes: {
    label: "Process Register",
    step: 1,
    lands: "Management 360 › Operations Reports › Process Register",
    fields: [
      { key: "process", label: "Process", required: true },
      { key: "accountable", label: "Accountable" },
      { key: "approvalMonth", label: "Approval month" },
      { key: "implementationMonth", label: "Implementation month" },
      { key: "approvalStatus", label: "Approval status" },
      { key: "implementationStatus", label: "Implementation status" },
      { key: "evidence", label: "Evidence" },
    ],
    example: ["Incoming correspondence", "Pastor Tunde Alemeru", "January", "February", "Not started", "Not started", ""],
  },
  weekly: {
    label: "Weekly tracker",
    step: 2,
    lands: "Management 360 › Tasks (one task per owner per week, due on the Friday)",
    fields: [
      { key: "week", label: "Week", required: true },
      { key: "due", label: "Friday due", required: true, aliases: ["due"] },
      { key: "owner", label: "Owner", required: true },
      { key: "goals", label: "Recurring goals", required: true, aliases: ["goals"] },
      { key: "results", label: "Actual / results", aliases: ["actual", "results"] },
      { key: "status", label: "Status" },
      { key: "evidence", label: "Evidence" },
      { key: "nextAction", label: "Next action" },
    ],
    example: ["1", "2027-01-01", "Pastor Tunde Alemeru", "Lead operational review; track SOPs, audit, risks", "", "Not started", "", ""],
  },
  monthly: {
    label: "Monthly tracker",
    step: 2,
    lands: "Management 360 › Tasks (one task per owner per month, due at the month's end)",
    fields: [
      { key: "month", label: "Month", required: true },
      { key: "owner", label: "Owner", required: true },
      { key: "goals", label: "Proposed goals", required: true, aliases: ["goals"] },
      { key: "results", label: "Actual / results", aliases: ["actual", "results"] },
      { key: "status", label: "Status" },
      { key: "evidence", label: "Evidence" },
      { key: "nextAction", label: "Corrective action", aliases: ["next action"] },
    ],
    example: ["January", "Pastor Tunde Alemeru", "3 SOPs approved; 1 implemented", "", "Not started", "", ""],
  },
  readiness: {
    label: "January readiness",
    step: 2,
    lands: "Management 360 › Tasks",
    fields: [
      { key: "owner", label: "Owner", required: true },
      { key: "deliverable", label: "Deliverable", required: true },
      { key: "due", label: "Due", required: true },
      { key: "status", label: "Status" },
      { key: "evidence", label: "Evidence" },
      { key: "nextAction", label: "Next action" },
    ],
    example: ["Pastor Tunde Alemeru", "Approved operational strategy and workplan", "2027-01-31", "Not started", "", ""],
  },
  keyDates: {
    label: "Key dates",
    step: 2,
    lands: "Management 360 › TKP 360 Calendar (a date, or a repeat such as Every Friday)",
    fields: [
      { key: "when", label: "Date / cadence", required: true, aliases: ["date", "cadence"] },
      { key: "deliverable", label: "Deliverable", required: true },
    ],
    example: ["Every Friday", "Departmental weekly reports"],
  },
  opChecks: {
    label: "Operational checks",
    step: 3,
    lands: "Management 360 › Checks and Monitoring (Asset register and Audit readiness rows become scheduled asset checks)",
    fields: [
      { key: "due", label: "Due date", required: true },
      { key: "category", label: "Category", required: true },
      { key: "check", label: "Required check", required: true },
      { key: "deadline", label: "Deadline" },
      { key: "team", label: "Responsible team" },
      { key: "status", label: "Status" },
      { key: "completedOn", label: "Actual completion" },
      { key: "evidence", label: "Evidence / exceptions", aliases: ["evidence"] },
      { key: "verifiedBy", label: "Verified by" },
      { key: "ignoredDay", label: "Day" },
    ],
    example: ["2027-01-01", "Facility walk", "Conduct routine facility walk; document defects and corrective actions.", "End of day", "Facilities / Operations", "Not started", "", "", "", "Friday"],
  },
  actions: {
    label: "Action log",
    step: 3,
    lands: "Management 360 › Checks and Monitoring › Action log",
    fields: [
      { key: "ref", label: "ID" },
      { key: "owner", label: "Owner" },
      { key: "issue", label: "Issue / risk", required: true, aliases: ["issue", "risk"] },
      { key: "rootCause", label: "Root cause" },
      { key: "corrective", label: "Corrective action" },
      { key: "due", label: "Due" },
      { key: "status", label: "Status" },
      { key: "evidence", label: "Evidence" },
    ],
    example: ["1", "COO", "Late departmental reports", "No reminder", "Calendar reminder every Thursday", "2027-02-01", "Not started", ""],
  },
  monitoring: {
    label: "Monitoring items",
    step: 3,
    lands: "Management 360 › Checks and Monitoring › Monitoring",
    fields: [
      { key: "cadence", label: "Cadence" },
      { key: "ref", label: "ID", required: true },
      { key: "owner", label: "Owner" },
      { key: "trackable", label: "Trackable", required: true },
      { key: "standard", label: "Standard / deadline", aliases: ["standard", "deadline"] },
      { key: "source", label: "Source" },
      { key: "status", label: "Status" },
      { key: "actual", label: "Actual / date", aliases: ["actual"] },
      { key: "evidence", label: "Evidence / notes", aliases: ["evidence"] },
      { key: "corrective", label: "Corrective action / due", aliases: ["corrective action"] },
    ],
    example: ["Daily", "01-001", "Admin", "Official inbox review (working days)", "", "Manual pp. 7–10", "Not started", "", "", ""],
  },
  assetChecks: {
    label: "Asset check results",
    step: 3,
    lands: "Management 360 › Asset Register › Asset check (a past check, by its name)",
    fields: [
      { key: "checkName", label: "Check name", required: true, aliases: ["check"] },
      { key: "tag", label: "Tag", required: true },
      { key: "asset", label: "Asset" },
      { key: "recordedAt", label: "Recorded at", aliases: ["date"] },
      { key: "result", label: "Result", required: true },
      { key: "checkedBy", label: "Checked by" },
      { key: "notes", label: "Notes" },
    ],
    example: ["2026 year-end asset check", "TKP-0101", "Sound desk", "2026-12-15", "Found", "Funmi Lawal", ""],
  },
};
export const IMPORT_ORDER: ImportTarget[] = ["users", "facilities", "assets", "kpis", "processes", "weekly", "monthly", "readiness", "keyDates", "opChecks", "actions", "monitoring", "assetChecks"];
export const STEP_LABEL: Record<1 | 2 | 3, string> = {
  1: "Users, Facilities, Assets, KPIs and the Process Register",
  2: "Tasks and the calendar",
  3: "Checks, monitoring and the action log",
};

/** A sheet and where its rows go. `target: null` = not imported, with the reason. */
export type SheetPlan = { sheet: string; rows: number; target: ImportTarget | null; reason: string | null; columns: { header: string; field: string | null }[]; missing: string[] };
export type NameKind = "person" | "department" | "facility";
/** A name from the file and what it is matched to: a person or department id, a facility name, "new" (a facility to add) or null. */
export type NameMatch = { kind: NameKind; text: string; uses: number; match: string | null; suggested: boolean };
export type RowStatus = "new" | "update" | "same" | "error";
export type PreviewRow = { id: string; sheet: string; rowNo: number; target: ImportTarget; label: string; status: RowStatus; message: string; detail: [string, string][] };
export type ImportCountsByStatus = Record<RowStatus, number>;
export type MgtImportJob = {
  id: string;
  fileName: string;
  fileSize: number;
  status: "review" | "imported" | "undone" | "discarded";
  createdAt: string;
  createdBy: string;
  importedAt: string | null;
  undoneAt: string | null;
  undoUntil: string | null;
  year: number;
  sheets: SheetPlan[];
  names: NameMatch[];
  rows: PreviewRow[];
  counts: ImportCountsByStatus;
  byTarget: { target: ImportTarget; counts: ImportCountsByStatus }[];
  result: { created: number; updated: number; skipped: number; problems: number; byTarget: { target: ImportTarget; created: number; updated: number }[] } | null;
  canUndo: boolean;
  /** What a name can be matched to. */
  options: { people: { id: string; name: string }[]; departments: { id: string; name: string }[]; facilities: string[]; newUsers: { value: string; label: string }[] };
};
export type MgtImportListItem = Pick<MgtImportJob, "id" | "fileName" | "status" | "createdAt" | "createdBy" | "importedAt" | "undoUntil" | "canUndo" | "counts" | "result">;
export type MgtImportPatch = { sheets?: { sheet: string; target: ImportTarget | null }[]; names?: { kind: NameKind; text: string; match: string | null }[]; year?: number };
