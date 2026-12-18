import type { Attachment } from "@/lib/attachments";
import type { Audience, CheckResult, Condition, EntryKind, Frequency, GiveCategory, ReportKind, TransferStatus, IncidentCategory, IncidentNote, IncidentStatus, OfferStatus, Repeat, Severity, StockReason, TaskStatus } from "@/features/mgt/mgt-types";
import type { DepartmentStatus, Notification } from "@/features/people/people-types";
import { FACILITIES } from "@/features/mgt/mgt-types";
import type { Permission } from "@/lib/permissions";
import type { TaskTracker } from "@/features/mgt/tracker-types";
import { seedTracker, type MgtImportRecord } from "./tracker";

/**
 * Seed data for user management and TKP Management 360 (PRD Dec 2026). Every
 * name is fictional; dates are relative to page load so the lists look lived-in.
 */

const DAY = 86_400_000;
const at = (days: number, hour = 10, min = 0) => {
  const d = new Date(Date.now() + days * DAY);
  d.setHours(hour, min, 0, 0);
  return d.toISOString();
};
const day = (days: number) => at(days).slice(0, 10);

/* --------------------------------------------------------------- records */

export type TemplateRecord = { id: string; name: string; description: string; permissions: Permission[]; createdAt: string; createdBy: string };

export type DepartmentRecord = {
  id: string;
  name: string;
  description: string;
  status: DepartmentStatus;
  hodId: string | null;
  deputyId: string | null;
  createdAt: string;
  rowVer: number;
};

/** `to` is a person's id, or a permission everyone holding it shares. */
export type NotificationRecord = Omit<Notification, "read"> & { to: string; readBy: string[] };

export type OfferRecord = {
  id: string;
  ref: string;
  category: GiveCategory;
  item: string;
  description: string;
  quantity: number;
  unit: string;
  condition: Condition;
  expiresOn: string | null;
  anonymous: boolean;
  /** Always logged, even when anonymous: the Super Admin alone sees it (§5). */
  donorId: string | null;
  donorName: string;
  forPastor: string | null;
  message: string;
  status: OfferStatus;
  question: string | null;
  answer: string | null;
  declineReason: string | null;
  reviewedById: string | null;
  createdAt: string;
  receivedAt: string | null;
  withdrawReason?: string | null;
  /** A walk-in gift Burden Bearers recorded at the church (not offered through Give an Item). */
  walkIn?: boolean;
};

export type StockRecord = {
  id: string;
  category: GiveCategory;
  item: string;
  unit: string;
  received: number;
  given: number;
  /** Net Adjust stock changes (corrections, write-offs, counts). */
  adjusted?: number;
  location: string;
  expiresOn: string | null;
  fromOffer: string | null;
  updatedAt: string;
  /** The expiry task already raised for this line. */
  expiryTaskId: string | null;
};

export type StoreRecord = { id: string; name: string; description: string; active: boolean; createdAt: string; createdById: string | null };
export type BurdenMemberRecord = { userId: string; active: boolean; addedAt: string; addedById: string | null };
export type StockChangeRecord = { id: string; stockLineId: string; change: number; reason: StockReason; note: string; byId: string; at: string };

export type DistributionRecord = { id: string; stockLineId: string; quantity: number; recipient: string; programme: string; on: string; byId: string };

export type AssetRecord = {
  id: string;
  tag: string;
  name: string;
  category: GiveCategory;
  condition: Condition;
  location: string;
  departmentId: string | null;
  fundingSource: string;
  maintainedBy: string;
  acquiredOn: string;
  fromOffer: string | null;
};

export type IncidentRecord = {
  id: string;
  ref: string;
  title: string;
  category: IncidentCategory;
  location: string;
  assetId: string | null;
  severity: Severity;
  description: string;
  photos: string[];
  status: IncidentStatus;
  reportedById: string;
  departmentId: string | null;
  /** Who deals with it: one or more people (review, 18 Dec 2026). */
  assigneeIds: string[];
  notes: IncidentNote[];
  createdAt: string;
  closedAt: string | null;
};

