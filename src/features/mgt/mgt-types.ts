import type { Attachment } from "@/lib/attachments";
import type { ScheduledCheck, TaskTracker } from "./tracker-types";
/**
 * TKP Management 360 (PRD Dec 2026 §5, §8.2–8.5): Give an Item and its routing,
 * Burden Bearers, Pastoral Care, the Asset Register intake, incidents, and the
 * TKP 360 admin calendar with its Daily and Weekly Tasks.
 */

/* ----------------------------------------------------- Give an Item (§8.4) */

export type Destination = "pastoral" | "burden" | "assets";
export const DESTINATION_LABEL: Record<Destination, string> = { pastoral: "Pastoral Care", burden: "Burden Bearers", assets: "Asset Register" };

export type GiveCategory =
  | "pastoral"
  | "clothes"
  | "food"
  | "books"
  | "consumable_other"
  | "equipment"
  | "vehicle"
  | "furniture"
  | "building"
  | "instruments"
  | "electronics"
  | "durable_other";

export const CATEGORY_LABEL: Record<GiveCategory, string> = {
  pastoral: "For our pastors",
  clothes: "Clothes",
  food: "Food",
  books: "Books and media",
  consumable_other: "Other consumables",
  equipment: "Equipment",
  vehicle: "Vehicle",
  furniture: "Furniture",
  building: "Building materials",
  instruments: "Musical instruments",
  electronics: "Electronics",
  durable_other: "Other durable items",
};

/** §8.4: where each category goes. */
export const DESTINATION_OF: Record<GiveCategory, Destination> = {
  pastoral: "pastoral",
  clothes: "burden",
  food: "burden",
  books: "burden",
  consumable_other: "burden",
  equipment: "assets",
  vehicle: "assets",
  furniture: "assets",
  building: "assets",
  instruments: "assets",
  electronics: "assets",
  durable_other: "assets",
};

export const CATEGORY_GROUPS: { label: string; hint: string; categories: GiveCategory[] }[] = [
  { label: "Pastoral Care", hint: "A gift for our pastors", categories: ["pastoral"] },
  { label: "Consumables", hint: "Go to Burden Bearers, who share them out", categories: ["clothes", "food", "books", "consumable_other"] },
  { label: "Durable items", hint: "Go to the church's Asset Register", categories: ["equipment", "vehicle", "furniture", "building", "instruments", "electronics", "durable_other"] },
];

export type OfferStatus = "offered" | "question" | "accepted" | "declined" | "received" | "withdrawn";
export const OFFER_STATUS_LABEL: Record<OfferStatus, string> = {
  offered: "Waiting for review",
  question: "Question asked",
  accepted: "Accepted",
  declined: "Declined",
  received: "Received",
  withdrawn: "Withdrawn by the giver",
};
/** The giver can change a gift until the team decides on it, and withdraw it until it's received (TKP review, Dec 2026). */
export const canEditOffer = (s: OfferStatus) => s === "offered" || s === "question";
export const canWithdrawOffer = (s: OfferStatus) => s === "offered" || s === "question" || s === "accepted";

export type Condition = "new" | "good" | "used";
export const CONDITION_LABEL: Record<Condition, string> = { new: "New", good: "Good", used: "Used" };

export type Offer = {
  id: string;
  ref: string;
  category: GiveCategory;
  destination: Destination;
  item: string;
  description: string;
  quantity: number;
  unit: string;
  condition: Condition;
  /** Food only. */
  expiresOn: string | null;
  anonymous: boolean;
  /** "Anonymous donor" to staff; the name to the Super Admin (§5). */
  donor: string;
  donorHiddenFromStaff: boolean;
  /** Pastoral Care: the pastor it's for, if the giver chose one. */
  forPastor: string | null;
  message: string;
  status: OfferStatus;
  question: string | null;
  answer: string | null;
  declineReason: string | null;
  /** The giver's reason, when they withdrew it. */
  withdrawReason?: string | null;
  reviewedBy: string | null;
  /** Recorded by Burden Bearers when someone brought it in (not offered through Give an Item). */
  walkIn: boolean;
  createdAt: string;
  receivedAt: string | null;
  mine: boolean;
};

