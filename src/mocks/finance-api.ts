import {
  FUNDS,
  MANUAL_METHODS,
  METHODS,
  type Contribution,
  type ContributionForm,
  type ContributionStatement,
  type ContributionsQuery,
  type FinanceOverview,
  type Fund,
  type FundTotal,
  type GiveForm,
  type Giver,
  type Method,
  type MonthTotal,
  type MyGiving,
  type Period,
  type StatementSendResult,
  type FinanceStatementsQuery,
  type FinanceStatementsResponse,
} from "@/features/finance/finance-types";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { allowed, findStaff, nameOf, no, notify, ok } from "./people-api";
import type { ContributionRecord } from "./seed/finance";
import type { StaffRecord } from "./seed/staff";

/**
 * Finance (TKP review, Dec 2026): money giving. Totals for the Senior Pastor,
 * givers and statements for the finance team, and a member's own giving for
 * the app. Every change is audited; nothing is deleted (a mistake is voided).
 */

const store = () => db.finance;
const FORBIDDEN = "You don't have access to this.";
const DAY = 86_400_000;
const today = () => new Date().toISOString().slice(0, 10);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const fail = (fields: Record<string, string[]>) => no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
const memberNoOf = (id: string | null) => (id ? (findStaff(id)?.memberNo ?? `TKP-${id.toUpperCase()}`) : null);

function toContribution(c: ContributionRecord): Contribution {
  return {
    id: c.id,
    ref: c.ref,
    memberId: c.memberId,
    donor: c.memberId ? (findStaff(c.memberId)?.fullName ?? c.donorName) : c.donorName,
    memberNo: memberNoOf(c.memberId),
    fund: c.fund,
    amount: c.amount,
    method: c.method,
    reference: c.reference,
    receivedOn: c.receivedOn,
    recurring: !!c.recurringId,
    note: c.note,
    status: c.status,
    voidReason: c.voidReason,
    recordedBy: nameOf(c.recordedById),
    createdAt: c.createdAt,
  };
}

/** A valid period, or this year so far. */
function periodOf(q: { from?: string; to?: string }): Period | Result<never> {
  const from = q.from || `${today().slice(0, 4)}-01-01`;
  const to = q.to || today();
  if (!DATE.test(from) || !DATE.test(to)) return fail({ from: ["Choose the dates"] });
  if (from > to) return fail({ to: ["The end date is before the start date"] });
  return { from, to };
}
const isPeriod = (p: Period | Result<never>): p is Period => "from" in p && "to" in p && !("ok" in p);

const live = () => store().contributions.filter((c) => c.status === "completed");
const inPeriod = (c: ContributionRecord, p: Period) => c.receivedOn >= p.from && c.receivedOn <= p.to;
const byFundOf = (list: ContributionRecord[]): FundTotal[] =>
  FUNDS.map((fund) => {
    const xs = list.filter((c) => c.fund === fund);
    return { fund, total: xs.reduce((n, c) => n + c.amount, 0), count: xs.length };
  }).filter((f) => f.count);

/* ================================================================ overview */

