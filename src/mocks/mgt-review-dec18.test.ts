import { describe, expect, it } from "vitest";
import { parseRich, plainText, safeHref } from "@/lib/richtext";
import { attachmentsProblem } from "@/lib/attachments";
import { ROLE_PERMISSIONS } from "@/lib/permissions";
import { db } from "./db";
import * as docs from "./documents-api";
import * as mgt from "./mgt-api";
import * as more from "./mgt-more-api";
import { allowed } from "./people-api";

/** The rest of the Mgt 360 review list (18 Dec 2026): tasks, incidents, announcements, charts and documents. */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const SUPER = "u50";
const COO = "u51";
const HOD = "u52";
const STAFF = "u53";
const ADMIN = "u04";
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const notes = (to: string, title: string) => db.mgt.notifications.filter((n) => n.to === to && n.title === title);
const task = (over: Record<string, unknown> = {}) => ({ from: "tasks" as const, kind: "task" as const, title: `Task ${crypto.randomUUID().slice(0, 6)}`, notes: "", startsAt: iso(Date.now() + 48 * HOUR), allDay: false, assigneeId: STAFF, departmentId: "d-facilities", reminders: [], reminderAt: [], repeat: "none" as const, ...over });
const pdf = { name: "Rota.pdf", size: 2048, type: "application/pdf", url: "data:application/pdf;base64,JVBERi0=" };

