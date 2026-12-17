import { describe, expect, it } from "vitest";
import { fromZoneLocal } from "@/features/events/event-time";
import { slotWhen } from "@/features/hop/hop-ui";
import type { Result } from "./connect-api";
import { db } from "./db";
import { adjustLog, approveLogs, exportHours, listLogs, rejectLog, timeReport } from "./hop-hours";
import { ackPrompt, clockOnBehalf, getLive, getRoster, setActual, setMinisterStatus } from "./hop-live";
import { answerAssignment, answerConfirm, clockIn, clockOut, getMe, readConfirm, resubmit } from "./hop-me";

/** 168HOP on the day: my schedule, clock in and out, the board and approvals (docs/API.md §26). */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const BISI = "u28"; // Choir Director (m01)
const KUNLE = "u29"; // Duty Manager (m02)
const FUNMI = "u31"; // Duty Manager (m03)
const TUNDE = "h01"; // band (m06)
const YEMI = "h05"; // Protocol (m10)
const TZ = "America/Chicago";
const NOW = Date.parse("2026-12-08T18:00:00Z");
const local = (wall: string) => fromZoneLocal(wall, TZ);
const code = (r: Result<unknown>) => (r.ok ? null : r.code);
const body = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${JSON.stringify(r.fields ?? {})}`);
  return r.body;
};
const hop = () => db.hopEvents.find((e) => e.id === "hop-2026")!;
const log = (id: string) => hop().timeLogs.find((l) => l.id === id)!;

describe("my schedule", () => {
  it("joins back-to-back slots into duty blocks, with a countdown to the next one", () => {
    const me = body(getMe(user(TUNDE), { at: local("2026-12-25T02:00") }, NOW));
    expect(me.roles).toEqual(["band"]);
    // Glory Band (7 am) then TKP Band (1 pm): back to back, so one 12-hour block.
    const glory = me.blocks.find((b) => b.id === "m06:band:hs-012")!;
    expect(glory.slots).toHaveLength(12);
    expect(glory.slots[0]!.positionLabel).toBe("Piano 1");
    expect(me.nextDuty?.blockId).toBe("m06:band:hs-012");
  });
  it("answers once, needs a reason to decline, and alerts the director and the Duty Manager", () => {
    const e = hop();
    const mine = e.assignments.filter((a) => a.memberId === "m06" && a.answer === "pending" && a.slotId > "hs-040");
    const at = local("2026-12-20T12:00");
    expect(body(answerAssignment(user(TUNDE), mine[0]!.id, { answer: "confirm", at }, NOW)).answer).toBe("confirmed");
    expect(code(answerAssignment(user(TUNDE), mine[0]!.id, { answer: "confirm", at }, NOW))).toBe("ALREADY_ANSWERED");
    expect(code(answerAssignment(user(TUNDE), mine[1]!.id, { answer: "decline", at }, NOW))).toBe("VALIDATION_FAILED");
    const before = e.deliveries.length;
    body(answerAssignment(user(TUNDE), mine[1]!.id, { answer: "decline", reason: "Family emergency.", at }, NOW));
    const alerted = e.deliveries.slice(0, e.deliveries.length - before).filter((d) => d.kind === "declined").map((d) => d.memberId);
    expect(alerted).toEqual(expect.arrayContaining(["m01", "m08"]));
  });
});

describe("slot times", () => {
  it("names both days when a duty runs past midnight, and gives a long one's length", () => {
    expect(slotWhen({ startsAt: local("2026-12-24T19:00"), endsAt: local("2026-12-24T20:00") }, TZ)).toBe("Thu, Dec 24 · 7:00 pm – 8:00 pm");
    expect(slotWhen({ startsAt: local("2026-12-24T23:00"), endsAt: local("2026-12-25T00:00") }, TZ)).toBe("Thu, Dec 24 · 11:00 pm – midnight");
    expect(slotWhen({ startsAt: local("2026-12-26T19:00"), endsAt: local("2026-12-27T19:00") }, TZ)).toBe("Sat, Dec 26 · 7:00 pm – Sun, Dec 27 · 7:00 pm (24 h)");
  });
});

describe("clock in and out", () => {
  const block = "m06:band:hs-012"; // 7 am to 7 pm on Christmas Day
  it("opens clock-in an hour before, once per block, using the server's time", () => {
    expect(code(clockIn(user(TUNDE), "hop-2026", { blockId: block, at: local("2026-12-25T05:30") }, NOW))).toBe("CLOCK_IN_NOT_OPEN");
    const r = body(clockIn(user(TUNDE), "hop-2026", { blockId: block, at: local("2026-12-25T06:40"), idempotencyKey: "k1" }, NOW));
    expect(r.clockIn).toBe(local("2026-12-25T06:40"));
    expect(body(clockIn(user(TUNDE), "hop-2026", { blockId: block, at: local("2026-12-25T06:41"), idempotencyKey: "k1" }, NOW)).id).toBe(r.id);
    expect(code(clockIn(user(TUNDE), "hop-2026", { blockId: block, at: local("2026-12-25T06:45") }, NOW))).toBe("ALREADY_CLOCKED_IN");
  });
  it("flags a missing clock-out for the Duty Manager", () => {
    const items = body(listLogs(user(FUNMI), "hop-2026", { flag: "missing_clock_out", at: local("2026-12-25T19:45") }, NOW)).items;
    expect(items.some((l) => l.blockId === block)).toBe(true);
  });
  it("clocking out makes the hours pending and asks an approver", () => {
    const mine = hop().timeLogs.find((l) => l.blockId === block)!;
    const r = body(clockOut(user(TUNDE), "hop-2026", { timeLogId: mine.id, at: local("2026-12-25T13:05") }, NOW));
    expect(r.status).toBe("pending");
    expect(r.flags).not.toContain("missing_clock_out");
    expect(r.minutes).toBe(385);
  });
  it("keeps the phone's time for an offline clock-in and marks it for review", () => {
    const caleb = user("u13");
    const r = body(clockIn(caleb, "hop-2026", { blockId: "m05:backup:hs-018", offline: true, clientTime: local("2026-12-25T12:50") }, NOW));
    expect(r.clockIn).toBe(local("2026-12-25T12:50"));
    expect(r.flags).toContain("offline_review");
  });
});

describe("approvals (acceptance 7)", () => {
  it("a Duty Manager approves; nobody approves their own", () => {
    expect(body(approveLogs(user(FUNMI), "hop-2026", { ids: ["tl-02"] }, NOW)).approved).toEqual(["tl-02"]);
    expect(code(approveLogs(user(FUNMI), "hop-2026", { ids: ["tl-03"] }, NOW))).toBe("SELF_APPROVAL");
    body(approveLogs(user(KUNLE), "hop-2026", { ids: ["tl-03"] }, NOW));
    expect(log("tl-03").approvedBy).toBe("m02");
    expect(log("tl-03").backupApproval).toBe(false);
  });
  it("the Choir Director approves as backup, and it's recorded", () => {
    body(approveLogs(user(BISI), "hop-2026", { ids: ["tl-07"] }, NOW));
    expect(log("tl-07").backupApproval).toBe(true);
  });
  it("adjusting keeps the first times with who and why; approved hours are locked", () => {
    const kemi = log("tl-06");
    const first = kemi.clockIn;
    const r = body(adjustLog(user(KUNLE), "hop-2026", "tl-06", { clockIn: kemi.clockIn!, clockOut: local("2026-12-25T07:00"), reason: "Left at 7 am, confirmed by the band lead.", rowVer: kemi.rowVer }, NOW));
    expect(r.status).toBe("approved");
    expect(r.original).toEqual({ clockIn: first, clockOut: null });
    expect(r.adjustment?.by).toBe("m02");
    expect(code(adjustLog(user(KUNLE), "hop-2026", "tl-01", { clockIn: first!, clockOut: local("2026-12-25T07:00"), reason: "x", rowVer: log("tl-01").rowVer }, NOW))).toBe("LOCKED");
  });
  it("a rejection needs a reason, and the member corrects and resubmits", () => {
    const mine = hop().timeLogs.find((l) => l.blockId === "m06:band:hs-012")!;
    expect(code(rejectLog(user(FUNMI), "hop-2026", mine.id, { reason: " " }, NOW))).toBe("VALIDATION_FAILED");
    body(rejectLog(user(FUNMI), "hop-2026", mine.id, { reason: "You clocked in before the band call." }, NOW));
    const r = body(resubmit(user(TUNDE), "hop-2026", mine.id, { clockIn: local("2026-12-25T06:55"), clockOut: local("2026-12-25T13:00"), note: "Band call was 6:55." }, NOW));
    expect(r.status).toBe("pending");
    expect(r.original?.clockIn).toBe(local("2026-12-25T06:40"));
  });
  it("exports approved hours only, marking backup approvals; only the director may", () => {
    expect(code(exportHours(user(FUNMI), "hop-2026"))).toBe("FORBIDDEN");
    const x = body(exportHours(user(BISI), "hop-2026"));
    const lines = x.csv.trim().split("\r\n");
    expect(lines[0]).toBe("name,role,position,date,in,out,total,approver");
    expect(x.rows).toBe(hop().timeLogs.filter((l) => l.status === "approved").length);
    expect(x.csv).toContain("(Choir Director, backup)");
    const report = body(timeReport(user(FUNMI), "hop-2026"));
    expect(report.totals.find((t) => t.memberId === "m04")!.approvedMinutes).toBeGreaterThan(0);
  });
});

describe("the Now and next board", () => {
  const AT = local("2026-12-25T21:30");
  it("shows the Duty Manager everyone with contacts, and Protocol the ministers only", () => {
    const dm = body(getLive(user(FUNMI), "hop-2026", { at: AT }, NOW));
    expect(dm.phase).toBe("live");
    expect(dm.now!.id).toBe("hs-026");
    expect(dm.now!.people.length).toBeGreaterThan(5);
    expect(dm.now!.people.every((p) => p.contact)).toBe(true);
    expect(dm.myShift?.role).toBe("duty_manager");
    const pr = body(getLive(user(YEMI), "hop-2026", { at: AT }, NOW));
    expect(pr.now!.people.every((p) => p.role === "minister" && p.contact)).toBe(true);
    expect(code(getLive(user(TUNDE), "hop-2026", { at: AT }, NOW))).toBe("FORBIDDEN");
    expect(body(getRoster(user(YEMI), "hop-2026", { at: AT }, NOW)).items.every((s) => s.people.every((p) => p.role === "minister"))).toBe(true);
  });
  it("prompts the next-minister call, and Protocol acknowledges it", () => {
    const pr = body(getLive(user(YEMI), "hop-2026", { at: AT }, NOW));
    const p = pr.prompts.find((x) => x.slotId === "hs-027")!;
    body(ackPrompt(user(YEMI), "hop-2026", p.id, { at: AT }, NOW));
    expect(body(getLive(user(FUNMI), "hop-2026", { at: AT }, NOW)).prompts.find((x) => x.id === p.id)!.ackBy).toBe("Yemi P");
  });
  it("Protocol marks En route; only the Duty Manager marks Ministering; stale updates are refused", () => {
    const s = hop().slots.find((x) => x.id === "hs-027")!;
    body(setMinisterStatus(user(YEMI), "hop-2026", "hs-027", { status: "en_route", version: s.statusVersion }));
    expect(code(setMinisterStatus(user(YEMI), "hop-2026", "hs-027", { status: "ministering", version: s.statusVersion }))).toBe("FORBIDDEN");
    expect(code(setMinisterStatus(user(FUNMI), "hop-2026", "hs-027", { status: "arrived", version: 1 }))).toBe("CONFLICT");
  });
  it("the actual times become the minister's hours", () => {
    expect(code(setActual(user(YEMI), "hop-2026", "hs-026", { actualStart: null, actualEnd: null }))).toBe("FORBIDDEN");
    const r = body(setActual(user(FUNMI), "hop-2026", "hs-026", { actualStart: local("2026-12-25T21:02"), actualEnd: local("2026-12-25T21:58"), note: "Started on time." }));
    expect(r.ministerLog).toMatchObject({ source: "minister_actual", status: "pending", minutes: 56 });
  });
  it("the Duty Manager clocks someone in for them, but not themselves", () => {
    expect(code(clockOnBehalf(user(FUNMI), "hop-2026", { memberId: "m03", blockId: "m03:duty_manager:hs-024", clockIn: local("2026-12-25T18:55") }))).toBe("SELF_APPROVAL");
    const r = body(clockOnBehalf(user(FUNMI), "hop-2026", { memberId: "m12", blockId: "m12:backup:hs-024", clockIn: local("2026-12-25T18:55") }));
    expect(r.source).toBe("on_behalf");
  });
});

describe("the ministers' confirmation link (acceptance 5)", () => {
  it("works without an account, once", () => {
    const t = hop().confirmTokens.find((x) => !x.usedAt && hop().assignments.find((a) => a.id === x.assignmentId)?.answer === "pending")!;
    expect(body(readConfirm(t.token, NOW)).answer).toBe("pending");
    expect(body(answerConfirm(t.token, { answer: "confirm" }, NOW)).answer).toBe("confirmed");
    expect(code(answerConfirm(t.token, { answer: "confirm" }, NOW))).toBe("USED");
  });
  it("emails a minister without the app when the schedule is published", () => {
    const pastor = hop().members.find((m) => m.id === "m30")!;
    expect(pastor.userId).toBeNull();
    expect(hop().deliveries.some((d) => d.memberId === "m30" && d.channel === "email")).toBe(true);
  });
});