export function overview(u: StaffRecord, q: { from?: string; to?: string }): Result<FinanceOverview> {
  if (!allowed(u, "finance.view")) return no(403, "FORBIDDEN", FORBIDDEN);
  const p = periodOf(q);
  if (!isPeriod(p)) return p;
  const list = live().filter((c) => inPeriod(c, p));
  const span = Date.parse(p.to) - Date.parse(p.from) + DAY;
  const prev = { from: new Date(Date.parse(p.from) - span).toISOString().slice(0, 10), to: new Date(Date.parse(p.from) - DAY).toISOString().slice(0, 10) };
  const months = new Map<string, MonthTotal>();
  for (let t = Date.parse(`${p.from.slice(0, 7)}-01`); t <= Date.parse(p.to); ) {
    const d = new Date(t);
    const key = d.toISOString().slice(0, 7);
    months.set(key, { month: key, total: 0 });
    t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  }
  for (const c of list) {
    const m = months.get(c.receivedOn.slice(0, 7));
    if (!m) continue;
    m[c.fund] = (m[c.fund] ?? 0) + c.amount;
    m.total += c.amount;
  }
  const givers = new Map<string, number>();
  const tithers = new Set<string>();
  for (const c of list) {
    if (!c.memberId) continue;
    givers.set(c.memberId, (givers.get(c.memberId) ?? 0) + c.amount);
    if (c.fund === "tithe") tithers.add(c.memberId);
  }
  const canSeeGivers = allowed(u, "finance.donors");
  return ok({
    period: p,
    total: list.reduce((n, c) => n + c.amount, 0),
    count: list.length,
    givers: givers.size,
    tithers: tithers.size,
    previousTotal: live()
      .filter((c) => inPeriod(c, prev))
      .reduce((n, c) => n + c.amount, 0),
    byFund: byFundOf(list),
    byMonth: [...months.values()],
    byMethod: METHODS.map((method) => {
      const xs = list.filter((c) => c.method === method);
      return { method, total: xs.reduce((n, c) => n + c.amount, 0), count: xs.length };
    }).filter((m) => m.count),
    topGivers: canSeeGivers
      ? [...givers.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([memberId, total]) => ({ memberId, name: nameOf(memberId) ?? "Someone removed", total }))
      : null,
    canSeeGivers,
    canManage: allowed(u, "finance.manage"),
  });
}

/* ============================================================ contributions */

export function listContributions(u: StaffRecord, q: ContributionsQuery): Result<{ items: Contribution[]; total: number; canManage: boolean; people: { id: string; name: string; memberNo: string | null }[] }> {
  if (!allowed(u, "finance.donors")) return no(403, "FORBIDDEN", FORBIDDEN);
  const p = periodOf(q);
  if (!isPeriod(p)) return p;
  const items = store()
    .contributions.filter((c) => inPeriod(c, p))
    .filter((c) => !q.fund || c.fund === q.fund)
    .filter((c) => !q.method || c.method === q.method)
    .filter((c) => !q.memberId || c.memberId === q.memberId)
    .filter((c) => !q.status || c.status === q.status)
    .map(toContribution);
  const canManage = allowed(u, "finance.manage");
  // The giver picker for Record a gift: everyone with an account.
  const people = canManage
    ? db.staff
        .filter((s) => s.isActive)
        .map((s) => ({ id: s.id, name: s.fullName, memberNo: memberNoOf(s.id) }))
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];
  return ok({ items, total: items.filter((c) => c.status === "completed").reduce((n, c) => n + c.amount, 0), canManage, people });
}

function checkForm(f: Partial<ContributionForm>, manualOnly: boolean): Result<ContributionForm> {
  const fields: Record<string, string[]> = {};
  const member = f.memberId ? findStaff(f.memberId) : undefined;
  if (f.memberId && !member) fields.memberId = ["That person isn't in TKP Hub"];
  const donorName = member?.fullName ?? (f.donorName ?? "").trim();
  if (!donorName) fields.donorName = ["Choose the giver, or name the offering (for example, Loose offering)"];
  if (!f.fund || !(FUNDS as readonly string[]).includes(f.fund)) fields.fund = ["Choose the fund"];
  const amount = Math.round(Number(f.amount));
  if (!Number.isFinite(amount) || amount < 100) fields.amount = ["Enter the amount (at least $1)"];
  else if (amount > 10_000_000) fields.amount = ["That's more than $100,000. Check the amount"];
  if (!f.method || !(METHODS as readonly string[]).includes(f.method)) fields.method = ["Choose how it was given"];
  else if (manualOnly && !MANUAL_METHODS.includes(f.method)) fields.method = ["Card gifts come through the app"];
  if (f.method === "check" && !(f.reference ?? "").trim()) fields.reference = ["Enter the check number"];
  if (!f.receivedOn || !DATE.test(f.receivedOn)) fields.receivedOn = ["Choose the date it was received"];
  else if (f.receivedOn > today()) fields.receivedOn = ["That date hasn't happened yet"];
  if (Object.keys(fields).length) return fail(fields);
  return ok({ memberId: member?.id ?? null, donorName, fund: f.fund as Fund, amount, method: f.method as Method, reference: (f.reference ?? "").trim().slice(0, 60), receivedOn: f.receivedOn!, note: (f.note ?? "").trim().slice(0, 300) });
}

