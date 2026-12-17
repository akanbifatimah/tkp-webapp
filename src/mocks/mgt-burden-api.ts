import {
  ADDS_STOCK,
  DESTINATION_OF,
  REMOVES_STOCK,
  STOCK_REASON_LABEL,
  type AdjustStockForm,
  type BurdenTeam,
  type GiveCategory,
  type NewStockForm,
  type Offer,
  type StockReason,
  type StockResponse,
  type Store,
  type StoreForm,
  type WalkInForm,
} from "@/features/mgt/mgt-types";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { balanceOf, getStock, sweepExpiry, toOffer } from "./mgt-api";
import { allowed, findStaff, nameOf, no, notify, ok } from "./people-api";
import type { OfferRecord } from "./seed/mgt";
import type { StaffRecord } from "./seed/staff";

/**
 * Go › Burden Bearers (TKP review, Dec 2026): stores, the burden bearing team,
 * walk-in gifts, and stock bought, counted, corrected or written off, each with a reason.
 */

const store = () => db.mgt;
const FORBIDDEN = "You don't have access to this.";
const today = () => new Date().toISOString().slice(0, 10);
const fail = (fields: Record<string, string[]>) => no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
/** The team (and the admins who see every area) work Burden Bearers. */
const works = (u: StaffRecord) => allowed(u, "mgt.burden") || allowed(u, "mgt.all");

/* ================================================================ stores */

export function storesList(): Store[] {
  return store().stores.map((x) => ({ id: x.id, name: x.name, description: x.description, active: x.active, createdAt: x.createdAt, lines: store().stock.filter((l) => l.location === x.name && balanceOf(l) > 0).length }));
}

export function listStores(u: StaffRecord): Result<{ items: Store[] }> {
  if (!works(u)) return no(403, "FORBIDDEN", FORBIDDEN);
  return ok({ items: storesList() });
}

function checkStore(f: Partial<StoreForm>, selfId: string | null): Result<StoreForm> {
  const name = (f.name ?? "").trim().replace(/\s+/g, " ");
  const fields: Record<string, string[]> = {};
  if (name.length < 2 || name.length > 60) fields.name = ["Name the store (2 to 60 characters)"];
  else if (store().stores.some((x) => x.id !== selfId && x.name.toLowerCase() === name.toLowerCase())) fields.name = [`There's already a store called ${name}`];
  const description = (f.description ?? "").trim();
  if (description.length > 200) fields.description = ["Keep it to 200 characters"];
  if (Object.keys(fields).length) return fail(fields);
  return ok({ name, description });
}

export function createStore(u: StaffRecord, f: Partial<StoreForm>): Result<{ store: Store; items: Store[] }> {
  if (!works(u)) return no(403, "FORBIDDEN", FORBIDDEN);
  const c = checkStore(f, null);
  if (!c.ok) return c;
  const id = `sr-${crypto.randomUUID().slice(0, 8)}`;
  store().stores.push({ id, ...c.body, active: true, createdAt: new Date().toISOString(), createdById: u.id });
  audit(u.id, "burden.store.create", id, { after: { name: c.body.name } });
  const items = storesList();
  return ok({ store: items.find((x) => x.id === id)!, items }, 201);
}

/** Renaming a store moves its stock lines with it. */
export function updateStore(u: StaffRecord, id: string, f: Partial<StoreForm>): Result<{ items: Store[] }> {
  if (!works(u)) return no(403, "FORBIDDEN", FORBIDDEN);
  const s = store().stores.find((x) => x.id === id);
  if (!s) return no(404, "NOT_FOUND", "That store no longer exists.");
  const c = checkStore(f, id);
  if (!c.ok) return c;
  const before = { name: s.name, description: s.description };
  for (const l of store().stock) if (l.location === s.name) l.location = c.body.name;
  Object.assign(s, c.body);
  audit(u.id, "burden.store.update", id, { before, after: c.body });
  return ok({ items: storesList() });
}