export type OfferForm = {
  category: GiveCategory;
  item: string;
  description: string;
  quantity: number;
  unit: string;
  condition: Condition;
  expiresOn: string;
  anonymous: boolean;
  forPastor: string;
  message: string;
};

export type OffersQuery = { destination?: Destination | ""; status?: OfferStatus | "" };
export type OffersList = { items: Offer[]; destinations: Destination[]; counts: Record<Destination, number> };

/** §8.4: the pastors a member can give to. */
export const PASTORS = ["Pastor Samuel Bankole (Senior Pastor)", "Pastor Ade Ogunleye", "Pastor Mrs Bola Bankole", "Any of our pastors"];

/* ---------------------------------------------------- Burden Bearers (§8.3) */

export type StockLine = {
  id: string;
  category: GiveCategory;
  item: string;
  unit: string;
  received: number;
  given: number;
  /** Corrections and write-offs (negative) or stock added by a count (positive), from Adjust stock. */
  adjusted: number;
  balance: number;
  location: string;
  expiresOn: string | null;
  /** Food expiring within 7 days raises a warning and a task. */
  expiringSoon: boolean;
  expired: boolean;
  fromOffer: string | null;
  updatedAt: string;
};

export type Distribution = { id: string; stockLineId: string; item: string; unit: string; quantity: number; recipient: string; programme: string; on: string; by: string };
export type DistributionForm = { stockLineId: string; quantity: number; recipient: string; programme: string; on: string };
export type StockResponse = { lines: StockLine[]; distributions: Distribution[]; changes: StockChange[]; stores: Store[] };

/** The stores the church started with; Burden Bearers › Stores adds and renames them. */
export const STOCK_LOCATIONS = ["Welfare store", "Kitchen pantry", "Main hall store", "Children's church store"];

/* ------------------------------------- Burden Bearers stores, team and stock changes */

export type Store = { id: string; name: string; description: string; active: boolean; lines: number; createdAt: string };
export type StoreForm = { name: string; description: string };

/** Why stock went up or down outside gifts and give-outs. */
export type StockReason = "purchase" | "count" | "correction" | "damaged" | "expired";
export const STOCK_REASON_LABEL: Record<StockReason, string> = {
  purchase: "Bought by the church",
  count: "Found in a stock count",
  correction: "Correcting a mistake",
  damaged: "Damaged or spoiled",
  expired: "Past its date, thrown away",
};
/** Reasons that add stock; the rest take it away (a correction can go either way). */
export const ADDS_STOCK: StockReason[] = ["purchase", "count"];
export const REMOVES_STOCK: StockReason[] = ["damaged", "expired"];
export type StockChange = { id: string; stockLineId: string; item: string; unit: string; change: number; reason: StockReason; note: string; by: string; at: string };
/** A new stock line (bought or found in a count). */
export type NewStockForm = { category: GiveCategory; item: string; unit: string; quantity: number; location: string; expiresOn: string; reason: StockReason; note: string };
/** Add to or take from an existing line, with a reason. */
export type AdjustStockForm = { stockLineId: string; change: number; reason: StockReason; note: string };

/** A walk-in gift recorded by Burden Bearers: it goes straight into stock as received. */
export type WalkInForm = {
  /** A TKP Hub person, when the giver has an account (it then shows in their My Donations). */
  donorId: string | null;
  donorName: string;
  anonymous: boolean;
  category: GiveCategory;
  item: string;
  description: string;
  quantity: number;
  unit: string;
  condition: Condition;
  expiresOn: string;
  location: string;
};

