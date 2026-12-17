import { fromZoneLocal, toZoneLocal } from "@/features/events/event-time";
import { fillHop, fillHopMusic } from "./event-people";
import type {
  BandColour,
  BandIcon,
  ConfirmationSettings,
  Contact,
  CoverRole,
  CoverRoleKind,
  EventType,
  GrantRole,
  LineupState,
  MusicPosition,
  ParticipantRole,
  Place,
  ProgrammeRules,
  SetupStep,
  SharingSettings,
  SlotRow,
  SlotStatus,
  SlotType,
  Visibility,
} from "@/features/events/event-types";

/**
 * Fictional events for M10 (PRD 5.9). 168 Hours of Praise 2026 starts on
 * 24 December 2026 (PRD timing note): 168 one-hour slots from 7 pm Central,
 * ending at 7 pm on New Year's Eve, before the Cross Over Service.
 * Every name and number here is made up.
 */

export type ParticipantRecord = { id: string; personId: string; role: ParticipantRole; label: string | null };
/** EV-8: a name is a directory person or free text (the workbook's way), linked later. */
export type NameRecord = { personId: string | null; freeText: string | null };
export type LineupRecord = NameRecord & { positionId: string; state: LineupState };
export type BackupRecord = NameRecord & { id: string };
export type SlotRecord = SlotRow & {
  internalNote: string;
  publicNote: string;
  participants: ParticipantRecord[];
  invitedAt: string | null;
  /** M10 step 3 (EV-8, EV-9). A position with no record is Open. */
  bandId: string | null;
  lineup: LineupRecord[];
  backup: BackupRecord[];
  /** M10 step 6 (EV-17, EV-21): what the duty manager said about the slot, and their notes on it. */
  live: LiveRecord | null;
  opsNotes: OpsNote[];
};
export type LiveRecord = { state: "started" | "late" | "finished" | "absent"; lateMinutes: number | null; at: string; byId: string };
export type OpsNote = { id: string; at: string; byId: string; text: string };
/** EV-15: a publish request waiting for Church Admin, or decided. */
export type ApprovalRecord = { state: "pending" | "approved" | "declined"; target: "internal" | "public"; publishAt: string | null; requestedById: string; requestedAt: string; decidedById: string | null; decidedAt: string | null; note: string | null };
/** EV-19: a team member's private calendar feed. The token is revocable (stored hashed on a real backend). */
export type FeedRecord = { id: string; staffId: string; token: string; createdAt: string };
export type BandRecord = { id: string; name: string; code: string; colour: BandColour; icon: BandIcon; label: string; version: number };
/** EV-10: phone is "" when it comes from the directory entry. */
export type ShiftRecord = NameRecord & { id: string; roleId: string; phone: string; startsAt: string; endsAt: string; version: number };
export type GrantRecord = { id: string; staffId: string; role: GrantRole; contacts: boolean; expiresAt: string | null; grantedById: string; grantedAt: string };
export type SeriesRecord = { id: string; name: string };
/** A slot in a template: its place in the list, its type and its title. */
export type PatternSlot = { title: string; type: SlotType };

export type EventRecord = {
  id: string;
  type: EventType;
  name: string;
  description: string;
  cover: string | null;
  place: Place;
  venue: string;
  streamUrl: string;
  department: string;
  contact: Contact | null;
  timeZone: string;
  visibility: Visibility;
  seriesId: string | null;
  startsAt: string | null;
  endsAt: string | null;
  slotMinutes: number;
  slots: SlotRecord[];
  positions: MusicPosition[];
  coverRoles: CoverRole[];
  bands: BandRecord[];
  coverShifts: ShiftRecord[];
  confirmations: ConfirmationSettings;
  rules: ProgrammeRules;
  sharing: SharingSettings;
  serviceId: string | null;
  grants: GrantRecord[];
  setupStep: SetupStep;
  setupDone: boolean;
  everPublished: boolean;
  /** M10 step 5 (EV-15): a scheduled publish, who published and when, and a pending approval. */
  publishAt: string | null;
  publishTarget: "internal" | "public" | null;
  publishedAt: string | null;
  publishedById: string | null;
  approval: ApprovalRecord | null;
  feeds: FeedRecord[];
  /** EV-21: notes from one duty manager to the next. */
  handover: OpsNote[];
  templateId: string | null;
  /** From a saved template: slot types and titles in order. */
  pattern: PatternSlot[] | null;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  rowVer: number;
  history: { at: string; byId: string | null; action: string; note: string | null }[];
};

