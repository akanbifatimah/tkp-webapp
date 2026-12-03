import { describe, expect, it } from "vitest";
import { toZoneLocal } from "@/features/events/event-time";
import type { LineupInput } from "@/features/events/event-types";
import type { Result } from "./connect-api";
import { db } from "./db";
import { copyLineup, createBand, createShift, deleteBand, deleteShift, getCover, getMusic, linkName, revealShift, setBandBulk, setLineup, updateBand, updateShift } from "./music-api";
import { getProgramme } from "./programme-api";

/** M10 step 3: bands, line-ups, backup singers and cover shifts (EV-8 to EV-10). docs/API.md §22. */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const PASTOR = "u03";
const CHURCH_ADMIN = "u04";
const KUNLE = "u29"; // programme coordinator, can see contacts
const SOLA = "u30"; // music coordinator, no contacts
const FUNMI = "u31"; // duty manager
const NOW = Date.parse("2026-11-27T18:00:00Z");
const TZ = "America/Chicago";
const code = (r: Result<unknown>) => (r.ok ? null : r.code);
const body = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${JSON.stringify(r.fields ?? {})}`);
  return r.body;
};
const hop = () => db.events.find((e) => e.id === "evt-hop26")!;
const at = (wall: string) => hop().slots.find((s) => toZoneLocal(s.startsAt, TZ) === wall)!;
const cells = (slotId: string) => body(getMusic(user(SOLA), "evt-hop26", NOW)).slots.find((s) => s.id === slotId)!;
const asInput = (slotId: string): LineupInput[] => cells(slotId).lineup.map(({ positionId, state, personId, freeText }) => ({ positionId, state, personId, freeText }));

describe("the band formation board (EV-8, EV-9)", () => {
  it("shows four bands, eight positions and each slot's line-up; open prayer has no band", () => {
    const m = body(getMusic(user(SOLA), "evt-hop26", NOW));
    expect(m.can.edit).toBe(true);
    expect(m.positions.map((p) => p.label)).toEqual(["Piano 1", "Piano 2", "Bass guitar", "Guitar", "Drums", "G-Drums", "Talking drums", "Omele"]);
    expect(m.bands.map((b) => `${b.code} ${b.name}`)).toEqual(["GB Glory Band", "ZB Zion Band", "JB Judah Band", "YB Youth Band"]);
    const night = m.slots.find((s) => s.id === at("2026-12-26T02:00").id)!;
    expect(night.bandId).toBe("hop26-band-2");
    expect(night.lineup.map((c) => c.state)).toEqual(["assigned", "open", "assigned", "assigned", "assigned", "not_needed", "assigned", "not_needed"]);
    expect(night.backup.map((b) => b.name)).toEqual(["Sis. Yinka Bello", "Sis. Chioma Eke"]);
    expect(m.slots.find((s) => s.id === at("2026-12-26T06:00").id)!.bandId).toBeNull();
    // Glory Band's first three positions mix directory people and typed names.
    const morning = m.slots.find((s) => s.id === at("2026-12-26T09:00").id)!;
    expect(morning.lineup.slice(0, 3).map((c) => [c.personId, c.freeText, c.name])).toEqual([
      ["pp-028", null, "Bro Femi Johnson"],
      [null, "Bro. Tunde Ola", "Bro. Tunde Ola"],
      ["pp-029", null, "Sis Ada Nnaji"],
    ]);
    expect(m.unlinked.find((x) => x.name === "Bro. Tunde Ola")!.uses).toBeGreaterThan(20);
  });

  it("the programme slot shows its band, line-up, backup and cover", () => {
    const p = body(getProgramme(user(CHURCH_ADMIN), "evt-hop26", NOW));
    const s = p.slots.find((x) => x.id === at("2026-12-26T02:00").id)!;
    expect(s.music.band?.name).toBe("Zion Band");
    expect(s.music.lineup[1]).toEqual({ position: "Piano 2", text: "Open" });
    expect(s.music.lineup[5]).toEqual({ position: "G-Drums", text: "Not needed" });
    expect(s.cover.map((c) => c.role)).toEqual(["Daily choir director", "Duty manager"]);
    expect(s.cover.every((c) => c.name)).toBe(true);
  });

  it("only the owner, the music coordinator and the admins change music; the pastor sees nothing", () => {
    const s = at("2026-12-26T10:00");
    expect(code(setLineup(user(KUNLE), "evt-hop26", s.id, { bandId: null, lineup: [], backup: [], version: s.version }, NOW))).toBe("FORBIDDEN");
    expect(code(setLineup(user(FUNMI), "evt-hop26", s.id, { bandId: null, lineup: [], backup: [], version: s.version }, NOW))).toBe("FORBIDDEN");
    expect(code(getMusic(user(PASTOR), "evt-hop26", NOW))).toBe("FORBIDDEN");
    expect(body(getMusic(user(KUNLE), "evt-hop26", NOW)).can.edit).toBe(false);
  });

  it("saves a line-up with a version check; a person can't take two seats; a typed name needs two letters", () => {
    const s = at("2026-12-27T10:00");
    const lineup = asInput(s.id);
    lineup[1] = { positionId: lineup[1]!.positionId, state: "assigned", personId: null, freeText: "Bro. New Pianist" };
    lineup[7] = { positionId: lineup[7]!.positionId, state: "assigned", personId: "pp-028", freeText: null };
    const dup = setLineup(user(SOLA), "evt-hop26", s.id, { bandId: s.bandId, lineup, backup: [], version: s.version }, NOW);
    expect(dup.ok ? null : dup.fields?.["lineup.7"]?.[0]).toBe("Bro Femi Johnson is already in this slot (Piano 1).");
    lineup[7] = { positionId: lineup[7]!.positionId, state: "assigned", personId: null, freeText: "x" };
    expect(code(setLineup(user(SOLA), "evt-hop26", s.id, { bandId: s.bandId, lineup, backup: [], version: s.version }, NOW))).toBe("VALIDATION_FAILED");
    lineup[7] = { positionId: lineup[7]!.positionId, state: "not_needed", personId: null, freeText: "ignored" };
    const r = body(setLineup(user(SOLA), "evt-hop26", s.id, { bandId: s.bandId, lineup, backup: [{ personId: null, freeText: "Sis. Ola Backup" }], version: s.version }, NOW));
    expect(r.slot.lineup[1]!.name).toBe("Bro. New Pianist");
    expect(r.slot.lineup[7]).toMatchObject({ state: "not_needed", freeText: null });
    expect(r.slot.backup.map((b) => b.name)).toEqual(["Sis. Ola Backup"]);
    expect(code(setLineup(user(SOLA), "evt-hop26", s.id, { bandId: null, lineup: [], backup: [], version: s.version - 1 }, NOW))).toBe("STALE");
    expect(db.audit.some((a) => a.action === "events.slot.music")).toBe(true);
  });

  it("keeps the names on hidden positions when the board doesn't send them", () => {
    const s = at("2026-12-27T11:00");
    const kept = s.lineup.find((c) => c.positionId === "hop26-pos-8")!;
    const visible = asInput(s.id).filter((c) => c.positionId !== "hop26-pos-8");
    body(setLineup(user(SOLA), "evt-hop26", s.id, { bandId: s.bandId, lineup: visible, backup: [], version: s.version }, NOW));
    expect(s.lineup.find((c) => c.positionId === "hop26-pos-8")).toEqual(kept);
  });

  it("copies a line-up to other slots, skipping any changed by someone else", () => {
    const from = at("2026-12-28T13:00");
    const a = at("2026-12-28T14:00");
    const b = at("2026-12-28T15:00");
    const r = body(copyLineup(user(SOLA), "evt-hop26", { fromSlotId: from.id, items: [{ id: a.id, version: a.version }, { id: b.id, version: b.version - 1 }], backup: true }, NOW));
    expect(r.changed).toBe(1);
    expect(r.skipped[0]!.reason).toMatch(/changed by someone else/);
    expect(a.lineup).toEqual(from.lineup);
    expect(a.backup.map((x) => x.freeText)).toEqual(from.backup.map((x) => x.freeText));
  });

  it("sets the band on several slots at once", () => {
    const xs = [at("2026-12-30T07:00"), at("2026-12-30T08:00")];
    const r = body(setBandBulk(user(SOLA), "evt-hop26", { items: xs.map((s) => ({ id: s.id, version: s.version })), bandId: "hop26-band-1" }, NOW));
    expect(r.changed).toBe(2);
    expect(xs.every((s) => s.bandId === "hop26-band-1")).toBe(true);
  });

  it("adds, renames and deletes bands; one in use can't be deleted; names and codes are unique", () => {
    expect(code(createBand(user(SOLA), "evt-hop26", { name: "glory band", code: "XX", colour: "red", icon: "star", label: "" }, NOW))).toBe("VALIDATION_FAILED");
    expect(code(createBand(user(SOLA), "evt-hop26", { name: "Praise Team", code: "GB", colour: "red", icon: "star", label: "" }, NOW))).toBe("VALIDATION_FAILED");
    const bands = body(createBand(user(SOLA), "evt-hop26", { name: "Praise Team", code: "pt", colour: "red", icon: "star", label: "Guests" }, NOW)).bands;
    const pt = bands.find((b) => b.code === "PT")!;
    expect(pt.slots).toBe(0);
    body(updateBand(user(SOLA), "evt-hop26", pt.id, { name: "Praise Team 2", code: "PT", colour: "navy", icon: "mic", label: "", version: pt.version }, NOW));
    expect(code(updateBand(user(SOLA), "evt-hop26", pt.id, { name: "x y", code: "PT", colour: "navy", icon: "mic", label: "", version: pt.version }, NOW))).toBe("STALE");
    expect(code(deleteBand(user(SOLA), "evt-hop26", "hop26-band-1", { version: 1 }, NOW))).toBe("IN_USE");
    body(deleteBand(user(SOLA), "evt-hop26", pt.id, { version: pt.version + 1 }, NOW));
    expect(hop().bands.some((b) => b.id === pt.id)).toBe(false);
  });

  it("links a typed name to a directory person everywhere in the event", () => {
    const before = body(getMusic(user(SOLA), "evt-hop26", NOW)).unlinked.find((x) => x.name === "Bro. Kola Ige")!.uses;
    // Kayode Bello (pp-030) already plays drums in those Glory Band slots, so the typed name stays there.
    const r = body(linkName(user(SOLA), "evt-hop26", { freeText: "bro. kola ige ", personId: "pp-030" }, NOW));
    expect(r.linked).toBe(0);
    expect(r.unlinked.find((x) => x.name === "Bro. Kola Ige")!.uses).toBe(before);
    const r2 = body(linkName(user(SOLA), "evt-hop26", { freeText: "Sis. Lola Martins", personId: "pp-029" }, NOW));
    expect(r2.linked).toBeGreaterThan(0);
    expect(r2.unlinked.some((x) => x.name === "Sis. Lola Martins")).toBe(false);
    expect(code(linkName(user(SOLA), "evt-hop26", { freeText: "Nobody By This Name", personId: "pp-029" }, NOW))).toBe("NOT_FOUND");
  });
});

describe("cover shifts (EV-10)", () => {
  it("lists the shifts by role and flags the gaps: no choir director on Dec 29, one night without a duty manager", () => {
    const c = body(getCover(user(KUNLE), "evt-hop26", NOW));
    expect(c.roles.map((r) => r.label)).toEqual(["Daily choir director", "Duty manager"]);
    expect(c.can).toMatchObject({ edit: true, contacts: true });
    expect(c.gaps.map((g) => [g.roleId, toZoneLocal(g.startsAt, TZ), toZoneLocal(g.endsAt, TZ), g.slotIds.length])).toEqual([
      ["hop26-cov-1", "2026-12-29T00:00", "2026-12-30T00:00", 24],
      ["hop26-cov-2", "2026-12-30T19:00", "2026-12-31T07:00", 12],
    ]);
    const p = body(getProgramme(user(KUNLE), "evt-hop26", NOW));
    expect(p.checks.filter((x) => x.kind === "cover_gap").map((x) => x.text)).toEqual([
      "Daily choir director: nobody on shift Tue, Dec 29, 12:00 am – midnight.",
      "Duty manager: nobody on shift Wed, Dec 30, 7:00 pm – Thu, Dec 31, 7:00 am.",
    ]);
    // Phones are masked; a typed number belongs to the shift.
    const segun = c.shifts.find((s) => s.freeText === "Bro. Segun Adeyemi")!;
    expect(segun).toMatchObject({ phone: "•••-••90", phoneFromDirectory: false, slots: 12 });
  });

  it("a shift spans whole slots, and shifts in one role can't overlap", () => {
    const s1 = at("2026-12-29T00:00");
    const s2 = at("2026-12-29T23:00");
    const bad = createShift(user(KUNLE), "evt-hop26", { roleId: "hop26-cov-2", personId: "pp-033", freeText: null, phone: "", startsAt: s1.startsAt, endsAt: s2.endsAt }, NOW);
    expect(bad.ok ? null : bad.fields?.startsAt?.[0]).toMatch(/^This overlaps .+ duty manager shift/);
    expect(code(createShift(user(KUNLE), "evt-hop26", { roleId: "hop26-cov-1", personId: "pp-031", freeText: null, phone: "", startsAt: "2026-12-29T06:30:00.000Z", endsAt: s2.endsAt }, NOW))).toBe("VALIDATION_FAILED");
    const r = body(createShift(user(KUNLE), "evt-hop26", { roleId: "hop26-cov-1", personId: null, freeText: "Sis. Guest Director", phone: "2815550177", startsAt: s1.startsAt, endsAt: at("2026-12-29T11:00").endsAt }, NOW));
    expect(r.assumedUs).toBe(true);
    expect(r.cover.gaps.find((g) => g.roleId === "hop26-cov-1")!.slotIds).toHaveLength(12);
    expect(code(createShift(user(SOLA), "evt-hop26", { roleId: "hop26-cov-1", personId: "pp-031", freeText: null, phone: "", startsAt: at("2026-12-29T12:00").startsAt, endsAt: s2.endsAt }, NOW))).toBe("FORBIDDEN");
  });

  it("editing a shift moves the cover on every slot in its range; deleting needs the current version", () => {
    const sh = hop().coverShifts.find((x) => x.freeText === "Sis. Guest Director")!;
    const to = at("2026-12-29T23:00").endsAt;
    const r = body(updateShift(user(KUNLE), "evt-hop26", sh.id, { personId: "pp-032", freeText: null, phone: "", startsAt: sh.startsAt, endsAt: to, version: sh.version, keepPhone: false }, NOW));
    expect(r.cover.gaps.some((g) => g.roleId === "hop26-cov-1")).toBe(false);
    const p = body(getProgramme(user(KUNLE), "evt-hop26", NOW));
    expect(p.slots.find((s) => s.id === at("2026-12-29T20:00").id)!.cover[0]).toEqual({ role: "Daily choir director", name: "Bro Chuka Eze" });
    expect(code(deleteShift(user(KUNLE), "evt-hop26", sh.id, { version: 1 }, NOW))).toBe("STALE");
    body(deleteShift(user(KUNLE), "evt-hop26", sh.id, { version: sh.version }, NOW));
    expect(hop().coverShifts.some((x) => x.id === sh.id)).toBe(false);
  });

  it("reveals a shift's phone only with contact access, and logs it", () => {
    const segun = hop().coverShifts.find((x) => x.freeText === "Bro. Segun Adeyemi")!;
    expect(code(revealShift(user(SOLA), "evt-hop26", segun.id, NOW))).toBe("FORBIDDEN");
    const n = db.audit.filter((a) => a.action === "events.contacts.reveal").length;
    expect(body(revealShift(user(KUNLE), "evt-hop26", segun.id, NOW)).phone).toBe("(281) 555-0190");
    expect(db.audit.filter((a) => a.action === "events.contacts.reveal").length).toBe(n + 1);
  });
});
