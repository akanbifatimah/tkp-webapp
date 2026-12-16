import { describe, expect, it } from "vitest";
import { db } from "./db";
import { toMember } from "./http";
import * as mgt from "./mgt-api";
import * as more from "./mgt-more-api";
import * as people from "./people-api";

/** TKP Management 360 and User Management (PRD Dec 2026): the demo flows, end to end. */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const SUPER = "u50";
const COO = "u51";
const HOD = "u52";
const STAFF = "u53";
const BURDEN = "u54";
const STRONG = "Str0ng!Pass";
const email = () => `t.${crypto.randomUUID().slice(0, 8)}@example.com`;

describe("users and invitations", () => {
  it("invites by email, then the person confirms and gets an active account", () => {
    const r = people.inviteUser(user(SUPER), { firstName: "Tola", lastName: "Ade", email: email(), phone: "", roles: ["staff"], templateIds: [], departmentId: "d-media", jobTitle: "", startDate: "" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body.user.status).toBe("invited");
    const token = r.body.demoLink!.split("/").pop()!;
    expect(people.readInvite(token).ok).toBe(true);
    expect(people.acceptInvite(token, { password: "weak" }).ok).toBe(false);
    expect(people.acceptInvite(token, { password: STRONG }).ok).toBe(true);
    const after = people.listUsers(user(SUPER), {});
    expect(after.ok && after.body.items.find((u) => u.id === r.body.user.id)?.status).toBe("active");
  });

  it("refuses a duplicate email and an expired invitation", () => {
    const taken = people.inviteUser(user(SUPER), { firstName: "A", lastName: "B", email: user(STAFF).email, phone: "", roles: ["staff"], templateIds: [], departmentId: null, jobTitle: "", startDate: "" });
    expect(taken.ok).toBe(false);
    expect(people.acceptInvite("demo-invite-femi", { password: STRONG }).ok).toBe(false);
  });

  it("only the Super Admin gives admin roles", () => {
    const f = { firstName: "C", lastName: "D", email: email(), phone: "", roles: ["church_admin" as const], templateIds: [], departmentId: null, jobTitle: "", startDate: "" };
    expect(people.inviteUser(user("u04"), f).ok).toBe(false);
    expect(people.inviteUser(user(SUPER), f).ok).toBe(true);
  });

  it("a role template's permissions reach the person", () => {
    const t = people.createTemplate(user(SUPER), { name: `Gate ${crypto.randomUUID().slice(0, 4)}`, description: "", permissions: ["mgt.view", "mgt.burden"] });
    expect(t.ok).toBe(true);
    if (!t.ok) return;
    const r = people.inviteUser(user(SUPER), { firstName: "E", lastName: "F", email: email(), phone: "", roles: [], templateIds: [t.body.id], departmentId: null, jobTitle: "", startDate: "" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(toMember(user(r.body.user.id)).extraPermissions).toContain("mgt.burden");
  });
});

describe("departments and members", () => {
  it("a department with staff can't be deleted", () => {
    expect(people.deleteDepartment(user(SUPER), "d-facilities").ok).toBe(false);
  });

  it("adds a member and previews a CSV", () => {
    const m = people.createMember(user(SUPER), { firstName: "Gbenga", lastName: "Ola", email: email(), phone: "", membershipDate: "", departmentId: null, notes: "", sendInvite: false });
    expect(m.ok && m.body.member.registration).toBe("not_invited");
    const p = people.previewMembers(user(SUPER), { csv: `first_name,last_name,email\nA,B,${email()}\nC,D,bad-email\nE,F,${user(STAFF).email}` });
    expect(p.ok).toBe(true);
    if (p.ok) expect(p.body.counts).toMatchObject({ create: 1, error: 1, duplicate_system: 1 });
  });
});

describe("Give an Item", () => {
  it("food goes to Burden Bearers and becomes stock when received", () => {
    const o = mgt.giveItem(user(STAFF), { category: "food", item: "Rice", description: "", quantity: 5, unit: "bags", condition: "new", expiresOn: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), anonymous: true, forPastor: "", message: "" });
    expect(o.ok).toBe(true);
    if (!o.ok) return;
    expect(o.body.destination).toBe("burden");
    const seen = mgt.listOffers(user(BURDEN), { destination: "burden" });
    expect(seen.ok && seen.body.items.find((x) => x.id === o.body.id)?.donor).toBe("Anonymous donor");
    const bySuper = mgt.listOffers(user(SUPER), { destination: "burden" });
    expect(bySuper.ok && bySuper.body.items.find((x) => x.id === o.body.id)?.donor).not.toBe("Anonymous donor");
    expect(mgt.reviewOffer(user(BURDEN), o.body.id, { action: "accept" }).ok).toBe(true);
    expect(mgt.reviewOffer(user(BURDEN), o.body.id, { action: "receive", location: "Kitchen pantry" }).ok).toBe(true);
    const stock = mgt.getStock(user(BURDEN));
    expect(stock.ok && stock.body.lines.some((l) => l.item === "Rice" && l.balance === 5)).toBe(true);
  });

  it("a sub-admin only sees their own modules", () => {
    expect(mgt.listOffers(user(BURDEN), { destination: "pastoral" }).ok).toBe(false);
    expect(mgt.destinationsFor(user(BURDEN))).toEqual(["burden"]);
  });
});

describe("tasks and incidents", () => {
  it("the COO assigns a task, the worker does it, the HOD approves", () => {
    const e = mgt.createEntry(user(COO), { from: "tasks", kind: "task", title: "Check the generator", notes: "", startsAt: new Date().toISOString(), allDay: false, assigneeId: STAFF, departmentId: "d-facilities", reminders: [], repeat: "none" });
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    expect(mgt.setTaskStatus(user(STAFF), e.body.id, { action: "approve" }).ok).toBe(false);
    expect(mgt.setTaskStatus(user(STAFF), e.body.id, { action: "done" }).ok).toBe(true);
    const a = mgt.setTaskStatus(user(HOD), e.body.id, { action: "approve" });
    expect(a.ok && a.body.status).toBe("approved");
  });

  it("a worker reports an incident; only admins triage it", () => {
    const i = mgt.reportIncident(user(STAFF), { title: "Broken window", category: "breakage", location: "Kitchen", assetId: null, severity: "high", description: "The kitchen window is cracked.", photos: [], departmentId: "d-facilities" });
    expect(i.ok).toBe(true);
    if (!i.ok) return;
    expect(mgt.updateIncident(user(STAFF), i.body.id, { status: "triaged" }).ok).toBe(false);
    expect(mgt.updateIncident(user(SUPER), i.body.id, { status: "triaged" }).ok).toBe(true);
  });

  it("every Management 360 page answers for the COO", () => {
    const u = user(COO);
    for (const r of [mgt.overview(u), mgt.getCalendar(u), mgt.getTasks(u), mgt.listIncidents(u), mgt.listAssets(u), mgt.getStock(u), people.listSubAdmins(u)]) expect(r.ok).toBe(true);
  });
});

describe("asset transfers and the asset check", () => {
  it("an HOD asks to move their asset; the receiving side approves and the register changes", () => {
    const r = more.requestTransfer(user(HOD), { assetId: "as-2", toDepartmentId: "d-missions", toLocation: "Grounds", reason: "Outreach trips" });
    expect(r.ok).toBe(false); // missions is inactive
    const t = more.requestTransfer(user(HOD), { assetId: "as-2", toDepartmentId: "d-children", toLocation: "Children's church", reason: "Sunday pickups" });
    expect(t.ok).toBe(true);
    if (!t.ok) return;
    expect(more.decideTransfer(user(STAFF), t.body.id, { approve: true }).ok).toBe(false);
    expect(more.decideTransfer(user(COO), t.body.id, { approve: true }).ok).toBe(true);
    expect(db.mgt.assets.find((a) => a.id === "as-2")).toMatchObject({ departmentId: "d-children", location: "Children's church" });
  });

  it("turning a transfer down needs a reason", () => {
    const t = more.requestTransfer(user(COO), { assetId: "as-4", toDepartmentId: "d-facilities", toLocation: "Main hall store", reason: "Winter storage" });
    expect(t.ok).toBe(true);
    if (!t.ok) return;
    expect(more.decideTransfer(user(COO), t.body.id, { approve: false }).ok).toBe(false);
    expect(more.decideTransfer(user(COO), t.body.id, { approve: false, note: "Not needed yet" }).ok).toBe(true);
  });

  it("a missing asset in the check opens an incident; closing ends the deadline", () => {
    const current = more.getAudits(user(COO));
    expect(current.ok && current.body.current).toBeTruthy();
    if (!current.ok || !current.body.current) return;
    expect(more.startAudit(user(COO), { name: "Another", deadline: "2099-01-01" }).ok).toBe(false);
    const before = db.mgt.incidents.length;
    expect(more.checkAsset(user(COO), current.body.current.id, { assetId: "as-1", result: "missing" }).ok).toBe(false);
    expect(more.checkAsset(user(COO), current.body.current.id, { assetId: "as-1", result: "missing", note: "Not in the media room" }).ok).toBe(true);
    expect(db.mgt.incidents.length).toBe(before + 1);
    const closed = more.closeAudit(user(COO), current.body.current.id);
    expect(closed.ok && closed.body.closedAt).toBeTruthy();
    expect(db.mgt.entries.find((e) => e.id === "ce-13")?.status).toBe("approved");
  });
});

describe("reports, announcements and statements", () => {
  it("runs every report and schedules one", () => {
    for (const kind of ["donations", "stock", "giveouts", "incidents", "tasks", "assets", "audit"] as const) {
      const r = more.runReport(user(COO), { kind, from: "2025-01-01", to: "2026-12-31" });
      expect(r.ok, kind).toBe(true);
    }
    expect(more.runReport(user(STAFF), { kind: "stock" }).ok).toBe(false);
    expect(more.createSchedule(user(COO), { kind: "tasks", frequency: "weekly", day: 1, hour: 8, recipients: ["bad"] }).ok).toBe(false);
    const s = more.createSchedule(user(COO), { kind: "tasks", frequency: "weekly", day: 1, hour: 8, recipients: ["a@example.com"] });
    expect(s.ok && Date.parse(s.body.nextRun)).toBeGreaterThan(Date.now());
    if (s.ok) expect(more.sendReport(user(COO), { scheduleId: s.body.id }).ok).toBe(true);
  });

  it("an announcement reaches its departments only, and scheduled ones wait", () => {
    const a = more.createAnnouncement(user(COO), { title: "Facilities only", body: "Generator service on Friday morning.", audience: { kind: "departments", ids: ["d-facilities"] }, pinned: false, publishAt: "", expiresAt: "" });
    expect(a.ok).toBe(true);
    const staff = more.listAnnouncements(user(STAFF));
    expect(staff.ok && staff.body.feed.some((x) => x.title === "Facilities only")).toBe(true);
    const burden = more.listAnnouncements(user(BURDEN));
    expect(burden.ok && burden.body.feed.some((x) => x.title === "Facilities only")).toBe(false);
    expect(staff.ok && staff.body.feed.some((x) => x.title === "Office closed for the New Year")).toBe(false);
    expect(more.createAnnouncement(user(STAFF), { title: "Hi", body: "Not allowed to post this", audience: { kind: "all", ids: [] }, pinned: false, publishAt: "", expiresAt: "" }).ok).toBe(false);
  });

  it("only the Super Admin sees statements, which include anonymous gifts", () => {
    expect(more.listStatements(user(COO)).ok).toBe(false);
    const s = more.listStatements(user(SUPER), "2026");
    expect(s.ok).toBe(true);
    if (!s.ok) return;
    expect(s.body.items.find((x) => x.donorId === "u14")?.anonymous).toBeGreaterThan(0);
    const sent = more.sendStatements(user(SUPER), { year: 2026 });
    expect(sent.ok && sent.body.sent).toBe(s.body.items.filter((x) => x.email).length);
  });
});