describe("tasks: department first, due dates, reminders and overdue", () => {
  it("only lets you assign someone in the chosen department", () => {
    const r = mgt.createEntry(user(COO), task({ assigneeId: "u54" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fields?.assigneeId?.[0]).toMatch(/isn't in/);
    expect(mgt.createEntry(user(COO), task()).ok).toBe(true);
  });

  it("checks custom reminders: before the due time, at most five", () => {
    const after = mgt.createEntry(user(COO), task({ reminderAt: [iso(Date.now() + 72 * HOUR)] }));
    expect(after.ok).toBe(false);
    if (!after.ok) expect(after.fields?.reminderAt?.[0]).toMatch(/before the due time/);
    const many = mgt.createEntry(user(COO), task({ reminderAt: [1, 2, 3, 4, 5, 6].map((h) => iso(Date.now() + h * HOUR)) }));
    expect(many.ok).toBe(false);
    const good = mgt.createEntry(user(COO), task({ reminderAt: [iso(Date.now() + 2 * HOUR), iso(Date.now() + HOUR)] }));
    expect(good.ok).toBe(true);
    if (good.ok) expect(good.body.reminderAt).toHaveLength(2);
  });

  it("sends a custom reminder once, when its time comes", () => {
    const at = Date.now() + HOUR;
    const r = mgt.createEntry(user(COO), task({ reminderAt: [iso(at)] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const title = `Reminder: ${r.body.title}`;
    mgt.sweepReminders(at - 60_000);
    expect(notes(STAFF, title)).toHaveLength(0);
    mgt.sweepReminders(at + 60_000);
    mgt.sweepReminders(at + 120_000);
    expect(notes(STAFF, title)).toHaveLength(1);
  });

  it("flags an overdue task, counts it and alerts the assignee and the HOD once", () => {
    const r = mgt.createEntry(user(COO), task({ startsAt: iso(Date.now() - 2 * HOUR) }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const list = mgt.getTasks(user(COO));
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    expect(list.body.items.find((t) => t.id === r.body.id)?.overdue).toBe(true);
    expect(list.body.overdue).toBeGreaterThan(0);
    mgt.getTasks(user(COO));
    expect(notes(STAFF, `Overdue: ${r.body.title}`)).toHaveLength(1);
    expect(notes(HOD, `Overdue: ${r.body.title}`)).toHaveLength(1);
    const o = mgt.overview(user(COO));
    expect(o.ok && o.body.overdueTasks).toBeGreaterThan(0);
  });
});

describe("incidents: more than one person deals with it", () => {
  it("assigns several people, tells each new one, and goes back to triaged when emptied", () => {
    const r = mgt.reportIncident(user(STAFF), { title: "Leak in the kitchen", description: "Water under the sink, getting worse.", category: "facility", severity: "medium", location: "Kitchen", occurredAt: iso(Date.now() - HOUR) } as never);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const two = mgt.updateIncident(user(COO), r.body.id, { assigneeIds: [STAFF, HOD] });
    expect(two.ok).toBe(true);
    if (!two.ok) return;
    expect(two.body.assigneeIds).toEqual([STAFF, HOD]);
    expect(two.body.assigneeNames).toHaveLength(2);
    expect(two.body.status).toBe("assigned");
    expect(db.mgt.notifications.some((n) => n.to === HOD && n.title === "Incident for you: Leak in the kitchen")).toBe(true);
    expect(mgt.updateIncident(user(COO), r.body.id, { assigneeIds: ["nobody"] }).ok).toBe(false);
    const none = mgt.updateIncident(user(COO), r.body.id, { assigneeIds: [] });
    expect(none.ok && none.body.status).toBe("triaged");
  });
});

describe("announcements: formatting, attachments and email", () => {
  it("keeps formatting and files, and emails everyone it's for when asked", () => {
    const a = more.createAnnouncement(user(COO), { title: "Rota for January", body: "## January\n- **Bring** your badge\n- See the [rota](https://example.com)", audience: { kind: "departments", ids: ["d-facilities"] }, pinned: false, publishAt: "", expiresAt: "", attachments: [pdf], sendEmail: true });
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    const seen = more.listAnnouncements(user(STAFF));
    const got = seen.ok ? seen.body.feed.find((x) => x.id === a.body.id) : undefined;
    expect(got?.attachments[0]?.name).toBe("Rota.pdf");
    const mine = more.listAnnouncements(user(COO));
    const live = mine.ok ? [...mine.body.feed, ...(mine.body.manage ?? [])].find((x) => x.id === a.body.id) : undefined;
    expect(live?.emailedTo).toBeGreaterThan(0);
    expect(live?.emailedAt).toBeTruthy();
    const n = db.mgt.notifications.find((x) => x.to === STAFF && x.title === "Announcement: Rota for January");
    expect(n?.body).not.toContain("**");
  });

  it("refuses a bad file and a body that is only formatting", () => {
    const base = { title: "Files", audience: { kind: "all" as const, ids: [] }, pinned: false, publishAt: "", expiresAt: "", sendEmail: false };
    expect(more.createAnnouncement(user(COO), { ...base, body: "A proper message here.", attachments: [{ ...pdf, name: "setup.exe" }] }).ok).toBe(false);
    expect(more.createAnnouncement(user(COO), { ...base, body: "A proper message here.", attachments: [{ ...pdf, size: 11 * 1024 * 1024 }] }).ok).toBe(false);
    expect(more.createAnnouncement(user(COO), { ...base, body: "## **x**", attachments: [] }).ok).toBe(false);
  });
});

describe("rich text and attachments", () => {
  it("parses headings, lists, bold, italic and safe links", () => {
    const blocks = parseRich("# Title\nSome **bold** and *italic* text.\n- one\n- two\n1. first\n[x](javascript:alert(1)) [y](https://tkp.church)");
    expect(blocks.map((b) => b.kind)).toEqual(["h1", "p", "ul", "ol", "p"]);
    expect(plainText("## Hi\n- **bold** [link](https://a.b)")).toBe("Hi\n• bold link");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("https://tkp.church")).toBe("https://tkp.church");
  });

  it("checks type, size and count", () => {
    expect(attachmentsProblem([pdf])).toBeNull();
    expect(attachmentsProblem([{ ...pdf, url: "http://x" }])).toMatch(/usual way/);
    expect(attachmentsProblem(Array(6).fill(pdf))).toMatch(/Up to 5/);
  });
});

describe("operations report: Tasks and Completion charts", () => {
  it("returns counts for the pie and one bar per department that add up", () => {
    const r = more.runReport(user(COO), { kind: "tasks", from: "2025-01-01", to: "2027-12-31" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const c = r.body.charts!;
    const total = c.status.approved + c.status.waiting + c.status.open + c.status.overdue;
    expect(total).toBe(r.body.rows.length);
    expect(c.departments.reduce((n, d) => n + d.approved + d.waiting + d.open + d.overdue, 0)).toBe(total);
    expect(more.runReport(user(COO), { kind: "incidents" }).ok && !("charts" in (more.runReport(user(COO), { kind: "incidents" }) as { body: object }).body)).toBe(true);
  });
});

describe("documents and SOPs", () => {
  it("gives every staff role but members the library, and only the Super Admin approval", () => {
    expect(ROLE_PERMISSIONS.tkp_member).not.toContain("docs.view");
    expect(ROLE_PERMISSIONS.staff).toContain("docs.view");
    expect(ROLE_PERMISSIONS.staff).not.toContain("docs.upload");
    expect(ROLE_PERMISSIONS.hod).toContain("docs.upload");
    expect(ROLE_PERMISSIONS.super_admin).toContain("docs.approve");
    expect(ROLE_PERMISSIONS.church_admin).not.toContain("docs.approve");
  });

  it("shows each person only their sections, and locks pending files", () => {
    const hod = docs.listDocuments(user(HOD));
    expect(hod.ok).toBe(true);
    if (!hod.ok) return;
    expect(hod.body.sections.map((s) => s.id)).toContain("mgt");
    expect(hod.body.sections.map((s) => s.id)).not.toContain("finance");
    expect(hod.body.items.every((d) => d.section !== "finance")).toBe(true);
    // Their own pending SOP is listed but locked; nobody else's pending ones show.
    const vehicle = hod.body.items.find((d) => d.title === "Vehicle Use and Fuel Log");
    expect(vehicle?.status).toBe("pending");
    expect(vehicle?.canOpen).toBe(false);
    expect(vehicle?.file.url).toBeNull();
    expect(hod.body.items.some((d) => d.title === "Prayer Wall Moderation")).toBe(false);
    const sup = docs.listDocuments(user(SUPER));
    expect(sup.ok && sup.body.pending).toBeGreaterThanOrEqual(2);
    expect(sup.ok && sup.body.items.find((d) => d.title === "Vehicle Use and Fuel Log")?.file.url).toMatch(/^data:application\/pdf/);
  });

  it("uploads, waits for approval, then opens for the section", () => {
    const f = { section: "mgt", title: "Opening and Locking Up", kind: "sop" as const, description: "Who opens and locks the building.", version: "1.0", file: pdf };
    const reader = db.staff.find((s) => s.isActive && s.roles.join() === "staff" && !allowed(s, "docs.upload"))!;
    expect(allowed(reader, "docs.view")).toBe(true);
    expect(docs.createDocument(reader, f).ok).toBe(false); // staff read, they don't add
    expect(docs.createDocument(user(HOD), { ...f, section: "finance" }).ok).toBe(false); // not their section
    expect(docs.createDocument(user(HOD), { ...f, file: { ...pdf, name: "lock.zip" } }).ok).toBe(false);
    const r = docs.createDocument(user(HOD), f);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body.status).toBe("pending");
    expect(db.mgt.notifications.some((n) => n.to === SUPER && n.title === "A document is waiting for approval")).toBe(true);
    const before = docs.listDocuments(user(STAFF));
    expect(before.ok && before.body.items.some((d) => d.id === r.body.id)).toBe(false);
    expect(docs.approveDocument(user(ADMIN), r.body.id).ok).toBe(false);
    const ok = docs.approveDocument(user(SUPER), r.body.id);
    expect(ok.ok && ok.body.status).toBe("approved");
    const after = docs.listDocuments(user(STAFF));
    const seen = after.ok ? after.body.items.find((d) => d.id === r.body.id) : undefined;
    expect(seen?.canOpen).toBe(true);
    expect(seen?.file.url).toBe(pdf.url);
    // A change by the uploader sends it back for approval, keeping the file.
    const edit = docs.updateDocument(user(HOD), r.body.id, { ...f, version: "1.1", file: null });
    expect(edit.ok && edit.body.status).toBe("pending");
    expect(edit.ok && edit.body.file.name).toBe("Rota.pdf");
  });

  it("needs a reason not to approve, and only the Super Admin deletes an approved one", () => {
    const pending = db.documents.find((d) => d.title === "Prayer Wall Moderation")!;
    expect(docs.rejectDocument(user(SUPER), pending.id, { note: "" }).ok).toBe(false);
    const r = docs.rejectDocument(user(SUPER), pending.id, { note: "Add who to call out of hours." });
    expect(r.ok && r.body.status).toBe("rejected");
    expect(db.mgt.notifications.some((n) => n.to === pending.uploadedById && n.title === "Your document wasn't approved")).toBe(true);
    const approved = db.documents.find((d) => d.title === "Asset Checks and Tagging")!;
    expect(docs.deleteDocument(user(HOD), approved.id).ok).toBe(false);
    expect(docs.deleteDocument(user(SUPER), approved.id).ok).toBe(true);
  });
});