export type TemplateRecord = {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  type: EventType;
  slotMinutes: number;
  slotCount: number;
  positions: string[];
  coverRoles: { label: string; kind: CoverRoleKind }[];
  confirmations: ConfirmationSettings;
  rules: ProgrammeRules;
  sharing: SharingSettings;
  pattern: PatternSlot[] | null;
  createdById: string | null;
  createdAt: string;
};

export const CENTRAL = "America/Chicago";

/** PRD 5.9 default column mapping: the workbook's eight band columns (repeated headers numbered, EV-8). */
export const HOP_POSITIONS = ["Piano 1", "Piano 2", "Bass guitar", "Guitar", "Drums", "G-Drums", "Talking drums", "Omele"];
export const HOP_COVER: { label: string; kind: CoverRoleKind }[] = [
  { label: "Daily choir director", kind: "choir_director" },
  { label: "Duty manager", kind: "duty_manager" },
];
/** EV-14 defaults: ask 21 days before, remind 7 days, 48 hours and 2 hours before. PRD 8.4 answer 8: email plus prepared WhatsApp or text. */
export const DEFAULT_CONFIRMATIONS: ConfirmationSettings = { askDays: 21, reminderHours: [168, 48, 2], channels: ["email", "whatsapp", "text"] };
/** EV-13: more than 3 slots in a row is flagged; a minister not confirmed within 7 days of being asked is flagged. */
export const DEFAULT_RULES: ProgrammeRules = { consecutiveLimit: 3, unconfirmedDays: 7 };
/** EV-15, PRD 8.4 answers 3 and 4: approval on for public events; ministers only, after they confirm. */
export const DEFAULT_SHARING: SharingSettings = { audience: "public", approvalRequired: true, namesAfterConfirmed: true, showBand: false, showBackup: false };

export const HOP_TEMPLATE_ID = "tpl-168";

export const positionsFrom = (labels: string[], prefix: string): MusicPosition[] => labels.map((label, i) => ({ id: `${prefix}-pos-${i + 1}`, label, hidden: false }));
export const coverFrom = (roles: { label: string; kind: CoverRoleKind }[], prefix: string): CoverRole[] => roles.map((r, i) => ({ id: `${prefix}-cov-${i + 1}`, ...r }));

/**
 * The 168HOP day: the 6 am hour is open prayer and the noon hour is the
 * family hour; the rest are ministrations (a fictional pattern).
 */
export function hopTypeAt(startIso: string, tz: string): SlotType {
  const h = Number(toZoneLocal(startIso, tz).slice(11, 13));
  return h === 6 ? "prayer" : h === 12 ? "family" : "ministration";
}

/** EV-4: slots from a start, a length and a count. Stored in UTC; labels come from the time zone. */
export function buildSlots(
  prefix: string,
  firstStart: string,
  minutes: number,
  count: number,
  pick: (i: number, startIso: string) => PatternSlot,
  status: SlotStatus = "open",
): SlotRecord[] {
  const t0 = Date.parse(firstStart);
  return Array.from({ length: count }, (_, i) => {
    const startsAt = new Date(t0 + i * minutes * 60000).toISOString();
    const p = pick(i, startsAt);
    return {
      id: `${prefix}-s${String(i + 1).padStart(3, "0")}`,
      startsAt,
      endsAt: new Date(t0 + (i + 1) * minutes * 60000).toISOString(),
      title: p.title,
      type: p.type,
      status,
      isPublic: true,
      version: 1,
      internalNote: "",
      publicNote: "",
      participants: [],
      invitedAt: null,
      bandId: null,
      lineup: [],
      backup: [],
      live: null,
      opsNotes: [],
    };
  });
}