/** The finance team records cash, checks, Zelle and bank transfers. */
export function recordContribution(u: StaffRecord, f: Partial<ContributionForm>): Result<Contribution> {
  if (!allowed(u, "finance.manage")) return no(403, "FORBIDDEN", "Only the finance team records gifts.");
  const c = checkForm(f, true);
  if (!c.ok) return c;
  const n = ++store().seq.contribution;
  const rec: ContributionRecord = { id: `ct-${n}`, ref: `TKP-${n}`, ...c.body, recurringId: null, status: "completed", voidReason: null, recordedById: u.id, createdAt: new Date().toISOString() };
  store().contributions.unshift(rec);
  audit(u.id, "finance.contribution.record", rec.id, { after: { ref: rec.ref, fund: rec.fund, amount: rec.amount / 100, method: rec.method } });
  return ok(toContribution(rec), 201);
}

/** Corrects a gift the team recorded. App gifts come from the payment processor and can't be edited, only voided. */
export function updateContribution(u: StaffRecord, id: string, f: Partial<ContributionForm>): Result<Contribution> {
  if (!allowed(u, "finance.manage")) return no(403, "FORBIDDEN", "Only the finance team changes gifts.");
  const rec = store().contributions.find((x) => x.id === id);
  if (!rec) return no(404, "NOT_FOUND", "That gift no longer exists.");
  if (rec.status === "voided") return no(409, "VOIDED", "This gift was voided and can't be changed.");
  if (!MANUAL_METHODS.includes(rec.method)) return no(409, "FROM_PROCESSOR", "Card gifts come from the payment processor and can't be edited. Void it instead.");
  const c = checkForm(f, true);
  if (!c.ok) return c;
  const before = { fund: rec.fund, amount: rec.amount / 100, method: rec.method, receivedOn: rec.receivedOn, donor: rec.donorName };
  Object.assign(rec, c.body);
  audit(u.id, "finance.contribution.edit", rec.id, { before, after: { fund: rec.fund, amount: rec.amount / 100, method: rec.method, receivedOn: rec.receivedOn, donor: rec.donorName } });
  return ok(toContribution(rec));
}

/** A mistake is voided with a reason, never deleted. It leaves the totals and statements. */
export function voidContribution(u: StaffRecord, id: string, b: { reason?: string }): Result<Contribution> {
  if (!allowed(u, "finance.manage")) return no(403, "FORBIDDEN", "Only the finance team voids gifts.");
  const rec = store().contributions.find((x) => x.id === id);
  if (!rec) return no(404, "NOT_FOUND", "That gift no longer exists.");
  if (rec.status === "voided") return no(409, "VOIDED", "This gift is already voided.");
  const reason = (b.reason ?? "").trim();
  if (reason.length < 5) return fail({ reason: ["Say why it's being voided"] });
  Object.assign(rec, { status: "voided", voidReason: reason });
  audit(u.id, "finance.contribution.void", rec.id, { after: { ref: rec.ref, amount: rec.amount / 100, reason } });
  return ok(toContribution(rec));
}

/* ================================================================== givers */

const monthsIn = (p: Period) => {
  const f = new Date(`${p.from}T12:00:00Z`);
  const t = new Date(`${p.to}T12:00:00Z`);
  return Math.max(1, (t.getUTCFullYear() - f.getUTCFullYear()) * 12 + t.getUTCMonth() - f.getUTCMonth() + 1);
};

export function listGivers(u: StaffRecord, q: { from?: string; to?: string }): Result<{ items: Giver[]; period: Period }> {
  if (!allowed(u, "finance.donors")) return no(403, "FORBIDDEN", FORBIDDEN);
  const p = periodOf(q);
  if (!isPeriod(p)) return p;
  const by = new Map<string, ContributionRecord[]>();
  for (const c of live()) if (c.memberId && inPeriod(c, p)) by.set(c.memberId, [...(by.get(c.memberId) ?? []), c]);
  const months = monthsIn(p);
  const items: Giver[] = [...by.entries()].map(([memberId, xs]) => {
    const s = findStaff(memberId);
    const titheMonths = new Set(xs.filter((c) => c.fund === "tithe").map((c) => c.receivedOn.slice(0, 7))).size;
    const byFund: Partial<Record<Fund, number>> = {};
    for (const c of xs) byFund[c.fund] = (byFund[c.fund] ?? 0) + c.amount;
    const dates = xs.map((c) => c.receivedOn).sort();
    return {
      memberId,
      name: s?.fullName ?? xs[0]!.donorName,
      memberNo: memberNoOf(memberId),
      email: s?.email ?? "",
      total: xs.reduce((n, c) => n + c.amount, 0),
      count: xs.length,
      tithe: byFund.tithe ?? 0,
      firstOn: dates[0]!,
      lastOn: dates.at(-1)!,
      regularTither: titheMonths >= Math.ceil(months / 2),
      byFund,
    };
  });
  items.sort((a, b) => a.name.localeCompare(b.name));
  return ok({ items, period: p });
}

