import {
  CATEGORY_LABEL,
  DESTINATION_OF,
  INCIDENT_CATEGORY_LABEL,
  SEVERITY_LABEL,
  type Asset,
  type CalEntry,
  type CalendarResponse,
  type Destination,
  type DistributionForm,
  type EntryForm,
  type GiveCategory,
  type Incident,
  type IncidentForm,
  type IncidentStatus,
  type IncidentsList,
  type MgtOverview,
  type Offer,
  type OfferForm,
  type OffersList,
  type OffersQuery,
  type StockLine,
  type StockResponse,
  type Assignable,
  type TasksResponse,
} from "@/features/mgt/mgt-types";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { allowed, deptName, findStaff, headOf, nameOf, no, notify, ok } from "./people-api";
import type { AssetRecord, EntryRecord, IncidentRecord, OfferRecord, StockRecord } from "./seed/mgt";
import type { StaffRecord } from "./seed/staff";
import { storesList } from "./mgt-burden-api";

/**
 * TKP Management 360 (PRD Dec 2026 §5, §8.2–8.5): Give an Item and its routing,
 * Burden Bearers, Pastoral Care, the Asset Register intake, incidents, and the
 * TKP 360 calendar with its Daily and Weekly Tasks. Audited like the rest.
 */

const store = () => db.mgt;
const DAY = 86_400_000;
const FORBIDDEN = "You don't have access to this.";
const today = () => new Date().toISOString().slice(0, 10);
const daysUntil = (iso: string) => Math.ceil((Date.parse(`${iso}T23:59:59`) - Date.now()) / DAY);

/* ---------------------------------------------------------- who sees what */

const DEST_PERMISSION = { pastoral: "mgt.pastoral", burden: "mgt.burden", assets: "mgt.assets" } as const;
/** Where each area's gifts are reviewed: Burden Bearers is under Go, Pastoral Care under Care (TKP review, Dec 2026). */
export const DEST_LINK: Record<Destination, string> = { burden: "/go/burden", pastoral: "/care/pastoral", assets: "/mgt/assets/intake" };

/** §8.4: Super Admin, Church Admin and TKP 360 Admin see all three; a sub-admin only the modules granted. */
export function destinationsFor(u: StaffRecord): Destination[] {
  return (Object.keys(DEST_PERMISSION) as Destination[]).filter((d) => allowed(u, "mgt.all") || allowed(u, DEST_PERMISSION[d]));
}
const canSeeDonor = (u: StaffRecord) => allowed(u, "mgt.donor.identity");

export function toOffer(o: OfferRecord, u: StaffRecord): Offer {
  const hidden = o.anonymous && !canSeeDonor(u) && o.donorId !== u.id;
  return {
    id: o.id,
    ref: o.ref,
    category: o.category,
    destination: DESTINATION_OF[o.category],
    item: o.item,
    description: o.description,
    quantity: o.quantity,
    unit: o.unit,
    condition: o.condition,
    expiresOn: o.expiresOn,
    anonymous: o.anonymous,
    donor: hidden ? "Anonymous donor" : o.anonymous ? `${o.donorName} (anonymous to staff)` : o.donorName,
    donorHiddenFromStaff: o.anonymous,
    forPastor: o.forPastor,
    message: o.message,
    status: o.status,
    question: o.question,
    answer: o.answer,
    declineReason: o.declineReason,
    withdrawReason: o.withdrawReason ?? null,
    reviewedBy: nameOf(o.reviewedById),
    walkIn: !!o.walkIn,
    createdAt: o.createdAt,
    receivedAt: o.receivedAt,
    mine: !!u.id && o.donorId === u.id,
  };
}

/* ======================================================= Give an Item */

/** §8.4: anyone signed in gives; the category decides where it goes. Anonymous still logs who (Super Admin only sees it). */
export function giveItem(u: StaffRecord, f: Partial<OfferForm>): Result<Offer> {
  if (!allowed(u, "give.item")) return no(403, "FORBIDDEN", FORBIDDEN);
  const fields: Record<string, string[]> = {};
  const category = f.category as GiveCategory;
  if (!category || !(category in DESTINATION_OF)) fields.category = ["Choose what kind of gift it is"];
  const item = (f.item ?? "").trim();
  if (item.length < 2) fields.item = ["Say what you're giving"];
  const quantity = Number(f.quantity);
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 100_000) fields.quantity = ["Enter how many (at least 1)"];
  if (category === "food" && !f.expiresOn) fields.expiresOn = ["Food needs a best-before or expiry date"];
  if (f.expiresOn && Date.parse(f.expiresOn) < Date.parse(today())) fields.expiresOn = ["That date has already passed"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  const o: OfferRecord = {
    id: `of-${crypto.randomUUID().slice(0, 8)}`,
    ref: `GIFT-${++store().seq.offer}`,
    category,
    item,
    description: (f.description ?? "").trim().slice(0, 600),
    quantity,
    unit: (f.unit ?? "").trim() || "items",
    condition: f.condition ?? "good",
    expiresOn: category === "food" ? f.expiresOn! : null,
    anonymous: !!f.anonymous,
    donorId: u.id,
    donorName: u.fullName,
    forPastor: category === "pastoral" ? (f.forPastor || "Any of our pastors") : null,
    message: (f.message ?? "").trim().slice(0, 500),
    status: "offered",
    question: null,
    answer: null,
    declineReason: null,
    reviewedById: null,
    createdAt: new Date().toISOString(),
    receivedAt: null,
  };
  store().offers.unshift(o);
  const dest = DESTINATION_OF[category];
  const who = o.anonymous ? "An anonymous giver" : u.fullName;
  notify(DEST_PERMISSION[dest], "donation", `New gift for ${dest === "assets" ? "the Asset Register" : dest === "burden" ? "Burden Bearers" : "Pastoral Care"}`, `${who} offered ${o.quantity} ${o.unit}: ${o.item}.`, DEST_LINK[dest]);
  audit(u.id, "give.offer", o.id, { after: { ref: o.ref, category, quantity, anonymous: o.anonymous } });
  return ok(toOffer(o, u), 201);
}