export type EntryRecord = {
  id: string;
  kind: EntryKind;
  title: string;
  notes: string;
  startsAt: string;
  allDay: boolean;
  assigneeId: string | null;
  departmentId: string | null;
  reminders: number[];
  repeat: Repeat;
  status: TaskStatus;
  doneAt: string | null;
  approvedById: string | null;
  createdById: string;
  source: "calendar" | "tasks" | "stock";
  /** Set on tasks made from the 2027 tracker (weekly, monthly, January readiness). */
  tracker?: TaskTracker;
  /** Reminders on a chosen date and time (ISO). */
  reminderAt?: string[];
  /** Reminders and the overdue alert already sent ("m:60", "at:<iso>", "overdue"), so each goes once. */
  sent?: string[];
};

export type TransferRecord = {
  id: string;
  ref: string;
  assetId: string;
  fromDepartmentId: string | null;
  toDepartmentId: string | null;
  fromLocation: string;
  toLocation: string;
  reason: string;
  status: TransferStatus;
  requestedById: string;
  requestedAt: string;
  decidedById: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
};

export type AuditCheckRecord = { assetId: string; result: CheckResult; note: string; byId: string; at: string };
export type AuditRecord = { id: string; name: string; deadline: string; startedById: string; startedAt: string; closedAt: string | null; deadlineEntryId: string | null; checks: AuditCheckRecord[] };

export type ScheduleRecord = { id: string; kind: ReportKind; frequency: Frequency; day: number; hour: number; recipients: string[]; active: boolean; lastSent: string | null; createdById: string };
export type SendLogRecord = { id: string; kind: ReportKind; to: string[]; at: string; byId: string; via: "schedule" | "manual" };

export type AnnouncementRecord = {
  id: string;
  title: string;
  body: string;
  audience: Audience;
  pinned: boolean;
  publishAt: string;
  expiresAt: string | null;
  authorId: string;
  createdAt: string;
  readBy: string[];
  /** Notifications go out once, when it goes live. */
  notified: boolean;
  attachments?: Attachment[];
  sendEmail?: boolean;
  emailedTo?: number | null;
  emailedAt?: string | null;
};

export type StatementSendRecord = { donorId: string; year: number; at: string; byId: string };

/* ------------------------------------------------------------------ seeds */

const departments = (): DepartmentRecord[] => [
  ["d-office", "Church Office", "Administration, records and the front desk.", null, "u05"],
  ["d-music", "Music", "Choir, band and 168 Hours of Praise.", "u28", null],
  ["d-ushering", "Ushering", "Welcome, seating and order in services.", null, null],
  ["d-media", "Media", "Sound, cameras, streaming and the screens.", null, null],
  ["d-facilities", "Facilities", "Buildings, grounds, vehicles and maintenance.", "u52", "u53"],
  ["d-welfare", "Welfare (Burden Bearers)", "Food, clothes and help for families in need.", null, "u54"],
  ["d-pastoral", "Pastoral", "The pastors and their office.", "u03", "u55"],
  ["d-missions", "Missions", "Outreach and missions partners.", null, null],
  ["d-children", "Children's Church", "Sunday school and the children's programme.", null, null],
].map(([id, name, description, hodId, deputyId], i) => ({
  id: id!,
  name: name!,
  description: description!,
  status: (id === "d-missions" ? "inactive" : "active") as DepartmentStatus,
  hodId: hodId ?? null,
  deputyId: deputyId ?? null,
  createdAt: at(-400 + i * 9),
  rowVer: 1,
}));

const templates = (): TemplateRecord[] => [
  {
    id: "t-welfare",
    name: "Welfare Coordinator",
    description: "Runs Burden Bearers and sees the Pastoral Care gifts.",
    permissions: ["mgt.view", "mgt.burden", "mgt.pastoral", "give.item"],
    createdAt: at(-60),
    createdBy: "u50",
  },
  {
    id: "t-facilities",
    name: "Facilities Lead",
    description: "Assets and incidents for every department.",
    permissions: ["mgt.view", "mgt.assets", "mgt.incidents", "mgt.incidents.report", "give.item"],
    createdAt: at(-35),
    createdBy: "u50",
  },
];

