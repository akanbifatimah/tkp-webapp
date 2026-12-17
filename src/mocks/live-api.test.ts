import { beforeAll, describe, expect, it } from "vitest";
import { fromZoneLocal, toZoneLocal } from "@/features/events/event-time";
import type { Result } from "./connect-api";
import { db } from "./db";
import { addHandover, addSlotNote, coverOptions, coverSlot, getLive, getNow, getPublicNow, getSummary, liveContact, setLiveStatus } from "./live-api";

// The seed publishes 168HOP 2026 (it matches the 168 module); these tests start from the draft.
beforeAll(() => {
  Object.assign(db.events.find((e) => e.id === "evt-hop26")!, { visibility: "draft", everPublished: false, publishedAt: null, publishedById: null });
});

/** M10 step 6: the live view, now and next, and the leadership summary (EV-17, EV-21). docs/API.md §25. */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const PASTOR = "u03";
const ADMIN = "u04";
const KUNLE = "u29"; // programme coordinator, sees contacts
const SOLA = "u30"; // music coordinator: no live view
const FUNMI = "u31"; // duty manager: live view, contacts only for now and next
const TZ = "America/Chicago";
const NOW = Date.parse("2026-11-27T18:00:00Z");
// Rehearse at 9:30 pm on Christmas Day (the real clock is in November).
const AT = fromZoneLocal("2026-12-25T21:30", TZ);
const code = (r: Result<unknown>) => (r.ok ? null : r.code);
const body = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${JSON.stringify(r.fields ?? {})}`);
  return r.body;
};
const hop = () => db.events.find((e) => e.id === "evt-hop26")!;
const slotAt = (wall: string) => hop().slots.find((s) => toZoneLocal(s.startsAt, TZ) === wall)!;

describe("the live view (EV-21)", () => {
  it("shows now and next with the band, backup and cover; before the event, next is the first slot", () => {
    const l = body(getLive(user(FUNMI), "evt-hop26", { at: AT }, NOW));
    expect(l.phase).toBe("live");
    expect(toZoneLocal(l.now!.startsAt, TZ)).toBe("2026-12-25T21:00");
    expect(toZoneLocal(l.next!.startsAt, TZ)).toBe("2026-12-25T22:00");
    expect(l.now!.band?.name).toBeTruthy();
    expect(l.now!.cover.map((c) => c.role)).toEqual(["Daily choir director", "Duty manager"]);
    expect(l.later).toHaveLength(4);
    expect(l.access).toMatchObject({ role: "Duty manager", until: "2027-01-01T06:00:00.000Z" });
    expect(l.can.contactsAll).toBe(false);
    const before = body(getLive(user(FUNMI), "evt-hop26", {}, NOW));
    expect(before).toMatchObject({ phase: "before", now: null });
    expect(toZoneLocal(before.next!.startsAt, TZ)).toBe("2026-12-24T19:00");
  });

  it("is for duty managers and coordinators, not the music coordinator or the Lead Pastor", () => {
    expect(code(getLive(user(SOLA), "evt-hop26", { at: AT }, NOW))).toBe("FORBIDDEN");
    expect(code(getLive(user(PASTOR), "evt-hop26", { at: AT }, NOW))).toBe("FORBIDDEN");
    // The duty manager's access ends with their grant (A-3).
    expect(code(getLive(user(FUNMI), "evt-hop26", { at: AT }, Date.parse("2027-01-02T00:00:00Z")))).toBe("FORBIDDEN");
  });

  it("sets statuses on now or next only, with a version check; late needs minutes; absent tells the team", () => {
    const l = body(getLive(user(FUNMI), "evt-hop26", { at: AT }, NOW));
    const far = slotAt("2026-12-27T10:00");
    expect(code(setLiveStatus(user(FUNMI), "evt-hop26", far.id, { state: "started", version: far.version, at: AT }, NOW))).toBe("NOT_LIVE");
    expect(code(setLiveStatus(user(FUNMI), "evt-hop26", l.now!.id, { state: "late", version: l.now!.version, at: AT }, NOW))).toBe("VALIDATION_FAILED");
    const r = body(setLiveStatus(user(FUNMI), "evt-hop26", l.now!.id, { state: "late", lateMinutes: 10, version: l.now!.version, at: AT }, NOW));
    expect(r.now!.live).toMatchObject({ state: "late", lateMinutes: 10, by: "Funmi Lawal" });
    expect(code(setLiveStatus(user(FUNMI), "evt-hop26", l.now!.id, { state: "started", version: l.now!.version, at: AT }, NOW))).toBe("STALE");
    const n = db.eventOutbox.length;
    body(setLiveStatus(user(FUNMI), "evt-hop26", r.next!.id, { state: "absent", version: r.next!.version, at: AT }, NOW));
    expect(db.eventOutbox.length).toBeGreaterThan(n);
    expect(db.eventOutbox[0]!.subject).toMatch(/Minister absent/);
    const f = body(setLiveStatus(user(FUNMI), "evt-hop26", r.now!.id, { state: "finished", version: r.now!.version + 0, at: AT }, NOW));
    expect(f.now!.status).toBe("completed");
  });

  it("finds cover: free people only, those at church that day first; covering clears 'absent'", () => {
    const next = slotAt("2026-12-25T22:00");
    const o = body(coverOptions(user(FUNMI), "evt-hop26", { slotId: next.id }, NOW));
    expect(o.people.length).toBeGreaterThan(5);
    expect(o.people[0]!.sameDay).toBeTruthy();
    // Nobody who is on at that time anywhere is offered.
    expect(o.people.some((p) => next.participants.some((x) => x.personId === p.personId))).toBe(false);
    const pick = o.people[0]!;
    const r = body(coverSlot(user(FUNMI), "evt-hop26", next.id, { personId: pick.personId, version: next.version, at: AT }, NOW));
    expect(r.next!.people.map((x) => x.personId)).toEqual([pick.personId]);
    expect(r.next!.live).toBeNull();
    expect(r.next!.status).toBe("confirmed");
  });

  it("one-tap contacts: a duty manager can reach now, next and cover only; every lookup is logged", () => {
    const l = body(getLive(user(FUNMI), "evt-hop26", { at: AT }, NOW));
    const near = l.next!.people[0]!.personId;
    const n = db.audit.filter((a) => a.action === "events.contacts.reveal").length;
    const c = body(liveContact(user(FUNMI), "evt-hop26", { personId: near, at: AT }, NOW));
    expect(c.tel).toMatch(/^tel:\+1/);
    expect(c.whatsapp).toMatch(/^https:\/\/wa\.me\/1/);
    expect(db.audit.filter((a) => a.action === "events.contacts.reveal").length).toBe(n + 1);
    const farPerson = slotAt("2026-12-28T10:00").participants[0]!.personId;
    expect(code(liveContact(user(FUNMI), "evt-hop26", { personId: farPerson, at: AT }, NOW))).toBe("FORBIDDEN");
    expect(liveContact(user(KUNLE), "evt-hop26", { personId: farPerson, at: AT }, NOW).ok).toBe(true);
  });

  it("keeps slot notes and handover notes", () => {
    const l = body(getLive(user(FUNMI), "evt-hop26", { at: AT }, NOW));
    expect(code(addSlotNote(user(FUNMI), "evt-hop26", l.now!.id, { text: "" }, NOW))).toBe("VALIDATION_FAILED");
    const a = body(addSlotNote(user(FUNMI), "evt-hop26", l.now!.id, { text: "Mic 2 crackling", at: AT }, NOW));
    expect(a.now!.notes.at(-1)).toMatchObject({ text: "Mic 2 crackling", by: "Funmi Lawal" });
    const h = body(addHandover(user(FUNMI), "evt-hop26", { text: "All quiet. Choir ran 10 minutes over.", at: AT }, NOW));
    expect(h.handover[0]).toMatchObject({ by: "Funmi Lawal" });
  });
});

describe("now and next (EV-17)", () => {
  it("the public endpoint needs a Public event, never shows 'absent', and caches for 30 seconds while live", () => {
    expect(code(getPublicNow("168-hours-of-praise-2026", { at: AT }, NOW))).toBe("NOT_FOUND");
    hop().visibility = "public";
    const p = body(getPublicNow("168-hours-of-praise-2026", { at: AT }, NOW));
    expect(p).toMatchObject({ live: true, maxAge: 30, position: { total: 168 } });
    expect(p.position!.index).toBe(27);
    expect(JSON.stringify(p)).not.toMatch(/absent|@example/);
    hop().visibility = "draft";
  });

  it("the staff strip has names; totals-only viewers get none", () => {
    expect(body(getNow(user(ADMIN), "evt-hop26", { at: AT }, NOW)).next!.who).toBeTruthy();
    const pastor = body(getNow(user(PASTOR), "evt-hop26", { at: AT }, NOW));
    expect(pastor.now!.who).toBeNull();
    expect(pastor.next!.who).toBeNull();
  });
});

describe("the leadership summary", () => {
  it("gives totals, days, confirmations, cover and the last edition, with no names or contacts", () => {
    const s = body(getSummary(user(PASTOR), "evt-hop26", { at: AT }, NOW));
    expect(s.totals.slots).toBe(168);
    expect(s.totals.confirmed + s.totals.waiting + s.totals.open + s.totals.declined).toBe(168);
    expect(s.byDay).toHaveLength(8);
    expect(s.byDay.reduce((n, d) => n + d.confirmed, 0)).toBe(s.totals.confirmed);
    expect(s.cover.map((c) => c.role)).toEqual(["Daily choir director", "Duty manager"]);
    expect(s.cover[0]!.gaps).toBe(1);
    expect(s.previous).toMatchObject({ name: "168 Hours of Praise 2025", slots: 168 });
    expect(s.live.late).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(s)).not.toMatch(/@example|\+1281|Minister |Pastor /);
  });
});