/** My Donations: what this person gave, with where it went. */
export function myOffers(u: StaffRecord): Result<{ items: Offer[] }> {
  if (!allowed(u, "give.item")) return no(403, "FORBIDDEN", FORBIDDEN);
  return ok({ items: store().offers.filter((o) => o.donorId === u.id).map((o) => toOffer(o, u)) });
}

/** A giver answers a reviewer's question. */
export function answerOffer(u: StaffRecord, id: string, b: { answer?: string }): Result<Offer> {
  const o = store().offers.find((x) => x.id === id && x.donorId === u.id);
  if (!o) return no(404, "NOT_FOUND", "That gift isn't yours or no longer exists.");
  if (o.status !== "question") return no(409, "NO_QUESTION", "There's no question waiting on this gift.");
  const answer = (b.answer ?? "").trim();
  if (!answer) return no(422, "VALIDATION_FAILED", "Write your answer.", { answer: ["Write your answer"] });
  Object.assign(o, { answer, status: "offered" });
  notify(DEST_PERMISSION[DESTINATION_OF[o.category]], "donation", `Answer on ${o.ref}`, answer, DEST_LINK[DESTINATION_OF[o.category]]);
  return ok(toOffer(o, u));
}

/** PUT /give/{id}: the giver changes their gift while the team hasn't decided yet. The category can't move it to another team. */
export function updateOffer(u: StaffRecord, id: string, f: Partial<OfferForm>): Result<Offer> {
  const o = store().offers.find((x) => x.id === id && x.donorId === u.id);
  if (!o) return no(404, "NOT_FOUND", "That gift isn't yours or no longer exists.");
  if (o.status !== "offered" && o.status !== "question") return no(409, "DECIDED", "The team has already decided on this gift, so it can't be changed. You can still withdraw it until it's received.");
  const category = (f.category ?? o.category) as GiveCategory;
  if (DESTINATION_OF[category] !== DESTINATION_OF[o.category]) return no(422, "VALIDATION_FAILED", "Choose a kind of gift that goes to the same team, or withdraw this one and give again.", { category: ["Choose a kind of gift that goes to the same team"] });
  const fields: Record<string, string[]> = {};
  const item = (f.item ?? o.item).trim();
  if (item.length < 2) fields.item = ["Say what you're giving"];
  const quantity = Number(f.quantity ?? o.quantity);
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 100_000) fields.quantity = ["Enter how many (at least 1)"];
  const expiresOn = category === "food" ? (f.expiresOn ?? o.expiresOn ?? "") : "";
  if (category === "food" && !expiresOn) fields.expiresOn = ["Food needs a best-before or expiry date"];
  if (expiresOn && Date.parse(expiresOn) < Date.parse(today())) fields.expiresOn = ["That date has already passed"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  const before = { item: o.item, quantity: o.quantity };
  Object.assign(o, {
    category,
    item,
    quantity,
    description: (f.description ?? o.description).trim().slice(0, 600),
    unit: (f.unit ?? o.unit).trim() || "items",
    condition: f.condition ?? o.condition,
    expiresOn: category === "food" ? expiresOn : null,
    anonymous: f.anonymous ?? o.anonymous,
    forPastor: category === "pastoral" ? (f.forPastor || o.forPastor || "Any of our pastors") : null,
    message: (f.message ?? o.message).trim().slice(0, 500),
  });
  notify(DEST_PERMISSION[DESTINATION_OF[o.category]], "donation", `Gift changed: ${o.ref}`, `${o.anonymous ? "The giver" : u.fullName} changed it to ${o.quantity} ${o.unit}: ${o.item}.`, DEST_LINK[DESTINATION_OF[o.category]]);
  audit(u.id, "give.offer.edit", o.id, { before, after: { item: o.item, quantity: o.quantity } });
  return ok(toOffer(o, u));
}

/** POST /give/{id}/withdraw: the giver takes the gift back until it's received. The team is told. */
export function withdrawOffer(u: StaffRecord, id: string, b: { reason?: string }): Result<Offer> {
  const o = store().offers.find((x) => x.id === id && x.donorId === u.id);
  if (!o) return no(404, "NOT_FOUND", "That gift isn't yours or no longer exists.");
  if (o.status === "received") return no(409, "RECEIVED", "The church has already received this gift, so it can't be withdrawn.");
  if (o.status === "declined" || o.status === "withdrawn") return no(409, "CLOSED", "This gift is already closed.");
  Object.assign(o, { status: "withdrawn", withdrawReason: (b.reason ?? "").trim().slice(0, 300) || null });
  notify(DEST_PERMISSION[DESTINATION_OF[o.category]], "donation", `Gift withdrawn: ${o.ref}`, `${o.anonymous ? "The giver" : u.fullName} withdrew ${o.item}.`, DEST_LINK[DESTINATION_OF[o.category]]);
  audit(u.id, "give.offer.withdraw", o.id, { after: { ref: o.ref, reason: o.withdrawReason } });
  return ok(toOffer(o, u));
}