const offers = (): OfferRecord[] => {
  const o = (
    n: number,
    category: GiveCategory,
    item: string,
    quantity: number,
    unit: string,
    donorId: string | null,
    donorName: string,
    extra: Partial<OfferRecord> = {},
  ): OfferRecord => ({
    id: `of-${n}`,
    ref: `GIFT-${String(1040 + n)}`,
    category,
    item,
    description: "",
    quantity,
    unit,
    condition: "good",
    expiresOn: null,
    anonymous: false,
    donorId,
    donorName,
    forPastor: null,
    message: "",
    status: "offered",
    question: null,
    answer: null,
    declineReason: null,
    reviewedById: null,
    createdAt: at(-n, 9 + (n % 8)),
    receivedAt: null,
    ...extra,
  });
  return [
    o(1, "food", "Bags of rice (10 kg)", 6, "bags", "u13", "Caleb Johnson", { condition: "new", expiresOn: day(120), description: "Unopened, from our family's pantry." }),
    o(2, "clothes", "Winter coats, adult sizes", 12, "coats", null, "Mrs Adunni Lawal", { description: "Washed and on hangers." }),
    o(3, "pastoral", "Grocery hamper", 1, "hamper", "u13", "Caleb Johnson", { anonymous: true, forPastor: "Pastor Samuel Bankole (Senior Pastor)", message: "Thank you for the teaching this year.", condition: "new" }),
    o(4, "books", "Children's Bibles", 30, "books", null, "Grace Bookshop", { condition: "new", status: "accepted", reviewedById: "u54" }),
    o(5, "instruments", "Yamaha keyboard (PSR-E473)", 1, "keyboard", "u30", "Sola Adeniran", { description: "Two years old, works well. Has a stand." }),
    o(6, "furniture", "Stackable chairs", 40, "chairs", null, "Okafor & Sons Ltd", { condition: "used", status: "question", question: "Can you deliver them on a weekday?", reviewedById: "u51" }),
    o(7, "food", "Tins of tomatoes", 48, "tins", null, "Anonymous giver", { anonymous: true, donorId: "u06", donorName: "Pastor Ranti Awana", expiresOn: day(4), status: "received", reviewedById: "u54", receivedAt: at(-3) }),
    o(8, "pastoral", "Fuel vouchers", 4, "vouchers", "u04", "Esther Coleman", { forPastor: "Any of our pastors", status: "received", reviewedById: "u55", receivedAt: at(-6), condition: "new" }),
    o(9, "clothes", "School uniforms (ages 6–10)", 15, "sets", null, "Women of Grace fellowship", { status: "received", reviewedById: "u54", receivedAt: at(-8) }),
    o(10, "electronics", "Projector (Epson EB-X51)", 1, "projector", null, "Anonymous giver", { anonymous: true, donorId: "u14", donorName: "Deborah Alade", condition: "good" }),
    o(11, "consumable_other", "Toiletry packs", 50, "packs", "u13", "Caleb Johnson", { condition: "new", status: "declined", declineReason: "We have enough toiletries until March. Thank you!", reviewedById: "u54" }),
    // Received earlier in the year (and last year): the giving statements and tax receipts read these.
    o(40, "food", "Cartons of noodles", 10, "cartons", "u13", "Caleb Johnson", { condition: "new", status: "received", reviewedById: "u54", receivedAt: at(-39) }),
    o(95, "furniture", "Office desk", 1, "desk", "u13", "Caleb Johnson", { status: "received", reviewedById: "u52", receivedAt: at(-93) }),
    o(160, "clothes", "Children's shoes", 20, "pairs", "u13", "Caleb Johnson", { condition: "new", status: "received", reviewedById: "u54", receivedAt: at(-158) }),
    o(250, "books", "Hymn books", 25, "books", "u04", "Esther Coleman", { status: "received", reviewedById: "u54", receivedAt: at(-248) }),
    o(130, "electronics", "Wireless microphones (pair)", 2, "microphones", "u30", "Sola Adeniran", { condition: "new", status: "received", reviewedById: "u52", receivedAt: at(-127) }),
    o(70, "pastoral", "Restaurant vouchers", 2, "vouchers", "u14", "Deborah Alade", { anonymous: true, forPastor: "Pastor Ade Ogunleye", condition: "new", status: "received", reviewedById: "u55", receivedAt: at(-68) }),
    o(200, "food", "Bags of beans", 8, "bags", "u06", "Pastor Ranti Awana", { condition: "new", status: "received", reviewedById: "u54", receivedAt: at(-198) }),
    o(400, "equipment", "Pressure washer", 1, "washer", "u13", "Caleb Johnson", { status: "received", reviewedById: "u52", receivedAt: at(-398) }),
  ];
};

