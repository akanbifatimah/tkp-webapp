import type { PublishState } from "./publish-types";
/**
 * Events and the programme builder (M10, PRD 5.9, docs/API.md §20).
 * 168 Hours of Praise is the first template: 168 one-hour slots, eight music
 * positions and two cover roles. Times are stored in UTC and shown in the
 * event's time zone (EV-37).
 */

export type EventType = "standard" | "programmed";
export const EVENT_TYPE_LABEL: Record<EventType, string> = { standard: "Standard event", programmed: "Programmed event" };

/** EV-2, EV-15: an event is a Draft until it's published as Internal (staff) or Public. */
export type Visibility = "draft" | "internal" | "public";
export const VISIBILITY_LABEL: Record<Visibility, string> = { draft: "Draft", internal: "Internal", public: "Public" };

export type Place = "in_person" | "online" | "both";
export const PLACE_LABEL: Record<Place, string> = { in_person: "In person", online: "Online", both: "In person and online" };

/** The owning department (EV-2, EV-33): a Department Leader manages their own department's events. */
export const DEPARTMENTS = [
  "Church Administration",
  "Music",
  "Media",
  "Prayer",
  "Youth",
  "Children",
  "Welcome",
  "Hospitality",
  "Ushering",
] as const;
export type Department = (typeof DEPARTMENTS)[number];

/** EV-37: church Central time by default. A short list of the zones TKP's guests and ministers use. */
export const TIME_ZONES = [
  { id: "America/Chicago", label: "Central time (church)" },
  { id: "America/New_York", label: "Eastern time" },
  { id: "America/Denver", label: "Mountain time" },
  { id: "America/Los_Angeles", label: "Pacific time" },
  { id: "Europe/London", label: "UK time" },
  { id: "Africa/Lagos", label: "Nigeria time" },
] as const;
export const zoneLabel = (tz: string) => TIME_ZONES.find((z) => z.id === tz)?.label ?? tz;

/** EV-5 slot types and statuses. */
export type SlotType = "ministration" | "choir" | "family" | "prayer";
export const SLOT_TYPE_LABEL: Record<SlotType, string> = { ministration: "Ministration", choir: "Choir", family: "Family hour", prayer: "Open prayer" };
export type SlotStatus = "open" | "pencilled" | "invited" | "confirmed" | "declined" | "cancelled" | "completed";
export const SLOT_STATUS_LABEL: Record<SlotStatus, string> = {
  open: "Open",
  pencilled: "Pencilled",
  invited: "Invited",
  confirmed: "Confirmed",
  declined: "Declined",
  cancelled: "Cancelled",
  completed: "Completed",
};

/** EV-33: roles on one event, given as grants scoped to the event, some with an expiry (A-3). */
export type GrantRole = "owner" | "programme" | "music" | "duty" | "viewer";
export const GRANT_ROLES: GrantRole[] = ["owner", "programme", "music", "duty", "viewer"];
export const GRANT_LABEL: Record<GrantRole, string> = {
  owner: "Event owner",
  programme: "Programme coordinator",
  music: "Music coordinator",
  duty: "Duty manager",
  viewer: "Event viewer",
};
export const GRANT_SUMMARY: Record<GrantRole, string> = {
  owner: "Changes the event's setup, its team, the programme and the music.",
  programme: "Edits slots, ministers and statuses, and runs imports.",
  music: "Edits bands, positions, line-ups and backup singers.",
  duty: "Runs the live view during their shift. The access ends when the shift does.",
  viewer: "Sees the event and its programme. Changes nothing.",
};

/** EV-8: a music position on the band line-up (eight for 168HOP). Positions are hidden, never deleted. */
export type MusicPosition = { id: string; label: string; hidden: boolean };
/** EV-10: cover roles. 168HOP has a daily choir director and a duty manager. */
export type CoverRoleKind = "choir_director" | "duty_manager" | "custom";
export type CoverRole = { id: string; label: string; kind: CoverRoleKind };