/* ============================================================ review */

export function listOffers(u: StaffRecord, q: OffersQuery): Result<OffersList> {
  const dests = destinationsFor(u);
  if (!dests.length) return no(403, "FORBIDDEN", FORBIDDEN);
  if (q.destination && !dests.includes(q.destination)) return no(403, "FORBIDDEN", "That area isn't one of yours.");
  const counts: Record<Destination, number> = { pastoral: 0, burden: 0, assets: 0 };
  for (const o of store().offers) if (o.status === "offered" || o.status === "question") counts[DESTINATION_OF[o.category]]++;
  const items = store()
    .offers.filter((o) => dests.includes(DESTINATION_OF[o.category]))
    .filter((o) => !q.destination || DESTINATION_OF[o.category] === q.destination)
    .filter((o) => !q.status || o.status === q.status)
    .map((o) => toOffer(o, u));
  return ok({ items, destinations: dests, counts });
}

type Review = { action: "accept" | "decline" | "ask" | "receive"; reason?: string; question?: string; location?: string; departmentId?: string | null; fundingSource?: string; maintainedBy?: string };

/** §8.3 flow: review (accept, decline, ask a question), mark received; consumables become a stock line, durables an asset. */
export function reviewOffer(u: StaffRecord, id: string, b: Review): Result<Offer> {
  const o = store().offers.find((x) => x.id === id);
  if (!o) return no(404, "NOT_FOUND", "That gift no longer exists.");
  const dest = DESTINATION_OF[o.category];
  if (!destinationsFor(u).includes(dest)) return no(403, "FORBIDDEN", FORBIDDEN);
  const was = o.status;
  if (b.action === "ask") {
    const question = (b.question ?? "").trim();
    if (!question) return no(422, "VALIDATION_FAILED", "Write your question.", { question: ["Write your question"] });
    if (o.status !== "offered" && o.status !== "question") return no(409, "STATE", "This gift has already been decided.");
    Object.assign(o, { status: "question", question, answer: null, reviewedById: u.id });
    if (o.donorId) notify(o.donorId, "donation", `A question about your gift (${o.ref})`, question, "/give/mine");
  } else if (b.action === "decline") {
    const reason = (b.reason ?? "").trim();
    if (!reason) return no(422, "VALIDATION_FAILED", "Say why, so the giver understands.", { reason: ["Say why, so the giver understands"] });
    if (o.status === "received" || o.status === "withdrawn") return no(409, "STATE", o.status === "withdrawn" ? "The giver withdrew this gift." : "This gift has already been received.");
    Object.assign(o, { status: "declined", declineReason: reason, reviewedById: u.id });
    if (o.donorId) notify(o.donorId, "donation", `About your gift (${o.ref})`, reason, "/give/mine");
  } else if (b.action === "accept") {
    if (o.status !== "offered" && o.status !== "question") return no(409, "STATE", "This gift has already been decided.");
    Object.assign(o, { status: "accepted", reviewedById: u.id });
    if (o.donorId) notify(o.donorId, "donation", "Thank you: your gift was accepted", `${o.item}. We'll let you know where to bring it.`, "/give/mine");
  } else if (b.action === "receive") {
    if (o.status !== "accepted") return no(409, "STATE", "Accept the gift before marking it received.");
    if (dest === "assets" && !(b.location ?? "").trim()) return no(422, "VALIDATION_FAILED", "Choose where it's kept.", { location: ["Choose where it's kept"] });
    if (dest === "burden" && b.location && !store().stores.some((x) => x.active && x.name === b.location)) return no(422, "VALIDATION_FAILED", "Choose one of the stores.", { location: ["Choose one of the stores"] });
    Object.assign(o, { status: "received", receivedAt: new Date().toISOString(), reviewedById: u.id });
    if (dest === "burden") {
      store().stock.unshift({
        id: `st-${crypto.randomUUID().slice(0, 8)}`,
        category: o.category,
        item: o.item,
        unit: o.unit,
        received: o.quantity,
        given: 0,
        location: (b.location ?? "").trim() || "Welfare store",
        expiresOn: o.expiresOn,
        fromOffer: o.ref,
        updatedAt: new Date().toISOString(),
        expiryTaskId: null,
      });
      sweepExpiry();
    }
    if (dest === "assets") {
      const n = ++store().seq.asset;
      store().assets.unshift({
        id: `as-${n}`,
        tag: `TKP-AS-0${n}`,
        name: o.item,
        category: o.category,
        condition: o.condition,
        location: (b.location ?? "").trim() || "Main hall store",
        departmentId: b.departmentId ?? null,
        fundingSource: (b.fundingSource ?? "").trim() || "Donated",
        maintainedBy: (b.maintainedBy ?? "").trim() || "Facilities department",
        acquiredOn: today(),
        fromOffer: o.ref,
      });
    }
  } else return no(422, "VALIDATION_FAILED", "Unknown action.");
  audit(u.id, `give.offer.${b.action}`, o.id, { before: { status: was }, after: { status: o.status } });
  return ok(toOffer(o, u));
}

/* ===================================================== Burden Bearers */