const stock = (): StockRecord[] => [
  { id: "st-1", category: "food", item: "Tins of tomatoes", unit: "tins", received: 48, given: 20, location: "Kitchen pantry", expiresOn: day(4), fromOffer: "of-7", updatedAt: at(-2), expiryTaskId: null },
  { id: "st-2", category: "clothes", item: "School uniforms (ages 6–10)", unit: "sets", received: 15, given: 9, location: "Welfare store", expiresOn: null, fromOffer: "of-9", updatedAt: at(-5), expiryTaskId: null },
  { id: "st-3", category: "food", item: "Bags of beans (5 kg)", unit: "bags", received: 16, adjusted: 4, given: 14, location: "Welfare store", expiresOn: day(60), fromOffer: null, updatedAt: at(-12), expiryTaskId: null },
  { id: "st-4", category: "food", item: "Loaves of bread", unit: "loaves", received: 32, adjusted: -2, given: 26, location: "Kitchen pantry", expiresOn: day(2), fromOffer: null, updatedAt: at(-1), expiryTaskId: null },
  { id: "st-5", category: "books", item: "Devotional booklets", unit: "booklets", received: 200, given: 140, location: "Main hall store", expiresOn: null, fromOffer: null, updatedAt: at(-20), expiryTaskId: null },
];

const stores = (): StoreRecord[] => [
  { id: "sr-1", name: "Welfare store", description: "Clothes, uniforms and dry food for families on the welfare list.", active: true, createdAt: at(-400), createdById: null },
  { id: "sr-2", name: "Kitchen pantry", description: "Food for the fellowship lunch and the Saturday food bank.", active: true, createdAt: at(-400), createdById: null },
  { id: "sr-3", name: "Main hall store", description: "Books, booklets and bulky items.", active: true, createdAt: at(-400), createdById: null },
  { id: "sr-4", name: "Children's church store", description: "Snacks, craft supplies and children's books.", active: true, createdAt: at(-200), createdById: null },
];

/** The burden bearing team: Ronke coordinates; Tunji helps on Saturdays. */
const burdenTeam = (): BurdenMemberRecord[] => [
  { userId: "u54", active: true, addedAt: at(-40), addedById: "u50" },
  { userId: "u53", active: true, addedAt: at(-21), addedById: "u04" },
];

const stockChanges = (): StockChangeRecord[] => [
  { id: "sc-1", stockLineId: "st-3", change: 4, reason: "purchase", note: "Bought for the food bank (receipt with the office).", byId: "u54", at: at(-12) },
  { id: "sc-2", stockLineId: "st-4", change: -2, reason: "damaged", note: "Two loaves had gone mouldy.", byId: "u54", at: at(-1) },
];

const distributions = (): DistributionRecord[] => [
  { id: "ds-1", stockLineId: "st-1", quantity: 20, recipient: "Food bank Saturday", programme: "Saturday food bank", on: day(-2), byId: "u54" },
  { id: "ds-2", stockLineId: "st-2", quantity: 9, recipient: "Families on the welfare list", programme: "Back to school", on: day(-4), byId: "u54" },
  { id: "ds-3", stockLineId: "st-3", quantity: 14, recipient: "Food bank Saturday", programme: "Saturday food bank", on: day(-9), byId: "u54" },
  { id: "ds-4", stockLineId: "st-4", quantity: 26, recipient: "After-service lunch", programme: "Fellowship lunch", on: day(-1), byId: "u54" },
  { id: "ds-5", stockLineId: "st-5", quantity: 140, recipient: "New members' class", programme: "Grow", on: day(-15), byId: "u54" },
];

const assets = (): AssetRecord[] => [
  { id: "as-1", tag: "TKP-AS-0101", name: "Mixing desk (Yamaha MG16XU)", category: "electronics", condition: "good", location: "Media room", departmentId: "d-media", fundingSource: "Building fund", maintainedBy: "SoundPro Services", acquiredOn: day(-700), fromOffer: null },
  { id: "as-2", tag: "TKP-AS-0102", name: "Church bus (Toyota Coaster)", category: "vehicle", condition: "good", location: "Car park", departmentId: "d-facilities", fundingSource: "Special offering 2023", maintainedBy: "Ade Motors", acquiredOn: day(-520), fromOffer: null },
  { id: "as-3", tag: "TKP-AS-0103", name: "Drum kit (Pearl Roadshow)", category: "instruments", condition: "used", location: "Main auditorium", departmentId: "d-music", fundingSource: "Donated", maintainedBy: "Music department", acquiredOn: day(-300), fromOffer: null },
  { id: "as-4", tag: "TKP-AS-0104", name: "Generator (20 kVA)", category: "equipment", condition: "good", location: "Grounds", departmentId: "d-facilities", fundingSource: "General fund", maintainedBy: "PowerGen Ltd", acquiredOn: day(-900), fromOffer: null },
];

