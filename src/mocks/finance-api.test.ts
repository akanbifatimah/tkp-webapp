import { describe, expect, it } from "vitest";
import { periodFor, periodLabel } from "@/features/finance/finance-types";
import { MGT_MODULE_PERMISSIONS, MGT_MODULES } from "@/lib/permissions";
import type { Result } from "./connect-api";
import { db } from "./db";
import { give, listContributions, listGivers, myGiving, overview, recordContribution, sendStatements, statements, stopRecurring, updateContribution, voidContribution } from "./finance-api";
import { allowed } from "./people-api";

/** Finance (TKP review, Dec 2026) and the full list of TKP 360 sub-admin modules. */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const SUPER = "u50";
const ADMIN = "u04";
const PASTOR = "u03";
const FUNKE = "u58"; // Finance Team
const HOD = "u52";
const CALEB = "u13";
const code = (r: Result<unknown>) => (r.ok ? null : r.code);
const body = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${JSON.stringify(r.fields ?? {})}`);
  return r.body;
};
const year = new Date().getUTCFullYear();
const thisYear = { from: `${year}-01-01`, to: new Date().toISOString().slice(0, 10) };

describe("who sees what", () => {
  it("the Senior Pastor sees totals only; the finance team and admins see givers; a HOD sees nothing", () => {
    const o = body(overview(user(PASTOR), thisYear));
    expect(o.total).toBeGreaterThan(0);
    expect(o.topGivers).toBeNull();
    expect(code(listGivers(user(PASTOR), thisYear))).toBe("FORBIDDEN");
    expect(body(overview(user(FUNKE), thisYear)).topGivers!.length).toBeGreaterThan(0);
    expect(body(listGivers(user(ADMIN), thisYear)).items.length).toBeGreaterThan(10);
    expect(code(overview(user(HOD), thisYear))).toBe("FORBIDDEN");
    expect(allowed(user(SUPER), "finance.manage")).toBe(true);
  });

  it("totals add up: by fund equals the total, voided gifts left out", () => {
    const o = body(overview(user(FUNKE), thisYear));
    expect(o.byFund.reduce((n, f) => n + f.total, 0)).toBe(o.total);
    expect(o.byMonth.reduce((n, m) => n + m.total, 0)).toBe(o.total);
  });
});

describe("recording, editing and voiding", () => {
  it("records a check (number required), edits it, voids it with a reason", () => {
    const f = { memberId: CALEB, donorName: "", fund: "building" as const, amount: 25000, method: "check" as const, reference: "", receivedOn: thisYear.to, note: "" };
    expect(code(recordContribution(user(FUNKE), f))).toBe("VALIDATION_FAILED");
    expect(code(recordContribution(user(FUNKE), { ...f, method: "card", reference: "x" }))).toBe("VALIDATION_FAILED");
    expect(code(recordContribution(user(PASTOR), { ...f, reference: "1042" }))).toBe("FORBIDDEN");
    const c = body(recordContribution(user(FUNKE), { ...f, reference: "1042" }));
    expect(c).toMatchObject({ donor: "Caleb Johnson", amount: 25000, status: "completed" });
    expect(body(updateContribution(user(FUNKE), c.id, { ...f, reference: "1042", amount: 30000 })).amount).toBe(30000);
    expect(code(voidContribution(user(FUNKE), c.id, { reason: "" }))).toBe("VALIDATION_FAILED");
    expect(body(voidContribution(user(FUNKE), c.id, { reason: "The check bounced." })).status).toBe("voided");
    expect(body(listContributions(user(FUNKE), { ...thisYear, memberId: CALEB, status: "voided" })).items.some((x) => x.id === c.id)).toBe(true);
  });
});

describe("statements", () => {
  it("weekly, monthly, quarterly, six-monthly and annual periods", () => {
    expect(periodFor("weekly", "2026-12-17")).toEqual({ from: "2026-12-13", to: "2026-12-19" });
    expect(periodFor("monthly", "2026-02-10")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodFor("quarterly", "2026-11-03")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(periodFor("biannual", "2026-03-03")).toEqual({ from: "2026-01-01", to: "2026-06-30" });
    expect(periodFor("annual", "2026-03-03")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(periodLabel({ from: "2026-01-01", to: "2026-12-31" })).toBe("Year 2026");
    expect(periodLabel({ from: "2026-02-01", to: "2026-02-28" })).toBe("February 2026");
  });

  it("one statement per giver, totals match their lines; bulk and single sends", () => {
    const r = body(statements(user(FUNKE), thisYear));
    expect(r.items.length).toBeGreaterThan(10);
    for (const s of r.items) expect(s.lines.reduce((n, l) => n + l.amount, 0)).toBe(s.total);
    const one = body(statements(user(FUNKE), { ...thisYear, memberIds: [r.items[0]!.memberId] }));
    expect(one.items).toHaveLength(1);
    const tithe = body(statements(user(FUNKE), { ...thisYear, fund: "tithe" }));
    expect(tithe.items.every((s) => s.lines.every((l) => l.fund === "tithe"))).toBe(true);
    expect(body(sendStatements(user(FUNKE), { ...thisYear, memberIds: [r.items[0]!.memberId] })).sent).toBe(1);
    expect(code(sendStatements(user(PASTOR), thisYear))).toBe("FORBIDDEN");
  });
});

describe("giving in the app", () => {
  it("gives once or every month, shows in My giving, and a recurring gift can be stopped", () => {
    expect(code(give(user(CALEB), { fund: "tithe", amount: 50, frequency: "once" }))).toBe("VALIDATION_FAILED");
    body(give(user(CALEB), { fund: "offering", amount: 4000, frequency: "once", note: "" }));
    const r = body(give(user(CALEB), { fund: "missions", amount: 2500, frequency: "monthly", note: "" }));
    const mine = body(myGiving(user(CALEB), {}));
    expect(mine.items.some((c) => c.fund === "missions" && c.amount === 2500)).toBe(true);
    expect(mine.recurring.find((x) => x.id === r.recurringId)).toMatchObject({ active: true, frequency: "monthly" });
    body(stopRecurring(user(CALEB), r.recurringId!));
    expect(code(stopRecurring(user(FUNKE), r.recurringId!))).toBe("NOT_FOUND");
  });
});

describe("TKP 360 sub-admin modules", () => {
  it("cover every Management 360 page, plus Burden Bearers and Pastoral Care", () => {
    expect([...MGT_MODULES]).toEqual(["tasks", "calendar", "assets", "facilities", "checks", "kpis", "incidents", "announcements", "reports", "import", "burden", "pastoral"]);
    expect(MGT_MODULE_PERMISSIONS.kpis).toContain("mgt.kpis");
    expect(MGT_MODULE_PERMISSIONS.import).toContain("mgt.import");
    expect(MGT_MODULE_PERMISSIONS.tasks).toContain("mgt.tasks");
    expect(MGT_MODULE_PERMISSIONS.calendar).toContain("mgt.calendar");
    expect(MGT_MODULE_PERMISSIONS.announcements).toContain("mgt.announce");
  });
});