/** A closed store can't receive gifts or new stock. One with stock in it must be emptied or moved first. */
export function setStoreActive(u: StaffRecord, id: string, active: boolean): Result<{ items: Store[] }> {
  if (!works(u)) return no(403, "FORBIDDEN", FORBIDDEN);
  const s = store().stores.find((x) => x.id === id);
  if (!s) return no(404, "NOT_FOUND", "That store no longer exists.");
  if (!active) {
    const left = store().stock.filter((l) => l.location === s.name && balanceOf(l) > 0).length;
    if (left) return no(409, "NOT_EMPTY", `${s.name} still holds ${left === 1 ? "1 item" : `${left} items`}. Give them out or move them to another store first.`);
    if (store().stores.filter((x) => x.active).length === 1) return no(409, "LAST_STORE", "Keep at least one store open.");
  }
  s.active = active;
  audit(u.id, active ? "burden.store.reopen" : "burden.store.close", id, { after: { name: s.name } });
  return ok({ items: storesList() });
}

/** Moves a stock line to another store. */
export function moveStock(u: StaffRecord, lineId: string, b: { location?: string }): Result<StockResponse> {
  if (!allowed(u, "mgt.burden")) return no(403, "FORBIDDEN", "Only the Burden Bearers team changes stock.");
  const l = store().stock.find((x) => x.id === lineId);
  if (!l) return no(404, "NOT_FOUND", "That stock line no longer exists.");
  if (!store().stores.some((x) => x.active && x.name === b.location)) return fail({ location: ["Choose one of the open stores"] });
  const before = l.location;
  l.location = b.location!;
  l.updatedAt = new Date().toISOString();
  audit(u.id, "burden.stock.move", l.id, { before: { store: before }, after: { store: l.location } });
  return getStock(u);
}

const openStore = (name: string | undefined) => !!name && store().stores.some((x) => x.active && x.name === name);
const CONSUMABLE = (c: GiveCategory | undefined) => !!c && DESTINATION_OF[c] === "burden";

/* ============================================================ stock changes */

