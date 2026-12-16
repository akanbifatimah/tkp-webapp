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

export type OfferStatus = "offered" | "question" | "accepted" | "declined" | "received";
export const OFFER_STATUS_LABEL: Record<OfferStatus, string> = {
  offered: "Waiting for review",
  question: "Question asked",
  accepted: "Accepted",
  declined: "Declined",
  received: "Received",
};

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
  reviewedBy: string | null;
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
export type StockResponse = { lines: StockLine[]; distributions: Distribution[] };

export const STOCK_LOCATIONS = ["Welfare store", "Kitchen pantry", "Main hall store", "Children's church store"];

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
  assigneeId: string | null;
  assigneeName: string | null;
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
};
export type EntryForm = { kind: EntryKind; title: string; notes: string; startsAt: string; allDay: boolean; assigneeId: string | null; departmentId: string | null; reminders: number[]; repeat: Repeat };
export type CalendarResponse = { items: CalEntry[]; people: { id: string; name: string }[] };
export type TasksResponse = { items: CalEntry[]; people: { id: string; name: string }[]; scope: "all" | "department" | "mine" };

/* ------------------------------------------------------------------- overview */

export type MgtOverview = {
  waiting: Record<Destination, number>;
  expiring: StockLine[];
  openIncidents: number;
  myTasks: CalEntry[];
  upcoming: CalEntry[];
  areas: Destination[];
};