const incidents = (): IncidentRecord[] => [
  { id: "in-1", ref: "INC-2031", title: "Water leak above the children's church", category: "facility", location: "Children's church", assetId: null, severity: "high", description: "Water is dripping from the ceiling tiles near the stage after the rain.", photos: [], status: "assigned", reportedById: "u53", departmentId: "d-facilities", assigneeIds: ["u53"], notes: [{ by: "Ngozi Uche", at: at(-1, 11), text: "Plumber booked for Thursday morning." }], createdAt: at(-2, 8), closedAt: null },
  { id: "in-2", ref: "INC-2032", title: "Bass amp stopped working", category: "breakage", location: "Main auditorium", assetId: "as-3", severity: "medium", description: "No sound from the amp during rehearsal. Fuse looks fine.", photos: [], status: "new", reportedById: "u28", departmentId: "d-music", assigneeIds: [], notes: [], createdAt: at(-1, 19), closedAt: null },
  { id: "in-3", ref: "INC-2033", title: "Laptop missing from the media room", category: "theft", location: "Media room", assetId: null, severity: "high", description: "The streaming laptop wasn't in the cupboard on Sunday morning.", photos: [], status: "triaged", reportedById: "u56", departmentId: "d-media", assigneeIds: [], notes: [{ by: "Victor Adeleke", at: at(-3, 14), text: "Checking the door log and the camera footage." }], createdAt: at(-4, 9), closedAt: null },
  { id: "in-4", ref: "INC-2034", title: "Usher slipped on the wet entrance", category: "accident", location: "Main auditorium", assetId: null, severity: "medium", description: "Minor bruise, first aid given. The mat wasn't out.", photos: [], status: "resolved", reportedById: "u31", departmentId: "d-ushering", assigneeIds: ["u52"], notes: [{ by: "Ngozi Uche", at: at(-6, 10), text: "New non-slip mats ordered and placed at both doors." }], createdAt: at(-8, 12), closedAt: null },
  { id: "in-5", ref: "INC-2035", title: "Generator would not start", category: "equipment", location: "Grounds", assetId: "as-4", severity: "critical", description: "Power cut during the Wednesday service; the generator didn't start.", photos: [], status: "closed", reportedById: "u53", departmentId: "d-facilities", assigneeIds: ["u53"], notes: [{ by: "Tunji Bamidele", at: at(-14, 16), text: "Battery replaced by PowerGen. Tested twice." }], createdAt: at(-15, 20), closedAt: at(-13, 9) },
];

const entries = (): EntryRecord[] => {
  const e = (n: number, kind: EntryKind, title: string, days: number, hour: number, extra: Partial<EntryRecord> = {}): EntryRecord => ({
    id: `ce-${n}`,
    kind,
    title,
    notes: "",
    startsAt: at(days, hour),
    allDay: false,
    assigneeId: null,
    departmentId: null,
    reminders: [1440, 60],
    repeat: "none",
    status: "open",
    doneAt: null,
    approvedById: null,
    createdById: "u51",
    source: "calendar",
    ...extra,
  });
  return [
    e(1, "activity", "Staff devotion and weekly huddle", 1, 9, { repeat: "weekly", reminders: [60] }),
    e(2, "task", "Confirm the plumber for the children's church leak", 0, 15, { assigneeId: "u53", departmentId: "d-facilities", source: "tasks" }),
    e(3, "task", "Service the church bus before the Christmas outreach", 3, 10, { assigneeId: "u53", departmentId: "d-facilities" }),
    e(4, "deadline", "Annual audit documents to the auditor", 45, 12, { allDay: true, reminders: [10080, 1440], notes: "Bank statements, asset register and donation records." }),
    e(5, "task", "Count and record the Christmas food hampers", 5, 11, { assigneeId: "u54", departmentId: "d-welfare", source: "tasks" }),
    e(6, "activity", "Christmas carol service rehearsal", 6, 18, { departmentId: "d-music", reminders: [1440] }),
    e(7, "task", "Collect the 2026 giving statements for members", 9, 10, { assigneeId: "u04", departmentId: "d-office" }),
    e(8, "task", "Replace the lights in the fellowship hall", -1, 14, { assigneeId: "u53", departmentId: "d-facilities", status: "done", doneAt: at(-1, 16), source: "tasks" }),
    e(9, "task", "Prepare the welcome packs for new members", -2, 10, { assigneeId: "u06", departmentId: "d-office", status: "approved", doneAt: at(-2, 15), approvedById: "u51", source: "tasks" }),
    e(10, "deadline", "Insurance renewal for the church bus", 20, 9, { allDay: true, departmentId: "d-facilities", reminders: [10080, 1440] }),
    e(11, "task", "Fix the bass amp before Sunday", 2, 17, { assigneeId: "u28", departmentId: "d-music", source: "tasks" }),
    e(12, "activity", "Pastors' monthly meeting", 8, 11, { repeat: "monthly", departmentId: "d-pastoral" }),
  ];
};

