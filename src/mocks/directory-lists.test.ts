import { describe, expect, it } from "vitest";
import type { Result } from "./connect-api";
import { db } from "./db";
import { addTag, addTitle, createPerson, deleteTag, deleteTitle, directoryLists, listPeople, renameTag, splitTitle, updatePerson } from "./programme-api";

/** The People Directory's managed tags and titles (TKP review, Dec 2026). */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const ADMIN = "u04"; // Church Admin
const SOLA = "u30"; // music coordinator: sees the directory, can't change it
const NOW = Date.parse("2026-11-27T18:00:00Z");
const code = (r: Result<unknown>) => (r.ok ? null : r.code);
const body = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${JSON.stringify(r.fields ?? {})}`);
  return r.body;
};

describe("managed tags", () => {
  it("starts with Protocol, Band and Choir backup as well as the six built-in tags", () => {
    const d = body(directoryLists(user(ADMIN), NOW));
    expect(d.tags.map((t) => t.label)).toEqual(expect.arrayContaining(["Minister", "Group or choir", "Protocol", "Band", "Choir backup"]));
    expect(d.tags.find((t) => t.key === "minister")).toMatchObject({ builtIn: true });
    expect(d.tags.find((t) => t.key === "protocol")).toMatchObject({ builtIn: false });
    expect(d.canManage).toBe(true);
    expect(body(directoryLists(user(SOLA), NOW)).canManage).toBe(false);
  });

  it("adds, renames and deletes a tag; deleting takes it off people; built-ins stay", () => {
    expect(code(addTag(user(SOLA), { label: "Ushers" }, NOW))).toBe("FORBIDDEN");
    const d = body(addTag(user(ADMIN), { label: "Ushers" }, NOW));
    const key = d.tags.find((t) => t.label === "Ushers")!.key;
    expect(code(addTag(user(ADMIN), { label: "ushers" }, NOW))).toBe("VALIDATION_FAILED");
    const p = body(createPerson(user(ADMIN), { name: "Grace Usher", titles: ["Sis"], tags: ["minister", key], phone: "", consent: { email: false, whatsapp: false, text: false } }, NOW)).person;
    expect(p.tags).toContain(key);
    expect(body(renameTag(user(ADMIN), key, { label: "Ushering team" }, NOW)).tags.find((t) => t.key === key)!.label).toBe("Ushering team");
    expect(body(listPeople(user(ADMIN), { tag: key }, NOW)).items).toHaveLength(1);
    body(deleteTag(user(ADMIN), key, NOW));
    expect(db.eventPeople.find((x) => x.id === p.id)!.tags).toEqual(["minister"]);
    expect(code(deleteTag(user(ADMIN), "minister", NOW))).toBe("BUILT_IN");
  });
});

describe("managed titles", () => {
  it("has Evangelist, Mr, Mrs, Mr and Mrs and Miss, and splits old one-line titles", () => {
    expect(body(directoryLists(user(ADMIN), NOW)).titles.map((t) => t.label)).toEqual(expect.arrayContaining(["Evangelist", "Mr", "Mrs", "Mr and Mrs", "Miss"]));
    expect(splitTitle("Pastor Mrs")).toEqual(["Pastor", "Mrs"]);
    expect(splitTitle("Mr and Mrs")).toEqual(["Mr and Mrs"]);
    expect(splitTitle("Pst")).toEqual(["Pastor"]);
  });

  it("a person can have more than one title, kept in the list's order", () => {
    const p = body(createPerson(user(ADMIN), { name: "Femi Adebayo", titles: ["Dr", "Pastor"], tags: ["minister"], phone: "", consent: { email: false, whatsapp: false, text: false } }, NOW)).person;
    expect(p.titles).toEqual(["Pastor", "Dr"]);
    expect(p.title).toBe("Pastor Dr");
    const bad = createPerson(user(ADMIN), { name: "Someone Else", titles: ["Chief"], tags: [], phone: "", consent: { email: false, whatsapp: false, text: false } }, NOW);
    expect(code(bad)).toBe("VALIDATION_FAILED");
    body(addTitle(user(ADMIN), { label: "Chief" }, NOW));
    const e = body(updatePerson(user(ADMIN), p.id, { name: "Femi Adebayo", titles: ["Pastor", "Chief"], tags: ["minister"], phone: "", rowVer: p.rowVer, consent: { email: false, whatsapp: false, text: false } }, NOW)).person;
    expect(e.title).toBe("Pastor Chief");
    body(deleteTitle(user(ADMIN), "Chief", NOW));
    expect(db.eventPeople.find((x) => x.id === p.id)!.title).toBe("Pastor");
  });
});
