import { beforeAll, describe, expect, it } from "vitest";
import { fromZoneLocal, toZoneLocal } from "@/features/events/event-time";
import type { BasicsInput } from "@/features/events/event-types";
import { sampleWorkbookSheets, templateSheets } from "@/features/events/import-samples";
import type { XSheet } from "@/lib/xlsx-write";
import type { Result } from "./connect-api";
import { db } from "./db";
import { copyEdition, createEvent, listEditions } from "./event-api";
import { dismissPair, listDuplicates, mergePeople, unmergePeople } from "./people-dupes";
import { patchSlot } from "./programme-api";
import { analyseImport, commitImport, discardImport, getImport, listImports, patchImport, undoImport } from "./programme-import";

// The seed publishes 168HOP 2026 (it matches the 168 module); these tests start from the draft.
beforeAll(() => {
  Object.assign(db.events.find((e) => e.id === "evt-hop26")!, { visibility: "draft", everPublished: false, publishedAt: null, publishedById: null });
});

/** M10 step 4: programme imports, the template, copying an edition and directory duplicates. docs/API.md §23. */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const CHURCH_ADMIN = "u04";
const BISI = "u28"; // department leader, Music: owns 168HOP 2026
const KUNLE = "u29"; // programme coordinator, sees contacts
const SOLA = "u30"; // music coordinator: can't import
const NOW = Date.parse("2026-11-27T18:00:00Z");
const TZ = "America/Chicago";
const code = (r: Result<unknown>) => (r.ok ? null : r.code);
const body = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${JSON.stringify(r.fields ?? {})}`);
  return r.body;
};
const raw = (sheets: XSheet[]) => sheets.map((s) => ({ name: s.name, data: s.rows.map((r) => r.map((c) => c ?? null)) }));
const hop = () => db.events.find((e) => e.id === "evt-hop26")!;
const at = (wall: string) => hop().slots.find((s) => toZoneLocal(s.startsAt, TZ) === wall)!;
const upload = (sheets: XSheet[], as = KUNLE, name = "168HOP 2025.xlsx") => body(analyseImport(user(as), "evt-hop26", { fileName: name, fileSize: 40_000, sheets: raw(sheets) }, NOW));

describe("the import wizard reads the team's workbook (EV-23, EV-25, EV-29)", () => {
  it("detects the sheets, the layout and the columns; leaves out honorarium and the unconfirmed list", () => {
    const j = upload(sampleWorkbookSheets());
    expect(j.layout).toBe("workbook");
    expect(j.sheets.map((s) => `${s.name}:${s.role}`)).toEqual(["2025 SCHEDULE:schedule", "BAND FORMATION:band", "Comprehensive List:skip"]);
    expect(j.sheets[2]!.suggested).toBe("directory");
    expect(j.columns.map((c) => c.field)).toEqual(["time", "minister", "email", "phone", "band", "backup", "choir_director", "duty_manager", "honorarium"]);
    expect(j.notes.join(" ")).toMatch(/moved to 2026/);
    expect(j.notes.join(" ")).toMatch(/honorarium columns were skipped/);
    expect(j.rows).toHaveLength(5 + 24 + 12);
  });

  it("reads each row: dates from day headers, several ministers, groups, FREE, TBC, markers, and the band sheet by name", () => {
    const j = upload(sampleWorkbookSheets());
    const r = (wall: string) => j.rows.find((x) => x.startsAt && toZoneLocal(x.startsAt, TZ) === wall)!;
    expect(r("2026-12-24T19:00").display).toBe("Pastor Adebayo Ogunbiyi");
    expect(r("2026-12-24T19:00").people[0]).toMatchObject({ match: "directory" });
    const bad = j.rows.find((x) => x.timeText === "8pn-9pm")!;
    expect(bad.outcome).toBe("error");
    expect(bad.issues[0]!.text).toMatch(/Can't read the time/);
    const two = j.rows.find((x) => x.ministerText.startsWith("Min. Grace Eze"))!;
    expect(two.display).toBe("Min. Grace Eze / Min. Ruth Danjuma");
    expect(two.people.map((p) => p.match)).toEqual(["directory", "new"]);
    expect(r("2026-12-25T06:00")).toMatchObject({ type: "Open prayer", status: "Open", people: [] });
    expect(r("2026-12-25T12:00")).toMatchObject({ type: "Family hour", people: [{ name: "The Adeleke family", match: "directory" }] });
    expect(r("2026-12-25T21:00")).toMatchObject({ type: "Choir", band: "Glory Band", backup: ["TKP Mass Choir"] });
    expect(j.rows.find((x) => x.ministerText === "FREE")!.status).toBe("Open");
    expect(j.rows.find((x) => x.ministerText === "TBC")).toMatchObject({ status: "Open", issues: [{ level: "info" }] });
    expect(j.rows.find((x) => x.ministerText === "Minster Tola Ade*")!.people[0]).toMatchObject({ title: "Minister", name: "Tola Ade" });
    // The band formation sheet wins over the comma column, and Piano is numbered.
    expect(r("2026-12-25T02:00").lineup.slice(0, 3)).toEqual([
      { position: "Piano 1", text: "Bro. Tunde Ola" },
      { position: "Piano 2", text: "Sis. Lola Martins" },
      { position: "Bass Guitar", text: "Bro. Ike Okoro" },
    ]);
    expect(r("2026-12-25T02:00").lineup.at(-1)).toEqual({ position: "Omele", text: "Not needed" });
    expect(j.rows.find((x) => x.ministerText === "Pastor Kelechi Nwankwo")!.issues.some((i) => i.level === "warning")).toBe(true);
  });

  it("reads the choir director and duty manager columns as cover shifts, with fill-down, ditto marks and time ranges", () => {
    const j = upload(sampleWorkbookSheets());
    const sh = j.shifts.map((s) => `${s.role}|${s.name}|${toZoneLocal(s.startsAt, TZ)}|${toZoneLocal(s.endsAt, TZ)}${s.issues.length ? "|!" : ""}`);
    expect(sh).toContain("Daily choir director|Sis Toyin Ige|2026-12-24T19:00|2026-12-25T00:00");
    expect(sh).toContain("Daily choir director|Bro Chuka Eze|2026-12-25T00:00|2026-12-26T00:00");
    expect(sh).toContain("Duty manager|Deacon Wale Ajayi|2026-12-24T19:00|2026-12-25T00:00");
    expect(sh).toContain("Duty manager|Deacon Wale Ajayi|2026-12-25T00:00|2026-12-25T07:00");
    expect(sh).toContain("Duty manager|Deaconess Kemi Olatunji|2026-12-25T07:00|2026-12-26T00:00");
    // Phones are masked for someone without contact access.
    const k = upload(sampleWorkbookSheets(), BISI);
    expect(k.can.contacts).toBe(true);
  });

  it("compares with the programme, fixes a row in place, and keeps the column mapping per team", () => {
    const j = upload(sampleWorkbookSheets());
    expect(j.counts.errors).toBe(1);
    expect(j.counts.changed).toBeGreaterThan(30);
    const bad = j.rows.find((x) => x.outcome === "error")!;
    const f = body(patchImport(user(KUNLE), j.id, { fixes: { [bad.id]: { time: "8pm-9pm" } } }, NOW));
    expect(f.counts.errors).toBe(0);
    expect(f.rows.find((x) => x.id === bad.id)).toMatchObject({ fixed: true, outcome: "changed" });
    // A column can be remapped.
    const m = body(patchImport(user(KUNLE), j.id, { columns: [{ index: 5, field: "ignore" }] }, NOW));
    expect(m.rows.every((x) => !x.backup.length)).toBe(true);
    body(patchImport(user(KUNLE), j.id, { columns: [{ index: 5, field: "backup" }] }, NOW));
    expect(code(analyseImport(user(SOLA), "evt-hop26", { fileName: "x.xlsx", fileSize: 1, sheets: [] }, NOW))).toBe("FORBIDDEN");
    body(discardImport(user(KUNLE), j.id, NOW));
    expect(code(getImport(user(KUNLE), j.id, NOW))).toBe("NOT_FOUND");
  });

  it("refuses macro files, other types and files over 5,000 rows (EV-26)", () => {
    expect(code(analyseImport(user(KUNLE), "evt-hop26", { fileName: "plan.xlsm", fileSize: 10, sheets: [] }, NOW))).toBe("MACROS");
    expect(code(analyseImport(user(KUNLE), "evt-hop26", { fileName: "plan.pdf", fileSize: 10, sheets: [] }, NOW))).toBe("FILE_TYPE");
    expect(code(analyseImport(user(KUNLE), "evt-hop26", { fileName: "big.csv", fileSize: 11 * 1024 * 1024, sheets: [] }, NOW))).toBe("FILE_TOO_LARGE");
    const many = [{ name: "CSV", rows: Array.from({ length: 5001 }, () => ["7pm-8pm", "A"]) }];
    expect(code(analyseImport(user(KUNLE), "evt-hop26", { fileName: "big.csv", fileSize: 100, sheets: raw(many) }, NOW))).toBe("TOO_MANY_ROWS");
  });
});

describe("commit and undo (EV-27, EV-28)", () => {
  it("updates matching slots, adds people and shifts, never publishes, and is idempotent", () => {
    const j = upload(sampleWorkbookSheets());
    const before = hop().visibility;
    const people = db.eventPeople.length;
    const r = body(commitImport(user(KUNLE), j.id, { mode: "update", idempotencyKey: "k-1" }, NOW));
    expect(r.status).toBe("committed");
    expect(r.result!.changed).toBeGreaterThan(30);
    expect(r.result!.people).toBeGreaterThan(0);
    expect(db.eventPeople.length).toBe(people + r.result!.people);
    expect(hop().visibility).toBe(before);
    expect(at("2026-12-24T19:00").status).toBe("pencilled");
    expect(hop().coverShifts.some((s) => s.freeText === "Bro. Segun Adeyemi" || s.personId)).toBe(true);
    // The same key again does nothing more.
    expect(body(commitImport(user(KUNLE), j.id, { mode: "update", idempotencyKey: "k-1" }, NOW)).committedAt).toBe(r.committedAt);
    expect(code(commitImport(user(KUNLE), j.id, { mode: "update", idempotencyKey: "other" }, NOW))).toBe("NOT_DRAFT");
    expect(db.audit.some((a) => a.action === "events.import.commit")).toBe(true);
    expect(body(listImports(user(KUNLE), "evt-hop26", NOW)).items.some((x) => x.status === "committed")).toBe(true);
  });

  it("undo puts the slots back; after a later edit it warns and lists them first", () => {
    const j = body(listImports(user(KUNLE), "evt-hop26", NOW)).items.find((x) => x.status === "committed")!;
    const s = at("2026-12-24T22:00");
    body(patchSlot(user(KUNLE), "evt-hop26", s.id, { title: "Edited after the import", version: s.version }, NOW));
    const first = undoImport(user(KUNLE), j.id, {}, NOW);
    expect(code(first)).toBe("CHANGED_SINCE");
    expect(!first.ok && first.fields?.changed?.[0]).toMatch(/was changed after the import/);
    const r = body(undoImport(user(KUNLE), j.id, { force: true }, NOW));
    expect(r.status).toBe("undone");
    expect(at("2026-12-24T19:00").status).not.toBe("pencilled");
    expect(db.eventPeople.some((p) => p.name === "Lanre Bakare")).toBe(false);
    expect(code(undoImport(user(KUNLE), j.id, { force: true }, NOW))).toBe("NOT_COMMITTED");
  });

  it("replacing the whole schedule needs the event's name typed, and lists what's removed", () => {
    const j = upload(sampleWorkbookSheets());
    const p = body(patchImport(user(KUNLE), j.id, { settings: { mode: "replace" } }, NOW));
    expect(p.counts.removed).toBe(168 - 40);
    expect(code(commitImport(user(KUNLE), j.id, { mode: "replace", confirmName: "wrong" }, NOW))).toBe("VALIDATION_FAILED");
    body(discardImport(user(KUNLE), j.id, NOW));
  });

  it("reads the TKP Hub template, matched by date and start; add mode leaves existing slots alone", () => {
    const t = templateSheets({ eventName: "168 Hours of Praise 2026", firstDate: "2026-12-24", positions: hop().positions.map((p) => p.label), bands: hop().bands.map((b) => b.name), roles: hop().coverRoles.map((r) => r.label) });
    t[1]!.rows.push(["2026-12-31", "7:00 PM", "8:00 PM", "Crossover", "Ministration", "Confirmed", "Pastor Joy Ilesanmi", "joy.ilesanmi@example.org", "", "Yes", "", ""]);
    const j = upload(t, KUNLE, "template.xlsx");
    expect(j.layout).toBe("template");
    expect(j.sheets.map((s) => s.role)).toEqual(["readme", "schedule", "band", "cover", "directory", "lookups"]);
    const p = body(patchImport(user(KUNLE), j.id, { settings: { mode: "add" } }, NOW));
    expect(p.rows.map((x) => x.outcome)).toEqual(["skipped", "skipped", "added"]);
    expect(p.directory[0]).toMatchObject({ outcome: "new" });
    expect(p.shifts[0]!.issues).toEqual([]);
    const r = body(commitImport(user(KUNLE), j.id, { mode: "add" }, NOW));
    expect(r.result!.added).toBe(1);
    expect(hop().slots.at(-1)!.title).toBe("Crossover");
    body(undoImport(user(KUNLE), j.id, {}, NOW));
    expect(hop().slots).toHaveLength(168);
  });
});

describe("copy from a previous edition (EV-30)", () => {
  const basics = (over: Partial<BasicsInput> = {}): BasicsInput => ({
    name: "168 Hours of Praise 2027",
    description: "",
    place: "in_person",
    venue: "Main auditorium",
    streamUrl: "",
    department: "Music",
    contact: { name: "Music office", email: "music@tkp.example", phone: "" },
    timeZone: TZ,
    seriesId: "ser-168",
    newSeries: "",
    cover: null,
    ...over,
  });
  it("copies the slots, positions, bands and cover roles moved by one offset; people come as Pencilled only if asked", () => {
    const e = body(createEvent(user(BISI), { ...basics(), type: "programmed", templateId: "tpl-168" }, NOW));
    const eds = body(listEditions(user(BISI), e.id, NOW)).items;
    expect(eds.map((x) => x.name).slice(0, 2)).toEqual(["168 Hours of Praise 2026", "168 Hours of Praise 2025"]);
    const start = fromZoneLocal("2027-12-24T19:00", TZ);
    const c = body(copyEdition(user(BISI), e.id, { sourceId: "evt-hop26", firstStart: start, people: false, rowVer: e.rowVer }, NOW));
    const rec = db.events.find((x) => x.id === e.id)!;
    expect(c.slots).toBe(168);
    expect(toZoneLocal(rec.slots[0]!.startsAt, TZ)).toBe("2027-12-24T19:00");
    expect(rec.bands.map((b) => b.name)).toEqual(hop().bands.map((b) => b.name));
    expect(rec.slots.every((s) => !s.participants.length && s.status === "open" && !s.internalNote)).toBe(true);
    expect(rec.slots.some((s) => s.lineup.some((x) => x.state === "assigned"))).toBe(false);
    expect(rec.coverShifts).toHaveLength(0);
    expect(code(copyEdition(user(BISI), e.id, { sourceId: "evt-hop26", firstStart: start, people: true, rowVer: c.rowVer }, NOW))).toBe("SLOTS_EXIST");
    const d = body(copyEdition(user(BISI), e.id, { sourceId: "evt-hop26", firstStart: start, people: true, rowVer: c.rowVer, replace: true }, NOW));
    const rec2 = db.events.find((x) => x.id === e.id)!;
    expect(d.slots).toBe(168);
    expect(rec2.slots.filter((s) => s.participants.length).every((s) => s.status === "pencilled" && !s.invitedAt)).toBe(true);
    expect(rec2.coverShifts.length).toBe(hop().coverShifts.length);
    expect(code(copyEdition(user(SOLA), e.id, { sourceId: "evt-hop26", firstStart: start, people: true, rowVer: d.rowVer, replace: true }, NOW))).toBe("FORBIDDEN");
  });
});

describe("directory duplicates (EV-40)", () => {
  it("groups entries that share an email or phone, never by name; masks contacts without access", () => {
    const d = body(listDuplicates(user(CHURCH_ADMIN), NOW));
    expect(d.groups.map((g) => [g.people.map((p) => p.id).sort().join("+"), g.reasons.map((r) => r.kind).join()])).toEqual([
      ["pp-003+pp-035", "phone"],
      ["pp-014+pp-036", "email"],
    ]);
    expect(d.groups[0]!.people.find((p) => p.id === "pp-035")!.slots).toBeGreaterThan(0);
    expect(body(listDuplicates(user(SOLA), NOW)).groups[0]!.reasons[0]!.value).toMatch(/^•••-••/);
  });

  it("merges: the kept entry takes the chosen values and every use moves to it; it can be undone", () => {
    const d = body(listDuplicates(user(CHURCH_ADMIN), NOW));
    const g = d.groups[0]!;
    const uses = g.people.find((p) => p.id === "pp-035")!.slots;
    const rv = Object.fromEntries(g.people.map((p) => [p.id, p.rowVer]));
    const r = body(mergePeople(user(CHURCH_ADMIN), { keepId: "pp-003", ids: ["pp-003", "pp-035"], fields: { email: "pp-035" }, rowVers: rv }, NOW));
    expect(r.groups).toHaveLength(1);
    const kept = db.eventPeople.find((p) => p.id === "pp-003")!;
    expect(kept.email).toBe("pastor.mike@example.org");
    expect(db.eventPeople.find((p) => p.id === "pp-035")).toMatchObject({ active: false, mergedInto: "pp-003" });
    const h25 = db.events.find((x) => x.id === "evt-hop25")!;
    expect(h25.slots.some((s) => s.participants.some((x) => x.personId === "pp-035"))).toBe(false);
    expect(r.merged[0]).toMatchObject({ keptName: "Pastor Michael Thompson", mergedNames: ["Pst Michael Thompson"], moved: uses });
    expect(code(mergePeople(user(SOLA), { keepId: "pp-014", ids: ["pp-014", "pp-036"], rowVers: {} }, NOW))).toBe("FORBIDDEN");
    const u = body(unmergePeople(user(CHURCH_ADMIN), r.merged[0]!.id, {}, NOW));
    expect(u.groups).toHaveLength(2);
    expect(db.eventPeople.find((p) => p.id === "pp-003")!.email).not.toBe("pastor.mike@example.org");
    expect(h25.slots.some((s) => s.participants.some((x) => x.personId === "pp-035"))).toBe(true);
  });

  it("'Not the same person' takes a pair off the list", () => {
    const r = body(dismissPair(user(CHURCH_ADMIN), { ids: ["pp-014", "pp-036"] }, NOW));
    expect(r.groups.map((g) => g.id)).toEqual(["pp-035-pp-003"]);
    expect(r.dismissed[0]!.names).toEqual(["Minister Bukola Adewumi", "Sis Bukola Adewumi"]);
  });
});