export type BurdenMember = { userId: string; fullName: string; email: string; jobTitle: string | null; active: boolean; addedAt: string; addedBy: string | null; giveOuts: number };
export type BurdenTeam = { items: BurdenMember[]; canManage: boolean; candidates: { id: string; fullName: string; email: string }[] };

/* ------------------------------------------------------ Asset Register intake */

export type Asset = {
  id: string;
  tag: string;
  name: string;
  category: GiveCategory;
  condition: Condition;
  location: string;
  departmentId: string | null;
  departmentName: string | null;
  fundingSource: string;
  maintainedBy: string;
  acquiredOn: string;
  fromOffer: string | null;
  incidents: number;
};

/* ----------------------------------------------------------- incidents (§8.2) */

export type IncidentCategory = "safety" | "facility" | "equipment" | "security" | "theft" | "breakage" | "accident" | "other";
export const INCIDENT_CATEGORY_LABEL: Record<IncidentCategory, string> = {
  safety: "Safety",
  facility: "Facility",
  equipment: "Equipment",
  security: "Security",
  theft: "Theft",
  breakage: "Breakage / Damage",
  accident: "Accident",
  other: "Other",
};
export type Severity = "low" | "medium" | "high" | "critical";
export const SEVERITY_LABEL: Record<Severity, string> = { low: "Low", medium: "Medium", high: "High", critical: "Critical" };
export type IncidentStatus = "new" | "triaged" | "assigned" | "resolved" | "closed";
export const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = { new: "New", triaged: "Triaged", assigned: "Assigned", resolved: "Resolved", closed: "Closed" };

export const FACILITIES = ["Main auditorium", "Fellowship hall", "Children's church", "Church office", "Car park", "Kitchen", "Media room", "Grounds"];

export type IncidentNote = { by: string; at: string; text: string };
export type Incident = {
  id: string;
  ref: string;
  title: string;
  category: IncidentCategory;
  location: string;
  assetId: string | null;
  assetName: string | null;
  severity: Severity;
  description: string;
  photos: string[];
  status: IncidentStatus;
  reportedBy: string;
  departmentId: string | null;
  departmentName: string | null;
  /** Who deals with it: one or more people. */
  assigneeIds: string[];
  assigneeNames: string[];
  notes: IncidentNote[];
  createdAt: string;
  closedAt: string | null;
  mine: boolean;
};
export type IncidentForm = { title: string; category: IncidentCategory; location: string; assetId: string | null; severity: Severity; description: string; photos: string[]; departmentId: string | null };
export type IncidentsList = { items: Incident[]; canTriage: boolean; assignees: { id: string; name: string }[]; assets: { id: string; name: string }[] };

/* -------------------------------------------- calendar and tasks (§8.5) */

export type EntryKind = "task" | "deadline" | "activity";
export const ENTRY_KIND_LABEL: Record<EntryKind, string> = { task: "Task", deadline: "Deadline", activity: "Office activity" };
export type Repeat = "none" | "daily" | "weekly" | "monthly";
export const REPEAT_LABEL: Record<Repeat, string> = { none: "Doesn't repeat", daily: "Every day", weekly: "Every week", monthly: "Every month" };
export type TaskStatus = "open" | "done" | "approved";
export const TASK_STATUS_LABEL: Record<TaskStatus, string> = { open: "To do", done: "Done, waiting for approval", approved: "Approved" };

/** Reminder choices, minutes before. */
export const REMINDER_CHOICES: { minutes: number; label: string }[] = [
  { minutes: 7 * 24 * 60, label: "1 week before" },
  { minutes: 24 * 60, label: "1 day before" },
  { minutes: 60, label: "1 hour before" },
  { minutes: 15, label: "15 minutes before" },
];

