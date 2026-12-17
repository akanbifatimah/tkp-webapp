import type { ContributionStatus, Frequency, Fund, Method } from "@/features/finance/finance-types";
import type { StaffRecord } from "./staff";

/**
 * Fictional money giving for Finance (TKP review, Dec 2026): about fourteen
 * months of tithes, Sunday offerings, building and missions gifts and pledge
 * payments from the demo accounts, plus loose cash in the offering. Every
 * amount is made up. Dates are relative to page load, like the other seeds.
 */
export type ContributionRecord = {
  id: string;
  ref: string;
  memberId: string | null;
  donorName: string;
  fund: Fund;
  amount: number;
  method: Method;
  reference: string;
  receivedOn: string;
  recurringId: string | null;
  note: string;
  status: ContributionStatus;
  voidReason: string | null;
  recordedById: string | null;
  createdAt: string;
};
export type RecurringRecord = { id: string; memberId: string; fund: Fund; amount: number; frequency: Exclude<Frequency, "once">; nextOn: string; active: boolean; createdAt: string };
export type StatementSendLog = { id: string; memberId: string; period: { from: string; to: string }; byId: string; at: string };

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** A small seeded random generator, so the data is the same on every load. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;

/** Staff who don't give here: placeholders, people still to register, and the deactivated. */
const SKIP = new Set(["u15", "u16", "u17", "u56", "u57"]);

export function seedFinance(staff: StaffRecord[]) {
  const now = Date.now();
  const start = now - 440 * DAY;
  const items: ContributionRecord[] = [];
  const recurring: RecurringRecord[] = [];
  let seq = 10_000;
  const add = (r: Omit<ContributionRecord, "id" | "ref" | "status" | "voidReason" | "createdAt" | "note" | "reference" | "recurringId"> & Partial<ContributionRecord>) => {
    seq += 1;
    items.push({ id: `ct-${seq}`, ref: `TKP-${seq}`, status: "completed", voidReason: null, note: "", reference: "", recurringId: null, createdAt: `${r.receivedOn}T15:00:00.000Z`, ...r });
  };
  const sundays: number[] = [];
  for (let t = start; t <= now; t += DAY) if (new Date(t).getUTCDay() === 0) sundays.push(t);

  const givers = staff.filter((s) => s.isActive && !SKIP.has(s.id) && s.password !== "");
  for (const g of givers) {
    const r = rng(hash(g.id));
    const card = String(1000 + Math.floor(r() * 9000));
    const pick = (): Method => {
      const x = r();
      return x < 0.58 ? "card" : x < 0.76 ? "bank" : x < 0.86 ? "cash" : x < 0.95 ? "check" : "zelle";
    };
    const methodRef = (m: Method) => (m === "card" ? `Visa •••• ${card}` : m === "check" ? `Check ${100 + Math.floor(r() * 900)}` : m === "zelle" ? `Zelle ${String(Math.floor(r() * 1e6)).padStart(6, "0")}` : "");
    // About two in three tithe monthly, most of them by a recurring gift in the app.
    if (r() < 0.68) {
      const amount = (150 + Math.floor(r() * 26) * 30) * 100;
      const day = 1 + Math.floor(r() * 5);
      const viaApp = r() < 0.7;
      const recId = viaApp ? `rg-${g.id}-tithe` : null;
      for (let t = start; t <= now; t += DAY) {
        const d = new Date(t);
        if (d.getUTCDate() !== day) continue;
        if (r() < 0.08) continue; // a missed month
        const m: Method = viaApp ? "card" : pick();
        add({ memberId: g.id, donorName: g.fullName, fund: "tithe", amount: amount + (r() < 0.15 ? 5000 : 0), method: m, reference: methodRef(m), receivedOn: iso(t), recurringId: recId, recordedById: m === "cash" || m === "check" ? "u58" : null });
      }
      if (recId) {
        const next = new Date(now);
        next.setUTCMonth(next.getUTCMonth() + (next.getUTCDate() >= day ? 1 : 0), day);
        recurring.push({ id: recId, memberId: g.id, fund: "tithe", amount, frequency: "monthly", nextOn: iso(next.getTime()), active: true, createdAt: new Date(start).toISOString() });
      }
    }
    // Sunday offerings.
    const often = 0.25 + r() * 0.5;
    for (const t of sundays) {
      if (r() > often) continue;
      const m = pick();
      add({ memberId: g.id, donorName: g.fullName, fund: "offering", amount: (10 + Math.floor(r() * 15) * 5) * 100, method: m, reference: methodRef(m), receivedOn: iso(t), recordedById: m === "cash" || m === "check" ? "u58" : null });
    }
    // Now and then: building, missions, welfare, a thanksgiving, pledge payments.
    for (const [fund, chance, lo, steps] of [
      ["building", 0.05, 100, 9],
      ["missions", 0.03, 50, 6],
      ["welfare", 0.025, 25, 6],
      ["pledge", 0.035, 100, 8],
    ] as [Fund, number, number, number][]) {
      for (const t of sundays) {
        if (r() > chance) continue;
        const m = pick();
        add({ memberId: g.id, donorName: g.fullName, fund, amount: (lo + Math.floor(r() * steps) * 25) * 100, method: m, reference: methodRef(m), receivedOn: iso(t), recordedById: m === "cash" || m === "check" ? "u58" : null });
      }
    }
    if (r() < 0.35) {
      const t = sundays[Math.floor(r() * sundays.length)]!;
      add({ memberId: g.id, donorName: g.fullName, fund: "thanksgiving", amount: (100 + Math.floor(r() * 10) * 50) * 100, method: "card", reference: `Visa •••• ${card}`, receivedOn: iso(t), note: "Thanksgiving for a new job", recordedById: null });
    }
  }
  // Loose cash in the Sunday offering, counted by the finance team.
  const r = rng(7);
  for (const t of sundays) add({ memberId: null, donorName: "Loose offering (cash)", fund: "offering", amount: (300 + Math.floor(r() * 40) * 25) * 100, method: "cash", reference: "Counted by two ushers", receivedOn: iso(t), recordedById: "u58", note: "Sunday service, both services" });

  // One mistake, voided with a reason (it stays on the record).
  const wrong = items.find((x) => x.method === "check" && x.memberId);
  if (wrong) Object.assign(wrong, { status: "voided" as const, voidReason: "Entered twice: the same check was already recorded." });

  items.sort((a, b) => b.receivedOn.localeCompare(a.receivedOn) || b.id.localeCompare(a.id));
  return { contributions: items, recurring, sends: [] as StatementSendLog[], seq: { contribution: seq } };
}