export const balanceOf = (s: StockRecord) => s.received + (s.adjusted ?? 0) - s.given;
export const toLine = (s: StockRecord): StockLine => {
  const left = s.expiresOn ? daysUntil(s.expiresOn) : null;
  const balance = balanceOf(s);
  return {
    id: s.id,
    category: s.category,
    item: s.item,
    unit: s.unit,
    received: s.received,
    given: s.given,
    adjusted: s.adjusted ?? 0,
    balance,
    location: s.location,
    expiresOn: s.expiresOn,
    expiringSoon: left !== null && left >= 0 && left <= 7 && balance > 0,
    expired: left !== null && left < 0 && balance > 0,
    fromOffer: s.fromOffer,
    updatedAt: s.updatedAt,
  };
};

/** §8.3: food expiring within 7 days raises a warning and a task (once per line). */
export function sweepExpiry() {
  for (const s of store().stock) {
    const line = toLine(s);
    if (!line.expiringSoon || s.expiryTaskId) continue;
    const id = `ce-${crypto.randomUUID().slice(0, 8)}`;
    s.expiryTaskId = id;
    store().entries.push({
      id,
      kind: "task",
      title: `Give out or use ${line.balance} ${s.unit} of ${s.item} (expires ${s.expiresOn})`,
      notes: `Raised by Burden Bearers stock: ${s.location}.`,
      startsAt: new Date(Math.min(Date.parse(`${s.expiresOn}T09:00:00`), Date.now() + DAY)).toISOString(),
      allDay: false,
      assigneeId: db.staff.find((x) => x.isActive && x.roles.includes("mgt_subadmin") && x.mgtModules?.includes("burden"))?.id ?? null,
      departmentId: "d-welfare",
      reminders: [60],
      repeat: "none",
      status: "open",
      doneAt: null,
      approvedById: null,
      createdById: "system",
      source: "stock",
    });
  }
}

export function getStock(u: StaffRecord): Result<StockResponse> {
  if (!allowed(u, "mgt.burden") && !allowed(u, "mgt.all")) return no(403, "FORBIDDEN", FORBIDDEN);
  sweepExpiry();
  const lines = store().stock.map(toLine);
  const byLine = new Map(store().stock.map((s) => [s.id, s]));
  const distributions = store()
    .distributions.map((d) => ({ id: d.id, stockLineId: d.stockLineId, item: byLine.get(d.stockLineId)?.item ?? "—", unit: byLine.get(d.stockLineId)?.unit ?? "", quantity: d.quantity, recipient: d.recipient, programme: d.programme, on: d.on, by: nameOf(d.byId) ?? "—" }))
    .sort((a, b) => b.on.localeCompare(a.on));
  const changes = store().stockChanges.map((c) => ({ id: c.id, stockLineId: c.stockLineId, item: byLine.get(c.stockLineId)?.item ?? "—", unit: byLine.get(c.stockLineId)?.unit ?? "", change: c.change, reason: c.reason, note: c.note, by: nameOf(c.byId) ?? "—", at: c.at }));
  return ok({ lines, distributions, changes, stores: storesList() });
}

