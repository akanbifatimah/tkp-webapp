import { beforeAll, describe, expect, it } from "vitest";
import { fromZoneLocal, toZoneLocal } from "@/features/events/event-time";
import type { Result } from "./connect-api";
import { db } from "./db";
import { createEvent, deleteEvent, generateSlots, getEvent } from "./event-api";
import {
  bulkSlots,
  createPerson,
  getProgramme,
  listPeople,
  mergeSlot,
  normalisePhone,
  patchSlot,
  revealPerson,
  setParticipants,
  splitSlot,
  updatePerson,
} from "./programme-api";

// The seed publishes 168HOP 2026 (it matches the 168 module); these tests start from the draft.
beforeAll(() => {
  Object.assign(db.events.find((e) => e.id === "evt-hop26")!, { visibility: "draft", everPublished: false, publishedAt: null, publishedById: null });
});

/** M10 step 2: the programme grid, people in slots, checks and the directory. docs/API.md §21. */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const TECH_TEAM = "u02";
const PASTOR = "u03";
const CHURCH_ADMIN = "u04";
const BISI = "u28";
const KUNLE = "u29"; // programme coordinator, can see contacts
const SOLA = "u30"; // music coordinator, no contacts
const NOW = Date.parse("2026-11-27T18:00:00Z");
const TZ = "America/Chicago";
const code = (r: Result<unknown>) => (r.ok ? null : r.code);
const body = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${JSON.stringify(r.fields ?? {})}`);
  return r.body;
};
const hop = () => db.events.find((e) => e.id === "evt-hop26")!;
const at = (wall: string) => hop().slots.find((s) => toZoneLocal(s.startsAt, TZ) === wall)!;

describe("the programme and its checks (EV-11, EV-13)", () => {
  it("shows every slot with who's in it; the seeded checks have flags and notes but no clashes", () => {
    const p = body(getProgramme(user(CHURCH_ADMIN), "evt-hop26", NOW));
    expect(p.slots).toHaveLength(168);
    expect(p.can).toEqual({ edit: true, contacts: true, directory: true, editDirectory: true, music: true });
    const shared = p.slots.find((s) => toZoneLocal(s.startsAt, TZ) === "2026-12-25T19:00")!;
    expect(shared.display).toBe("Min. Grace Eze / Min. Ruth Danjuma");
    expect(shared.participants.map((x) => x.role)).toEqual(["minister", "co_minister"]);
    const kinds = new Set(p.checks.map((c) => c.kind));
    expect([...kinds].sort()).toEqual(["consecutive", "cover_gap", "empty", "no_contact", "open_prayer", "unconfirmed"]);
    expect(p.checks.some((c) => c.level === "error")).toBe(false);
    const run = p.checks.find((c) => c.kind === "consecutive")!;
    expect(run.text).toMatch(/^Minister Tola Ade has 4 slots in a row/);
    expect(run.slotIds).toHaveLength(4);
    expect(p.checks.find((c) => c.kind === "no_contact")!.text).toMatch(/^Minister Seun Afolabi/);
    // Invited on Nov 10 and not confirmed after 7 days; Nov 25 invitations aren't flagged yet.
    const unc = p.checks.filter((c) => c.kind === "unconfirmed");
    expect(unc.length).toBeGreaterThan(0);
    expect(unc.every((c) => p.slots.find((s) => s.id === c.slotIds[0])!.invitedAt === "2026-11-10T15:00:00.000Z")).toBe(true);
    // Open prayer with nobody named is a note, not a flag.
    expect(p.checks.filter((c) => c.kind === "open_prayer").every((c) => c.level === "info")).toBe(true);
    expect(p.slots.find((s) => s.id === run.slotIds[0])!.level).toBe("flag");
  });

  it("who may see and change the programme", () => {
    expect(getProgramme(user(PASTOR), "evt-hop26", NOW).status).toBe(403);
    expect(body(getProgramme(user(KUNLE), "evt-hop26", NOW)).can).toMatchObject({ edit: true, contacts: true });
    expect(body(getProgramme(user(SOLA), "evt-hop26", NOW)).can).toMatchObject({ edit: false, contacts: false });
    expect(body(getProgramme(user(TECH_TEAM), "evt-hop26", NOW)).can.edit).toBe(false);
    const s = at("2026-12-24T20:00");
    expect(patchSlot(user(SOLA), "evt-hop26", s.id, { title: "x", version: s.version }, NOW).status).toBe(403);
    expect(code(getProgramme(user(CHURCH_ADMIN), "evt-xover26", NOW))).toBe("STANDARD");
  });
});

describe("editing a slot (EV-5, row-level autosave with a version check)", () => {
  it("saves a field, keeps old and new values in the audit, and refuses a stale version", () => {
    const s = at("2026-12-24T20:00");
    const v = s.version;
    const r = body(patchSlot(user(KUNLE), "evt-hop26", s.id, { title: "  Opening night  ", version: v }, NOW));
    expect(r.slot).toMatchObject({ title: "Opening night", version: v + 1 });
    expect(db.audit[0]).toMatchObject({ action: "events.slot.edit", target: "evt-hop26" });
    expect(db.audit[0]!.meta?.after).toMatchObject({ title: "Opening night" });
    expect(db.audit[0]!.meta?.before).toMatchObject({ title: "" });
    expect(code(patchSlot(user(KUNLE), "evt-hop26", s.id, { title: "Again", version: v }, NOW))).toBe("STALE");
  });

  it("a status that names someone needs someone; Invited starts the clock", () => {
    const empty = hop().slots.find((s) => !s.participants.length && s.type === "ministration")!;
    const r = patchSlot(user(KUNLE), "evt-hop26", empty.id, { status: "confirmed", version: empty.version }, NOW);
    expect(!r.ok && r.fields?.status?.[0]).toBe("Add who's in this slot before marking it Confirmed.");
    const filled = hop().slots.find((s) => s.participants.length && s.status === "pencilled")!;
    const inv = body(patchSlot(user(KUNLE), "evt-hop26", filled.id, { status: "invited", version: filled.version }, NOW));
    expect(inv.slot.invitedAt).toBe(new Date(NOW).toISOString());
  });
});

describe("people in a slot (EV-6)", () => {
  it("adds people in order with roles and a label; removing everyone sets the slot back to Open", () => {
    const s = hop().slots.find((x) => !x.participants.length && x.type === "ministration")!;
    const r = body(setParticipants(user(KUNLE), "evt-hop26", s.id, { participants: [{ personId: "pp-009", role: "minister", label: null }, { personId: "pp-013", role: "host", label: null }], version: s.version }, NOW));
    expect(r.slot.display).toBe("Bishop Samuel Akinola / Pastor Sarah Mitchell");
    const confirmed = body(patchSlot(user(KUNLE), "evt-hop26", s.id, { status: "confirmed", version: r.slot.version }, NOW));
    const dup = setParticipants(user(KUNLE), "evt-hop26", s.id, { participants: [{ personId: "pp-009", role: "minister", label: null }, { personId: "pp-009", role: "host", label: null }], version: confirmed.slot.version }, NOW);
    expect(!dup.ok && dup.fields?.["participants.1"]?.[0]).toMatch(/twice/);
    const cleared = body(setParticipants(user(KUNLE), "evt-hop26", s.id, { participants: [], version: confirmed.slot.version }, NOW));
    expect(cleared.slot.status).toBe("open");
    expect(db.audit[0]).toMatchObject({ action: "events.slot.people" });
  });

  it("the same person can't be in two places at once, across events (EV-13 error)", () => {
    const e = body(createEvent(user(CHURCH_ADMIN), { name: "Clash test", description: "", place: "online", venue: "", streamUrl: "", department: "Music", contact: { name: "x", email: "", phone: "" }, timeZone: TZ, seriesId: null, newSeries: "", cover: null, type: "programmed", templateId: null }, NOW));
    const g = body(generateSlots(user(CHURCH_ADMIN), e.id, { firstStart: fromZoneLocal("2026-12-25T19:30", TZ), slotMinutes: 60, count: 1, until: null, rowVer: e.rowVer }, NOW));
    const slot = db.events.find((x) => x.id === e.id)!.slots[0]!;
    // Grace Eze ministers in 168HOP at 7–8 pm on Dec 25.
    const r = setParticipants(user(CHURCH_ADMIN), e.id, slot.id, { participants: [{ personId: "pp-002", role: "minister", label: null }], version: slot.version }, NOW);
    expect(!r.ok && r.fields?.["participants.0"]?.[0]).toMatch(/^Minister Grace Eze is already in 168 Hours of Praise 2026 at Fri, Dec 25, 7:00 pm – 8:00 pm/);
    // If one slips in (an import, later), it's an error and blocks publishing.
    slot.participants.push({ id: "x", personId: "pp-002", role: "minister", label: null });
    const p = body(getProgramme(user(CHURCH_ADMIN), "evt-hop26", NOW));
    expect(p.checks.filter((c) => c.level === "error").map((c) => c.kind)).toEqual(["clash"]);
    expect(body(getEvent(user(CHURCH_ADMIN), "evt-hop26", NOW)).readiness.find((x) => x.id === "clashes")?.done).toBe(false);
    expect(deleteEvent(user(CHURCH_ADMIN), e.id, { rowVer: g.rowVer }, NOW).ok).toBe(true);
    expect(body(getEvent(user(CHURCH_ADMIN), "evt-hop26", NOW)).readiness.find((x) => x.id === "clashes")?.done).toBe(true);
  });
});

describe("bulk, split and merge (EV-4, EV-11)", () => {
  it("bulk changes skip slots someone else changed, and statuses that need a person", () => {
    const day = hop().slots.filter((s) => toZoneLocal(s.startsAt, TZ).startsWith("2026-12-29")).slice(0, 5);
    const items = day.map((s) => ({ id: s.id, version: s.version }));
    items[0]!.version -= 1;
    const r = body(bulkSlots(user(KUNLE), "evt-hop26", { items, patch: { isPublic: false } }, NOW));
    expect(r.changed).toBe(4);
    expect(r.skipped.map((x) => x.reason)).toEqual([expect.stringMatching(/changed by someone else$/)]);
    const fresh = day.map((s) => ({ id: s.id, version: s.version }));
    const st = body(bulkSlots(user(KUNLE), "evt-hop26", { items: fresh, patch: { status: "confirmed" } }, NOW));
    expect(st.skipped.every((x) => /Add who's in this slot/.test(x.reason))).toBe(true);
    expect(db.audit[0]).toMatchObject({ action: "events.slot.bulk" });
  });

  it("splits a slot in two and merges it back", () => {
    const s = at("2026-12-30T10:00");
    const people = s.participants.length;
    const r = body(splitSlot(user(KUNLE), "evt-hop26", s.id, { version: s.version }, NOW));
    expect(r.slots).toHaveLength(169);
    const first = r.slots.find((x) => x.id === s.id)!;
    const second = r.slots.find((x) => x.startsAt === first.endsAt)!;
    expect([first.minutes, second.minutes, second.status, second.participants.length]).toEqual([30, 30, "open", 0]);
    const m = body(mergeSlot(user(KUNLE), "evt-hop26", s.id, { version: first.version, nextVersion: second.version }, NOW));
    expect(m.slots).toHaveLength(168);
    expect(m.slots.find((x) => x.id === s.id)).toMatchObject({ minutes: 60 });
    expect(m.slots.find((x) => x.id === s.id)!.participants).toHaveLength(people);
    const last = hop().slots.at(-1)!;
    expect(code(mergeSlot(user(KUNLE), "evt-hop26", last.id, { version: last.version, nextVersion: 1 }, NOW))).toBe("NO_NEXT");
  });
});

describe("the directory (EV-7)", () => {
  it("masks contacts; searching never uses them; only people with contact access can reveal, and it's logged", () => {
    const r = body(listPeople(user(SOLA), { q: "grace eze" }, NOW));
    expect(r.can).toEqual({ edit: false, reveal: false });
    expect(r.items.map((p) => p.name)).toEqual(["Grace Eze"]);
    expect(r.items[0]).toMatchObject({ email: "g•••@example.org", hasPhone: true });
    expect(r.items[0]!.phone).toMatch(/^•••-••\d\d$/);
    expect(r.items[0]!.upcomingSlots).toBeGreaterThan(0);
    expect(body(listPeople(user(SOLA), { q: "example.org" }, NOW)).items).toEqual([]);
    expect(listPeople(user(PASTOR), {}, NOW).status).toBe(403);
    expect(revealPerson(user(SOLA), "pp-002", NOW).status).toBe(403);
    const v = body(revealPerson(user(KUNLE), "pp-002", NOW));
    expect(v.email).toBe("grace.eze@example.org");
    expect(v.phone).toMatch(/^\(281\) 555-\d{4}$/);
    expect(db.audit[0]).toMatchObject({ action: "events.contacts.reveal", actorId: KUNLE, target: "pp-002" });
  });

  it("phone numbers: ten digits are taken as American; + keeps the country", () => {
    expect(normalisePhone("(281) 555-0199")).toEqual({ phone: "+12815550199", assumedUs: true });
    expect(normalisePhone("+234 803 555 0101")).toEqual({ phone: "+2348035550101", assumedUs: false });
    expect(normalisePhone("12345")).toBeNull();
  });

  it("adds people, finds duplicates by email or phone (never by name), and edits keep hidden contacts", () => {
    expect(createPerson(user(TECH_TEAM), { name: "X" }, NOW).status).toBe(403);
    const bad = createPerson(user(BISI), { name: "A", email: "nope", phone: "12" }, NOW);
    expect(!bad.ok && Object.keys(bad.fields!).sort()).toEqual(["email", "name", "phone"]);
    const p = body(createPerson(user(BISI), { name: "Grace Eze", title: "Sis", email: "", phone: "(281) 555-0777", tags: ["singer"], consent: { email: false, whatsapp: true, text: false } }, NOW));
    expect(p.assumedUs).toBe(true);
    expect(p.person.consent.whatsapp).toMatchObject({ given: true, source: "Entered by Bisi Coker" });
    const dup = createPerson(user(BISI), { name: "Someone else", phone: "+1 281 555 0777" }, NOW);
    expect(code(dup)).toBe("DUPLICATE");
    const e = updatePerson(user(BISI), p.person.id, { name: "Grace Eze-Okoro", title: "Sis", email: "", phone: "", tags: ["singer"], consent: { email: false, whatsapp: true, text: false }, rowVer: p.person.rowVer }, NOW);
    expect(body(e).person).toMatchObject({ name: "Grace Eze-Okoro", hasPhone: true });
    expect(code(updatePerson(user(BISI), p.person.id, { name: "X Y", rowVer: p.person.rowVer }, NOW))).toBe("STALE");
  });
});
