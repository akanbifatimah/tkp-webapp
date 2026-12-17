/**
 * Finance (TKP review, Dec 2026): members' money giving (tithes, offerings,
 * pledges and special funds), who gives, and contribution statements per
 * person or in bulk. Members give in the TKP Hub app; the finance team records
 * cash and checks. Amounts are whole cents. The mobile app copies this file.
 */

export const FUNDS = ["tithe", "offering", "thanksgiving", "building", "missions", "welfare", "pledge"] as const;
export type Fund = (typeof FUNDS)[number];
export const FUND_LABEL: Record<Fund, string> = {
  tithe: "Tithe",
  offering: "Offering",
  thanksgiving: "Thanksgiving",
  building: "Building fund",
  missions: "Missions",
  welfare: "Welfare",
  pledge: "Pledge payment",
};
/** Short words for the giving screen in the app. */
export const FUND_ABOUT: Record<Fund, string> = {
  tithe: "A tenth of your increase (Malachi 3:10).",
  offering: "Your freewill offering for the work of the church.",
  thanksgiving: "A thank-you offering for what God has done.",
  building: "Our building and facilities.",
  missions: "Outreach and missions at home and abroad.",
  welfare: "Help for families in need.",
  pledge: "A payment towards something you pledged.",
};

export const METHODS = ["card", "bank", "cash", "check", "zelle"] as const;
export type Method = (typeof METHODS)[number];
export const METHOD_LABEL: Record<Method, string> = { card: "Card (app)", bank: "Bank transfer", cash: "Cash", check: "Check", zelle: "Zelle" };
/** The finance team records these by hand; the others come through the payment processor. */
export const MANUAL_METHODS: Method[] = ["cash", "check", "zelle", "bank"];

export type Frequency = "once" | "weekly" | "monthly";
export const FREQUENCY_LABEL: Record<Frequency, string> = { once: "Just this once", weekly: "Every week", monthly: "Every month" };

export type ContributionStatus = "completed" | "voided";

export type Contribution = {
  id: string;
  ref: string;
  memberId: string | null;
  /** The giver's name, or "Anonymous" for loose cash in the offering. */
  donor: string;
  memberNo: string | null;
  fund: Fund;
  /** Whole cents. */
  amount: number;
  method: Method;
  /** Check number, last four card digits and so on. */
  reference: string;
  /** The date the church received it (yyyy-mm-dd). */
  receivedOn: string;
  /** From a recurring gift set up in the app. */
  recurring: boolean;
  note: string;
  status: ContributionStatus;
  voidReason: string | null;
  recordedBy: string | null;
  createdAt: string;
};

export type ContributionForm = { memberId: string | null; donorName: string; fund: Fund; amount: number; method: Method; reference: string; receivedOn: string; note: string };

/** One giver over a period. */
export type Giver = {
  memberId: string;
  name: string;
  memberNo: string | null;
  email: string;
  total: number;
  count: number;
  tithe: number;
  firstOn: string;
  lastOn: string;
  /** Gave a tithe in at least half the months of the period. */
  regularTither: boolean;
  byFund: Partial<Record<Fund, number>>;
};

export type Period = { from: string; to: string };
export type FundTotal = { fund: Fund; total: number; count: number };
export type MonthTotal = { month: string } & Partial<Record<Fund, number>> & { total: number };

/** GET /finance/overview. Names only for those who may see givers. */
export type FinanceOverview = {
  period: Period;
  total: number;
  count: number;
  givers: number;
  tithers: number;
  /** The same span just before, to compare. */
  previousTotal: number;
  byFund: FundTotal[];
  byMonth: MonthTotal[];
  byMethod: { method: Method; total: number; count: number }[];
  /** Only with finance.donors. */
  topGivers: { memberId: string; name: string; total: number }[] | null;
  canSeeGivers: boolean;
  canManage: boolean;
};

export type ContributionsQuery = { from?: string; to?: string; fund?: Fund | ""; method?: Method | ""; memberId?: string; status?: ContributionStatus | "" };