/* ============================================================== statements */

function statementFor(memberId: string, p: Period, fund?: Fund | ""): ContributionStatement {
  const s = findStaff(memberId);
  const xs = live()
    .filter((c) => c.memberId === memberId && inPeriod(c, p) && (!fund || c.fund === fund))
    .sort((a, b) => a.receivedOn.localeCompare(b.receivedOn));
  return {
    memberId,
    name: s?.fullName ?? xs[0]?.donorName ?? "Someone removed",
    memberNo: memberNoOf(memberId),
    email: s?.email ?? "",
    period: p,
    lines: xs.map((c) => ({ date: c.receivedOn, ref: c.ref, fund: c.fund, method: c.method, amount: c.amount })),
    total: xs.reduce((n, c) => n + c.amount, 0),
    byFund: byFundOf(xs),
  };
}

/** Statements for everyone who gave in the period (or the people chosen), one per person. */
export function statements(u: StaffRecord, q: Partial<FinanceStatementsQuery>): Result<FinanceStatementsResponse> {
  if (!allowed(u, "finance.donors")) return no(403, "FORBIDDEN", FORBIDDEN);
  const p = periodOf(q);
  if (!isPeriod(p)) return p;
  const ids = new Set<string>();
  for (const c of live()) if (c.memberId && inPeriod(c, p) && (!q.fund || c.fund === q.fund)) ids.add(c.memberId);
  let chosen = q.memberIds?.length ? q.memberIds.filter((id) => ids.has(id)) : [...ids];
  if (q.tithersOnly) {
    const tithers = new Set(live().filter((c) => c.fund === "tithe" && inPeriod(c, p) && c.memberId).map((c) => c.memberId!));
    chosen = chosen.filter((id) => tithers.has(id));
  }
  const items = chosen.map((id) => statementFor(id, p, q.fund)).sort((a, b) => a.name.localeCompare(b.name));
  return ok({ items, period: p, canSend: allowed(u, "finance.manage") });
}

/** Emails the statements (production: a PDF each, through Brevo). People without an email are listed back. */
export function sendStatements(u: StaffRecord, q: Partial<FinanceStatementsQuery>): Result<StatementSendResult> {
  if (!allowed(u, "finance.manage")) return no(403, "FORBIDDEN", "Only the finance team sends statements.");
  const r = statements(u, q);
  if (!r.ok) return r;
  const noEmail: string[] = [];
  let sent = 0;
  for (const s of r.body.items) {
    if (!s.email) {
      noEmail.push(s.name);
      continue;
    }
    sent += 1;
    store().sends.push({ id: crypto.randomUUID(), memberId: s.memberId, period: r.body.period, byId: u.id, at: new Date().toISOString() });
    notify(s.memberId, "donation", "Your contribution statement", `For ${r.body.period.from} to ${r.body.period.to}. It's in your email and in My giving.`, null);
  }
  audit(u.id, "finance.statements.send", null, { after: { period: `${r.body.period.from} to ${r.body.period.to}`, sent, fund: q.fund || "All funds" } });
  return ok({ sent, noEmail });
}

/* ================================================================= the app */

