import { beforeAll, describe, expect, it } from "vitest";
import { fromZoneLocal, toZoneLocal, zoneDate, zoneSlot } from "@/features/events/event-time";
import type { BasicsInput } from "@/features/events/event-types";
import type { Result } from "./connect-api";
import { db } from "./db";
import {
  addGrant,
  createEvent,
  createEventService,
  deleteEvent,
  finishSetup,
  generateSlots,
  getEvent,
  listEvents,
  listTemplates,
  readiness,
  removeGrant,
  saveAudience,
  saveBasics,
  saveDates,
  saveProgramme,
  saveRoles,
  saveTemplate,
  slotCount,
} from "./event-api";

// The seed publishes 168HOP 2026 (it matches the 168 module); these tests start from the draft.
beforeAll(() => {
  Object.assign(db.events.find((e) => e.id === "evt-hop26")!, { visibility: "draft", everPublished: false, publishedAt: null, publishedById: null });
});

/** M10 step 1: events, the setup wizard, templates and slots (PRD EV-1 to EV-4, EV-33, EV-36, EV-37). docs/API.md §20. */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const TECH_TEAM = "u02";
const PASTOR = "u03";
const CHURCH_ADMIN = "u04";
const MEMBER = "u13";
const BISI = "u28"; // Music Department Leader, owner of 168HOP 2026
const KUNLE = "u29"; // 168HOP programme coordinator
const FUNMI = "u31"; // 168HOP duty manager (expiring grant)
const NOW = Date.parse("2026-11-27T18:00:00Z");
const code = (r: Result<unknown>) => (r.ok ? null : r.code);
const body = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${JSON.stringify(r.fields ?? {})}`);
  return r.body;
};
const basics = (over: Partial<BasicsInput> = {}): BasicsInput => ({
  name: "Test Night of Worship",
  description: "",
  place: "in_person",
  venue: "Main auditorium",
  streamUrl: "",
  department: "Music",
  contact: { name: "Music office", email: "music@tkp.example", phone: "" },
  timeZone: "America/Chicago",
  seriesId: null,
  newSeries: "",
  cover: null,
  ...over,
});

describe("time in the event's zone (EV-37)", () => {
  it("round-trips wall-clock times across daylight saving", () => {
    for (const tz of ["America/Chicago", "Europe/London", "Africa/Lagos"])
      for (const wall of ["2026-03-08T01:30", "2026-03-08T03:30", "2026-11-01T00:30", "2026-12-24T19:00"]) expect(toZoneLocal(fromZoneLocal(wall, tz), tz)).toBe(wall);
    expect(fromZoneLocal("2026-12-24T19:00", "America/Chicago")).toBe("2026-12-25T01:00:00.000Z");
    // The weekday and date come from the local date, not UTC.
    expect(zoneDate("2026-12-25T01:00:00.000Z", "America/Chicago")).toBe("2026-12-24");
    expect(zoneSlot("2026-12-25T05:00:00.000Z", "2026-12-25T06:00:00.000Z", "America/Chicago")).toBe("11:00 pm – midnight");
  });
});

describe("who sees events (EV-33)", () => {
  it("admins and Tech Team see every event; the Lead Pastor sees totals only", () => {
    for (const id of [CHURCH_ADMIN, "u01", TECH_TEAM]) expect(body(listEvents(user(id), { when: "all" }, NOW)).scope).toBe("all");
    const pastor = body(listEvents(user(PASTOR), { when: "all" }, NOW));
    expect(pastor.scope).toBe("summary");
    expect(pastor.can.create).toBe(false);
    const hop = body(getEvent(user(PASTOR), "evt-hop26", NOW));
    expect(hop.summaryOnly).toBe(true);
    expect(hop.grants).toBeNull();
    expect(hop.contact).toBeNull();
    expect(hop.history).toEqual([]);
    expect(hop.slots).toBe(168);
    expect(listEvents(user(MEMBER), {}, NOW).status).toBe(403);
  });

  it("a Department Leader sees their department's events; the event team sees the events they're on", () => {
    const bisi = body(listEvents(user(BISI), { when: "all" }, NOW));
    expect(bisi.scope).toBe("mine");
    expect(bisi.items.map((e) => e.id).sort()).toEqual(["evt-hop25", "evt-hop26"]);
    expect(bisi.can).toEqual({ create: true, departments: ["Music"], directory: true });
    expect(body(listEvents(user(KUNLE), { when: "all" }, NOW)).items.map((e) => e.id)).toEqual(["evt-hop26"]);
    expect(getEvent(user(KUNLE), "evt-xover26", NOW).status).toBe(403);
    // A duty manager's grant ends with the event: afterwards it's gone.
    expect(getEvent(user(FUNMI), "evt-hop26", NOW).ok).toBe(true);
    expect(getEvent(user(FUNMI), "evt-hop26", Date.parse("2027-01-02T00:00:00Z")).status).toBe(403);
    expect(getEvent(user(FUNMI), "evt-hop25", NOW).status).toBe(403);
  });

  it("only owners, the department's leader and the admins change an event", () => {
    expect(body(getEvent(user(BISI), "evt-hop26", NOW)).can).toMatchObject({ edit: true, grantOwner: true, template: false });
    expect(body(getEvent(user(KUNLE), "evt-hop26", NOW)).can.edit).toBe(false);
    expect(body(getEvent(user(TECH_TEAM), "evt-hop26", NOW)).can.edit).toBe(false);
    expect(body(getEvent(user(CHURCH_ADMIN), "evt-hop26", NOW)).can).toMatchObject({ edit: true, template: true, approval: true });
    const e = db.events.find((x) => x.id === "evt-hop26")!;
    expect(saveBasics(user(KUNLE), e.id, { ...basics({ name: "Changed" }), rowVer: e.rowVer }, NOW).status).toBe(403);
  });
});

describe("the list", () => {
  it("upcoming events in date order, drafts, past, with counts", () => {
    const r = body(listEvents(user(CHURCH_ADMIN), { when: "upcoming" }, NOW));
    expect(r.items.map((e) => e.name)).toEqual(["Power Night: December", "168 Hours of Praise 2026", "Cross Over Service 2026"]);
    expect(r.counts).toMatchObject({ upcoming: 3, drafts: 3, past: 2 });
    expect(r.stats.next?.name).toBe("Power Night: December");
    expect(r.stats.upcomingSlots).toBe(171);
    const hop = r.items[1]!;
    expect(hop).toMatchObject({ series: "168 Hours of Praise", edition: 2026, slots: 168, visibility: "draft", when: "upcoming" });
    expect(hop.ready).toEqual({ done: 8, total: 8 });
    expect(body(listEvents(user(CHURCH_ADMIN), { when: "past" }, NOW)).items.map((e) => e.name)).toEqual(["Thanksgiving Service", "168 Hours of Praise 2025"]);
    expect(body(listEvents(user(CHURCH_ADMIN), { when: "all", q: "youth" }, NOW)).items.map((e) => e.name)).toEqual(["Youth Conference 2027"]);
    expect(body(listEvents(user(CHURCH_ADMIN), { when: "all", type: "programmed" }, NOW)).items).toHaveLength(3);
  });

  it("the programme by day, in the event's time zone, from 7 pm Christmas Eve to 7 pm New Year's Eve", () => {
    const hop = body(getEvent(user(CHURCH_ADMIN), "evt-hop26", NOW));
    expect(hop.days.map((d) => [d.date, d.slots])).toEqual([
      ["2026-12-24", 5],
      ["2026-12-25", 24],
      ["2026-12-26", 24],
      ["2026-12-27", 24],
      ["2026-12-28", 24],
      ["2026-12-29", 24],
      ["2026-12-30", 24],
      ["2026-12-31", 19],
    ]);
    expect(hop.gaps).toBe(0);
    expect(hop.slotList.filter((s) => s.type === "prayer")).toHaveLength(7);
    expect(hop.service?.name).toBe("168 Hours of Praise");
  });
});

describe("creating an event (EV-2, EV-3)", () => {
  it("from the 168 Hours of Praise template: eight positions, two cover roles, the confirmation defaults; the creator owns it", () => {
    const tpls = body(listTemplates(user(BISI))).items;
    expect(tpls[0]).toMatchObject({ id: "tpl-168", builtIn: true, slotCount: 168, slotMinutes: 60 });
    const e = body(createEvent(user(BISI), { ...basics({ name: "168 Hours of Praise 2027", seriesId: "ser-168" }), type: "programmed", templateId: "tpl-168" }, NOW));
    expect(e.visibility).toBe("draft");
    expect(e.positions.map((p) => p.label)).toEqual(["Piano 1", "Piano 2", "Bass guitar", "Guitar", "Drums", "G-Drums", "Talking drums", "Omele"]);
    expect(e.coverRoles.map((r) => r.label)).toEqual(["Daily choir director", "Duty manager"]);
    expect(e.confirmations).toEqual({ askDays: 21, reminderHours: [168, 48, 2], channels: ["email", "whatsapp", "text"] });
    expect(e.sharing).toMatchObject({ audience: "public", approvalRequired: true, namesAfterConfirmed: true, showBand: false, showBackup: false });
    expect(e.grants?.map((g) => [g.name, g.role])).toEqual([["Bisi Coker", "owner"]]);
    expect(e.setupStep).toBe(2);
    expect(db.audit[0]!.action).toBe("events.create");

    // EV-4: 168 one-hour slots from 7 pm; the 6 am hour is open prayer, the noon hour the family hour.
    const start = fromZoneLocal("2027-12-24T19:00", "America/Chicago");
    const g = body(generateSlots(user(BISI), e.id, { firstStart: start, slotMinutes: 60, count: 168, until: null, rowVer: e.rowVer }, NOW));
    expect(g.slots).toBe(168);
    expect(g.edition).toBe(2027);
    expect(g.endsAt).toBe(fromZoneLocal("2027-12-31T19:00", "America/Chicago"));
    expect(g.slotList.find((s) => toZoneLocal(s.startsAt, "America/Chicago").endsWith("T06:00"))?.type).toBe("prayer");
    expect(g.slotList.find((s) => toZoneLocal(s.startsAt, "America/Chicago").endsWith("T12:00"))?.type).toBe("family");
    // Replacing slots needs a confirmation.
    const again = generateSlots(user(BISI), e.id, { firstStart: start, slotMinutes: 60, count: 24, until: null, rowVer: g.rowVer }, NOW);
    expect(code(again)).toBe("SLOTS_EXIST");
    const replaced = body(generateSlots(user(BISI), e.id, { firstStart: start, slotMinutes: 60, count: 24, until: null, replace: true, rowVer: g.rowVer }, NOW));
    expect(replaced.slots).toBe(24);
    expect(replaced.history[0]!.action).toBe("Replaced 168 slots with 24");
    expect(deleteEvent(user(BISI), e.id, { rowVer: replaced.rowVer }, NOW).ok).toBe(true);
  });

  it("checks the basics, and a Department Leader only creates for their department", () => {
    const bad = createEvent(user(BISI), { ...basics({ name: "x", department: "Youth", streamUrl: "live.example", contact: { name: "", email: "nope", phone: "123" } }), type: "standard", templateId: null }, NOW);
    expect(code(bad)).toBe("VALIDATION_FAILED");
    expect(!bad.ok && Object.keys(bad.fields!).sort()).toEqual(["contact.email", "contact.phone", "department", "name", "streamUrl"]);
    expect(createEvent(user(KUNLE), { ...basics(), type: "standard", templateId: null }, NOW).status).toBe(403);
    expect(createEvent(user(TECH_TEAM), { ...basics(), type: "standard", templateId: null }, NOW).status).toBe(403);
    // Church Admin creates for any department.
    const e = body(createEvent(user(CHURCH_ADMIN), { ...basics({ department: "Youth", newSeries: "Youth Week" }), type: "standard", templateId: null }, NOW));
    expect(e.series).toBe("Youth Week");
    expect(deleteEvent(user(CHURCH_ADMIN), e.id, { rowVer: e.rowVer }, NOW).ok).toBe(true);
  });

  it("one edition a year in a series (EV-1)", () => {
    const e = body(createEvent(user(CHURCH_ADMIN), { ...basics({ seriesId: "ser-168" }), type: "programmed", templateId: null }, NOW));
    const r = generateSlots(user(CHURCH_ADMIN), e.id, { firstStart: fromZoneLocal("2026-12-01T19:00", "America/Chicago"), slotMinutes: 60, count: 3, until: null, rowVer: e.rowVer }, NOW);
    expect(!r.ok && r.fields?.firstStart?.[0]).toMatch(/already has a 2026 edition/);
    expect(deleteEvent(user(CHURCH_ADMIN), e.id, { rowVer: e.rowVer }, NOW).ok).toBe(true);
  });
});

describe("slots (EV-4)", () => {
  it("by an end time, within limits", () => {
    const e = body(createEvent(user(CHURCH_ADMIN), { ...basics(), type: "programmed", templateId: null }, NOW));
    const start = fromZoneLocal("2027-02-05T19:00", "America/Chicago");
    expect(slotCount({ firstStart: start, slotMinutes: 45, count: null, until: fromZoneLocal("2027-02-05T22:00", "America/Chicago") })).toBe(4);
    const both = generateSlots(user(CHURCH_ADMIN), e.id, { firstStart: start, slotMinutes: 60, count: 3, until: start, rowVer: e.rowVer }, NOW);
    expect(!both.ok && Object.keys(both.fields!)).toEqual(["count"]);
    const short = generateSlots(user(CHURCH_ADMIN), e.id, { firstStart: start, slotMinutes: 10, count: 2000, until: null, rowVer: e.rowVer }, NOW);
    expect(!short.ok && Object.keys(short.fields!).sort()).toEqual(["count", "slotMinutes"]);
    const long = generateSlots(user(CHURCH_ADMIN), e.id, { firstStart: start, slotMinutes: 480, count: 100, until: null, rowVer: e.rowVer }, NOW);
    expect(!long.ok && long.fields?.count?.[0]).toMatch(/31 days at most/);
    const g = body(generateSlots(user(CHURCH_ADMIN), e.id, { firstStart: start, slotMinutes: 45, count: null, until: fromZoneLocal("2027-02-05T22:00", "America/Chicago"), rowVer: e.rowVer }, NOW));
    expect(g.slotList.map((s) => zoneSlot(s.startsAt, s.endsAt, "America/Chicago"))).toEqual(["7:00 pm – 7:45 pm", "7:45 pm – 8:30 pm", "8:30 pm – 9:15 pm", "9:15 pm – 10:00 pm"]);
    // Stale versions are refused.
    expect(code(saveBasics(user(CHURCH_ADMIN), e.id, { ...basics(), rowVer: e.rowVer }, NOW))).toBe("STALE");
    expect(deleteEvent(user(CHURCH_ADMIN), e.id, { rowVer: g.rowVer }, NOW).ok).toBe(true);
  });

  it("a standard event has dates, not slots", () => {
    const e = body(createEvent(user(CHURCH_ADMIN), { ...basics(), type: "standard", templateId: null }, NOW));
    expect(code(generateSlots(user(CHURCH_ADMIN), e.id, { firstStart: new Date(NOW).toISOString(), slotMinutes: 60, count: 1, until: null, rowVer: e.rowVer }, NOW))).toBe("STANDARD");
    const bad = saveDates(user(CHURCH_ADMIN), e.id, { startsAt: "2027-03-01T18:00:00Z", endsAt: "2027-03-01T17:00:00Z", rowVer: e.rowVer }, NOW);
    expect(!bad.ok && bad.fields?.endsAt).toEqual(["End after the start."]);
    const d = body(saveDates(user(CHURCH_ADMIN), e.id, { startsAt: "2027-03-01T18:00:00Z", endsAt: "2027-03-01T20:00:00Z", rowVer: e.rowVer }, NOW));
    expect(d.readiness.find((x) => x.id === "dates")?.done).toBe(true);
    // Standard events skip the Programme step.
    expect(d.setupStep).toBe(3);
    expect(deleteEvent(user(CHURCH_ADMIN), e.id, { rowVer: d.rowVer }, NOW).ok).toBe(true);
  });
});

describe("teams and roles (EV-8, EV-10, EV-33)", () => {
  it("positions are renamed, reordered and hidden, never removed", () => {
    const e = db.events.find((x) => x.id === "evt-power12")!;
    const [k, b, d] = e.positions;
    const bad = saveRoles(user(CHURCH_ADMIN), e.id, { positions: [k!, b!], coverRoles: e.coverRoles, rowVer: e.rowVer }, NOW);
    expect(!bad.ok && bad.fields?.positions?.[0]).toBe("Hide Drums instead of removing it.");
    const dup = saveRoles(user(CHURCH_ADMIN), e.id, { positions: [k!, { ...b!, label: "keyboard" }, d!], coverRoles: e.coverRoles, rowVer: e.rowVer }, NOW);
    expect(!dup.ok && dup.fields?.["positions.1"]?.[0]).toMatch(/Two positions have this name/);
    const r = body(
      saveRoles(user(CHURCH_ADMIN), e.id, { positions: [d!, k!, { ...b!, hidden: true }, { id: "", label: "Guitar", hidden: false }], coverRoles: [...e.coverRoles, { id: "", label: "Usher lead", kind: "custom" }], rowVer: e.rowVer }, NOW),
    );
    expect(r.positions.map((p) => `${p.label}${p.hidden ? " (hidden)" : ""}`)).toEqual(["Drums", "Keyboard", "Bass guitar (hidden)", "Guitar"]);
    expect(r.coverRoles.map((c) => c.label)).toEqual(["Duty manager", "Usher lead"]);
  });

  it("adds people with a role; a duty manager's access has an end; only admins and the leader add owners", () => {
    const e = db.events.find((x) => x.id === "evt-power12")!;
    expect(readiness(e, NOW).find((x) => x.id === "owner")?.done).toBe(false);
    const noEnd = addGrant(user(CHURCH_ADMIN), e.id, { staffId: FUNMI, role: "duty", contacts: false, expiresAt: null, rowVer: e.rowVer }, NOW);
    expect(!noEnd.ok && Object.keys(noEnd.fields!)).toEqual(["expiresAt"]);
    const past = addGrant(user(CHURCH_ADMIN), e.id, { staffId: FUNMI, role: "duty", contacts: false, expiresAt: "2026-01-01T00:00:00Z", rowVer: e.rowVer }, NOW);
    expect(!past.ok && past.fields?.expiresAt).toEqual(["Choose a time in the future."]);
    const member = addGrant(user(CHURCH_ADMIN), e.id, { staffId: MEMBER, role: "viewer", contacts: false, expiresAt: null, rowVer: e.rowVer }, NOW);
    expect(!member.ok && Object.keys(member.fields!)).toEqual(["staffId"]);
    const a = body(addGrant(user(CHURCH_ADMIN), e.id, { staffId: KUNLE, role: "owner", contacts: true, expiresAt: null, rowVer: e.rowVer }, NOW));
    expect(a.readiness.find((x) => x.id === "owner")?.done).toBe(true);
    expect(code(addGrant(user(CHURCH_ADMIN), e.id, { staffId: KUNLE, role: "owner", contacts: true, expiresAt: null, rowVer: a.rowVer }, NOW))).toBe("ALREADY_ON_TEAM");
    // Kunle now owns Power Night: he manages its team but can't add another owner.
    const k = body(getEvent(user(KUNLE), e.id, NOW));
    expect(k.can).toMatchObject({ edit: true, grants: true, grantOwner: false });
    const own = addGrant(user(KUNLE), e.id, { staffId: BISI, role: "owner", contacts: false, expiresAt: null, rowVer: k.rowVer }, NOW);
    expect(!own.ok && Object.keys(own.fields!)).toEqual(["role"]);
    const duty = body(addGrant(user(KUNLE), e.id, { staffId: FUNMI, role: "duty", contacts: false, expiresAt: "2026-12-12T06:00:00Z", rowVer: k.rowVer }, NOW));
    const g = duty.grants!.find((x) => x.role === "duty")!;
    expect(g).toMatchObject({ name: "Funmi Lawal", expired: false, grantedBy: "Kunle Ojo" });
    const ownerGrant = duty.grants!.find((x) => x.role === "owner")!;
    expect(removeGrant(user(KUNLE), e.id, ownerGrant.id, { rowVer: duty.rowVer }, NOW).status).toBe(403);
    const removed = body(removeGrant(user(KUNLE), e.id, g.id, { rowVer: duty.rowVer }, NOW));
    expect(removed.grants!.map((x) => x.role)).toEqual(["owner"]);
    expect(db.audit[0]).toMatchObject({ action: "events.revoke", target: e.id });
  });
});

describe("audience and the service link (EV-15, EV-36)", () => {
  it("approval stays on for public events unless Church Admin turns it off; a service links to one event", () => {
    const e = db.events.find((x) => x.id === "evt-hop26")!;
    const off = { ...e.sharing, approvalRequired: false };
    const leader = saveAudience(user(BISI), e.id, { sharing: off, serviceId: e.serviceId, rowVer: e.rowVer }, NOW);
    expect(!leader.ok && Object.keys(leader.fields!)).toEqual(["approvalRequired"]);
    const taken = saveAudience(user(BISI), e.id, { sharing: e.sharing, serviceId: "svc-6", rowVer: e.rowVer }, NOW);
    expect(!taken.ok && taken.fields?.serviceId).toEqual(["Cross Over is already linked to Cross Over Service 2026."]);
    const weekly = saveAudience(user(BISI), e.id, { sharing: e.sharing, serviceId: "svc-1", rowVer: e.rowVer }, NOW);
    expect(!weekly.ok && Object.keys(weekly.fields!)).toEqual(["serviceId"]);
    const admin = body(saveAudience(user(CHURCH_ADMIN), e.id, { sharing: off, serviceId: e.serviceId, rowVer: e.rowVer }, NOW));
    expect(admin.sharing.approvalRequired).toBe(false);
    body(saveAudience(user(CHURCH_ADMIN), e.id, { sharing: { ...off, approvalRequired: true }, serviceId: e.serviceId, rowVer: admin.rowVer }, NOW));
  });

  it("creates a service on the event's dates, and keeps it on them when the slots move", () => {
    const e = db.events.find((x) => x.id === "evt-power12")!;
    const before = db.services.length;
    const r = body(createEventService(user(CHURCH_ADMIN), e.id, { rowVer: e.rowVer }, NOW));
    expect(db.services).toHaveLength(before + 1);
    expect(r.service).toMatchObject({ name: "Power Night: December", startsOn: "2026-12-11", endsOn: "2026-12-11" });
    expect(code(createEventService(user(CHURCH_ADMIN), e.id, { rowVer: r.rowVer }, NOW))).toBe("LINKED");
    const moved = body(generateSlots(user(CHURCH_ADMIN), e.id, { firstStart: fromZoneLocal("2026-12-18T19:00", "America/Chicago"), slotMinutes: 60, count: 3, until: null, replace: true, rowVer: r.rowVer }, NOW));
    expect(moved.service).toMatchObject({ startsOn: "2026-12-18", endsOn: "2026-12-18" });
    expect(db.services.find((s) => s.id === moved.service!.id)!.shortForm).toBe(true);
  });
});

describe("programme settings, finishing, templates and deleting", () => {
  it("checks the confirmation timing (EV-14) and the programme rules (EV-13)", () => {
    const e = db.events.find((x) => x.id === "evt-power12")!;
    const bad = saveProgramme(user(CHURCH_ADMIN), e.id, { rules: { consecutiveLimit: 0, unconfirmedDays: 7 }, confirmations: { askDays: 2, reminderHours: [168], channels: [] }, rowVer: e.rowVer }, NOW);
    expect(!bad.ok && Object.keys(bad.fields!).sort()).toEqual(["channels", "consecutiveLimit", "reminderHours"]);
    const r = body(saveProgramme(user(CHURCH_ADMIN), e.id, { rules: { consecutiveLimit: 2, unconfirmedDays: 5 }, confirmations: { askDays: 14, reminderHours: [2, 48, 2], channels: ["email"] }, rowVer: e.rowVer }, NOW));
    expect(r.confirmations).toEqual({ askDays: 14, reminderHours: [48, 2], channels: ["email"] });
    expect(r.rules).toEqual({ consecutiveLimit: 2, unconfirmedDays: 5 });
    const done = body(finishSetup(user(CHURCH_ADMIN), e.id, { rowVer: r.rowVer }, NOW));
    expect(done.setupDone).toBe(true);
    expect(done.readiness.filter((x) => !x.done).map((x) => x.id)).toEqual(["basics"]);
  });

  it("Church Admin saves an event as a template: the slot pattern, never the people", () => {
    expect(saveTemplate(user(BISI), "evt-power12", { name: "Power Night" }, NOW).status).toBe(403);
    // (Replacing the slots above cleared their titles; give them back.)
    const src = db.events.find((x) => x.id === "evt-power12")!;
    ["Praise and worship", "The Word", "Prayer"].forEach((title, i) => (src.slots[i]!.title = title));
    const t = body(saveTemplate(user(CHURCH_ADMIN), "evt-power12", { name: "Power Night" }, NOW)).template;
    expect(t).toMatchObject({ builtIn: false, slotCount: 3, type: "programmed", createdBy: "Esther Coleman" });
    expect(saveTemplate(user(CHURCH_ADMIN), "evt-power12", { name: "power night" }, NOW).status).toBe(422);
    const e = body(createEvent(user(CHURCH_ADMIN), { ...basics({ department: "Prayer" }), type: "standard", templateId: t.id }, NOW));
    expect(e.type).toBe("programmed");
    const g = body(generateSlots(user(CHURCH_ADMIN), e.id, { firstStart: fromZoneLocal("2027-01-15T19:00", "America/Chicago"), slotMinutes: 60, count: 3, until: null, rowVer: e.rowVer }, NOW));
    expect(g.slotList.map((s) => s.title)).toEqual(["Praise and worship", "The Word", "Prayer"]);
    expect(g.slotList.every((s) => s.status === "open")).toBe(true);
    expect(deleteEvent(user(CHURCH_ADMIN), e.id, { rowVer: g.rowVer }, NOW).ok).toBe(true);
  });

  it("a published event can't be deleted", () => {
    const x = db.events.find((e) => e.id === "evt-xover26")!;
    expect(code(deleteEvent(user(CHURCH_ADMIN), x.id, { rowVer: x.rowVer }, NOW))).toBe("PUBLISHED");
    expect(body(getEvent(user(CHURCH_ADMIN), x.id, NOW)).can.delete).toBe(false);
  });
});