/** EV-14: when and how ministers are asked to confirm. */
export type Channel = "email" | "whatsapp" | "text";
export const CHANNEL_LABEL: Record<Channel, string> = { email: "Email", whatsapp: "WhatsApp", text: "Text message" };
export type ConfirmationSettings = {
  /** Days before the slot the request is sent. */
  askDays: number;
  /** Reminders, in hours before the slot (7 days = 168). */
  reminderHours: number[];
  channels: Channel[];
};
export const REMINDER_CHOICES = [168, 72, 48, 24, 2] as const;
export const reminderLabel = (h: number) => (h % 24 === 0 && h >= 48 ? `${h / 24} days before` : `${h} ${h === 1 ? "hour" : "hours"} before`);

/** EV-13 checks: how many slots in a row before a person is flagged, and how long a minister has to confirm. */
export type ProgrammeRules = { consecutiveLimit: number; unconfirmedDays: number };

/** EV-15, EV-16, PRD 8.4 answers 3 and 4 (suggested defaults until TKP decides). */
export type SharingSettings = {
  audience: "internal" | "public";
  approvalRequired: boolean;
  namesAfterConfirmed: boolean;
  showBand: boolean;
  showBackup: boolean;
};

export type SlotRow = {
  id: string;
  startsAt: string;
  endsAt: string;
  title: string;
  type: SlotType;
  status: SlotStatus;
  isPublic: boolean;
  version: number;
};

/** A programme day in the event's time zone (EV-12 counts per day). */
export type DaySummary = {
  date: string;
  slots: number;
  firstStart: string;
  lastEnd: string;
  byStatus: Partial<Record<SlotStatus, number>>;
  /** Gaps between slots on this day (EV-4: allowed, and flagged). */
  gaps: number;
};

export type Grant = {
  id: string;
  staffId: string;
  name: string;
  role: GrantRole;
  /** May reveal phone numbers and emails (event.contacts.view, logged). */
  contacts: boolean;
  expiresAt: string | null;
  expired: boolean;
  grantedBy: string;
  grantedAt: string;
};

/** A readiness item (EV-13 "feeds the readiness checklist"). Publishing waits until every item is done. */
export type ReadyItem = { id: string; step: SetupStep; label: string; done: boolean };

export type SetupStep = 1 | 2 | 3 | 4 | 5 | 6;
export const SETUP_STEPS: { n: SetupStep; label: string; programmedOnly?: boolean }[] = [
  { n: 1, label: "Basics" },
  { n: 2, label: "Dates and slots" },
  { n: 3, label: "Teams and roles" },
  { n: 4, label: "Audience and sharing" },
  { n: 5, label: "Programme", programmedOnly: true },
  { n: 6, label: "Review" },
];
export const stepsFor = (type: EventType) => SETUP_STEPS.filter((s) => type === "programmed" || !s.programmedOnly).map((s) => (type === "standard" && s.n === 2 ? { ...s, label: "Dates" } : s));

export type Contact = { name: string; email: string; phone: string };

export type EventSummary = {
  id: string;
  name: string;
  type: EventType;
  visibility: Visibility;
  series: string | null;
  edition: number | null;
  department: string;
  startsAt: string | null;
  endsAt: string | null;
  timeZone: string;
  place: Place;
  slots: number;
  setupDone: boolean;
  /** The furthest setup step reached. */
  setupStep: SetupStep;
  ready: { done: number; total: number };
  /** "upcoming", "live" or "past"; null without dates. */
  when: "upcoming" | "live" | "past" | null;
};

export type EventsQuery = { when: "upcoming" | "drafts" | "past" | "all"; q: string; type: "" | EventType };
export type EventsResponse = {
  items: EventSummary[];
  counts: { upcoming: number; drafts: number; past: number; all: number };
  stats: { upcomingSlots: number; next: { id: string; name: string; startsAt: string } | null };
  /** "all" sees every event; "summary" sees totals only (event.view_summary); "mine" sees their events. */
  scope: "all" | "summary" | "mine";
  can: { create: boolean; departments: string[]; directory: boolean };
};

export type EventCan = {
  /** Change the setup (basics, dates, audience, programme rules). */
  edit: boolean;
  /** Add and remove people on the event team. */
  grants: boolean;
  /** Give the Event owner role (only church_admin and system_admin). */
  grantOwner: boolean;
  template: boolean;
  delete: boolean;
  /** Turn off approval before publishing (church_admin and system_admin only). */
  approval: boolean;
};

