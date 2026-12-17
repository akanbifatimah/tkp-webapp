/**
 * The 168 Hours of Praise module (168HOP), docs/API.md §26. Shared by the web
 * admin and the mobile app (copied there unchanged): keep it free of imports
 * from the rest of the admin.
 */

/* ============================================================== roles and keys */

export const HOP_ROLES = ["choir_director", "duty_manager", "minister", "backup", "band", "protocol"] as const;
export type HopRole = (typeof HOP_ROLES)[number];

/** Also the labels the People CSV uses in its `roles` column. */
export const HOP_ROLE_LABEL: Record<HopRole, string> = {
  choir_director: "Choir Director",
  duty_manager: "Duty Manager",
  minister: "Minister",
  backup: "Choir Backup",
  band: "Band",
  protocol: "Protocol",
};

export type HopPermission =
  | "hop.access"
  | "hop.admin"
  | "hop.roster.all"
  | "hop.contacts.all"
  | "hop.contacts.ministers"
  | "hop.live"
  | "hop.clock"
  | "hop.approve"
  | "hop.export";

/** Permissions add up across a person's roles (brief: "permissions add up"). */
export const HOP_ROLE_PERMISSIONS: Record<HopRole, readonly HopPermission[]> = {
  choir_director: ["hop.access", "hop.admin", "hop.roster.all", "hop.contacts.all", "hop.approve", "hop.export"],
  duty_manager: ["hop.access", "hop.roster.all", "hop.contacts.all", "hop.live", "hop.clock", "hop.approve"],
  minister: ["hop.access"],
  backup: ["hop.access", "hop.clock"],
  band: ["hop.access", "hop.clock"],
  protocol: ["hop.access", "hop.contacts.ministers", "hop.live", "hop.clock"],
};

export function hopPermissionsFor(roles: readonly HopRole[]): HopPermission[] {
  return [...new Set(roles.flatMap((r) => HOP_ROLE_PERMISSIONS[r]))];
}

/* ================================================================== statuses */

export type HopEventStatus = "draft" | "published" | "closed";
export type InviteStatus = "not_sent" | "sent" | "failed" | "accepted";
export const INVITE_LABEL: Record<InviteStatus, string> = { not_sent: "Not sent", sent: "Sent", failed: "Failed (bounced)", accepted: "Accepted" };

/** A position in one slot: someone is in it, it must be filled (`OPEN`), or it isn't used (`NA`). */
export type LineupState = "assigned" | "open" | "na";
export type Answer = "pending" | "confirmed" | "declined";
export const ANSWER_LABEL: Record<Answer, string> = { pending: "Waiting", confirmed: "Confirmed", declined: "Declined" };

export const MINISTER_STATUSES = ["none", "contacted", "en_route", "arrived", "ministering"] as const;
export type MinisterStatus = (typeof MINISTER_STATUSES)[number];
export const MINISTER_STATUS_LABEL: Record<MinisterStatus, string> = {
  none: "Not contacted",
  contacted: "Contacted",
  en_route: "En route",
  arrived: "Arrived",
  ministering: "Ministering",
};

export type TimeLogStatus = "clocked_in" | "pending" | "approved" | "rejected";
export const TIME_LOG_LABEL: Record<TimeLogStatus, string> = { clocked_in: "Clocked in", pending: "Pending", approved: "Approved", rejected: "Rejected" };
export type TimeLogSource = "self" | "on_behalf" | "minister_actual";
export type TimeLogFlag = "missing_clock_out" | "offline_review";

export type CheckKind = "double_booked" | "overlap" | "gap" | "unfilled" | "no_duty_manager";
export const CHECK_LABEL: Record<CheckKind, string> = {
  double_booked: "Booked twice at once",
  overlap: "Overlapping slots",
  gap: "Gap in the 168 hours",
  unfilled: "Unfilled",
  no_duty_manager: "No Duty Manager",
};

