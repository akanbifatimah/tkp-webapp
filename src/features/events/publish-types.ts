import type { Channel, SlotStatus, SlotType } from "./event-types";

/**
 * Publishing, confirmations, change control and exports (M10 step 5, PRD
 * EV-14 to EV-16, EV-19, EV-22, EV-31; docs/API.md §24).
 */

/* ------------------------------------------------------------ publishing (EV-15) */

export type PublishTarget = "internal" | "public";
export type ApprovalState = "pending" | "approved" | "declined";
export type PublishState = {
  target: PublishTarget;
  /** A scheduled publish, in UTC (chosen in the church time zone). */
  publishAt: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
  approval: { state: ApprovalState; target: PublishTarget; publishAt: string | null; requestedBy: string; requestedAt: string; decidedBy: string | null; decidedAt: string | null; note: string | null } | null;
  /** The public programme's address, once public. */
  slug: string;
};
export type PublishInput = { publishAt: string | null; rowVer: number };

/* ------------------------------------------------------------ the public programme (EV-16) */

/** Only these fields ever leave the building (an allow-list). */
export type PublicSlot = { id: string; startsAt: string; endsAt: string; title: string; type: SlotType; who: string | null; note: string | null; band: string | null; backup: string[] | null; open: boolean };
export type PublicProgramme = {
  event: { slug: string; name: string; description: string; place: string; venue: string; streamUrl: string; timeZone: string; startsAt: string | null; endsAt: string | null; live: boolean };
  days: { date: string; slots: PublicSlot[] }[];
  /** Seconds the response may be cached: 60 or less while live. */
  maxAge: number;
};

/* ------------------------------------------------------------ confirmations (EV-14) */

export type ConfirmStatus = "pending" | "confirmed" | "declined" | "withdrawn";
export const CONFIRM_STATUS_LABEL: Record<ConfirmStatus, string> = { pending: "Waiting for a reply", confirmed: "Confirmed", declined: "Can't make it", withdrawn: "No longer in the slot" };
export type ReplyVia = "link" | Channel | "phone" | "in_person";
export const REPLY_VIA_LABEL: Record<ReplyVia, string> = { link: "The confirmation link", email: "Email", whatsapp: "WhatsApp", text: "Text message", phone: "Phone call", in_person: "In person" };

/** One person in one slot, and where their confirmation stands. */
export type ConfirmRow = {
  key: string;
  slotId: string;
  startsAt: string;
  endsAt: string;
  slotStatus: SlotStatus;
  personId: string;
  name: string;
  role: string;
  /** The channels they agreed to (F-4, C-15). */
  channels: Channel[];
  hasEmail: boolean;
  hasPhone: boolean;
  request: { id: string; status: ConfirmStatus; askedAt: string; askedBy: string | null; channel: Channel | null; repliedAt: string | null; via: ReplyVia | null; reason: string | null; reminders: number[]; link: string } | null;
  /** When the request is due (askDays before the slot), if not asked yet. */
  dueAt: string;
  /** The next reminder (hours before), if waiting. */
  nextReminder: { hours: number; at: string } | null;
};
export type OutboxKind = "request" | "reminder" | "declined" | "change" | "approval" | "decision";
export const OUTBOX_KIND_LABEL: Record<OutboxKind, string> = { request: "Confirmation request", reminder: "Reminder", declined: "Can't make it alert", change: "Programme change", approval: "Publish request", decision: "Publish decision" };
export type OutboxItem = {
  id: string;
  at: string;
  kind: OutboxKind;
  channel: Channel | "in_app";
  to: string;
  /** Masked unless the viewer can see contacts. */
  address: string | null;
  subject: string;
  body: string;
  /** Sent by the system, prepared for a person to send (WhatsApp, text), or not sent and why. */
  status: "sent" | "prepared" | "skipped";
  reason: string | null;
  /** For a prepared message: the wa.me or sms: link (only with contact access). */
  open: string | null;
};
export type ConfirmationsResponse = {
  event: { id: string; name: string; timeZone: string; askDays: number; reminderHours: number[]; channels: Channel[] };
  rows: ConfirmRow[];
  counts: { people: number; notAsked: number; due: number; waiting: number; confirmed: number; declined: number; remindersDue: number };
  outbox: OutboxItem[];
  can: { ask: boolean; contacts: boolean };
};
export type AskResult = { asked: number; prepared: OutboxItem[]; skipped: { name: string; reason: string }[]; confirmations: ConfirmationsResponse };

/** The page behind the single-use link (no sign-in). */
export type ConfirmLink = {
  event: string;
  slot: string;
  timeZone: string;
  startsAt: string;
  endsAt: string;
  name: string;
  role: string;
  status: ConfirmStatus;
  repliedAt: string | null;
  open: boolean;
};

/* ------------------------------------------------------------ change control (EV-22) */

export type NotifyGroup = "people" | "team";
export const NOTIFY_LABEL: Record<NotifyGroup, string> = { people: "The people in this slot", team: "The event team" };
/** Sent with a change to a published programme. */
export type ChangeInput = { reason: string; notify: NotifyGroup[]; quiet: boolean };

/* ------------------------------------------------------------ exports (EV-19, EV-31) */

export type ExportKind = "run" | "public" | "band" | "cover" | "person" | "workbook";
export const EXPORT_LABEL: Record<ExportKind, string> = {
  run: "Run sheet",
  public: "Public programme",
  band: "Band sheet",
  cover: "Cover and duty sheet",
  person: "One person's sheet",
  workbook: "Excel workbook (import template shape)",
};
export const EXPORT_HINT: Record<ExportKind, string> = {
  run: "Every slot with its people, status, band, cover and internal notes. Internal.",
  public: "Exactly what the public sees: no contacts, notes, band or backup names (unless shared).",
  band: "Each slot's band, line-up and backup singers.",
  cover: "Choir director and duty manager shifts, with their phone numbers if you include contacts.",
  person: "Every slot, line-up seat and shift for one person.",
  workbook: "Schedule, Band formation and Cover shifts sheets, in the template's shape, so it can be edited and imported again.",
};
export type ExportTable = { title: string; columns: string[]; rows: string[][] };
export type ExportResult = { fileName: string; title: string; subtitle: string; tables: ExportTable[]; contacts: boolean };
export type ExportInput = { kind: ExportKind; contacts: boolean; personId?: string; day?: string };
export type IcsScope = "event" | "day" | "slot" | "person";

/** EV-19: a private calendar feed for one team member, with a revocable token. */
export type FeedItem = { id: string; staffName: string; createdAt: string; url: string; mine: boolean };
export type ExportsResponse = {
  event: { id: string; name: string; timeZone: string; days: string[] };
  people: { id: string; name: string }[];
  feeds: FeedItem[];
  log: { at: string; by: string; what: string; contacts: boolean }[];
  can: { contacts: boolean; feeds: boolean };
};