/** My giving: a member's own gifts for a year, and their recurring gifts. */
export function myGiving(u: StaffRecord, q: { year?: number }): Result<MyGiving> {
  const mine = store().contributions.filter((c) => c.memberId === u.id && c.status === "completed");
  const years = [...new Set([new Date().getUTCFullYear(), ...mine.map((c) => Number(c.receivedOn.slice(0, 4)))])].sort((a, b) => b - a);
  const year = q.year && years.includes(q.year) ? q.year : years[0]!;
  const items = mine.filter((c) => c.receivedOn.startsWith(String(year))).map(toContribution);
  const recurring = store()
    .recurring.filter((r) => r.memberId === u.id)
    .map(({ memberId: _m, ...r }) => r);
  return ok({ items, recurring, yearTotal: items.reduce((n, c) => n + c.amount, 0), year, years });
}

/** Giving in the app (the payment processor's stand-in): a one-off gift now, or a recurring one that starts today. */
export function give(u: StaffRecord, f: Partial<GiveForm>): Result<{ contribution: Contribution; recurringId: string | null }> {
  const fields: Record<string, string[]> = {};
  if (!f.fund || !(FUNDS as readonly string[]).includes(f.fund)) fields.fund = ["Choose what you're giving to"];
  const amount = Math.round(Number(f.amount));
  if (!Number.isFinite(amount) || amount < 100) fields.amount = ["Enter at least $1"];
  else if (amount > 2_500_000) fields.amount = ["For gifts over $25,000, please contact the church office"];
  if (f.frequency && !["once", "weekly", "monthly"].includes(f.frequency)) fields.frequency = ["Choose how often"];
  if (Object.keys(fields).length) return fail(fields);
  const n = ++store().seq.contribution;
  const now = new Date();
  let recurringId: string | null = null;
  if (f.frequency && f.frequency !== "once") {
    recurringId = `rg-${crypto.randomUUID().slice(0, 8)}`;
    const next = new Date(now);
    if (f.frequency === "weekly") next.setUTCDate(next.getUTCDate() + 7);
    else next.setUTCMonth(next.getUTCMonth() + 1);
    store().recurring.push({ id: recurringId, memberId: u.id, fund: f.fund!, amount, frequency: f.frequency, nextOn: next.toISOString().slice(0, 10), active: true, createdAt: now.toISOString() });
  }
  const rec: ContributionRecord = { id: `ct-${n}`, ref: `TKP-${n}`, memberId: u.id, donorName: u.fullName, fund: f.fund!, amount, method: "card", reference: "Card in the app", receivedOn: today(), recurringId, note: (f.note ?? "").trim().slice(0, 200), status: "completed", voidReason: null, recordedById: null, createdAt: now.toISOString() };
  store().contributions.unshift(rec);
  audit(u.id, "finance.give", rec.id, { after: { ref: rec.ref, fund: rec.fund, amount: amount / 100, frequency: f.frequency ?? "once" } });
  return ok({ contribution: toContribution(rec), recurringId }, 201);
}

/** Stops a recurring gift. Gifts already made stay. */
export function stopRecurring(u: StaffRecord, id: string): Result<{ stopped: true }> {
  const r = store().recurring.find((x) => x.id === id && x.memberId === u.id);
  if (!r) return no(404, "NOT_FOUND", "That recurring gift isn't yours or no longer exists.");
  if (!r.active) return no(409, "STOPPED", "That recurring gift is already stopped.");
  r.active = false;
  audit(u.id, "finance.recurring.stop", r.id, { after: { fund: r.fund, amount: r.amount / 100, frequency: r.frequency } });
  return ok({ stopped: true });
}

/** A member's own statement (My giving › Statement). */
export function myStatement(u: StaffRecord, q: { from?: string; to?: string }): Result<ContributionStatement> {
  const p = periodOf(q);
  if (!isPeriod(p)) return p;
  return ok(statementFor(u.id, p));
}

/** Emails a member their own statement (production: a PDF through Brevo). */
export function emailMyStatement(u: StaffRecord, q: { from?: string; to?: string }): Result<{ sentTo: string }> {
  const p = periodOf(q);
  if (!isPeriod(p)) return p;
  if (!u.email) return no(409, "NO_EMAIL", "There's no email address on your account. Add one in Settings.");
  store().sends.push({ id: crypto.randomUUID(), memberId: u.id, period: p, byId: u.id, at: new Date().toISOString() });
  audit(u.id, "finance.statements.self", null, { after: { period: `${p.from} to ${p.to}` } });
  return ok({ sentTo: u.email });
}