export type DeliveryKind = "invite" | "published" | "changed" | "reminder" | "call_prompt" | "missed_clock_in" | "approval_waiting" | "approval_result" | "declined";
export type DeliveryChannel = "email" | "push";
export type DeliveryStatus = "queued" | "sent" | "delivered" | "failed";

/* ==================================================================== shapes */

export type HopSettings = {
  /** Minutes before a duty: reminders to minister, band and backup. Default 24 h and 2 h. */
  memberReminders: number[];
  /** Minutes before a slot: call prompts to the Duty Manager and Protocol. Default 60 and 30. */
  callPrompts: number[];
  /** Minutes before a duty that clock-in opens. Default 60. */
  clockInOpens: number;
  tempPasswordDays: number;
  /**
   * The Super Admin's switch (team feedback, Dec 2026): show 168 on the app's
   * Home and menus. Off hides it for everyone, roster members included.
   */
  showInApp: boolean;
  /** Hide 168 in the app on its own once the event has ended. */
  hideAfterEnd: boolean;
  /** The wording of each email and push. Placeholders: {name}, {event}, {times}, {link}. */
  messages: Partial<Record<DeliveryKind, string>>;
};

export type Position = { id: string; key: string; label: string; order: number; active: boolean };
export type Band = { id: string; code: string; name: string; defaultLineup: Record<string, string> };

/** Contacts are present only for people allowed to see them. */
export type Contact = { email: string; phone: string } | null;

export type HopMemberRow = {
  id: string;
  userId: string | null;
  shortName: string;
  fullName: string;
  /** In the Members list the email and phone come masked (`masked: true`); Reveal fetches them and is logged. */
  contact: Contact;
  masked?: boolean;
  roles: HopRole[];
  positionIds: string[];
  active: boolean;
  invite: { status: InviteStatus; sentAt: string | null; failReason: string | null };
  flag: "phone_conflict" | null;
  /** With `phone_conflict`: the existing accounts with the same phone, to link or not. */
  conflictWith: { userId: string; name: string }[];
  hasApp: boolean;
  rowVer: number;
};

export type Match = "new" | "existing_user" | "phone_conflict";

export type HopEventSummary = {
  id: string;
  name: string;
  year: number;
  timeZone: string;
  startsAt: string;
  endsAt: string;
  status: HopEventStatus;
  publishedAt: string | null;
  unpublishedChanges: number;
};
export type HopEventDetail = HopEventSummary & {
  settings: HopSettings;
  positions: Position[];
  bands: Band[];
  /** The caller on this event: their roster entry, roles and permissions. */
  my: { memberId: string | null; roles: HopRole[]; permissions: HopPermission[] };
  rowVer: number;
};

/** A person in a slot, as the screens show them. */
export type SlotPerson = { assignmentId: string; memberId: string; name: string; role: HopRole; positionId: string | null; answer: Answer; reason: string | null; contact: Contact };

export type SlotView = {
  id: string;
  startsAt: string;
  endsAt: string;
  bandId: string | null;
  lineup: { positionId: string; memberId: string | null; state: LineupState }[];
  people: SlotPerson[];
  ministerStatus: MinisterStatus;
  /** Send it back with a status change (409 `CONFLICT` when someone changed it first). */
  statusVersion: number;
  actualStart: string | null;
  actualEnd: string | null;
  /** The Duty Manager's note on the day (not a schedule change). */
  liveNote: string;
  note: string;
  rowVer: number;
};

/** The slot as it is saved: people by member id. */
export type SlotInput = {
  startsAt: string;
  endsAt: string;
  ministerId: string | null;
  bandId: string | null;
  lineup: { positionId: string; memberId: string | null; state: LineupState }[];
  backupIds: string[];
  choirDirectorId: string | null;
  dutyManagerId: string | null;
  protocolId: string | null;
  note: string;
};

export type Check = { kind: CheckKind; slotIds: string[]; memberId: string | null; message: string };

export type DutyBlock = { id: string; memberId: string; role: HopRole; startsAt: string; endsAt: string; slotIds: string[] };

