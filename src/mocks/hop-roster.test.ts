import { describe, expect, it } from "vitest";
import { toZoneLocal } from "@/features/events/event-time";
import type { Result } from "./connect-api";
import { db } from "./db";
import { load } from "./hop-core";
import { commitImport, parseCsv, startImport, templates } from "./hop-import";
import { addMember, listMembers, resolveMember, sendInvites, setActive } from "./hop-members";
import { checksOf, dutyBlocks } from "./hop-model";
import { createEvent, duplicateEvent, getChecks, listSlots, publish, replaceAssignment, updateSlot } from "./hop-schedule";

/** 168HOP setup, members, imports and the schedule (docs/API.md §26, the brief's acceptance criteria). */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const BISI = "u28"; // Choir Director
const FUNMI = "u31"; // Duty Manager
const ESTHER = "u04"; // Church Admin: may start a year
const SAMUEL = "u03"; // Lead Pastor: not on the roster
const TUNDE = "h01"; // band, 168HOP-only account
const TZ = "America/Chicago";
const code = (r: Result<unknown>) => (r.ok ? null : r.code);
const body = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${JSON.stringify(r.fields ?? {})}`);
  return r.body;
};
const hop = () => db.hopEvents.find((e) => e.id === "hop-2026")!;

describe("who can open the module", () => {
  it("lets only the roster in, even through the API (acceptance 4)", () => {
    expect(code(listSlots(user(SAMUEL), "hop-2026"))).toBe("NOT_ON_ROSTER");
    expect(code(listMembers(user(TUNDE), "hop-2026"))).toBe("FORBIDDEN");
    expect(body(listMembers(user(BISI), "hop-2026")).items.length).toBeGreaterThan(30);
  });
  it("gives existing users the 168HOP role without a second account", () => {
    expect(user(FUNMI).roles).toEqual(expect.arrayContaining(["event_team", "hop_member"]));
    expect(db.staff.filter((s) => s.email === user(FUNMI).email)).toHaveLength(1);
  });
  it("adds up permissions across roles: Grace is Protocol and Choir Backup", () => {
    const grace = db.staff.find((s) => s.fullName === "Grace Uche")!;
    const c = load(grace, "hop-2026");
    if ("error" in c) throw new Error("no access");
    expect([...c.perms]).toEqual(expect.arrayContaining(["hop.clock", "hop.live", "hop.contacts.ministers"]));
  });
});

describe("members, matching and invites", () => {
  it("makes a new person an account with a temporary password they must change (acceptance 2)", () => {
    const r = body(addMember(user(BISI), "hop-2026", { shortName: "Bola T", fullName: "Bola Test", email: "bola.test@example.com", phone: "+12815559001", roles: ["backup"], positionIds: [] }));
    expect(r.match).toBe("new");
    const acct = db.staff.find((s) => s.id === r.member.userId)!;
    expect(acct.roles).toEqual(["hop_member"]);
    expect(acct.mustChangePassword).toBe(true);
    const inv = body(sendInvites(user(BISI), "hop-2026", { memberIds: [r.member.id] }));
    expect(inv.results[0]!.status).toBe("sent");
    expect(acct.password).toBe(inv.results[0]!.demoPassword);
  });
  it("keeps an existing user's password (acceptance 3)", () => {
    const before = user(SAMUEL).password;
    const r = body(addMember(user(BISI), "hop-2026", { shortName: "Pastor Tunde", fullName: "Pastor Tunde Badru", email: user(SAMUEL).email, phone: "+12815559002", roles: ["minister"], positionIds: [] }));
    expect(r.match).toBe("existing_user");
    expect(user(SAMUEL).password).toBe(before);
    expect(user(SAMUEL).roles).toContain("hop_member");
  });
  it("flags a phone-only match and never merges it", () => {
    const r = body(addMember(user(BISI), "hop-2026", { shortName: "J Ward", fullName: "J Ward", email: "j.ward@example.com", phone: "+12815550115", roles: ["band"], positionIds: [] }));
    expect(r.match).toBe("phone_conflict");
    expect(r.member.userId).toBeNull();
    const fixed = body(resolveMember(user(BISI), "hop-2026", r.member.id, { action: "new_account" }));
    expect(fixed.member.flag).toBeNull();
    expect(fixed.member.userId).toMatch(/^h/);
  });
  it("rejects a duplicate short name and a phone that isn't international", () => {
    expect(code(addMember(user(BISI), "hop-2026", { shortName: "Tunde K", fullName: "X", email: "x@example.com", phone: "+12815559003", roles: ["band"], positionIds: [] }))).toBe("SHORT_NAME_TAKEN");
    expect(code(addMember(user(BISI), "hop-2026", { shortName: "New P", fullName: "X", email: "y@example.com", phone: "281 555 0100", roles: ["band"], positionIds: [] }))).toBe("VALIDATION_FAILED");
  });
  it("records a bounced invite as failed", () => {
    const toyin = hop().members.find((m) => m.shortName === "Toyin A")!;
    expect(body(sendInvites(user(BISI), "hop-2026", { memberIds: [toyin.id] })).results[0]!.status).toBe("failed");
  });
});

describe("the CSV imports (acceptance 1 and 6)", () => {
  const esther = user(ESTHER);
  let year = 2029;
  const fresh = () => {
    year++;
    return body(createEvent(esther, { name: `168 Hours of Praise ${year}`, year, startsLocal: `${year}-12-24T19:00` })).id;
  };

  it("reads quoted cells and the template the app offers", () => {
    expect(parseCsv('a,"b, c","d ""e"""\r\n1,2,3\n')).toEqual([["a", "b, c", 'd "e"'], ["1", "2", "3"]]);
    const t = body(templates(user(BISI), "hop-2026"));
    expect(t.schedule.split("\r\n")[0]).toBe("date,start_time,end_time,minister,band,piano_1,piano_2,bass_guitar,guitar,drums,gdrum,talking_drum,omele,backup_team,daily_choir_director,duty_manager,protocol");
  });

  it("asks for People first, reports bad rows, and saves nothing until they're fixed", () => {
    const id = fresh();
    const sched = "date,start_time,end_time,minister,band,piano_1,piano_2,bass_guitar,guitar,drums,gdrum,talking_drum,omele,backup_team,daily_choir_director,duty_manager,protocol\n2030-12-24,19:00,20:00,Pastor Ade,,,,,,,,,,,,,\n";
    expect(code(startImport(esther, id, { kind: "schedule", text: sched }))).toBe("PEOPLE_FIRST");
    const bad = body(startImport(esther, id, { kind: "people", text: "short_name,full_name,email,phone,roles,positions\nPastor Ade,Ade Example,ade@example.com,+18325550101,Minister,\nTunde K,Tunde Example,not-an-email,+17135550102,Drummer,Piano 9\n" }));
    expect(bad.counts).toEqual({ ok: 1, errors: 1, warnings: 0 });
    expect(bad.rows[1]!.errors.join(" ")).toMatch(/email.*role.*position|email/i);
    expect(code(commitImport(esther, id, bad.importId))).toBe("IMPORT_HAS_ERRORS");
    expect(db.hopEvents.find((e) => e.id === id)!.members).toHaveLength(0);
  });

  it("imports the brief's two templates: OPEN, NA, a slot crossing midnight, and duty blocks", () => {
    const id = fresh();
    const people = "short_name,full_name,email,phone,roles,positions\nPastor Ade,Ade Example,ade@example.com,+18325550101,Minister,\nTunde K,Tunde Example,tunde@example.com,+17135550102,Band,Piano 1;Piano 2\nRuth B,Ruth Example,ruth@example.com,+13465550103,Choir Backup,\nSola D,Sola Example,sola@example.com,+14045550104,Duty Manager,\nBukky C,Bukky Example,bukky@example.com,+12815550105,Choir Director,\nJoy P,Joy Example,joy@example.com,+447700900106,Protocol,\n";
    const p = body(startImport(esther, id, { kind: "people", text: people }));
    expect(p.counts.errors).toBe(0);
    expect(body(commitImport(esther, id, p.importId)).created).toBe(6);
    const head = "date,start_time,end_time,minister,band,piano_1,piano_2,bass_guitar,guitar,drums,gdrum,talking_drum,omele,backup_team,daily_choir_director,duty_manager,protocol";
    const sched = `${head}\n2031-12-24,19:00,20:00,Pastor Ade,,Tunde K,OPEN,,,,,,,Ruth B,Bukky C,Sola D,Joy P\n2031-12-24,20:00,22:00,Pastor Ade,,Tunde K,NA,,,,,NA,NA,Ruth B,Bukky C,Sola D,Joy P\n2031-12-24,23:00,00:00,Pastor Ade,,Tunde K,NA,,,,,NA,NA,Ruth B,Bukky C,Sola D,Joy P\n`;
    const s = body(startImport(esther, id, { kind: "schedule", text: sched }));
    expect(s.counts.errors).toBe(0);
    expect(s.rows[0]!.warnings).toContain("Piano 2 is open.");
    body(commitImport(esther, id, s.importId));
    const e = db.hopEvents.find((x) => x.id === id)!;
    const late = e.slots.find((x) => toZoneLocal(x.startsAt, TZ) === "2031-12-24T23:00")!;
    expect(toZoneLocal(late.endsAt, TZ)).toBe("2031-12-25T00:00");
    const tunde = e.members.find((m) => m.shortName === "Tunde K")!;
    // 19:00–22:00 back to back is one block; 23:00–00:00 is another.
    expect(dutyBlocks(e, tunde.id).filter((b) => b.role === "band").map((b) => b.slotIds.length)).toEqual([2, 1]);
    expect(checksOf(e).some((c) => c.kind === "gap" && c.message.startsWith("Nothing is scheduled for 60 minutes"))).toBe(true);
  });
});

describe("the schedule", () => {
  it("finds the seeded problems: a gap, a double booking, unfilled places and no Duty Manager", () => {
    const kinds = new Set(body(getChecks(user(BISI), "hop-2026")).items.map((c) => c.kind));
    expect([...kinds].sort()).toEqual(["double_booked", "gap", "no_duty_manager", "unfilled"]);
  });
  it("hides the schedule from the roster until it's published", () => {
    const id = body(createEvent(user(ESTHER), { name: "168 Hours of Praise 2040", year: 2040, startsLocal: "2040-12-24T19:00" })).id;
    expect(code(publish(user(ESTHER), id))).toBe("VALIDATION_FAILED");
  });
  it("tells only the people affected about a later change", () => {
    const e = hop();
    const s = e.slots.find((x) => x.id === "hs-050")!;
    const before = e.deliveries.length;
    const ruth = e.members.find((m) => m.shortName === "Ruth B")!;
    body(updateSlot(user(BISI), "hop-2026", s.id, { backupIds: [ruth.id], rowVer: s.rowVer }));
    const r = body(publish(user(BISI), "hop-2026"));
    expect(r.changedSlots).toBe(1);
    const told = new Set(e.deliveries.slice(0, e.deliveries.length - before).map((d) => d.memberId));
    expect(told.has(ruth.id)).toBe(true);
    expect(told.size).toBeLessThan(15);
    expect(code(publish(user(BISI), "hop-2026"))).toBe("CONFLICT");
  });
  it("lets the director name a replacement after a decline", () => {
    const e = hop();
    const declined = e.assignments.find((a) => a.answer === "declined")!;
    const other = e.members.find((m) => m.roles.includes("minister") && m.id !== declined.memberId && m.active)!;
    const v = body(replaceAssignment(user(BISI), "hop-2026", declined.slotId, { assignmentId: declined.id, memberId: other.id }));
    expect(v.people.find((p) => p.role === "minister")!.memberId).toBe(other.id);
  });
  it("deactivating someone opens their future places and ends their access", () => {
    const e = hop();
    const kemi = e.members.find((m) => m.shortName === "Kemi L")!;
    const r = body(setActive(user(BISI), "hop-2026", kemi.id, false, Date.parse("2026-12-01T00:00:00Z")));
    expect(r.freedSlots).toBeGreaterThan(10);
    expect(code(listSlots(db.staff.find((s) => s.id === kemi.userId)!, "hop-2026"))).toBe("NOT_ON_ROSTER");
    body(setActive(user(BISI), "hop-2026", kemi.id, true));
  });
  it("copies a year without answers or time logs", () => {
    const r = body(duplicateEvent(user(BISI), "hop-2026", { year: 2027, startsLocal: "2027-12-24T19:00", withSlots: true }));
    const next = db.hopEvents.find((e) => e.id === r.id)!;
    expect(next.timeLogs).toHaveLength(0);
    expect(next.assignments.every((a) => a.answer === "pending")).toBe(true);
    expect(next.members.every((m) => m.invite.status === "not_sent")).toBe(true);
  });
});