export const seedTemplates = (): TemplateRecord[] => [
  {
    id: HOP_TEMPLATE_ID,
    name: "168 Hours of Praise",
    description: "168 one-hour slots, the eight music positions, a daily choir director and a duty manager, and the confirmation settings.",
    builtIn: true,
    type: "programmed",
    slotMinutes: 60,
    slotCount: 168,
    positions: HOP_POSITIONS,
    coverRoles: HOP_COVER,
    confirmations: DEFAULT_CONFIRMATIONS,
    rules: DEFAULT_RULES,
    sharing: DEFAULT_SHARING,
    pattern: null,
    createdById: null,
    createdAt: "2026-11-01T15:00:00.000Z",
  },
];

export const seedSeries = (): SeriesRecord[] => [{ id: "ser-168", name: "168 Hours of Praise" }];

const local = (wall: string) => fromZoneLocal(wall, CENTRAL);

export function seedEvents(): EventRecord[] {
  const hop = (id: string, wall: string, status: SlotStatus) => {
    const start = local(wall);
    const slots = buildSlots(id, start, 60, 168, (_i, s) => ({ title: "", type: hopTypeAt(s, CENTRAL) }), status);
    fillHop(id, slots, CENTRAL, status === "completed");
    const music = fillHopMusic(id, slots, CENTRAL, status === "completed");
    return { start, slots, end: slots.at(-1)!.endsAt, ...music };
  };
  const h26 = hop("hop26", "2026-12-24T19:00", "open");
  const h25 = hop("hop25", "2025-12-24T19:00", "completed");
  const powerStart = local("2026-12-11T19:00");
  const power = buildSlots("pn12", powerStart, 60, 3, (i) => [
    { title: "Praise and worship", type: "ministration" as SlotType },
    { title: "The Word", type: "ministration" as SlotType },
    { title: "Prayer", type: "prayer" as SlotType },
  ][i]!);

  // A function, so every event gets its own arrays (no shared bands, shifts or feeds).
  const base = () => ({
    publishAt: null,
    publishTarget: null,
    publishedAt: null,
    publishedById: null,
    approval: null,
    feeds: [] as FeedRecord[],
    handover: [] as OpsNote[],
    bands: [] as BandRecord[],
    coverShifts: [] as ShiftRecord[],
    cover: null,
    streamUrl: "",
    confirmations: { ...DEFAULT_CONFIRMATIONS, reminderHours: [...DEFAULT_CONFIRMATIONS.reminderHours], channels: [...DEFAULT_CONFIRMATIONS.channels] },
    rules: { ...DEFAULT_RULES },
    pattern: null,
    rowVer: 1,
  });
  const hopContact: Contact = { name: "Bisi Coker", email: "music@tkp.example", phone: "(281) 555-0128" };

  return [
    {
      ...base(),
      id: "evt-hop26",
      type: "programmed",
      name: "168 Hours of Praise 2026",
      description: "A week of unbroken praise: 168 hours from Christmas Eve to New Year's Eve, one ministration every hour, day and night.",
      place: "both",
      venue: "TKP main auditorium, Katy",
      streamUrl: "https://live.tkp.example/168",
      department: "Music",
      contact: hopContact,
      timeZone: CENTRAL,
      // Published on 3 Dec, the same day as the 168 Hours of Praise module's roster (seed/hop.ts), so every role reads one status.
      visibility: "public",
      publishedAt: "2026-12-03T16:00:00.000Z",
      publishedById: "u04",
      seriesId: "ser-168",
      startsAt: h26.start,
      endsAt: h26.end,
      slotMinutes: 60,
      slots: h26.slots,
      positions: positionsFrom(HOP_POSITIONS, "hop26"),
      coverRoles: coverFrom(HOP_COVER, "hop26"),
      bands: h26.bands,
      coverShifts: h26.shifts,
      sharing: { ...DEFAULT_SHARING },
      serviceId: "svc-5",
      grants: [
        { id: "g-hop26-1", staffId: "u28", role: "owner", contacts: true, expiresAt: null, grantedById: "u04", grantedAt: "2026-11-02T16:00:00.000Z" },
        { id: "g-hop26-2", staffId: "u29", role: "programme", contacts: true, expiresAt: null, grantedById: "u28", grantedAt: "2026-11-03T16:00:00.000Z" },
        { id: "g-hop26-3", staffId: "u30", role: "music", contacts: false, expiresAt: null, grantedById: "u28", grantedAt: "2026-11-03T16:05:00.000Z" },
        // A duty manager's access ends after the event, plus a buffer (EV-21, A-3).
        { id: "g-hop26-4", staffId: "u31", role: "duty", contacts: false, expiresAt: "2027-01-01T06:00:00.000Z", grantedById: "u28", grantedAt: "2026-11-04T16:00:00.000Z" },
      ],
      setupStep: 6,
      setupDone: true,
      everPublished: true,
      templateId: HOP_TEMPLATE_ID,
      createdById: "u04",
      createdAt: "2026-11-02T15:30:00.000Z",
      updatedAt: "2026-11-20T18:00:00.000Z",
      history: [
        { at: "2026-11-02T15:30:00.000Z", byId: "u04", action: "Created from the 168 Hours of Praise template", note: null },
        { at: "2026-11-02T15:42:00.000Z", byId: "u04", action: "Generated 168 slots", note: null },
        { at: "2026-11-02T16:00:00.000Z", byId: "u04", action: "Added Bisi Coker as Event owner", note: null },
        { at: "2026-11-20T18:00:00.000Z", byId: "u28", action: "Finished the setup", note: null },
        { at: "2026-12-03T16:00:00.000Z", byId: "u04", action: "Published to the public calendar", note: null },
      ],
    },
    {
      ...base(),
      id: "evt-hop25",
      type: "programmed",
      name: "168 Hours of Praise 2025",
      description: "Last year's edition: 168 hours of praise from Christmas Eve 2025.",
      place: "both",
      venue: "TKP main auditorium, Katy",
      streamUrl: "https://live.tkp.example/168",
      department: "Music",
      contact: hopContact,
      timeZone: CENTRAL,
      visibility: "public",
      seriesId: "ser-168",
      startsAt: h25.start,
      endsAt: h25.end,
      slotMinutes: 60,
      slots: h25.slots,
      positions: positionsFrom(HOP_POSITIONS, "hop25"),
      coverRoles: coverFrom(HOP_COVER, "hop25"),
      bands: h25.bands,
      coverShifts: h25.shifts,
      sharing: { ...DEFAULT_SHARING },
      serviceId: null,
      grants: [
        { id: "g-hop25-1", staffId: "u28", role: "owner", contacts: true, expiresAt: null, grantedById: "u04", grantedAt: "2025-10-20T16:00:00.000Z" },
        { id: "g-hop25-2", staffId: "u31", role: "duty", contacts: false, expiresAt: "2026-01-01T06:00:00.000Z", grantedById: "u28", grantedAt: "2025-11-04T16:00:00.000Z" },
      ],
      setupStep: 6,
      setupDone: true,
      everPublished: true,
      templateId: HOP_TEMPLATE_ID,
      createdById: "u04",
      createdAt: "2025-10-20T15:00:00.000Z",
      updatedAt: "2026-01-02T15:00:00.000Z",
      history: [
        { at: "2025-10-20T15:00:00.000Z", byId: "u04", action: "Created from the 168 Hours of Praise template", note: null },
        { at: "2025-12-01T15:00:00.000Z", byId: "u04", action: "Published to the public", note: null },
      ],
    },
    {
      ...base(),
      id: "evt-xover26",
      type: "standard",
      name: "Cross Over Service 2026",
      description: "We cross into 2027 together in praise and prayer.",
      place: "both",
      venue: "TKP main auditorium, Katy",
      streamUrl: "https://live.tkp.example/crossover",
      department: "Church Administration",
      contact: { name: "Church office", email: "office@tkp.example", phone: "(281) 555-0100" },
      timeZone: CENTRAL,
      visibility: "internal",
      seriesId: null,
      startsAt: local("2026-12-31T22:00"),
      endsAt: local("2027-01-01T01:00"),
      slotMinutes: 60,
      slots: [],
      positions: [],
      coverRoles: [],
      sharing: { ...DEFAULT_SHARING, audience: "internal" },
      serviceId: "svc-6",
      grants: [{ id: "g-xo-1", staffId: "u04", role: "owner", contacts: true, expiresAt: null, grantedById: "u04", grantedAt: "2026-11-10T16:00:00.000Z" }],
      setupStep: 6,
      setupDone: true,
      everPublished: true,
      templateId: null,
      createdById: "u04",
      createdAt: "2026-11-10T16:00:00.000Z",
      updatedAt: "2026-11-12T16:00:00.000Z",
      history: [
        { at: "2026-11-10T16:00:00.000Z", byId: "u04", action: "Created", note: null },
        { at: "2026-11-12T16:00:00.000Z", byId: "u04", action: "Published to staff", note: null },
      ],
    },
    {
      ...base(),
      id: "evt-power12",
      type: "programmed",
      name: "Power Night: December",
      description: "Three hours of praise, the Word and prayer.",
      place: "in_person",
      venue: "",
      department: "Prayer",
      contact: { name: "Prayer department", email: "", phone: "" },
      timeZone: CENTRAL,
      visibility: "draft",
      seriesId: null,
      startsAt: powerStart,
      endsAt: power.at(-1)!.endsAt,
      slotMinutes: 60,
      slots: power,
      positions: positionsFrom(["Keyboard", "Bass guitar", "Drums"], "pn12"),
      coverRoles: coverFrom([{ label: "Duty manager", kind: "duty_manager" }], "pn12"),
      sharing: { ...DEFAULT_SHARING },
      serviceId: null,
      grants: [],
      setupStep: 3,
      setupDone: false,
      everPublished: false,
      templateId: null,
      createdById: "u04",
      createdAt: "2026-11-24T17:00:00.000Z",
      updatedAt: "2026-11-24T17:20:00.000Z",
      history: [
        { at: "2026-11-24T17:00:00.000Z", byId: "u04", action: "Created", note: null },
        { at: "2026-11-24T17:20:00.000Z", byId: "u04", action: "Generated 3 slots", note: null },
      ],
    },
    {
      ...base(),
      id: "evt-youth27",
      type: "standard",
      name: "Youth Conference 2027",
      description: "",
      place: "in_person",
      venue: "",
      department: "Youth",
      contact: null,
      timeZone: CENTRAL,
      visibility: "draft",
      seriesId: null,
      startsAt: null,
      endsAt: null,
      slotMinutes: 60,
      slots: [],
      positions: [],
      coverRoles: [],
      sharing: { ...DEFAULT_SHARING },
      serviceId: null,
      grants: [],
      setupStep: 2,
      setupDone: false,
      everPublished: false,
      templateId: null,
      createdById: "u04",
      createdAt: "2026-11-25T15:00:00.000Z",
      updatedAt: "2026-11-25T15:00:00.000Z",
      history: [{ at: "2026-11-25T15:00:00.000Z", byId: "u04", action: "Created", note: null }],
    },
    {
      ...base(),
      id: "evt-thanks26",
      type: "standard",
      name: "Thanksgiving Service",
      description: "A morning of thanksgiving, followed by lunch together.",
      place: "in_person",
      venue: "TKP main auditorium, Katy",
      department: "Church Administration",
      contact: { name: "Church office", email: "office@tkp.example", phone: "(281) 555-0100" },
      timeZone: CENTRAL,
      visibility: "public",
      seriesId: null,
      startsAt: local("2026-11-26T10:00"),
      endsAt: local("2026-11-26T12:30"),
      slotMinutes: 60,
      slots: [],
      positions: [],
      coverRoles: [],
      sharing: { ...DEFAULT_SHARING },
      serviceId: null,
      grants: [{ id: "g-th-1", staffId: "u04", role: "owner", contacts: true, expiresAt: null, grantedById: "u04", grantedAt: "2026-11-01T16:00:00.000Z" }],
      setupStep: 6,
      setupDone: true,
      everPublished: true,
      templateId: null,
      createdById: "u04",
      createdAt: "2026-11-01T16:00:00.000Z",
      updatedAt: "2026-11-05T16:00:00.000Z",
      history: [
        { at: "2026-11-01T16:00:00.000Z", byId: "u04", action: "Created", note: null },
        { at: "2026-11-05T16:00:00.000Z", byId: "u04", action: "Published to the public", note: null },
      ],
    },
  ];
}
