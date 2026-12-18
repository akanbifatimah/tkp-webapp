import { describe, expect, it } from "vitest";
import { kpiScore, quarterSummary, type Kpi } from "@/features/mgt/tracker-types";
import type { Result } from "./connect-api";
import { db } from "./db";
import type { Cell, RawSheet } from "./import-parse";
import { analyseMgtImport, commitMgtImport, discardMgtImport, getMgtImport, patchMgtImport, undoMgtImport } from "./mgt-import";
import { getAudits, listPlaces, startAudit } from "./mgt-more-api";
import { createFacility, deleteFacility, listKpis, updateKpi } from "./mgt-tracker-api";

/** The management tracker import (review, 18 Dec 2026), on a small workbook laid out like TKP_2027_Management_Tracker_Master.xlsx. */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const SUPER = "u50"; // Adaeze, Super Admin
const COO = "u51"; // Victor, TKP 360 Admin
const HOD = "u52";
const body = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${JSON.stringify(r.fields ?? {})}`);
  return r.body;
};
const code = (r: Result<unknown>) => (r.ok ? null : r.code);

/** A sheet with the tracker's title row, a blank row, then the header. */
const sheet = (name: string, header: string[], rows: Cell[][], title = `${name.toUpperCase()}  |  TKP 2027`): RawSheet => ({ name, data: [[title], [], header, ...rows] });

const workbook = (): RawSheet[] => [
  sheet("Start here", ["Topic", "Instructions"], [["Purpose", "2027 management tracker"]]),
  sheet("Users", ["Name", "Email", "Department", "Role"], [
    ["Bayo Adekunle", "bayo.adekunle@tkp.example", "Church Office", "Church Admin"],
    ["Omowunmi Adefila", "omowunmi@tkp.example", "Facilities", "Staff"],
    ["Prince", "prince@tkp.example", "", "Staff"],
  ]),
  sheet("Facilities", ["Facility name", "Type", "Department"], [
    ["Youth hall", "Hall", "Facilities"],
    ["Main auditorium", "Worship space", "Facilities"],
  ]),
  sheet("Assets", ["Tag", "Asset name", "Department", "Location", "Condition"], [
    ["TKP-9001", "Projector", "Media", "Youth hall", "Good"],
    ["TKP-9002", "Drum kit", "Music", "Prayer garden", "Used"],
    ["TKP-9003", "Chairs", "", "Youth hall", "Broken"],
  ]),
  sheet("COO KPIs", ["KRA", "Result area", "Weight %", "Indicator", "Quarter", "Official target", "Rule", "Numeric target", "Actual", "Evidence reference", "Approved override", "Score %", "Corrective action", "Source"], [
    ["A1", "Operational leadership", 15, "Deliverables on time", 1, "85%", "Higher", 85, 68, "Q1 report", null, 999, null, "Manual p. 2"],
    ["A1", "Operational leadership", 15, "Deliverables on time", 2, "90%", "Higher", 90, null, null, null, null, null, "Manual p. 2"],
    ["A2", "Compliance", 10, "Critical records lost", 1, "0", "Zero", 0, null, null, null, null, null, "Manual p. 3"],
    ["A3", "Something", 5, "Bad rule", 1, "", "Sometimes", null, null, null, null, null, null, ""],
  ]),
  sheet("A Appraisal", ["KRA", "Quarter", "Weight %", "Required scores", "KRA score", "Weighted score"], [["A1", 1, 15, 5]]),
  sheet("Weekly tracker", ["Week", "Friday due", "Owner", "Recurring goals", "Actual / results", "Status", "Evidence", "Next action"], [
    [1, "2027-01-01", "Bayo Adekunle", "Review inbox and archive; submit report", null, "Not started", null, null],
    [1, "2027-01-01", "COO", "Lead operational review", null, "Not started", null, null],
    [2, "2027-01-08", "Pastor Gbenga Olatunji", "Lead operational review", null, "Sort of", null, null],
  ]),
  sheet("Monthly tracker", ["Month", "Owner", "Proposed goals", "Actual / results", "Status", "Evidence", "Corrective action"], [["February", "Omowunmi Adefila", "20% records digitized", null, "In progress", null, null]]),
  sheet("Key dates", ["Date / cadence", "Deliverable"], [
    ["Every Friday", "Departmental weekly reports"],
    ["Third business day following month", "Departmental monthly reports"],
    ["2027-03-31", "Audit readiness"],
    ["Whenever", "Something vague"],
  ]),
  sheet("Process register", ["Process", "Accountable", "Approval month", "Implementation month", "Approval status", "Implementation status", "Evidence"], [["Visitor follow-up", "Senior Pastor / COO", "March", "April", "Not started", "Not started", null]]),
  sheet("Action log", ["ID", "Owner", "Issue / risk", "Root cause", "Corrective action", "Due", "Status", "Evidence"], [
    [1, null, null, null, null, null, "Not started", null],
    [2, "COO", "Late departmental reports", "No reminder", "Thursday reminder", "2027-02-01", "Not started", null],
  ]),
  sheet("Operational checks", ["Due date", "Day", "Category", "Required check", "Deadline", "Responsible team", "Status", "Actual completion", "Evidence / exceptions", "Verified by", "Category", "Scheduled", "Completed"], [
    ["2027-01-01", "Friday", "Facility walk", "Conduct routine facility walk.", "End of day", "Facilities / Operations", "Not started", null, null, null, "Asset register", 13, 0],
    ["2027-01-04", "Monday", "Asset register", "Reconcile physical assets, tags and location.", "End of day", "Facilities / Administration", "Not started", null, null, null, null, null, null],
  ], "OPERATIONAL CHECKS | TKP 2027"),
  {
    name: "Daily monitoring",
    data: [["TKP 2027 | Daily monitoring"], ["Monitoring cadence is proposed unless expressly stated in the manual."], ["ID", "Owner", "Trackable", "Standard / deadline", "Source", "Status", "Actual / date", "Evidence / notes", "Corrective action / due"], ["01-901", "Admin", "Official inbox review", null, "Manual pp. 7–10", "Not started", null, null, null]],
  },
  sheet("Asset check", ["Check name", "Tag", "Asset", "Recorded at", "Result", "Checked by", "Notes"], [
    ["2025 asset check", "TKP-9001", "Projector", "2026-12-15", "Found", "Bayo Adekunle", null],
    ["2025 asset check", "TKP-9002", "Drum kit", "2026-12-15", "Others", "Bayo Adekunle", "Lent to the youth band"],
    ["2025 asset check", "TKP-0000", "Ghost", "2026-12-15", "Found", null, null],
  ]),
];

const upload = (u = SUPER, sheets = workbook()) => body(analyseMgtImport(user(u), { fileName: "TKP_2027_Management_Tracker_Master.xlsx", fileSize: 120_000, sheets }));
const rowOf = (job: ReturnType<typeof upload>, sheetName: string, rowNo: number) => job.rows.find((r) => r.sheet === sheetName && r.rowNo === rowNo)!;

describe("reading the workbook", () => {
  it("matches each sheet to what it fills, and says why the rest are left out", () => {
    const job = upload();
    const plan = Object.fromEntries(job.sheets.map((s) => [s.sheet, s]));
    expect(job.year).toBe(2027);
    expect(plan["Start here"]!.target).toBeNull();
    expect(plan["A Appraisal"]!.reason).toMatch(/appraisal/i);
    expect(plan["COO KPIs"]!.target).toBe("kpis");
    expect(plan["Weekly tracker"]!.target).toBe("weekly");
    expect(plan["Daily monitoring"]!.target).toBe("monitoring");
    expect(plan["Operational checks"]!.target).toBe("opChecks");
    expect(plan["Asset check"]!.target).toBe("assetChecks");
    // Score % is worked out by TKP Hub; the summary block's second Category is ignored.
    expect(plan["COO KPIs"]!.columns.find((c) => c.header === "Score %")!.field).toBeNull();
    expect(plan["Operational checks"]!.columns.filter((c) => c.field === "category")).toHaveLength(1);
  });

  it("skips the Action log's empty numbered rows", () => {
    const job = upload();
    expect(job.rows.filter((r) => r.sheet === "Action log")).toHaveLength(1);
  });

  it("refuses files it can't use", () => {
    expect(code(analyseMgtImport(user(SUPER), { fileName: "tracker.xlsm", fileSize: 10, sheets: [] }))).toBe("VALIDATION_FAILED");
    expect(code(analyseMgtImport(user(SUPER), { fileName: "notes.csv", fileSize: 10, sheets: [{ name: "CSV", data: [["Hello", "World"], ["a", "b"]] }] }))).toBe("VALIDATION_FAILED");
    expect(code(analyseMgtImport(user(HOD), { fileName: "t.xlsx", fileSize: 10, sheets: workbook() }))).toBe("FORBIDDEN");
  });
});

describe("rows and names", () => {
  it("flags each problem on its row in plain words", () => {
    const job = upload();
    expect(rowOf(job, "Users", 6).message).toBe("Write the first and last name");
    expect(rowOf(job, "Assets", 6).message).toMatch(/^Condition must be/);
    expect(rowOf(job, "COO KPIs", 7).message).toMatch(/^Rule must be one of/);
    expect(rowOf(job, "Weekly tracker", 6).message).toMatch(/^Status must be one of/);
    expect(rowOf(job, "Key dates", 7).message).toMatch(/a repeat such as Every Friday/);
    expect(rowOf(job, "Asset check", 6).message).toMatch(/No asset has the tag TKP-0000/);
  });

  it("suggests a match for each name: people by name or role, new users from the same file, new facilities", () => {
    const job = upload();
    const m = (kind: string, text: string) => job.names.find((n) => n.kind === kind && n.text === text)?.match;
    expect(m("person", "COO")).toBe(COO);
    expect(m("person", "Senior Pastor / COO")).toBe("u03");
    expect(m("person", "Bayo Adekunle")).toBe("new:bayo.adekunle@tkp.example");
    expect(m("person", "Pastor Gbenga Olatunji")).toBeNull();
    expect(m("facility", "Youth hall")).toBe("new");
    expect(m("department", "Facilities")).toBe("d-facilities");
  });

  it("only someone who manages users can add people", () => {
    const job = upload(COO);
    expect(rowOf(job, "Users", 4).message).toMatch(/manages users/);
  });

  it("a sheet can be left out, and a name matched by hand", () => {
    const job = upload();
    const after = body(patchMgtImport(user(SUPER), job.id, { sheets: [{ sheet: "Key dates", target: null }], names: [{ kind: "person", text: "Pastor Gbenga Olatunji", match: COO }] }));
    expect(after.rows.some((r) => r.sheet === "Key dates")).toBe(false);
    expect(after.names.find((n) => n.text === "Pastor Gbenga Olatunji")!.match).toBe(COO);
    expect(code(patchMgtImport(user(SUPER), job.id, { names: [{ kind: "person", text: "COO", match: "nobody" }] }))).toBe("VALIDATION_FAILED");
  });
});

describe("importing, again, and undo", () => {
  it("imports in order, changes nothing the second time, and undoes cleanly", () => {
    const before = { entries: db.mgt.entries.length, assets: db.mgt.assets.length, staff: db.staff.length, kpis: db.mgt.kpis.length, facilities: db.mgt.facilities.length, audits: db.mgt.audits.length };
    const job = upload();
    const done = body(commitMgtImport(user(SUPER), job.id));
    expect(done.status).toBe("imported");
    expect(done.result!.problems).toBe(job.counts.error);

    // Users came first, so Femi's weekly task is his.
    const femi = db.staff.find((s) => s.email === "bayo.adekunle@tkp.example")!;
    expect(femi.roles).toContain("church_admin");
    const task = db.mgt.entries.find((e) => e.tracker?.owner === "Bayo Adekunle" && e.tracker.kind === "weekly")!;
    expect(task.assigneeId).toBe(femi.id);
    expect(task.tracker!.period).toBe("Week 1");
    // A new place from Assets became a facility, and it's on the "To where" list.
    expect(db.mgt.facilities.some((f) => f.name === "Prayer garden")).toBe(true);
    expect(body(listPlaces(user(SUPER))).items).toContain("Prayer garden");
    // Key dates: Every Friday repeats weekly from the first Friday of 2027.
    const friday = db.mgt.entries.find((e) => e.title === "Departmental weekly reports")!;
    expect(friday.repeat).toBe("weekly");
    // The Asset register row is a scheduled asset check; the Facility walk is an operational check.
    expect(db.mgt.scheduledChecks.some((s) => s.due === "2027-01-04")).toBe(true);
    expect(db.mgt.opChecks.some((c) => c.category === "Facility walk" && c.dueDate === "2027-01-01")).toBe(true);
    // Asset check results: a past check by its name, with "Other" and its note.
    const audit = db.mgt.audits.find((a) => a.name === "2025 asset check")!;
    expect(audit.closedAt).not.toBeNull();
    expect(audit.checks.map((c) => c.result).sort()).toEqual(["found", "other"]);

    const again = upload();
    expect(again.counts.new).toBe(0);
    expect(again.counts.update).toBe(0);
    expect(code(commitMgtImport(user(SUPER), again.id))).toBe("NOTHING");
    body(discardMgtImport(user(SUPER), again.id));

    const undone = body(undoMgtImport(user(SUPER), job.id));
    expect(undone.status).toBe("undone");
    expect({ entries: db.mgt.entries.length, assets: db.mgt.assets.length, staff: db.staff.length, kpis: db.mgt.kpis.length, facilities: db.mgt.facilities.length, audits: db.mgt.audits.length }).toEqual(before);
    expect(body(listPlaces(user(SUPER))).items).not.toContain("Prayer garden");
    expect(code(undoMgtImport(user(SUPER), job.id))).toBe("TOO_LATE");
    expect(body(getMgtImport(user(SUPER), job.id)).canUndo).toBe(false);
  });
});

describe("KPI scores", () => {
  const k = (rule: Kpi["rule"], numericTarget: number | null, actual: number | null, evidence = "report", override: number | null = null) => kpiScore({ rule, numericTarget, actual, evidence, override });
  it("follow the tracker's rules: no score without the actual and its evidence; an override wins", () => {
    expect(k("Higher", 85, 68).score).toBe(80);
    expect(k("Higher", 85, 120).score).toBe(100);
    expect(k("Zero", 0, 0).score).toBe(100);
    expect(k("Zero", 0, 1).score).toBe(0);
    expect(k("Lower", 2, 3).score).toBeNull();
    expect(k("Lower", 2, 3, "report", 70).score).toBe(70);
    expect(k("Milestone", null, 75).score).toBe(75);
    expect(k("Higher", 85, 68, "").score).toBeNull();
    expect(k("N/A", null, 5).score).toBeNull();
  });

  it("the quarter's weighted score waits for every indicator", () => {
    const items = body(listKpis(user(COO))).items;
    const q1 = quarterSummary(items.filter((i) => i.scorecard === "coo"), 1);
    expect(q1.total).toBeGreaterThan(0);
    const one = items.find((i) => i.scorecard === "coo" && i.quarter === 2)!;
    expect(code(updateKpi(user(COO), one.id, { actual: 50, evidence: "", override: null, corrective: "" }))).toBe("VALIDATION_FAILED");
    expect(body(updateKpi(user(COO), one.id, { actual: 50, evidence: "Board minutes", override: null, corrective: "" })).score).not.toBeNull();
  });
});

describe("facilities and scheduled asset checks", () => {
  it("a facility with assets can't be deleted until they move", () => {
    const f = body(createFacility(user(COO), { name: "Annex", type: "Hall", departmentId: null }));
    expect(body(listPlaces(user(COO))).items).toContain("Annex");
    db.mgt.assets[0]!.location = "Annex";
    expect(code(deleteFacility(user(COO), f.id))).toBe("IN_USE");
  });

  it("starting a scheduled check links it and takes its calendar entry off", () => {
    const s = db.mgt.scheduledChecks[0]!;
    s.entryId = "ce-planned";
    db.mgt.entries.push({ ...db.mgt.entries[0]!, id: "ce-planned", kind: "deadline", title: `Asset check due: ${s.name}` });
    const open = db.mgt.audits.find((a) => !a.closedAt);
    if (open) open.closedAt = new Date().toISOString();
    const due = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    body(startAudit(user(COO), { name: s.name, deadline: due, scheduledId: s.id }));
    expect(s.auditId).not.toBeNull();
    expect(db.mgt.entries.some((e) => e.id === "ce-planned")).toBe(false);
    expect(body(getAudits(user(COO))).scheduled.some((x) => x.id === s.id)).toBe(false);
  });
});