export type TimeLogRow = {
  id: string;
  memberId: string;
  name: string;
  role: HopRole;
  positionLabel: string | null;
  blockId: string;
  scheduledStart: string;
  scheduledEnd: string;
  clockIn: string | null;
  clockOut: string | null;
  source: TimeLogSource;
  status: TimeLogStatus;
  original: { clockIn: string | null; clockOut: string | null } | null;
  adjustment: { by: string; at: string; reason: string } | null;
  /** Member ids; `names` has them as people read them. */
  approvedBy: string | null;
  approvedAt: string | null;
  names: { approvedBy: string | null; adjustedBy: string | null };
  backupApproval: boolean;
  rejectReason: string | null;
  flags: TimeLogFlag[];
  /** Minutes worked, from the (adjusted) times. */
  minutes: number | null;
  rowVer: number;
};

/** One duty block on "My schedule". */
export type MyBlock = DutyBlock & {
  slots: { slotId: string; startsAt: string; endsAt: string; assignmentId: string; answer: Answer; positionLabel: string | null; minister: string | null }[];
  log: TimeLogRow | null;
  /** When clock-in opens for this block. */
  clockInFrom: string;
};

export type MeResponse = {
  event: HopEventSummary | null;
  member: { id: string; shortName: string; fullName: string } | null;
  roles: HopRole[];
  permissions: HopPermission[];
  nextDuty: { blockId: string; startsAt: string } | null;
  blocks: MyBlock[];
  /** Whether the app shows 168 on Home and in its menus (see `shownInApp`). */
  shownInApp: boolean;
};

/** The app shows 168 unless the Super Admin turned it off, or it has ended and hides on its own. */
export function shownInApp(e: { endsAt: string; settings: Partial<HopSettings> }, t: number): boolean {
  if (e.settings.showInApp === false) return false;
  return !((e.settings.hideAfterEnd ?? true) && t >= Date.parse(e.endsAt));
}

export type LiveResponse = {
  event: HopEventSummary;
  phase: "before" | "live" | "after";
  now: SlotView | null;
  next: SlotView[];
  /** The caller's current Duty Manager shift, if any. */
  myShift: DutyBlock | null;
  handovers: { id: string; by: string; at: string; text: string }[];
  openItems: { slotId: string; text: string }[];
  pendingApprovals: number;
  prompts: { id: string; slotId: string; kind: "next_minister"; dueAt: string; ackBy: string | null; ackAt: string | null }[];
};

export type ImportKind = "people" | "schedule";
export type ImportRow = { row: number; values: Record<string, string>; errors: string[]; warnings: string[]; match: Match | null };
export type ImportPreview = { importId: string; kind: ImportKind; rows: ImportRow[]; counts: { ok: number; errors: number; warnings: number } };

export type TimeReport = {
  logs: TimeLogRow[];
  totals: { memberId: string; name: string; approvedMinutes: number; pendingMinutes: number }[];
};

export type DeliveryRow = { id: string; kind: DeliveryKind; memberId: string; name: string; channel: DeliveryChannel; status: DeliveryStatus; at: string; error: string | null };

export const DEFAULT_SETTINGS: HopSettings = {
  memberReminders: [1440, 120],
  callPrompts: [60, 30],
  clockInOpens: 60,
  tempPasswordDays: 7,
  showInApp: true,
  hideAfterEnd: true,
  messages: {},
};

/** The eight 168HOP positions, in the order of the Schedule template's columns. */
export const DEFAULT_POSITIONS: Omit<Position, "id">[] = [
  { key: "piano_1", label: "Piano 1", order: 1, active: true },
  { key: "piano_2", label: "Piano 2", order: 2, active: true },
  { key: "bass_guitar", label: "Bass Guitar", order: 3, active: true },
  { key: "guitar", label: "Guitar", order: 4, active: true },
  { key: "drums", label: "Drums", order: 5, active: true },
  { key: "gdrum", label: "Gdrum", order: 6, active: true },
  { key: "talking_drum", label: "Talking Drum", order: 7, active: true },
  { key: "omele", label: "Omele", order: 8, active: true },
];