export function addDistribution(u: StaffRecord, f: Partial<DistributionForm>): Result<StockResponse> {
  if (!allowed(u, "mgt.burden")) return no(403, "FORBIDDEN", "Only Burden Bearers log give-outs.");
  const s = store().stock.find((x) => x.id === f.stockLineId);
  const fields: Record<string, string[]> = {};
  if (!s) fields.stockLineId = ["Choose the stock line"];
  const quantity = Number(f.quantity);
  if (!Number.isInteger(quantity) || quantity < 1) fields.quantity = ["Enter how many were given"];
  else if (s && quantity > balanceOf(s)) fields.quantity = [`Only ${balanceOf(s)} ${s.unit} left`];
  if (!(f.recipient ?? "").trim()) fields.recipient = ["Say who received it (a person or programme)"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  s!.given += quantity;
  s!.updatedAt = new Date().toISOString();
  store().distributions.unshift({ id: `ds-${crypto.randomUUID().slice(0, 8)}`, stockLineId: s!.id, quantity, recipient: f.recipient!.trim(), programme: (f.programme ?? "").trim(), on: f.on || today(), byId: u.id });
  audit(u.id, "burden.distribute", s!.id, { after: { quantity, recipient: f.recipient } });
  return getStock(u);
}

/* ===================================================== Asset Register */

const toAsset = (a: AssetRecord): Asset => ({
  ...a,
  departmentName: deptName(a.departmentId),
  incidents: store().incidents.filter((i) => i.assetId === a.id).length,
});

/** Assets admins see the whole register; an HOD sees their department's assets (to move them). */
export function listAssets(u: StaffRecord): Result<{ items: Asset[] }> {
  const all = allowed(u, "mgt.assets") || allowed(u, "mgt.all");
  const heads = headOf(u);
  if (!all && !heads.length) return no(403, "FORBIDDEN", FORBIDDEN);
  return ok({ items: store().assets.filter((a) => all || heads.includes(a.departmentId ?? "")).map(toAsset) });
}

/* ========================================================= incidents */

const canTriage = (u: StaffRecord) => allowed(u, "mgt.incidents");
const myDepartments = (u: StaffRecord) => new Set([...headOf(u), u.departmentId ?? "", ...(u.otherDepartmentIds ?? [])].filter(Boolean));

function toIncident(i: IncidentRecord, u: StaffRecord): Incident {
  return {
    ...i,
    notes: [...i.notes],
    photos: [...i.photos],
    assetName: store().assets.find((a) => a.id === i.assetId)?.name ?? null,
    reportedBy: nameOf(i.reportedById) ?? "—",
    departmentName: deptName(i.departmentId),
    assigneeIds: [...i.assigneeIds],
    assigneeNames: i.assigneeIds.map((a) => nameOf(a) ?? "—"),
    mine: i.reportedById === u.id,
  };
}

/** §8.2: HODs and staff see incidents they reported or that concern their department; admins see all. */
export function listIncidents(u: StaffRecord): Result<IncidentsList> {
  if (!allowed(u, "mgt.incidents.report") && !canTriage(u) && !allowed(u, "mgt.all")) return no(403, "FORBIDDEN", FORBIDDEN);
  const all = canTriage(u) || allowed(u, "mgt.all");
  const mine = myDepartments(u);
  const items = store()
    .incidents.filter((i) => all || i.reportedById === u.id || (i.departmentId && mine.has(i.departmentId)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((i) => toIncident(i, u));
  const assignees = db.staff
    .filter((s) => s.isActive && s.roles.some((r) => ["staff", "hod", "coo", "church_admin", "super_admin", "mgt_subadmin"].includes(r)))
    .map((s) => ({ id: s.id, name: s.fullName }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return ok({ items, canTriage: canTriage(u), assignees, assets: store().assets.map((a) => ({ id: a.id, name: `${a.name} (${a.tag})` })) });
}

export function reportIncident(u: StaffRecord, f: Partial<IncidentForm>): Result<Incident> {
  if (!allowed(u, "mgt.incidents.report") && !canTriage(u)) return no(403, "FORBIDDEN", FORBIDDEN);
  const fields: Record<string, string[]> = {};
  const title = (f.title ?? "").trim();
  if (title.length < 4) fields.title = ["Give it a short title"];
  if (!f.category || !(f.category in INCIDENT_CATEGORY_LABEL)) fields.category = ["Choose a category"];
  if (!(f.location ?? "").trim()) fields.location = ["Say where it happened"];
  if (!f.severity || !(f.severity in SEVERITY_LABEL)) fields.severity = ["Choose how serious it is"];
  if ((f.description ?? "").trim().length < 10) fields.description = ["Describe what happened (a sentence or two)"];
  if ((f.photos ?? []).length > 4) fields.photos = ["Up to 4 photos"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  const asset = store().assets.find((a) => a.id === f.assetId);
  const i: IncidentRecord = {
    id: `in-${crypto.randomUUID().slice(0, 8)}`,
    ref: `INC-${++store().seq.incident}`,
    title,
    category: f.category!,
    location: f.location!.trim(),
    assetId: asset?.id ?? null,
    severity: f.severity!,
    description: f.description!.trim(),
    photos: (f.photos ?? []).slice(0, 4),
    status: "new",
    reportedById: u.id,
    departmentId: f.departmentId ?? asset?.departmentId ?? u.departmentId ?? null,
    assigneeIds: [],
    notes: [],
    createdAt: new Date().toISOString(),
    closedAt: null,
  };
  store().incidents.unshift(i);
  notify("mgt.incidents", "incident", `Incident reported: ${i.title}`, `${INCIDENT_CATEGORY_LABEL[i.category]} · ${SEVERITY_LABEL[i.severity]} · ${i.location}`, "/mgt/incidents");
  audit(u.id, "incident.report", i.id, { after: { ref: i.ref, category: i.category, severity: i.severity } });
  return ok(toIncident(i, u), 201);
}

const NEXT: Record<IncidentStatus, IncidentStatus[]> = { new: ["triaged", "assigned", "closed"], triaged: ["assigned", "resolved", "closed"], assigned: ["resolved", "closed"], resolved: ["closed", "assigned"], closed: [] };

/** Admins triage, assign and close; the reporter and their HOD add notes (§8.2). */
/** `assigneeIds` replaces the whole list of who deals with it; each person added is told. */
export function updateIncident(u: StaffRecord, id: string, b: { status?: IncidentStatus; assigneeIds?: string[]; note?: string }): Result<Incident> {
  const i = store().incidents.find((x) => x.id === id);
  if (!i) return no(404, "NOT_FOUND", "That incident no longer exists.");
  const followsIt = i.reportedById === u.id || (i.departmentId && myDepartments(u).has(i.departmentId));
  if (!canTriage(u) && !followsIt) return no(403, "FORBIDDEN", FORBIDDEN);
  if ((b.status || b.assigneeIds !== undefined) && !canTriage(u)) return no(403, "FORBIDDEN", "Only admins triage, assign and close incidents.");
  const names = (ids: string[]) => ids.map((a) => nameOf(a)).join(", ");
  const before = { status: i.status, assignees: names(i.assigneeIds) };
  if (b.assigneeIds !== undefined) {
    const ids = [...new Set(Array.isArray(b.assigneeIds) ? b.assigneeIds : [])];
    if (ids.some((a) => !findStaff(a)?.isActive)) return no(422, "VALIDATION_FAILED", "Choose who deals with it.", { assigneeIds: ["Choose active people"] });
    if (ids.length > 10) return no(422, "VALIDATION_FAILED", "Up to 10 people.", { assigneeIds: ["Up to 10 people"] });
    const added = ids.filter((a) => !i.assigneeIds.includes(a));
    i.assigneeIds = ids;
    if (ids.length && (i.status === "new" || i.status === "triaged")) i.status = "assigned";
    if (!ids.length && i.status === "assigned") i.status = "triaged";
    for (const a of added) notify(a, "incident", `Incident for you: ${i.title}`, `${i.location} · ${SEVERITY_LABEL[i.severity]}${ids.length > 1 ? ` · with ${names(ids.filter((x) => x !== a))}` : ""}`, "/mgt/incidents");
  }
  if (b.status) {
    if (!NEXT[i.status].includes(b.status) && b.status !== i.status) return no(409, "STATE", `A ${i.status} incident can't become ${b.status}.`);
    i.status = b.status;
    i.closedAt = b.status === "closed" ? new Date().toISOString() : null;
    if (b.status === "closed" && i.reportedById !== u.id) notify(i.reportedById, "incident", `Closed: ${i.title}`, "Thank you for reporting it.", "/mgt/incidents");
  }
  const note = (b.note ?? "").trim();
  if (note) i.notes.push({ by: u.fullName, at: new Date().toISOString(), text: note.slice(0, 1000) });
  audit(u.id, "incident.update", i.id, { before, after: { status: i.status, assignees: names(i.assigneeIds), note: note ? true : undefined } });
  return ok(toIncident(i, u));
}

/* ============================================= calendar and tasks (§8.5) */

function toEntry(e: EntryRecord, u: StaffRecord): CalEntry {
  const approver = allowed(u, "mgt.all") || (e.departmentId ? headOf(u).includes(e.departmentId) : false) || e.createdById === u.id;
  return {
    id: e.id,
    kind: e.kind,
    title: e.title,
    notes: e.notes,
    startsAt: e.startsAt,
    allDay: e.allDay,
    assigneeId: e.assigneeId,
    assigneeName: nameOf(e.assigneeId),
    departmentId: e.departmentId,
    departmentName: deptName(e.departmentId),
    reminders: [...e.reminders],
    repeat: e.repeat,
    status: e.status,
    doneAt: e.doneAt,
    approvedBy: nameOf(e.approvedById),
    createdBy: e.createdById === "system" ? "TKP Hub" : (nameOf(e.createdById) ?? "—"),
    source: e.source,
    canComplete: e.kind === "task" && e.status === "open" && (e.assigneeId === u.id || approver),
    canApprove: e.kind === "task" && e.status === "done" && approver && allowed(u, "mgt.tasks"),
    tracker: e.tracker ?? null,
    reminderAt: [...(e.reminderAt ?? [])],
    overdue: isOverdue(e),
  };
}

const people = (): Assignable[] =>
  db.staff
    .filter((s) => s.isActive && !(s.roles.length === 1 && (s.roles[0] === "tkp_member" || s.roles[0] === "hop_member")))
    .map((s) => ({ id: s.id, name: s.fullName, departmentIds: [s.departmentId, ...(s.otherDepartmentIds ?? [])].filter((d): d is string => !!d) }))
    .sort((a, b) => a.name.localeCompare(b.name));

/** An open task past its due time. A repeating task comes round again, so it is never overdue. */
const isOverdue = (e: EntryRecord, now = Date.now()) => e.kind === "task" && e.status === "open" && e.repeat === "none" && Date.parse(e.startsAt) < now;

/**
 * Sends what is due, once each: the "before" reminders, reminders on a chosen
 * date and time, and the overdue alert (to the person doing it and to whoever
 * approves it: the department's HOD, or the TKP 360 admins).
 */
export function sweepReminders(now = Date.now()) {
  for (const e of store().entries) {
    if (e.status !== "open") continue;
    const start = Date.parse(e.startsAt);
    const sent = (e.sent ??= []);
    const to = e.assigneeId ?? (e.departmentId ? store().departments.find((d) => d.id === e.departmentId)?.hodId : null) ?? "mgt.calendar";
    const link = e.kind === "task" ? "/mgt/tasks" : "/mgt/calendar";
    const due = [...e.reminders.map((m) => ({ key: `m:${m}`, at: start - m * 60_000 })), ...(e.reminderAt ?? []).map((iso) => ({ key: `at:${iso}`, at: Date.parse(iso) }))];
    for (const r of due) {
      if (sent.includes(r.key) || r.at > now || now > start) continue;
      sent.push(r.key);
      notify(to, "task", `Reminder: ${e.title}`, `${e.kind === "task" ? "Due" : "On"} ${new Date(e.startsAt).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`, link);
    }
    if (isOverdue(e, now) && !sent.includes("overdue")) {
      sent.push("overdue");
      // Only alert for tasks that went overdue in the last week; older ones were there before alerts existed.
      if (now - start > 7 * DAY) continue;
      const approver = e.departmentId ? store().departments.find((d) => d.id === e.departmentId)?.hodId : null;
      if (e.assigneeId) notify(e.assigneeId, "task", `Overdue: ${e.title}`, "This task is past its due time. Mark it done, or ask for a new date.", "/mgt/tasks");
      notify(approver && approver !== e.assigneeId ? approver : "mgt.all", "task", `Overdue: ${e.title}`, `${nameOf(e.assigneeId) ?? "Nobody"} hasn't marked it done.`, "/mgt/tasks");
    }
  }
}

/** §8.5: the TKP 360 admin calendar, for TKP 360 admins only. */
export function getCalendar(u: StaffRecord): Result<CalendarResponse> {
  if (!allowed(u, "mgt.calendar")) return no(403, "FORBIDDEN", "The TKP 360 calendar is for TKP 360 admins.");
  sweepExpiry();
  sweepReminders();
  return ok({ items: store().entries.map((e) => toEntry(e, u)).sort((a, b) => a.startsAt.localeCompare(b.startsAt)), people: people() });
}

/** Daily and Weekly Tasks: admins see all, a HOD their department's, staff their own (§2, §4). */
export function getTasks(u: StaffRecord): Result<TasksResponse> {
  if (!allowed(u, "mgt.view")) return no(403, "FORBIDDEN", FORBIDDEN);
  sweepExpiry();
  const all = allowed(u, "mgt.all");
  const heads = headOf(u);
  sweepReminders();
  const scope: TasksResponse["scope"] = all ? "all" : heads.length ? "department" : "mine";
  const items = store()
    .entries.filter((e) => e.kind !== "activity")
    .filter((e) => all || e.assigneeId === u.id || (e.departmentId && heads.includes(e.departmentId)))
    .map((e) => toEntry(e, u))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const list = scope === "department" ? people().filter((p) => findStaff(p.id) && (heads.includes(findStaff(p.id)!.departmentId ?? "") || findStaff(p.id)!.otherDepartmentIds?.some((d) => heads.includes(d)))) : people();
  return ok({ items, people: list, scope, overdue: items.filter((e) => e.overdue).length });
}

function validateEntry(u: StaffRecord, f: Partial<EntryForm>): Result<EntryForm> {
  const fields: Record<string, string[]> = {};
  const title = (f.title ?? "").trim();
  if (title.length < 3) fields.title = ["Give it a title"];
  if (!f.startsAt || Number.isNaN(Date.parse(f.startsAt))) fields.startsAt = ["Choose a date and time"];
  if (!f.kind || !["task", "deadline", "activity"].includes(f.kind)) fields.kind = ["Choose what it is"];
  if (f.kind === "task" && !f.assigneeId) fields.assigneeId = ["Choose who does it"];
  const heads = headOf(u);
  if (!allowed(u, "mgt.all") && f.departmentId && !heads.includes(f.departmentId)) fields.departmentId = ["You can only add tasks for your own department"];
  if (f.assigneeId && !findStaff(f.assigneeId)?.isActive) fields.assigneeId = ["Choose an active person"];
  else if (f.assigneeId && f.departmentId) {
    const p = findStaff(f.assigneeId)!;
    if (p.departmentId !== f.departmentId && !p.otherDepartmentIds?.includes(f.departmentId)) fields.assigneeId = [`${p.fullName} isn't in ${deptName(f.departmentId)}`];
  }
  const reminderAt = [...new Set((f.reminderAt ?? []).filter(Boolean))];
  if (reminderAt.length > 5) fields.reminderAt = ["Up to five reminders on a date"];
  else if (reminderAt.some((r) => Number.isNaN(Date.parse(r)))) fields.reminderAt = ["Choose a date and time for each reminder"];
  else if (f.startsAt && !Number.isNaN(Date.parse(f.startsAt)) && reminderAt.some((r) => Date.parse(r) >= Date.parse(f.startsAt!))) fields.reminderAt = ["A reminder must be before the due time"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  return ok({
    kind: f.kind!,
    title,
    notes: (f.notes ?? "").trim().slice(0, 1000),
    startsAt: new Date(f.startsAt!).toISOString(),
    allDay: !!f.allDay,
    assigneeId: f.assigneeId || null,
    departmentId: f.departmentId || (heads.length === 1 && !allowed(u, "mgt.all") ? heads[0]! : null),
    reminders: [...new Set((f.reminders ?? []).map(Number).filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => b - a),
    reminderAt: [...new Set((f.reminderAt ?? []).filter(Boolean))].map((r) => new Date(r).toISOString()).sort(),
    repeat: f.repeat ?? "none",
  });
}

/** A task made on the calendar shows in Daily or Weekly Tasks, and the reverse (§8.5). */
export function createEntry(u: StaffRecord, f: Partial<EntryForm> & { from?: "calendar" | "tasks" }): Result<CalEntry> {
  const fromTasks = f.from === "tasks";
  if (fromTasks ? !allowed(u, "mgt.tasks") : !allowed(u, "mgt.calendar")) return no(403, "FORBIDDEN", FORBIDDEN);
  const v = validateEntry(u, f);
  if (!v.ok) return v;
  const e: EntryRecord = { id: `ce-${crypto.randomUUID().slice(0, 8)}`, ...v.body, status: "open", doneAt: null, approvedById: null, createdById: u.id, source: fromTasks ? "tasks" : "calendar" };
  store().entries.push(e);
  if (e.assigneeId && e.assigneeId !== u.id) notify(e.assigneeId, "task", "New task for you", e.title, "/mgt/tasks");
  audit(u.id, "mgt.entry.create", e.id, { after: { kind: e.kind, title: e.title, assignee: nameOf(e.assigneeId) } });
  return ok(toEntry(e, u), 201);
}

export function updateEntry(u: StaffRecord, id: string, f: Partial<EntryForm>): Result<CalEntry> {
  const e = store().entries.find((x) => x.id === id);
  if (!e) return no(404, "NOT_FOUND", "That entry no longer exists.");
  const mayEdit = allowed(u, "mgt.calendar") || (e.departmentId && headOf(u).includes(e.departmentId)) || e.createdById === u.id;
  if (!mayEdit) return no(403, "FORBIDDEN", FORBIDDEN);
  const v = validateEntry(u, { ...e, ...f });
  if (!v.ok) return v;
  Object.assign(e, v.body);
  // A new due time or new reminders start afresh; anything already in the past counts as sent, so nothing fires late.
  const now = Date.now();
  const start = Date.parse(e.startsAt);
  e.sent = [...e.reminders.filter((m) => start - m * 60_000 <= now).map((m) => `m:${m}`), ...(e.reminderAt ?? []).filter((r) => Date.parse(r) <= now).map((r) => `at:${r}`), ...(isOverdue(e, now) ? ["overdue"] : [])];
  audit(u.id, "mgt.entry.update", e.id, { after: { title: e.title, startsAt: e.startsAt } });
  return ok(toEntry(e, u));
}

export function deleteEntry(u: StaffRecord, id: string): Result<{ deleted: true }> {
  const e = store().entries.find((x) => x.id === id);
  if (!e) return no(404, "NOT_FOUND", "That entry no longer exists.");
  if (!allowed(u, "mgt.calendar") && e.createdById !== u.id) return no(403, "FORBIDDEN", FORBIDDEN);
  store().entries = store().entries.filter((x) => x.id !== id);
  for (const s of store().stock) if (s.expiryTaskId === id) s.expiryTaskId = "removed";
  audit(u.id, "mgt.entry.delete", id, { before: { title: e.title } });
  return ok({ deleted: true });
}

/** Done by the assignee; approved by the HOD (default approver) or an admin (§2). */
export function setTaskStatus(u: StaffRecord, id: string, b: { action?: "done" | "approve" | "reopen" }): Result<CalEntry> {
  const e = store().entries.find((x) => x.id === id);
  if (!e || e.kind !== "task") return no(404, "NOT_FOUND", "That task no longer exists.");
  const view = toEntry(e, u);
  if (b.action === "done") {
    if (!view.canComplete) return no(403, "FORBIDDEN", "Only the person doing it, their HOD or an admin marks it done.");
    Object.assign(e, { status: "done", doneAt: new Date().toISOString() });
    const approvers = e.departmentId ? store().departments.find((d) => d.id === e.departmentId)?.hodId : null;
    notify(approvers && approvers !== u.id ? approvers : "mgt.all", "task", "Task done, waiting for approval", `${u.fullName}: ${e.title}`, "/mgt/tasks");
  } else if (b.action === "approve") {
    if (!view.canApprove) return no(403, "FORBIDDEN", "Only the HOD or an admin approves.");
    Object.assign(e, { status: "approved", approvedById: u.id });
    if (e.assigneeId && e.assigneeId !== u.id) notify(e.assigneeId, "task", "Task approved", e.title, "/mgt/tasks");
  } else if (b.action === "reopen") {
    if (!(allowed(u, "mgt.tasks") && (allowed(u, "mgt.all") || (e.departmentId && headOf(u).includes(e.departmentId))))) return no(403, "FORBIDDEN", FORBIDDEN);
    Object.assign(e, { status: "open", doneAt: null, approvedById: null });
  } else return no(422, "VALIDATION_FAILED", "Unknown action.");
  audit(u.id, `mgt.task.${b.action}`, e.id, { after: { status: e.status } });
  return ok(toEntry(e, u));
}

/* ============================================================ overview */

export function overview(u: StaffRecord): Result<MgtOverview> {
  if (!allowed(u, "mgt.view")) return no(403, "FORBIDDEN", "Management 360 is for church staff an admin has added.");
  sweepExpiry();
  const areas = destinationsFor(u);
  const waiting: Record<Destination, number> = { pastoral: 0, burden: 0, assets: 0 };
  for (const o of store().offers) if (areas.includes(DESTINATION_OF[o.category]) && (o.status === "offered" || o.status === "question")) waiting[DESTINATION_OF[o.category]]++;
  const stockOk = allowed(u, "mgt.burden") || allowed(u, "mgt.all");
  const inc = listIncidents(u);
  const tasks = getTasks(u);
  const myTasks = tasks.ok ? tasks.body.items.filter((t) => t.kind === "task" && t.status !== "approved" && (t.assigneeId === u.id || t.canApprove)).slice(0, 6) : [];
  const now = Date.now();
  const upcoming = allowed(u, "mgt.calendar") ? store().entries.filter((e) => Date.parse(e.startsAt) >= now - DAY && Date.parse(e.startsAt) <= now + 14 * DAY).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 6).map((e) => toEntry(e, u)) : [];
  return ok({
    waiting,
    expiring: stockOk ? store().stock.map(toLine).filter((l) => l.expiringSoon || l.expired) : [],
    openIncidents: inc.ok ? inc.body.items.filter((i) => i.status !== "closed" && i.status !== "resolved").length : 0,
    myTasks,
    overdueTasks: tasks.ok ? tasks.body.items.filter((t) => t.overdue && (t.assigneeId === u.id || allowed(u, "mgt.all") || (t.departmentId ? headOf(u).includes(t.departmentId) : false))).length : 0,
    upcoming,
    areas,
  });
}

export const categoryLabel = (c: GiveCategory) => CATEGORY_LABEL[c];