/** The asset check's deadline, on the TKP 360 calendar with reminders. */
const auditDeadline = (): EntryRecord => ({
  id: "ce-13",
  kind: "deadline",
  title: "Asset check due: 2026 year-end asset check",
  notes: "Every asset checked and marked found, damaged or missing.",
  startsAt: at(14, 17),
  allDay: true,
  assigneeId: null,
  departmentId: "d-facilities",
  reminders: [10080, 1440],
  repeat: "none",
  status: "open",
  doneAt: null,
  approvedById: null,
  createdById: "u51",
  source: "calendar",
});

const notifications = (): NotificationRecord[] => [
  { id: "nt-1", to: "mgt.burden", kind: "donation", title: "New gift for Burden Bearers", body: "Caleb Johnson offered 6 bags of rice (10 kg).", link: "/go/burden", at: at(-1, 9), readBy: [] },
  { id: "nt-2", to: "mgt.assets", kind: "donation", title: "Durable gift waiting", body: "Sola Adeniran offered a Yamaha keyboard.", link: "/mgt/assets", at: at(-5, 13), readBy: [] },
  { id: "nt-3", to: "mgt.incidents", kind: "incident", title: "Incident reported: Bass amp stopped working", body: "Breakage / Damage · Medium · Main auditorium", link: "/mgt/incidents", at: at(-1, 19), readBy: [] },
  { id: "nt-4", to: "mgt.burden", kind: "stock", title: "Food expiring soon", body: "Loaves of bread expire in 2 days (4 left). A task was added.", link: "/go/burden", at: at(0, 7), readBy: [] },
  { id: "nt-5", to: "people.users", kind: "invite", title: "Invitation expired", body: "Femi Ayodele didn't confirm in 7 days. Resend it from Users.", link: "/people/users?tab=invites", at: at(-4, 10), readBy: [] },
  { id: "nt-6", to: "u53", kind: "task", title: "New task for you", body: "Service the church bus before the Christmas outreach.", link: "/mgt/tasks", at: at(-1, 8), readBy: [] },
  { id: "nt-7", to: "u13", kind: "donation", title: "Thank you for your gift", body: "Burden Bearers accepted your bags of rice. Bring them to the welfare store on Sunday.", link: "/give/mine", at: at(-1, 10), readBy: [] },
];

const transfers = (): TransferRecord[] => [
  { id: "tr-1", ref: "TRF-301", assetId: "as-3", fromDepartmentId: "d-music", toDepartmentId: "d-children", fromLocation: "Main auditorium", toLocation: "Children's church", reason: "The band has a new kit; the children's church wants this one for its worship team.", status: "pending", requestedById: "u28", requestedAt: at(-1, 15), decidedById: null, decidedAt: null, decisionNote: null },
  { id: "tr-2", ref: "TRF-300", assetId: "as-1", fromDepartmentId: "d-music", toDepartmentId: "d-media", fromLocation: "Main auditorium", toLocation: "Media room", reason: "Sound is run from the media room now.", status: "approved", requestedById: "u52", requestedAt: at(-30, 10), decidedById: "u51", decidedAt: at(-29, 9), decisionNote: "Agreed at the staff huddle." },
];

