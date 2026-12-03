import type { BandRef, Channel, SlotStatus, SlotType } from "./event-types";

/**
 * The live view, now and next, and the leadership summary (M10 step 6, PRD
 * EV-17, EV-21; docs/API.md §25).
 */

/** EV-17: what a duty manager can say about the slot on now (or next). */
export type LiveState = "started" | "late" | "finished" | "absent";
export const LIVE_STATE_LABEL: Record<LiveState, string> = { started: "Started", late: "Running late", finished: "Finished", absent: "Minister absent" };
export const LATE_CHOICES = [5, 10, 15, 30] as const;

export type LivePerson = { personId: string; name: string; role: string; hasPhone: boolean; hasEmail: boolean; channels: Channel[] };
export type LiveSlot = {
  id: string;
  startsAt: string;
  endsAt: string;
  title: string;
  type: SlotType;
  status: SlotStatus;
  display: string;
  people: LivePerson[];
  band: BandRef | null;
  lineup: { position: string; text: string }[];
  backup: string[];
  cover: { role: string; name: string; personId: string | null; hasPhone: boolean }[];
  live: { state: LiveState; lateMinutes: number | null; at: string; by: string } | null;
  notes: { at: string; by: string; text: string }[];
  version: number;
};
export type LiveResponse = {
  event: { id: string; name: string; timeZone: string; startsAt: string | null; endsAt: string | null; visibility: string };
  /** The time the server worked "now" out at (UTC). In the mock, `at` can rehearse another time. */
  serverNow: string;
  phase: "before" | "live" | "after";
  now: LiveSlot | null;
  next: LiveSlot | null;
  later: { id: string; startsAt: string; endsAt: string; display: string; title: string; status: SlotStatus }[];
  handover: { id: string; at: string; by: string; text: string }[];
  /** The duty manager's own access window (A-3: their grant ends after the event plus a buffer). */
  access: { role: string; until: string | null };
  can: { ops: boolean; contactsAll: boolean };
};

/** One-tap Call, Text and WhatsApp (C-4). Fetched per person, and logged. */
export type LiveContact = { name: string; phone: string | null; tel: string | null; sms: string | null; whatsapp: string | null; email: string | null; channels: Channel[] };

export type CoverCandidate = { personId: string; name: string; organisation: string; tags: string[]; hasPhone: boolean; sameDay: string | null };
export type CoverOptions = { slot: { id: string; startsAt: string; endsAt: string; display: string }; people: CoverCandidate[]; openLater: { id: string; startsAt: string; endsAt: string }[] };

/** EV-17: now and next for the Live Now strip and the public app. */
export type NowNext = {
  live: boolean;
  phase: "before" | "live" | "after";
  now: { startsAt: string; endsAt: string; title: string; who: string | null; state: Exclude<LiveState, "absent"> | null; lateMinutes: number | null } | null;
  next: { startsAt: string; endsAt: string; title: string; who: string | null } | null;
  /** "Hour 37 of 168". */
  position: { index: number; total: number } | null;
  maxAge: number;
};

/** The leadership summary: totals and trends only, never names or phone numbers. */
export type SummaryGroup = "confirmed" | "waiting" | "open" | "declined";
export const SUMMARY_GROUP_LABEL: Record<SummaryGroup, string> = { confirmed: "Confirmed or done", waiting: "Waiting (pencilled or invited)", open: "Open", declined: "Can't make it" };
/** Validated with the dataviz palette checks (light surface, all pass). */
export const SUMMARY_GROUP_COLOR: Record<SummaryGroup, string> = { confirmed: "#2e7d4f", waiting: "#b08d22", open: "#2a6f9e", declined: "#b3382e" };
export type SummaryResponse = {
  event: { id: string; name: string; timeZone: string; startsAt: string | null; endsAt: string | null; visibility: string; publishedAt: string | null };
  phase: "before" | "live" | "after";
  totals: Record<SummaryGroup, number> & { slots: number; filled: number };
  byDay: ({ date: string } & Record<SummaryGroup, number>)[];
  confirmations: { asked: number; replied: number; confirmed: number; declined: number; waiting: number; medianReplyHours: number | null };
  cover: { role: string; coveredHours: number; totalHours: number; gaps: number }[];
  music: { withBand: number; openPositions: number };
  live: { position: { index: number; total: number } | null; started: number; late: number; finished: number; absent: number };
  readiness: { done: number; total: number };
  previous: { name: string; filled: number; confirmed: number; slots: number } | null;
};
