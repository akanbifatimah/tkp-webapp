import { describe, expect, it } from "vitest";
import { visibleNav } from "@/lib/nav";
import { ROLE_PERMISSIONS, type Permission } from "@/lib/permissions";
import type { Result } from "./connect-api";
import { db } from "./db";
import { getStock, reviewOffer } from "./mgt-api";
import { addStock, addTeamMember, adjustStock, createStore, getTeam, recordGift, removeTeamMember, setStoreActive, setTeamActive, updateStore } from "./mgt-burden-api";
import { allowed, extrasFor } from "./people-api";

/** Go › Burden Bearers (TKP review, Dec 2026): stores, team, walk-in gifts, stock changes; and where Burden Bearers and Pastoral Care now sit. */
const user = (id: string) => db.staff.find((s) => s.id === id)!;
const SUPER = "u50";
const ADMIN = "u04"; // Church Admin
const COO = "u51";
const HOD = "u52";
const RONKE = "u54"; // Burden Bearers coordinator (team)
const CALEB = "u13"; // a member
const code = (r: Result<unknown>) => (r.ok ? null : r.code);
const body = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${JSON.stringify(r.fields ?? {})}`);
  return r.body;
};
const nav = (perms: Permission[]) => visibleNav((p) => perms.includes(p));

describe("where Burden Bearers and Pastoral Care sit", () => {
  it("neither is under Management 360; Burden Bearers is under Go and Pastoral Care under Care", () => {
    const groups = nav([...ROLE_PERMISSIONS.church_admin]);
    const mgt = groups.find((g) => g.id === "mgt")!;
    expect(mgt.tabs!.map((t) => t.label)).not.toContain("Burden Bearers");
    expect(mgt.tabs!.map((t) => t.label)).not.toContain("Pastoral Care");
    expect(groups.find((g) => g.id === "go")!.tabs!.map((t) => t.to)).toContain("/go/burden");
    expect(groups.find((g) => g.id === "go")!.to).toBe("/go/burden");
    expect(groups.find((g) => g.id === "care")!.tabs!.map((t) => t.to)).toContain("/care/pastoral");
  });

  it("a Head of Department sees Management 360 but not Go or Care", () => {
    const groups = nav([...ROLE_PERMISSIONS.hod]);
    expect(groups.map((g) => g.id)).toContain("mgt");
    expect(groups.map((g) => g.id)).not.toContain("go");
    expect(groups.map((g) => g.id)).not.toContain("care");
  });

  it("seeing Go or Care alone shows neither Burden Bearers nor Pastoral Care (members)", () => {
    const groups = nav([...ROLE_PERMISSIONS.tkp_member]);
    expect(groups.find((g) => g.id === "go")!.tabs!.map((t) => t.label)).toEqual(["Outreach and Missions"]);
    expect(groups.find((g) => g.id === "care")!.tabs).toEqual([]);
  });

  it("everyone who used them keeps access: the COO and the Burden Bearers sub-admin", () => {
    expect(nav([...ROLE_PERMISSIONS.coo]).find((g) => g.id === "go")!.to).toBe("/go/burden");
    expect(nav([...ROLE_PERMISSIONS.coo]).find((g) => g.id === "care")!.to).toBe("/care/pastoral");
    const ronke = [...ROLE_PERMISSIONS.mgt_subadmin, ...extrasFor(user(RONKE))];
    expect(nav(ronke).find((g) => g.id === "go")!.to).toBe("/go/burden");
  });

  it("notifications for new gifts open the new pages", () => {
    expect(db.mgt.notifications.filter((n) => (n.link ?? "").startsWith("/mgt/burden") || (n.link ?? "").startsWith("/mgt/pastoral"))).toEqual([]);
  });
});

describe("the burden bearing team", () => {
  it("only the Super Admin or Church Admin changes it; members get Burden Bearers while active", () => {
    expect(code(addTeamMember(user(RONKE), { userId: CALEB }))).toBe("FORBIDDEN");
    expect(code(addTeamMember(user(COO), { userId: CALEB }))).toBe("FORBIDDEN");
    expect(allowed(user(CALEB), "mgt.burden")).toBe(false);
    body(addTeamMember(user(ADMIN), { userId: CALEB }));
    expect(allowed(user(CALEB), "mgt.burden")).toBe(true);
    expect(code(addTeamMember(user(SUPER), { userId: CALEB }))).toBe("VALIDATION_FAILED");
    body(setTeamActive(user(SUPER), CALEB, false));
    expect(allowed(user(CALEB), "mgt.burden")).toBe(false);
    body(setTeamActive(user(SUPER), CALEB, true));
    body(removeTeamMember(user(ADMIN), CALEB));
    expect(allowed(user(CALEB), "mgt.burden")).toBe(false);
    expect(body(getTeam(user(RONKE))).canManage).toBe(false);
    expect(code(getTeam(user(HOD)))).toBe("FORBIDDEN");
  });
});

describe("stores", () => {
  it("adds, renames (moving its stock) and closes a store only when empty", () => {
    const made = body(createStore(user(RONKE), { name: "Youth store", description: "" })).store;
    expect(code(createStore(user(RONKE), { name: "youth STORE" }))).toBe("VALIDATION_FAILED");
    const pantry = db.mgt.stores.find((x) => x.name === "Kitchen pantry")!;
    body(updateStore(user(RONKE), pantry.id, { name: "Church kitchen", description: "" }));
    expect(db.mgt.stock.filter((l) => l.location === "Kitchen pantry")).toHaveLength(0);
    expect(db.mgt.stock.some((l) => l.location === "Church kitchen")).toBe(true);
    expect(code(setStoreActive(user(RONKE), pantry.id, false))).toBe("NOT_EMPTY");
    body(setStoreActive(user(RONKE), made.id, false));
    expect(code(addStock(user(RONKE), { category: "food", item: "Rice", quantity: 3, location: "Youth store", expiresOn: "2099-01-01", reason: "purchase" }))).toBe("VALIDATION_FAILED");
    body(updateStore(user(RONKE), pantry.id, { name: "Kitchen pantry", description: "" }));
  });
});

describe("stock changes and walk-in gifts", () => {
  it("adds bought stock and adjusts with a reason; never below zero", () => {
    const r = body(addStock(user(RONKE), { category: "clothes", item: "Winter gloves", unit: "pairs", quantity: 10, location: "Welfare store", reason: "purchase", note: "Receipt in the office" }));
    const line = r.lines.find((l) => l.item === "Winter gloves")!;
    expect(line.balance).toBe(10);
    expect(r.changes[0]).toMatchObject({ change: 10, reason: "purchase" });
    expect(code(adjustStock(user(RONKE), { stockLineId: line.id, change: -11, reason: "damaged" }))).toBe("VALIDATION_FAILED");
    expect(code(adjustStock(user(RONKE), { stockLineId: line.id, change: 2, reason: "damaged" }))).toBe("VALIDATION_FAILED");
    expect(code(adjustStock(user(RONKE), { stockLineId: line.id, change: -1, reason: "correction", note: "" }))).toBe("VALIDATION_FAILED");
    const a = body(adjustStock(user(RONKE), { stockLineId: line.id, change: -3, reason: "damaged", note: "Torn" }));
    expect(a.lines.find((l) => l.id === line.id)!.balance).toBe(7);
    expect(code(adjustStock(user(HOD), { stockLineId: line.id, change: -1, reason: "damaged" }))).toBe("FORBIDDEN");
  });

  it("records a walk-in gift as received, straight into stock", () => {
    const o = body(recordGift(user(RONKE), { donorName: "Mrs Adunni Lawal", category: "food", item: "Bags of rice (10 kg)", unit: "bags", quantity: 4, expiresOn: "2099-06-01", location: "Kitchen pantry" }));
    expect(o).toMatchObject({ status: "received", walkIn: true, destination: "burden" });
    expect(body(getStock(user(RONKE))).lines.find((l) => l.fromOffer === o.ref)).toMatchObject({ balance: 4, location: "Kitchen pantry" });
    expect(code(recordGift(user(RONKE), { donorName: "", category: "food", item: "Beans", quantity: 1, expiresOn: "2099-01-01", location: "Kitchen pantry" }))).toBe("VALIDATION_FAILED");
    expect(code(recordGift(user(RONKE), { donorName: "X", category: "furniture", item: "Sofa", quantity: 1, location: "Kitchen pantry" }))).toBe("VALIDATION_FAILED");
  });

  it("receiving an offered gift needs an open store", () => {
    const o = db.mgt.offers.find((x) => x.status === "accepted" && ["food", "clothes", "books", "consumable_other"].includes(x.category));
    if (!o) return;
    expect(code(reviewOffer(user(RONKE), o.id, { action: "receive", location: "Nowhere" }))).toBe("VALIDATION_FAILED");
    expect(body(reviewOffer(user(RONKE), o.id, { action: "receive", location: "Welfare store" })).status).toBe("received");
  });
});

describe("the giver edits or withdraws a gift", () => {
  it("edits while waiting, can't move it to another team, withdraws until received", async () => {
    const { giveItem, updateOffer, withdrawOffer } = await import("./mgt-api");
    const o = body(giveItem(user(CALEB), { category: "clothes", item: "Winter coats", quantity: 3, unit: "coats", condition: "good", description: "", expiresOn: "", anonymous: false, forPastor: "", message: "" }));
    expect(body(updateOffer(user(CALEB), o.id, { quantity: 5 })).quantity).toBe(5);
    expect(code(updateOffer(user(CALEB), o.id, { category: "furniture" }))).toBe("VALIDATION_FAILED");
    expect(code(updateOffer(user(RONKE), o.id, { quantity: 1 }))).toBe("NOT_FOUND");
    expect(body(withdrawOffer(user(CALEB), o.id, { reason: "Gave them to a neighbour" })).status).toBe("withdrawn");
    expect(code(updateOffer(user(CALEB), o.id, { quantity: 2 }))).toBe("DECIDED");
    const received = db.mgt.offers.find((x) => x.status === "received" && x.donorId)!;
    expect(code(withdrawOffer(findUser(received.donorId!), received.id, {}))).toBe("RECEIVED");
  });
});
const findUser = (id: string) => db.staff.find((s) => s.id === id)!;

describe("places (assets and incidents)", () => {
  it("anyone in Management 360 adds a missing place; no duplicates; a durable gift needs one", async () => {
    const { addPlace, listPlaces } = await import("./mgt-more-api");
    const before = body(listPlaces(user(HOD))).items.length;
    expect(body(addPlace(user(HOD), { name: "Youth hall" })).items).toHaveLength(before + 1);
    expect(code(addPlace(user(HOD), { name: "youth HALL" }))).toBe("VALIDATION_FAILED");
    expect(code(addPlace(user(CALEB), { name: "Anywhere" }))).toBe("FORBIDDEN");
    const o = db.mgt.offers.find((x) => x.status === "accepted" && ["equipment", "furniture", "electronics", "instruments", "vehicle", "building", "durable_other"].includes(x.category));
    if (o) expect(code(reviewOffer(user(COO), o.id, { action: "receive", location: "" }))).toBe("VALIDATION_FAILED");
  });
});