/** Statement periods (bulk and per person). */
export type StatementPeriodKind = "weekly" | "monthly" | "quarterly" | "biannual" | "annual" | "custom";
export const STATEMENT_PERIOD_LABEL: Record<StatementPeriodKind, string> = {
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  biannual: "Every six months",
  annual: "Annual",
  custom: "Date range",
};

export type StatementLine = { date: string; ref: string; fund: Fund; method: Method; amount: number };
/** One person's contribution statement for a period. */
export type ContributionStatement = {
  memberId: string;
  name: string;
  memberNo: string | null;
  email: string;
  period: Period;
  lines: StatementLine[];
  total: number;
  byFund: FundTotal[];
};

export type FinanceStatementsQuery = Period & { fund?: Fund | ""; memberIds?: string[]; tithersOnly?: boolean };
export type FinanceStatementsResponse = { items: ContributionStatement[]; period: Period; canSend: boolean };
export type StatementSendResult = { sent: number; noEmail: string[] };

/* ---------------------------------------------------------------- the app */

export type RecurringGift = { id: string; fund: Fund; amount: number; frequency: Exclude<Frequency, "once">; nextOn: string; active: boolean; createdAt: string };
export type GiveForm = { fund: Fund; amount: number; frequency: Frequency; note: string };
/** GET /finance/me: a member's own giving (My giving in the app). */
export type MyGiving = { items: Contribution[]; recurring: RecurringGift[]; yearTotal: number; year: number; years: number[] };

/* ---------------------------------------------------------------- helpers */

export const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(cents / 100);
export const moneyExact = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T12:00:00Z`);

/** The statement period that holds `anchor` (yyyy-mm-dd). Weeks run Sunday to Saturday. */
export function periodFor(kind: Exclude<StatementPeriodKind, "custom">, anchor: string): Period {
  const d = utc(anchor);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  if (kind === "weekly") {
    const start = new Date(d);
    start.setUTCDate(d.getUTCDate() - d.getUTCDay());
    const end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 6);
    return { from: iso(start), to: iso(end) };
  }
  if (kind === "monthly") return { from: iso(new Date(Date.UTC(y, m, 1, 12))), to: iso(new Date(Date.UTC(y, m + 1, 0, 12))) };
  if (kind === "quarterly") {
    const q = Math.floor(m / 3) * 3;
    return { from: iso(new Date(Date.UTC(y, q, 1, 12))), to: iso(new Date(Date.UTC(y, q + 3, 0, 12))) };
  }
  if (kind === "biannual") {
    const h = m < 6 ? 0 : 6;
    return { from: iso(new Date(Date.UTC(y, h, 1, 12))), to: iso(new Date(Date.UTC(y, h + 6, 0, 12))) };
  }
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}

/** "1–31 December 2026", "Q4 2026" and so on, for headings. */
export function periodLabel(p: Period): string {
  const f = utc(p.from);
  const t = utc(p.to);
  const day = (x: Date) => new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(x);
  if (p.from.slice(5) === "01-01" && p.to.slice(5) === "12-31" && p.from.slice(0, 4) === p.to.slice(0, 4)) return `Year ${p.from.slice(0, 4)}`;
  const lastOfMonth = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0, 12));
  if (p.from.slice(8) === "01" && iso(lastOfMonth) === p.to) {
    const months = (t.getUTCFullYear() - f.getUTCFullYear()) * 12 + t.getUTCMonth() - f.getUTCMonth() + 1;
    const mon = (x: Date) => new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(x);
    if (months === 1) return mon(f);
    if (months === 3 && f.getUTCMonth() % 3 === 0) return `Q${f.getUTCMonth() / 3 + 1} ${f.getUTCFullYear()} (${mon(f).split(" ")[0]} to ${mon(t)})`;
    return `${mon(f)} to ${mon(t)}`;
  }
  return `${day(f)} to ${day(t)}`;
}