export type CalEntry = {
  id: string;
  kind: EntryKind;
  title: string;
  notes: string;
  startsAt: string;
  allDay: boolean;
  assigneeId: string | null;
  assigneeName: string | null;
  departmentId: string | null;
  departmentName: string | null;
  reminders: number[];
  repeat: Repeat;
  status: TaskStatus;
  doneAt: string | null;
  approvedBy: string | null;
  createdBy: string;
  /** Where it came from: the calendar, the task list, or a stock warning. */
  source: "calendar" | "tasks" | "stock";
  canComplete: boolean;
  canApprove: boolean;
  /** Set on tasks from the 2027 tracker: the week or month, the owner as written, the goals and the results. */
  tracker: TaskTracker | null;
  /** Reminders on a date and time the person chose (ISO), as well as the "before" choices. */
  reminderAt: string[];
  /** An open task past its due time (repeating tasks are never overdue). */
  overdue: boolean;
};
export type EntryForm = { kind: EntryKind; title: string; notes: string; startsAt: string; allDay: boolean; assigneeId: string | null; departmentId: string | null; reminders: number[]; reminderAt: string[]; repeat: Repeat };
/** Someone a task can go to; `departmentIds` lets the form list a department's people once the department is chosen. */
export type Assignable = { id: string; name: string; departmentIds: string[] };
export type CalendarResponse = { items: CalEntry[]; people: Assignable[] };
export type TasksResponse = { items: CalEntry[]; people: Assignable[]; scope: "all" | "department" | "mine"; overdue: number };

/* ------------------------------------------------------------------- overview */

export type MgtOverview = {
  waiting: Record<Destination, number>;
  expiring: StockLine[];
  openIncidents: number;
  myTasks: CalEntry[];
  /** Open tasks past their due time that this person does or approves. */
  overdueTasks: number;
  upcoming: CalEntry[];
  areas: Destination[];
};

/* ------------------------------------------------- asset transfers (§8.3) */

export type TransferStatus = "pending" | "approved" | "rejected";
export const TRANSFER_STATUS_LABEL: Record<TransferStatus, string> = { pending: "Waiting for approval", approved: "Approved", rejected: "Turned down" };

export type Transfer = {
  id: string;
  ref: string;
  assetId: string;
  assetName: string;
  assetTag: string;
  fromDepartment: string | null;
  toDepartmentId: string | null;
  toDepartment: string | null;
  fromLocation: string;
  toLocation: string;
  reason: string;
  status: TransferStatus;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  canDecide: boolean;
};
export type TransferForm = { assetId: string; toDepartmentId: string | null; toLocation: string; reason: string };

/* ------------------------------------------------------ asset audit (§8.3) */

export type CheckResult = "found" | "damaged" | "missing" | "other";
/** "Other" lets the checker say something the three don't cover (review, 18 Dec 2026); the note says what. */
export const CHECK_LABEL: Record<CheckResult, string> = { found: "Found, as recorded", damaged: "Found, damaged", missing: "Missing", other: "Other (say what in the note)" };

export type AuditCheck = { assetId: string; tag: string; name: string; location: string; department: string | null; result: CheckResult | null; note: string; checkedBy: string | null; checkedAt: string | null };
export type AssetAudit = {
  id: string;
  name: string;
  deadline: string;
  startedBy: string;
  startedAt: string;
  closedAt: string | null;
  checks: AuditCheck[];
  done: number;
  total: number;
  daysLeft: number;
  overdue: boolean;
};
export type AuditsResponse = { current: AssetAudit | null; past: AssetAudit[]; canRun: boolean; scheduled: ScheduledCheck[] };

/* --------------------------------------------------------- reports (§8.6) */