/** A new stock line: bought by the church, or found in a stock count. */
export function addStock(u: StaffRecord, f: Partial<NewStockForm>): Result<StockResponse> {
  if (!allowed(u, "mgt.burden")) return no(403, "FORBIDDEN", "Only the Burden Bearers team changes stock.");
  const fields: Record<string, string[]> = {};
  if (!CONSUMABLE(f.category)) fields.category = ["Choose food, clothes, books or other consumables"];
  const item = (f.item ?? "").trim();
  if (item.length < 2) fields.item = ["Say what the item is"];
  const quantity = Number(f.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100_000) fields.quantity = ["Enter how many (at least 1)"];
  if (!openStore(f.location)) fields.location = ["Choose one of the open stores"];
  if (f.category === "food" && !f.expiresOn) fields.expiresOn = ["Food needs a best-before date"];
  if (!f.reason || !ADDS_STOCK.includes(f.reason)) fields.reason = ["Say where it came from"];
  if (Object.keys(fields).length) return fail(fields);
  const id = `st-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  store().stock.unshift({ id, category: f.category!, item, unit: (f.unit ?? "").trim() || "items", received: 0, adjusted: quantity, given: 0, location: f.location!, expiresOn: f.category === "food" ? f.expiresOn! : null, fromOffer: null, updatedAt: now, expiryTaskId: null });
  store().stockChanges.unshift({ id: `sc-${crypto.randomUUID().slice(0, 8)}`, stockLineId: id, change: quantity, reason: f.reason!, note: (f.note ?? "").trim().slice(0, 300), byId: u.id, at: now });
  sweepExpiry();
  audit(u.id, "burden.stock.add", id, { after: { item, quantity, reason: STOCK_REASON_LABEL[f.reason!] } });
  return getStock(u);
}

/** Adds to or takes from a line with a reason. Stock never goes below what's been given out. */
export function adjustStock(u: StaffRecord, f: Partial<AdjustStockForm>): Result<StockResponse> {
  if (!allowed(u, "mgt.burden")) return no(403, "FORBIDDEN", "Only the Burden Bearers team changes stock.");
  const l = store().stock.find((x) => x.id === f.stockLineId);
  const fields: Record<string, string[]> = {};
  if (!l) fields.stockLineId = ["Choose the stock line"];
  const change = Number(f.change);
  const reason = f.reason as StockReason | undefined;
  if (!reason || !(reason in STOCK_REASON_LABEL)) fields.reason = ["Choose a reason"];
  if (!Number.isInteger(change) || change === 0) fields.change = ["Enter how many to add or take away"];
  else if (reason && ADDS_STOCK.includes(reason) && change < 0) fields.change = ["This reason adds stock: enter a number above 0"];
  else if (reason && REMOVES_STOCK.includes(reason) && change > 0) fields.change = ["This reason takes stock away: enter a number below 0"];
  else if (l && balanceOf(l) + change < 0) fields.change = [`Only ${balanceOf(l)} ${l.unit} in stock`];
  const note = (f.note ?? "").trim();
  if (reason === "correction" && note.length < 3) fields.note = ["Say what was wrong, so the audit trail makes sense"];
  if (Object.keys(fields).length) return fail(fields);
  l!.adjusted = (l!.adjusted ?? 0) + change;
  l!.updatedAt = new Date().toISOString();
  store().stockChanges.unshift({ id: `sc-${crypto.randomUUID().slice(0, 8)}`, stockLineId: l!.id, change, reason: reason!, note: note.slice(0, 300), byId: u.id, at: l!.updatedAt });
  audit(u.id, "burden.stock.adjust", l!.id, { before: { balance: balanceOf(l!) - change }, after: { balance: balanceOf(l!), change, reason: STOCK_REASON_LABEL[reason!] } });
  return getStock(u);
}

/* ============================================================ walk-in gifts */

/** "Record a gift": someone brought a gift to the church. It's received at once and goes into stock. */
export function recordGift(u: StaffRecord, f: Partial<WalkInForm>): Result<Offer> {
  if (!allowed(u, "mgt.burden")) return no(403, "FORBIDDEN", "Only the Burden Bearers team records gifts.");
  const fields: Record<string, string[]> = {};
  const donor = f.donorId ? findStaff(f.donorId) : undefined;
  if (f.donorId && !donor) fields.donorId = ["That person isn't in TKP Hub"];
  const donorName = donor?.fullName ?? (f.donorName ?? "").trim();
  if (!donorName) fields.donorName = ["Say who gave it (a name, or tick Anonymous)"];
  if (!CONSUMABLE(f.category)) fields.category = ["Choose food, clothes, books or other consumables"];
  const item = (f.item ?? "").trim();
  if (item.length < 2) fields.item = ["Say what was given"];
  const quantity = Number(f.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100_000) fields.quantity = ["Enter how many (at least 1)"];
  if (f.category === "food" && !f.expiresOn) fields.expiresOn = ["Food needs a best-before date"];
  if (f.expiresOn && Date.parse(f.expiresOn) < Date.parse(today())) fields.expiresOn = ["That date has already passed"];
  if (!openStore(f.location)) fields.location = ["Choose one of the open stores"];
  if (Object.keys(fields).length) return fail(fields);
  const now = new Date().toISOString();
  const o: OfferRecord = {
    id: `of-${crypto.randomUUID().slice(0, 8)}`,
    ref: `GIFT-${++store().seq.offer}`,
    category: f.category!,
    item,
    description: (f.description ?? "").trim().slice(0, 600),
    quantity,
    unit: (f.unit ?? "").trim() || "items",
    condition: f.condition ?? "good",
    expiresOn: f.category === "food" ? f.expiresOn! : null,
    anonymous: !!f.anonymous,
    donorId: donor?.id ?? null,
    donorName: donorName || "Walk-in giver",
    forPastor: null,
    message: "",
    status: "received",
    question: null,
    answer: null,
    declineReason: null,
    reviewedById: u.id,
    createdAt: now,
    receivedAt: now,
    walkIn: true,
  };
  store().offers.unshift(o);
  store().stock.unshift({ id: `st-${crypto.randomUUID().slice(0, 8)}`, category: o.category, item, unit: o.unit, received: quantity, given: 0, location: f.location!, expiresOn: o.expiresOn, fromOffer: o.ref, updatedAt: now, expiryTaskId: null });
  sweepExpiry();
  if (donor) notify(donor.id, "donation", "Thank you for your gift", `${quantity} ${o.unit} of ${item}, received by Burden Bearers.`, "/give/mine");
  audit(u.id, "give.offer.walk_in", o.id, { after: { ref: o.ref, quantity, store: f.location, anonymous: o.anonymous } });
  return ok(toOffer(o, u), 201);
}

/* ================================================================ the team */

const teamOf = (u: StaffRecord): BurdenTeam => {
  const canManage = allowed(u, "burden.team");
  const giveOuts = (id: string) => store().distributions.filter((d) => d.byId === id).length;
  const items = store()
    .burdenTeam.map((m) => {
      const s = findStaff(m.userId);
      return { userId: m.userId, fullName: s?.fullName ?? "Someone removed", email: s?.email ?? "", jobTitle: s?.jobTitle ?? null, active: m.active && !!s?.isActive, addedAt: m.addedAt, addedBy: nameOf(m.addedById), giveOuts: giveOuts(m.userId) };
    })
    .sort((a, b) => Number(b.active) - Number(a.active) || a.fullName.localeCompare(b.fullName));
  const on = new Set(store().burdenTeam.map((m) => m.userId));
  const candidates = canManage
    ? db.staff.filter((s) => s.isActive && !on.has(s.id) && !s.roles.every((r) => r === "hop_member")).map((s) => ({ id: s.id, fullName: s.fullName, email: s.email })).sort((a, b) => a.fullName.localeCompare(b.fullName))
    : [];
  return { items, canManage, candidates };
};

/** The team sees who's on it; only the Super Admin and Church Admin change it. */
export function getTeam(u: StaffRecord): Result<BurdenTeam> {
  if (!works(u) && !allowed(u, "burden.team")) return no(403, "FORBIDDEN", FORBIDDEN);
  return ok(teamOf(u));
}

export function addTeamMember(u: StaffRecord, b: { userId?: string }): Result<BurdenTeam> {
  if (!allowed(u, "burden.team")) return no(403, "FORBIDDEN", "Only the Super Admin or Church Admin changes the team.");
  const s = findStaff(b.userId);
  if (!s || !s.isActive) return fail({ userId: ["Choose someone with a TKP Hub account"] });
  if (store().burdenTeam.some((m) => m.userId === s.id)) return fail({ userId: [`${s.fullName} is already on the team`] });
  store().burdenTeam.push({ userId: s.id, active: true, addedAt: new Date().toISOString(), addedById: u.id });
  notify(s.id, "donation", "You're on the Burden Bearers team", "You can now see gifts, stock and give-outs under Go › Burden Bearers.", "/go/burden");
  audit(u.id, "burden.team.add", s.id, { after: { name: s.fullName } });
  return ok(teamOf(u), 201);
}

export function setTeamActive(u: StaffRecord, userId: string, active: boolean): Result<BurdenTeam> {
  if (!allowed(u, "burden.team")) return no(403, "FORBIDDEN", "Only the Super Admin or Church Admin changes the team.");
  const m = store().burdenTeam.find((x) => x.userId === userId);
  if (!m) return no(404, "NOT_FOUND", "They're not on the team.");
  m.active = active;
  audit(u.id, active ? "burden.team.reactivate" : "burden.team.deactivate", userId, { after: { name: nameOf(userId) } });
  return ok(teamOf(u));
}

/** Removing someone keeps what they logged; their name stays on past give-outs. */
export function removeTeamMember(u: StaffRecord, userId: string): Result<BurdenTeam> {
  if (!allowed(u, "burden.team")) return no(403, "FORBIDDEN", "Only the Super Admin or Church Admin changes the team.");
  if (!store().burdenTeam.some((x) => x.userId === userId)) return no(404, "NOT_FOUND", "They're not on the team.");
  store().burdenTeam = store().burdenTeam.filter((x) => x.userId !== userId);
  audit(u.id, "burden.team.remove", userId, { after: { name: nameOf(userId) } });
  return ok(teamOf(u));
}
