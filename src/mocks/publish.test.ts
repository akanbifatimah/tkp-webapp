import { beforeAll, describe, expect, it } from "vitest";
import { fromZoneLocal, toZoneLocal } from "@/features/events/event-time";
import type { Result } from "./connect-api";
import { answerLink, askConfirmations, getConfirmations, readLink, recordReply, sendReminders } from "./confirm-api";
import { db } from "./db";
import { getEvent } from "./event-api";
import { createFeed, eventIcs, feedIcs, getExports, publicIcs, revokeFeed, runExport } from "./export-api";
import { patchSlot, setParticipants } from "./programme-api";
import { analyseImport } from "./programme-import";
import { cancelSchedule, decideApproval, getPublicProgramme, previewPublic, publishEvent, tickPublishing, unpublishEvent } from "./publish-api";

// The seed publishes 168HOP 2026 (it matches the 168 module); these tests start from the draft.
beforeAll(() => {
  Object.assign(db.events.find((e) => e.id === "evt-hop26")!, { visibility: "draft", everPublished: false, publishedAt: null, publishedById: null });
});

/** M10 step 5: publishing, the public programme, confirmations, change control and exports. docs/API.md §24. */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const PASTOR = "u03";
const ADMIN = "u04"; // Church Admin
const BISI = "u28"; // Department Leader (Music), owner of 168HOP 2026
const KUNLE = "u29"; // programme coordinator, sees contacts
const SOLA = "u30"; // music coordinator
const NOW = Date.parse("2026-11-27T18:00:00Z");
const TZ = "America/Chicago";
const code = (r: Result<unknown>) => (r.ok ? null : r.code);
const body = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${JSON.stringify(r.fields ?? {})}`);
  return r.body;
};
const hop = () => db.events.find((e) => e.id === "evt-hop26")!;
const at = (wall: string) => hop().slots.find((s) => toZoneLocal(s.startsAt, TZ) === wall)!;
const rv = () => hop().rowVer;

describe("publishing (EV-15) and the public programme (EV-16)", () => {
  it("a department leader's public publish becomes a request to Church Admin", () => {
    const d = body(getEvent(user(BISI), "evt-hop26", NOW));
    expect(d.can).toMatchObject({ publish: false, requestPublish: true, approve: false });
    const r = body(publishEvent(user(BISI), "evt-hop26", { publishAt: null, rowVer: rv() }, NOW));
    expect(r.visibility).toBe("draft");
    expect(r.publish.approval).toMatchObject({ state: "pending", target: "public", requestedBy: "Bisi Coker" });
    expect(db.eventOutbox.some((o) => o.kind === "approval" && o.toName === "Esther Coleman")).toBe(true);
    expect(code(publishEvent(user(BISI), "evt-hop26", { publishAt: null, rowVer: rv() }, NOW))).toBe("PENDING");
    expect(code(decideApproval(user(BISI), "evt-hop26", { approve: true, rowVer: rv() }, NOW))).toBe("FORBIDDEN");
  });

  it("Church Admin declines with a reason, then approves; the event goes public and can't be deleted", () => {
    expect(code(decideApproval(user(ADMIN), "evt-hop26", { approve: false, note: "", rowVer: rv() }, NOW))).toBe("VALIDATION_FAILED");
    const d = body(decideApproval(user(ADMIN), "evt-hop26", { approve: false, note: "Add the stream link first", rowVer: rv() }, NOW));
    expect(d.publish.approval).toMatchObject({ state: "declined", note: "Add the stream link first" });
    body(publishEvent(user(BISI), "evt-hop26", { publishAt: null, rowVer: rv() }, NOW));
    const ok2 = body(decideApproval(user(ADMIN), "evt-hop26", { approve: true, rowVer: rv() }, NOW));
    expect(ok2.visibility).toBe("public");
    expect(ok2.everPublished).toBe(true);
    expect(ok2.can.delete).toBe(false);
    expect(db.eventOutbox.some((o) => o.kind === "decision" && o.toName === "Bisi Coker")).toBe(true);
  });

  it("the public programme is an allow-list: confirmed names only, no contacts, notes, band or backup; youth choirs by name", () => {
    const p = body(getPublicProgramme("168-hours-of-praise-2026", {}, NOW));
    const all = p.days.flatMap((d) => d.slots);
    const json = JSON.stringify(p);
    expect(json).not.toMatch(/@example|\+1281|internalNote|phone|email/);
    expect(all.every((s) => s.band === null && s.backup === null)).toBe(true);
    const pencilled = all.find((s) => s.id === at("2026-12-27T15:00").id)!;
    expect(pencilled.who).toBeNull();
    expect(all.find((s) => s.id === at("2026-12-25T19:00").id)!.who).toBe("Min. Grace Eze / Min. Ruth Danjuma");
    expect(all.some((s) => s.who === "TKP Youth Choir")).toBe(true);
    expect(p.maxAge).toBe(300);
    expect(body(getPublicProgramme("168-hours-of-praise-2026", { q: "grace eze" }, NOW)).days.flatMap((d) => d.slots).length).toBeGreaterThan(0);
    expect(code(getPublicProgramme("no-such-event", {}, NOW))).toBe("NOT_FOUND");
    expect(body(previewPublic(user(SOLA), "evt-hop26", NOW)).event.name).toBe("168 Hours of Praise 2026");
  });

  it("unpublishing needs a reason; a scheduled publish happens at its time", () => {
    expect(code(unpublishEvent(user(ADMIN), "evt-hop26", { rowVer: rv(), reason: "" }, NOW))).toBe("VALIDATION_FAILED");
    expect(body(unpublishEvent(user(ADMIN), "evt-hop26", { rowVer: rv(), reason: "Fixing names" }, NOW)).visibility).toBe("draft");
    const when = new Date(NOW + 3_600_000).toISOString();
    const s = body(publishEvent(user(ADMIN), "evt-hop26", { publishAt: when, rowVer: rv() }, NOW));
    expect(s).toMatchObject({ visibility: "draft", publish: { publishAt: when } });
    const c = body(cancelSchedule(user(ADMIN), "evt-hop26", { rowVer: rv() }, NOW));
    expect(c.publish.publishAt).toBeNull();
    body(publishEvent(user(ADMIN), "evt-hop26", { publishAt: when, rowVer: rv() }, NOW));
    tickPublishing(NOW + 2 * 3_600_000);
    expect(hop().visibility).toBe("public");
    expect(hop().history.at(-1)!.note).toBe("As scheduled");
  });
});

describe("change control on a published programme (EV-22)", () => {
  const LATE = Date.parse(fromZoneLocal("2026-12-24T10:00", TZ));
  it("asks who to tell; within 24 hours it needs a reason; a quiet edit tells nobody", () => {
    const s = at("2026-12-28T10:00");
    expect(code(patchSlot(user(KUNLE), "evt-hop26", s.id, { title: "Morning glory", version: s.version }, NOW))).toBe("CHANGE_CONTROL");
    const n = db.eventOutbox.length;
    body(patchSlot(user(KUNLE), "evt-hop26", s.id, { title: "Morning glory", version: s.version, change: { reason: "", notify: ["people", "team"], quiet: false } }, NOW));
    expect(db.eventOutbox.length).toBeGreaterThan(n);
    expect(db.eventOutbox.slice(0, db.eventOutbox.length - n).some((o) => o.kind === "change" && o.toName === "Bisi Coker")).toBe(true);
    const soon = at("2026-12-24T19:00");
    expect(code(patchSlot(user(KUNLE), "evt-hop26", soon.id, { title: "Opening", version: soon.version, change: { reason: "", notify: [], quiet: true } }, LATE))).toBe("REASON_NEEDED");
    const m = db.eventOutbox.length;
    body(patchSlot(user(KUNLE), "evt-hop26", soon.id, { title: "Opening", version: soon.version, change: { reason: "Typo in the title", notify: ["people"], quiet: true } }, LATE));
    expect(db.eventOutbox.length).toBe(m);
    expect(hop().history.at(-1)).toMatchObject({ action: "Quiet edit: title changed", note: "Typo in the title" });
    // People changes are gated too; internal notes aren't.
    expect(code(setParticipants(user(KUNLE), "evt-hop26", soon.id, { participants: [], version: soon.version }, NOW))).toBe("CHANGE_CONTROL");
    expect(patchSlot(user(KUNLE), "evt-hop26", soon.id, { internalNote: "Mic 2", version: soon.version }, NOW).ok).toBe(true);
  });
});

describe("confirmations (EV-14)", () => {
  it("lists everyone with their request, consent and next reminder", () => {
    const c = body(getConfirmations(user(KUNLE), "evt-hop26", NOW));
    expect(c.counts.waiting).toBeGreaterThan(0);
    expect(c.counts.confirmed).toBeGreaterThan(0);
    const seun = c.rows.find((r) => r.name === "Minister Seun Afolabi")!;
    expect(seun).toMatchObject({ channels: [], request: null });
    expect(body(getConfirmations(user(SOLA), "evt-hop26", NOW)).can.ask).toBe(false);
  });

  it("asks by email, prepares WhatsApp and text, and skips people without consent", () => {
    const pen = at("2026-12-27T15:00"); // Seun: no contact
    const free = hop().slots.find((s) => s.status === "pencilled" && s.participants.length === 1 && s.participants[0]!.personId !== "pp-021")!;
    const r = body(askConfirmations(user(KUNLE), "evt-hop26", { keys: [`${pen.id}|pp-021`, `${free.id}|${free.participants[0]!.personId}`], origin: "https://hub.test" }, NOW));
    expect(r.asked).toBe(1);
    expect(r.skipped).toEqual([{ name: "Minister Seun Afolabi", reason: "No phone number or email" }]);
    expect(r.prepared.map((p) => p.channel).sort()).toEqual(["text", "whatsapp"]);
    expect(r.prepared[0]!.open).toMatch(/^(https:\/\/wa\.me\/|sms:)/);
    expect(free.status).toBe("invited");
    expect(db.eventOutbox.some((o) => o.kind === "request" && o.channel === "email" && o.slotId === free.id && o.status === "sent")).toBe(true);
    expect(code(askConfirmations(user(SOLA), "evt-hop26", { keys: [] }, NOW))).toBe("FORBIDDEN");
  });

  it("the link needs no sign-in, is single use, and confirms the slot when everyone has", () => {
    const free = hop().slots.find((s) => s.status === "invited" && db.confirmations.some((c) => c.slotId === s.id && c.status === "pending" && c.askedAt === new Date(NOW).toISOString()))!;
    const c = db.confirmations.find((x) => x.slotId === free.id && x.status === "pending")!;
    expect(body(readLink(c.token, NOW))).toMatchObject({ status: "pending", open: true });
    const r = body(answerLink(c.token, { answer: "confirm" }, NOW));
    expect(r.status).toBe("confirmed");
    expect(free.status).toBe("confirmed");
    expect(code(answerLink(c.token, { answer: "decline" }, NOW))).toBe("USED");
    expect(code(readLink("nope", NOW))).toBe("NOT_FOUND");
  });

  it("can't make it sets the slot to Declined and tells the team; replies by phone are recorded with their channel", () => {
    const c = db.confirmations.find((x) => x.eventId === "evt-hop26" && x.status === "pending" && hop().slots.find((s) => s.id === x.slotId)!.participants.length === 1)!;
    const s = hop().slots.find((x) => x.id === c.slotId)!;
    body(answerLink(c.token, { answer: "decline", reason: "Travelling that week" }, NOW));
    expect(s.status).toBe("declined");
    expect(db.eventOutbox.some((o) => o.kind === "declined" && o.body.includes("Travelling that week"))).toBe(true);
    const other = hop().slots.find((x) => x.status === "invited" && x.participants.length === 1)!;
    const key = `${other.id}|${other.participants[0]!.personId}`;
    expect(code(recordReply(user(KUNLE), "evt-hop26", { key, answer: "confirm" }, NOW))).toBe("VALIDATION_FAILED");
    const v = body(recordReply(user(KUNLE), "evt-hop26", { key, answer: "confirm", via: "phone" }, NOW));
    expect(v.rows.find((r) => r.key === key)!.request).toMatchObject({ status: "confirmed", via: "phone" });
    expect(other.status).toBe("confirmed");
  });

  it("sends the reminders that are due, by the channel the person agreed to", () => {
    const LATER = Date.parse("2026-12-22T18:00:00Z"); // inside 7 days of every slot
    const before = body(getConfirmations(user(KUNLE), "evt-hop26", LATER)).counts.remindersDue;
    expect(before).toBeGreaterThan(0);
    const after = body(sendReminders(user(KUNLE), "evt-hop26", {}, LATER));
    expect(after.counts.remindersDue).toBe(0);
    expect(db.eventOutbox.some((o) => o.kind === "reminder")).toBe(true);
    expect(code(sendReminders(user(KUNLE), "evt-hop26", {}, LATER))).toBe("NOTHING");
  });
});

describe("exports and calendar files (EV-19, EV-31)", () => {
  it("contacts need event.contacts.export and a confirmation; every export is logged", () => {
    expect(code(runExport(user(KUNLE), "evt-hop26", { kind: "run", contacts: true }, NOW))).toBe("FORBIDDEN");
    expect(code(runExport(user(ADMIN), "evt-hop26", { kind: "run", contacts: true }, NOW))).toBe("CONFIRM_CONTACTS");
    const r = body(runExport(user(ADMIN), "evt-hop26", { kind: "run", contacts: true, confirmed: true, format: "pdf" }, NOW));
    expect(r.tables[0]!.columns).toContain("Phone");
    expect(r.subtitle).toMatch(/CONTAINS PHONE NUMBERS/);
    const plain = body(runExport(user(KUNLE), "evt-hop26", { kind: "run", contacts: false }, NOW));
    expect(plain.tables[0]!.columns).not.toContain("Phone");
    expect(plain.tables[0]!.rows).toHaveLength(168);
    expect(body(getExports(user(ADMIN), "evt-hop26", NOW)).log.some((x) => x.contacts)).toBe(true);
  });

  it("the band, cover, person and public sheets; the Lead Pastor can take the public one only", () => {
    expect(body(runExport(user(SOLA), "evt-hop26", { kind: "band", contacts: false }, NOW)).tables[0]!.columns.slice(0, 5)).toEqual(["Day", "Time", "Minister", "Band", "Piano 1"]);
    expect(body(runExport(user(KUNLE), "evt-hop26", { kind: "cover", contacts: false }, NOW)).tables.map((t) => t.title)).toEqual(["Daily choir director", "Duty manager"]);
    const p = body(runExport(user(KUNLE), "evt-hop26", { kind: "person", personId: "pp-005", contacts: false }, NOW));
    expect(p.tables[0]!.rows.length).toBeGreaterThan(3);
    expect(code(runExport(user(PASTOR), "evt-hop26", { kind: "run", contacts: false }, NOW))).toBe("FORBIDDEN");
    expect(body(runExport(user(PASTOR), "evt-hop26", { kind: "public", contacts: false }, NOW)).tables[0]!.columns).toEqual(["Day", "Time", "Title", "Ministering", "Note"]);
  });

  it("the Excel workbook is in the template's shape, so it imports back with no changes", () => {
    const w = body(runExport(user(KUNLE), "evt-hop26", { kind: "workbook", contacts: false }, NOW));
    expect(w.tables.map((t) => t.title)).toEqual(["Schedule", "Band formation", "Cover shifts"]);
    const sheets = w.tables.map((t) => ({ name: t.title, data: [t.columns, ...t.rows] }));
    const j = body(analyseImport(user(KUNLE), "evt-hop26", { fileName: "round trip.xlsx", fileSize: 9000, sheets }, NOW));
    expect(j.layout).toBe("template");
    expect(j.counts).toMatchObject({ errors: 0, added: 0 });
    expect(j.rows.filter((r) => r.outcome === "changed").map((r) => `${r.ministerText}: ${r.changes.join(",")}`)).toEqual([]);
    expect(j.shifts.every((s) => !s.issues.length)).toBe(true);
  });

  it("calendar files for the event, a day, a slot and a person; private feeds can be revoked", () => {
    const t = body(eventIcs(user(KUNLE), "evt-hop26", { scope: "person", personId: "pp-005" }, NOW)).text;
    expect(t).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect((t.match(/BEGIN:VEVENT/g) ?? []).length).toBeGreaterThan(3);
    expect(t).not.toMatch(/@example\.org/);
    expect(body(eventIcs(user(KUNLE), "evt-hop26", { scope: "day", day: "2026-12-25" }, NOW)).text.match(/BEGIN:VEVENT/g)).toHaveLength(24);
    expect(publicIcs("168-hours-of-praise-2026", { scope: "event" }, NOW).ok).toBe(true);
    const f = body(createFeed(user(KUNLE), "evt-hop26", NOW));
    const mine = f.feeds.find((x) => x.mine)!;
    const token = mine.url.split("/").at(-1)!.replace(".ics", "");
    expect(body(feedIcs(token, NOW)).text).toMatch(/BEGIN:VEVENT/);
    body(revokeFeed(user(KUNLE), "evt-hop26", mine.id, NOW));
    expect(code(feedIcs(token, NOW))).toBe("NOT_FOUND");
  });
});