export type ReportKind = "donations" | "stock" | "giveouts" | "incidents" | "tasks" | "assets" | "audit";
export const REPORT_LABEL: Record<ReportKind, string> = {
  donations: "Gifts received",
  stock: "Burden Bearers stock",
  giveouts: "Give-outs",
  incidents: "Incidents",
  tasks: "Tasks and Completion",
  assets: "Asset Register",
  audit: "Latest asset audit",
};
export const REPORT_ABOUT: Record<ReportKind, string> = {
  donations: "Every gift offered in the period, where it went and what happened to it.",
  stock: "What's in each store now, what came in and what went out.",
  giveouts: "Everything Burden Bearers gave out in the period.",
  incidents: "Incidents reported in the period, by severity and status.",
  tasks: "Tasks due in the period: done, approved, still open.",
  assets: "Every asset, where it is and who looks after it.",
  audit: "The latest asset check: found, damaged and missing.",
};
/** Task counts for the Tasks and Completion charts. */
export type TaskCounts = { approved: number; waiting: number; open: number; overdue: number };
export type ReportResult = {
  kind: ReportKind;
  title: string;
  from: string;
  to: string;
  columns: string[];
  rows: string[][];
  summary: [string, string][];
  /** Tasks report only: the pie (all tasks) and the bars (one per department). */
  charts?: { status: TaskCounts; departments: (TaskCounts & { department: string })[] };
};

export type Frequency = "weekly" | "monthly";
export const FREQUENCY_LABEL: Record<Frequency, string> = { weekly: "Every week", monthly: "Every month" };
export const WEEKDAY_LABEL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export type ReportSchedule = {
  id: string;
  kind: ReportKind;
  frequency: Frequency;
  /** Weekly: 0–6 (Sunday first). Monthly: day of the month, 1–28. */
  day: number;
  hour: number;
  recipients: string[];
  active: boolean;
  nextRun: string;
  lastSent: string | null;
  createdBy: string;
};
export type ScheduleForm = { kind: ReportKind; frequency: Frequency; day: number; hour: number; recipients: string[] };
export type SendLog = { id: string; kind: ReportKind; to: string[]; at: string; by: string; via: "schedule" | "manual" };
export type MgtSchedulesResponse = { items: ReportSchedule[]; log: SendLog[] };

/* ---------------------------------------------------------- announcements */

export type Audience = { kind: "all" | "departments" | "roles"; ids: string[] };
export type Announcement = {
  id: string;
  title: string;
  body: string;
  audience: Audience;
  audienceLabel: string;
  pinned: boolean;
  publishAt: string;
  expiresAt: string | null;
  state: "scheduled" | "live" | "expired";
  author: string;
  createdAt: string;
  read: boolean;
  readCount: number;
  canEdit: boolean;
  attachments: Attachment[];
  /** Also emailed to everyone it's for when it goes live. */
  sendEmail: boolean;
  emailedTo: number | null;
  emailedAt: string | null;
};
/** `body` is formatted text (see lib/richtext). */
export type AnnouncementForm = { title: string; body: string; audience: Audience; pinned: boolean; publishAt: string; expiresAt: string; attachments: Attachment[]; sendEmail: boolean };
export type AnnouncementsResponse = { feed: Announcement[]; manage: Announcement[] | null };

/* ------------------------------------- giving statements and tax receipts (§8.6) */

/** The church's details on statements and receipts. Edited in Admin › Settings. */
export type ChurchDetails = { name: string; address: string; ein: string; email: string; signer: string };

/** The EIN shown until the real one is saved in Settings. */
export const EIN_PLACEHOLDER = "XX-XXXXXXX";

/** Starting values for the church's details. Fictional until TKP sends the real ones. */
export const CHURCH: ChurchDetails = {
  name: "The King's Palace",
  address: "1200 Palace Way, Houston, TX 77002",
  ein: EIN_PLACEHOLDER,
  email: "office@tkp.example",
  signer: "Church Office",
};

export type StatementGift = { ref: string; date: string; item: string; quantity: number; unit: string; condition: Condition; destination: Destination };
export type DonorStatement = {
  donorId: string;
  donor: string;
  email: string;
  year: number;
  gifts: StatementGift[];
  anonymous: number;
  lastSent: string | null;
};
export type StatementsResponse = { year: number; years: number[]; items: DonorStatement[] };