export type EventDetail = EventSummary & {
  seriesId: string | null;
  description: string;
  cover: string | null;
  venue: string;
  streamUrl: string;
  contact: Contact | null;
  slotMinutes: number;
  positions: MusicPosition[];
  coverRoles: CoverRole[];
  confirmations: ConfirmationSettings;
  rules: ProgrammeRules;
  sharing: SharingSettings;
  service: { id: string; name: string; startsOn: string | null; endsOn: string | null } | null;
  slotList: SlotRow[];
  days: DaySummary[];
  gaps: number;
  readiness: ReadyItem[];
  /** Null for people who see totals only (event.view_summary: no names or phones). */
  grants: Grant[] | null;
  /** People on the team now (shown to totals-only viewers too, without names). */
  teamCount: number;
  history: { at: string; by: string; action: string; note: string | null }[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  everPublished: boolean;
  /** M10 step 5 (EV-15). */
  publish: PublishState;
  summaryOnly: boolean;
  can: EventCan & { publish: boolean; requestPublish: boolean; approve: boolean; unpublish: boolean; programme: boolean; live: boolean };
  options: {
    staff: { id: string; name: string; roles: string }[];
    services: { id: string; name: string; startsOn: string | null; endsOn: string | null; linkedTo: string | null }[];
    series: { id: string; name: string }[];
    departments: string[];
  };
  rowVer: number;
};

export type Template = {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  type: EventType;
  slotMinutes: number;
  slotCount: number;
  positions: string[];
  coverRoles: { label: string; kind: CoverRoleKind }[];
  createdBy: string | null;
};

/* ------------------------------------------------------------ programme (M10 step 2) */

/** EV-6: people in a slot, in order. Ministers don't need accounts. */
export type ParticipantRole = "minister" | "co_minister" | "host";
export const PARTICIPANT_ROLE_LABEL: Record<ParticipantRole, string> = { minister: "Minister", co_minister: "Co-minister", host: "Host" };
export type Participant = {
  id: string;
  personId: string;
  name: string;
  title: string;
  role: ParticipantRole;
  /** Overrides how they're shown (e.g. two names joined with a slash). */
  label: string | null;
  hasContact: boolean;
  /** A youth choir shows a group name only (EV-35). */
  group: boolean;
};
export type ParticipantInput = { personId: string; role: ParticipantRole; label: string | null };

/** EV-13 checks: errors block publishing; flags and notes are shown on the programme. */
export type CheckLevel = "error" | "flag" | "info";
export type CheckKind = "clash" | "consecutive" | "no_contact" | "unconfirmed" | "empty" | "open_prayer" | "gap" | "cover_gap";
export const CHECK_LABEL: Record<CheckKind, string> = {
  clash: "Same person in overlapping slots",
  consecutive: "Too many slots in a row",
  no_contact: "No phone number or email",
  unconfirmed: "Not confirmed yet",
  empty: "Nobody in the slot",
  open_prayer: "Open prayer with nobody named",
  gap: "Gap between slots",
  cover_gap: "Nobody on a cover shift",
};
export type Check = { id: string; level: CheckLevel; kind: CheckKind; slotIds: string[]; personId: string | null; text: string };

export type ProgrammeSlot = SlotRow & {
  participants: Participant[];
  /** The line shown in the programme: labels, or "Title Name", joined with " / ". */
  display: string;
  internalNote: string;
  publicNote: string;
  invitedAt: string | null;
  /** The worst check on this slot. */
  level: CheckLevel | null;
  minutes: number;
  /** M10 step 3: the band, line-up and backup, and who's on cover. */
  music: SlotMusic;
  cover: SlotCover[];
};

export type ProgrammeResponse = {
  event: { id: string; name: string; timeZone: string; slotMinutes: number; visibility: Visibility; consecutiveLimit: number; unconfirmedDays: number; teamCount: number };
  slots: ProgrammeSlot[];
  days: DaySummary[];
  checks: Check[];
  can: { edit: boolean; contacts: boolean; directory: boolean; editDirectory: boolean; music: boolean };
};

export type SlotPatch = Partial<Pick<ProgrammeSlot, "title" | "type" | "status" | "isPublic" | "internalNote" | "publicNote">>;
/** One slot saved: the slot, and the checks and days that depend on it. */
export type SlotSaved = { slot: ProgrammeSlot; checks: Check[]; days: DaySummary[] };
export type BulkResult = { programme: ProgrammeResponse; changed: number; skipped: { id: string; reason: string }[] };

/* ------------------------------------------------------------ directory (EV-7) */

/**
 * Directory tags are a managed list (People Directory › Manage tags). The built-in
 * keys drive behaviour (a "group" can be a youth choir; choir directors and duty
 * managers fill cover shifts) and can be renamed but not deleted.
 */
export type PersonTag = string;
export const BUILT_IN_TAGS = ["minister", "musician", "singer", "choir_director", "duty_manager", "group"] as const;
/** The starting labels; the live list (with any new tags) comes from GET /events/people/lists. */
export const PERSON_TAG_LABEL: Record<string, string> = {
  minister: "Minister",
  musician: "Musician",
  singer: "Singer",
  choir_director: "Choir director",
  duty_manager: "Duty manager",
  group: "Group or choir",
  protocol: "Protocol",
  band: "Band",
  choir_backup: "Choir backup",
};
/** The starting titles (People Directory › Manage titles). A person can have more than one ("Pastor Dr"). */
export const DEFAULT_TITLES = ["Pastor", "Minister", "Evangelist", "Rev", "Bishop", "Dr", "Prof", "Deacon", "Deaconess", "Mr", "Mrs", "Mr and Mrs", "Miss", "Ms", "Bro", "Sis"];
export type DirectoryTag = { key: string; label: string; builtIn: boolean; people: number };
export type DirectoryTitle = { label: string; people: number };
/** GET /events/people/lists */
export type DirectoryLists = { tags: DirectoryTag[]; titles: DirectoryTitle[]; canManage: boolean };
/** Label for a tag key, from the live list when there is one. */
export const tagLabel = (key: string, lists?: DirectoryLists) => lists?.tags.find((t) => t.key === key)?.label ?? PERSON_TAG_LABEL[key] ?? key;

/** F-4: consent per channel, with when and how it was given. */
export type Consent = { given: boolean; at: string | null; source: string | null };
export type DirectoryPerson = {
  id: string;
  name: string;
  /** The titles joined for display ("Pastor Dr"). */
  title: string;
  titles: string[];
  organisation: string;
  country: string;
  notes: string;
  tags: PersonTag[];
  youth: boolean;
  active: boolean;
  /** Masked unless revealed (Reveal is logged). */
  email: string | null;
  phone: string | null;
  hasEmail: boolean;
  hasPhone: boolean;
  consent: Record<Channel, Consent>;
  upcomingSlots: number;
  rowVer: number;
};
export type DirectoryResponse = { items: DirectoryPerson[]; total: number; can: { edit: boolean; reveal: boolean } };
export type PersonInput = {
  name: string;
  /** Older clients send one title as text; `titles` wins when both come. */
  title?: string;
  titles: string[];
  organisation: string;
  email: string;
  phone: string;
  country: string;
  notes: string;
  tags: PersonTag[];
  youth: boolean;
  active: boolean;
  consent: Record<Channel, boolean>;
};
export type Revealed = { email: string | null; phone: string | null };

/** GET /events/templates: what the New event screen needs. */
export type TemplatesResponse = { items: Template[]; series: { id: string; name: string }[]; departments: string[] };

/* ------------------------------------------------------------ inputs */

export type BasicsInput = {
  name: string;
  description: string;
  place: Place;
  venue: string;
  streamUrl: string;
  department: string;
  contact: Contact;
  timeZone: string;
  /** An existing series, or the name of a new one. */
  seriesId: string | null;
  newSeries: string;
  cover: string | null;
};
export type CreateEventInput = BasicsInput & { type: EventType; templateId: string | null };
export type DatesInput = { startsAt: string; endsAt: string };
/** EV-4: generate slots from a start, a length and a count or an end. */
export type SlotPlan = { firstStart: string; slotMinutes: number; count: number | null; until: string | null; replace?: boolean };
export type RolesInput = { positions: MusicPosition[]; coverRoles: CoverRole[] };
export type GrantInput = { staffId: string; role: GrantRole; contacts: boolean; expiresAt: string | null };
export type AudienceInput = { sharing: SharingSettings; serviceId: string | null };
export type ProgrammeInput = { rules: ProgrammeRules; confirmations: ConfirmationSettings };

/* ------------------------------------------------------------ music and cover (M10 step 3) */

/** EV-8: a band's colour always comes with its name and code, never alone (EV-38). */
export type BandColour = "maroon" | "gold" | "blue" | "green" | "orange" | "navy" | "red" | "grey";
export const BAND_COLOURS: { id: BandColour; label: string; hex: string }[] = [
  { id: "maroon", label: "Maroon", hex: "#6e0d12" },
  { id: "gold", label: "Gold", hex: "#b08d22" },
  { id: "blue", label: "Blue", hex: "#2a6f9e" },
  { id: "green", label: "Green", hex: "#2e7d4f" },
  { id: "orange", label: "Orange", hex: "#b2611a" },
  { id: "navy", label: "Navy", hex: "#022448" },
  { id: "red", label: "Red", hex: "#b3382e" },
  { id: "grey", label: "Grey", hex: "#6b5f57" },
];
export type BandIcon = "music" | "mic" | "piano" | "guitar" | "drum" | "star";
export const BAND_ICON_LABEL: Record<BandIcon, string> = { music: "Note", mic: "Microphone", piano: "Piano", guitar: "Guitar", drum: "Drum", star: "Star" };
export type BandRef = { id: string; name: string; code: string; colour: BandColour; icon: BandIcon };
export type Band = BandRef & { label: string; slots: number; version: number };
export type BandInput = { name: string; code: string; colour: BandColour; icon: BandIcon; label: string };

/** EV-8: each position on a slot's line-up is a person, Open (FREE in the workbook) or Not needed (NA). */
export type LineupState = "assigned" | "open" | "not_needed";
export const LINEUP_STATE_LABEL: Record<LineupState, string> = { assigned: "Someone", open: "Open", not_needed: "Not needed" };
/** A name typed in, without a directory entry, until someone links it (EV-8). */
export type NameRef = { personId: string | null; freeText: string | null };
export type LineupCell = NameRef & { positionId: string; state: LineupState; name: string | null };
export type BackupSinger = NameRef & { id: string; name: string };
export type LineupInput = { positionId: string; state: LineupState } & NameRef;

/** A slot on the band formation board. */
export type MusicSlot = {
  id: string;
  startsAt: string;
  endsAt: string;
  type: SlotType;
  status: SlotStatus;
  display: string;
  version: number;
  bandId: string | null;
  /** One cell per position, hidden ones included. */
  lineup: LineupCell[];
  backup: BackupSinger[];
};
export type UnlinkedName = { name: string; uses: number };
export type MusicResponse = {
  event: { id: string; name: string; timeZone: string; showBand: boolean; showBackup: boolean };
  positions: MusicPosition[];
  bands: Band[];
  slots: MusicSlot[];
  days: DaySummary[];
  unlinked: UnlinkedName[];
  can: { edit: boolean; directory: boolean; editDirectory: boolean };
};
export type MusicSaved = { slot: MusicSlot; bands: Band[]; unlinked: UnlinkedName[] };

/** What the programme's slot panel shows about the music and cover (read-only there). */
export type SlotMusic = { band: BandRef | null; lineup: { position: string; text: string }[]; backup: string[] };
export type SlotCover = { role: string; name: string };

/** EV-10: a cover shift spans one or more whole slots. Shifts in one role can't overlap. */
export type CoverShift = NameRef & {
  id: string;
  roleId: string;
  name: string;
  /** Masked unless revealed (logged). */
  phone: string | null;
  hasPhone: boolean;
  /** The phone comes from the directory unless one was typed for the shift. */
  phoneFromDirectory: boolean;
  startsAt: string;
  endsAt: string;
  slots: number;
  version: number;
};
export type CoverGap = { roleId: string; startsAt: string; endsAt: string; slotIds: string[] };
export type CoverResponse = {
  event: { id: string; name: string; timeZone: string };
  roles: CoverRole[];
  shifts: CoverShift[];
  slots: { id: string; startsAt: string; endsAt: string }[];
  days: DaySummary[];
  gaps: CoverGap[];
  can: { edit: boolean; contacts: boolean; directory: boolean; editDirectory: boolean };
};
export type ShiftInput = NameRef & { roleId: string; phone: string; startsAt: string; endsAt: string };