const audits = (): AuditRecord[] => [
  { id: "au-1", name: "2026 year-end asset check", deadline: day(14), startedById: "u51", startedAt: at(-6, 9), closedAt: null, deadlineEntryId: "ce-13", checks: [
    { assetId: "as-2", result: "found", note: "", byId: "u53", at: at(-5, 11) },
    { assetId: "as-4", result: "damaged", note: "Exhaust pipe rusted; PowerGen to quote.", byId: "u53", at: at(-5, 12) },
  ] },
  { id: "au-0", name: "2025 year-end asset check", deadline: day(-370), startedById: "u51", startedAt: at(-390, 9), closedAt: at(-372, 16), deadlineEntryId: null, checks: [
    { assetId: "as-1", result: "found", note: "", byId: "u53", at: at(-380, 10) },
    { assetId: "as-2", result: "found", note: "", byId: "u53", at: at(-380, 11) },
    { assetId: "as-4", result: "found", note: "", byId: "u53", at: at(-379, 10) },
  ] },
];

const schedules = (): ScheduleRecord[] => [
  { id: "rs-1", kind: "stock", frequency: "weekly", day: 1, hour: 8, recipients: ["victor.adeleke@example.com", "ronke.fadipe@example.com"], active: true, lastSent: at(-1, 8), createdById: "u51" },
  { id: "rs-2", kind: "incidents", frequency: "monthly", day: 1, hour: 9, recipients: ["adaeze.okonkwo@example.com", "victor.adeleke@example.com"], active: true, lastSent: at(-15, 9), createdById: "u50" },
  { id: "rs-3", kind: "donations", frequency: "monthly", day: 5, hour: 9, recipients: ["samuel.bankole@example.com"], active: false, lastSent: at(-41, 9), createdById: "u51" },
];

const sendLog = (): SendLogRecord[] => [
  { id: "sl-1", kind: "stock", to: ["victor.adeleke@example.com", "ronke.fadipe@example.com"], at: at(-1, 8), byId: "u51", via: "schedule" },
  { id: "sl-2", kind: "incidents", to: ["adaeze.okonkwo@example.com", "victor.adeleke@example.com"], at: at(-15, 9), byId: "u50", via: "schedule" },
  { id: "sl-3", kind: "tasks", to: ["samuel.bankole@example.com"], at: at(-9, 14), byId: "u51", via: "manual" },
];

const announcements = (): AnnouncementRecord[] => [
  { id: "an-1", title: "Christmas service rota is out", body: "Every department's Christmas Eve and Christmas Day rota is now on the TKP 360 calendar. Please check your slot and tell your HOD by Friday if you can't make it.", audience: { kind: "all", ids: [] }, pinned: true, publishAt: at(-2, 9), expiresAt: at(10, 23), authorId: "u51", createdAt: at(-2, 9), readBy: ["u52"], notified: true },
  { id: "an-2", title: "New non-slip mats at both entrances", body: "After last week's fall, new mats are at both doors. Ushers: please put them out whenever it rains.", audience: { kind: "departments", ids: ["d-ushering", "d-facilities"] }, pinned: false, publishAt: at(-5, 12), expiresAt: null, authorId: "u52", createdAt: at(-5, 12), readBy: [], notified: true },
  { id: "an-3", title: "Office closed for the New Year", body: "The church office is closed from 31 December to 2 January. Urgent building issues: report an incident and the Facilities team will be told.", audience: { kind: "all", ids: [] }, pinned: false, publishAt: at(5, 9), expiresAt: at(18, 9), authorId: "u50", createdAt: at(-1, 16), readBy: [], notified: false },
];

/** Everything for user management and Management 360, rebuilt on every page load (like the rest of the mock). */
export function seedMgt() {
  return {
    templates: templates(),
    departments: departments(),
    notifications: notifications(),
    offers: offers(),
    stock: stock(),
    distributions: distributions(),
    stores: stores(),
    /** The church's places (rooms and grounds), for assets and incidents. Anyone in Management 360 can add one. */
    places: [...FACILITIES],
    burdenTeam: burdenTeam(),
    stockChanges: stockChanges(),
    assets: assets(),
    incidents: incidents(),
    entries: [...entries(), auditDeadline()],
    transfers: transfers(),
    audits: audits(),
    schedules: schedules(),
    sendLog: sendLog(),
    announcements: announcements(),
    statementSends: [] as StatementSendRecord[],
    ...seedTracker(),
    imports: [] as MgtImportRecord[],
    seq: { offer: 1100, incident: 2040, asset: 110, member: 500, transfer: 302 },
  };
}
