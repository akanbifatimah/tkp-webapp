import { zoneDate, zoneYear, zoneWhen } from "@/features/events/event-time";
import {
  CHANNEL_LABEL,
  DEPARTMENTS,
  GRANT_LABEL,
  GRANT_ROLES,
  PLACE_LABEL,
  REMINDER_CHOICES,
  TIME_ZONES,
  type AudienceInput,
  type BasicsInput,
  type Channel,
  type CoverRole,
  type CreateEventInput,
  type DatesInput,
  type DaySummary,
  type EventDetail,
  type EventsQuery,
  type EventsResponse,
  type EventSummary,
  type GrantInput,
  type MusicPosition,
  type ProgrammeInput,
  type ReadyItem,
  type RolesInput,
  type SetupStep,
  type SlotPlan,
  type Template,
  type TemplatesResponse,
} from "@/features/events/event-types";
import { can, ROLE_LABEL, type Permission } from "@/lib/permissions";
import { churchDate } from "@/lib/time";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import {
  buildSlots,
  coverFrom,
  DEFAULT_CONFIRMATIONS,
  DEFAULT_RULES,
  DEFAULT_SHARING,
  hopTypeAt,
  HOP_TEMPLATE_ID,
  positionsFrom,
  type EventRecord,
  type PatternSlot,
  type TemplateRecord,
} from "./seed/events";
import type { StaffRecord } from "./seed/staff";
import type { CopyEditionInput, EditionsResponse } from "@/features/events/import-types";
import { checksFor } from "./programme-checks";
import { publishStateOf, tickPublishing } from "./publish-api";

/**
 * The mock Events server (M10 step 1, PRD 5.9 EV-1 to EV-4, EV-33, EV-36,
 * EV-37; docs/API.md §20): event records, the six-step setup wizard that
 * saves as a draft, templates, slot generation and the event team.
 */

const ok = <T,>(body: T, status = 200): Result<T> => ({ ok: true, status, body });
const no = (status: number, code: string, message: string, fields?: Record<string, string[]>): Result<never> => ({ ok: false, status, code, message, ...(fields ? { fields } : {}) });
const allowed = (u: StaffRecord, p: Permission) => u.roles.some((r) => can(r, p));
const FORBIDDEN = "You don't have access to this.";
const GONE = "That event no longer exists.";
const STALE = "Someone else changed this event while you were looking. Reload to see it, then try again.";
const nameOf = (id: string | null) => (id ? (db.staff.find((s) => s.id === id)?.fullName ?? "Former staff") : "TKP Hub");
const find = (id: string) => db.events.find((e) => e.id === id);
export const MAX_SLOTS = 1000;
const MAX_WINDOW_DAYS = 31;

/* ======================================================= access (EV-33) */

const activeGrants = (u: StaffRecord, e: EventRecord, now: number) => e.grants.filter((g) => g.staffId === u.id && (!g.expiresAt || Date.parse(g.expiresAt) > now));
/** A Department Leader manages their own department's events. */
const leadsDept = (u: StaffRecord, e: EventRecord) => allowed(u, "event.create") && !allowed(u, "event.manage") && !!u.department && u.department === e.department;
const sees = (u: StaffRecord, e: EventRecord, now: number) =>
  allowed(u, "events.view") && (allowed(u, "events.all") || allowed(u, "event.view_summary") || activeGrants(u, e, now).length > 0 || leadsDept(u, e));
/** event.view_summary: totals and readiness only, no names or phones. */
const summaryOnly = (u: StaffRecord, e: EventRecord, now: number) => !allowed(u, "events.all") && allowed(u, "event.view_summary") && !activeGrants(u, e, now).length && !leadsDept(u, e);
/** church_admin and system_admin manage every event; an Event owner and the department's leader manage theirs. */
const manages = (u: StaffRecord, e: EventRecord, now: number) => allowed(u, "event.manage") || leadsDept(u, e) || activeGrants(u, e, now).some((g) => g.role === "owner");
const grantsOwner = (u: StaffRecord, e: EventRecord) => allowed(u, "event.manage") || leadsDept(u, e);
/** What one person may do on one event (used by the programme, M10 step 2). */
export function accessTo(u: StaffRecord, e: EventRecord, now: number) {
  const g = activeGrants(u, e, now);
  const m = manages(u, e, now);
  return {
    sees: sees(u, e, now),
    summary: summaryOnly(u, e, now),
    manages: m,
    /** event.schedule.edit: slots, people and statuses. */
    schedule: m || g.some((x) => x.role === "programme"),
    /** event.contacts.view: reveal phone numbers and emails (logged). */
    contacts: allowed(u, "event.manage") || g.some((x) => x.contacts),
    /** event.music.edit: bands, positions, line-ups and backup singers (M10 step 3). */
    music: m || g.some((x) => x.role === "music"),
    /** event.ops: the live view and status changes (duty managers, with an expiring grant; A-3). */
    ops: m || g.some((x) => x.role === "duty" || x.role === "programme"),
    duty: g.some((x) => x.role === "duty"),
  };
}

const anyGrant = (u: StaffRecord, now: number, ok: (role: string, contacts: boolean) => boolean) =>
  db.events.some((e) => activeGrants(u, e, now).some((g) => ok(g.role, g.contacts)));
const isLeader = (u: StaffRecord) => allowed(u, "event.create") && !allowed(u, "event.manage") && !!u.department;
/** The programme directory (EV-7): the admins, Tech Team, department leaders and event teams see it. */
export const directoryAccess = (u: StaffRecord, now = Date.now()) => ({
  view: allowed(u, "events.view") && (allowed(u, "events.all") || allowed(u, "event.manage") || isLeader(u) || anyGrant(u, now, (r) => r !== "viewer" && r !== "duty")),
  edit: allowed(u, "event.manage") || isLeader(u) || anyGrant(u, now, (r) => r === "owner" || r === "programme"),
  reveal: allowed(u, "event.manage") || anyGrant(u, now, (_r, c) => c),
});

const departmentsFor = (u: StaffRecord): string[] => (allowed(u, "event.manage") ? [...DEPARTMENTS] : u.department && allowed(u, "event.create") ? [u.department] : []);

/* ======================================================= views */

const whenOf = (e: EventRecord, now: number): EventSummary["when"] => {
  if (!e.startsAt || !e.endsAt) return null;
  if (Date.parse(e.endsAt) < now) return "past";
  return Date.parse(e.startsAt) <= now ? "live" : "upcoming";
};

const hasOwner = (e: EventRecord, now: number) => e.grants.some((g) => g.role === "owner" && (!g.expiresAt || Date.parse(g.expiresAt) > now));

/** The readiness checklist (EV-13, EV-15): publishing waits until every item is done. */
export function readiness(e: EventRecord, now = Date.now()): ReadyItem[] {
  const c = e.contact;
  const placeOk = (e.place === "online" || !!e.venue.trim()) && (e.place === "in_person" || !!e.streamUrl.trim());
  const items: ReadyItem[] = [
    {
      id: "basics",
      step: 1,
      label: e.place === "in_person" ? "Name, department, venue and who to contact" : e.place === "online" ? "Name, department, stream link and who to contact" : "Name, department, venue, stream link and who to contact",
      done: !!e.name.trim() && !!e.department && !!c?.name.trim() && !!(c.email.trim() || c.phone.trim()) && placeOk,
    },
    e.type === "programmed" ? { id: "slots", step: 2, label: "The programme's slots", done: e.slots.length > 0 } : { id: "dates", step: 2, label: "Start and end", done: !!e.startsAt && !!e.endsAt },
    { id: "owner", step: 3, label: "An event owner on the team", done: hasOwner(e, now) },
  ];
  if (e.type === "programmed") {
    items.push({ id: "music", step: 3, label: "The music positions", done: e.positions.some((p) => !p.hidden) });
    items.push({ id: "service", step: 4, label: "Linked to a service, for the guest form and QR codes", done: !!e.serviceId });
    items.push({ id: "confirm", step: 5, label: "When ministers are asked to confirm", done: e.confirmations.channels.length > 0 && e.confirmations.askDays > 0 });
    // EV-13: an error in the programme checks (someone in two places at once) blocks publishing.
    items.push({ id: "clashes", step: 2, label: "No one booked in two places at once", done: !checksFor(e, now).some((c) => c.level === "error") });
  }
  items.push({ id: "setup", step: 6, label: "Setup finished", done: e.setupDone });
  return items;
}

/** Per-day counts in the event's time zone (EV-12), with gaps flagged (EV-4). */
export function daysOf(e: EventRecord): { days: DaySummary[]; gaps: number } {
  const days = new Map<string, DaySummary>();
  let gaps = 0;
  const slots = [...e.slots].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  slots.forEach((s, i) => {
    const date = zoneDate(s.startsAt, e.timeZone);
    let d = days.get(date);
    if (!d) {
      d = { date, slots: 0, firstStart: s.startsAt, lastEnd: s.endsAt, byStatus: {}, gaps: 0 };
      days.set(date, d);
    }
    d.slots += 1;
    d.lastEnd = s.endsAt;
    d.byStatus[s.status] = (d.byStatus[s.status] ?? 0) + 1;
    const prev = slots[i - 1];
    if (prev && Date.parse(s.startsAt) > Date.parse(prev.endsAt)) {
      d.gaps += 1;
      gaps += 1;
    }
  });
  return { days: [...days.values()], gaps };
}

const seriesName = (id: string | null) => (id ? (db.eventSeries.find((s) => s.id === id)?.name ?? null) : null);
const editionOf = (e: EventRecord) => (e.seriesId && e.startsAt ? zoneYear(e.startsAt, e.timeZone) : null);

function summary(e: EventRecord, now: number): EventSummary {
  const r = readiness(e, now);
  return {
    id: e.id,
    name: e.name,
    type: e.type,
    visibility: e.visibility,
    series: seriesName(e.seriesId),
    edition: editionOf(e),
    department: e.department,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    timeZone: e.timeZone,
    place: e.place,
    slots: e.slots.length,
    setupDone: e.setupDone,
    setupStep: e.setupStep,
    ready: { done: r.filter((x) => x.done).length, total: r.length },
    when: whenOf(e, now),
  };
}

/** Staff who can be put on an event team: active, and able to open Events. */
const teamCandidates = () =>
  db.staff
    .filter((s) => s.isActive && s.roles.some((r) => can(r, "events.view")))
    .map((s) => ({ id: s.id, name: s.fullName, roles: s.roles.map((r) => ROLE_LABEL[r]).join(" + ") }))
    .sort((a, b) => a.name.localeCompare(b.name));

function detail(u: StaffRecord, e: EventRecord, now: number): EventDetail {
  const brief = summaryOnly(u, e, now);
  const { days, gaps } = daysOf(e);
  const svc = e.serviceId ? db.services.find((s) => s.id === e.serviceId) : null;
  const mine = manages(u, e, now);
  return {
    ...summary(e, now),
    seriesId: e.seriesId,
    description: e.description,
    cover: e.cover,
    venue: e.venue,
    streamUrl: e.streamUrl,
    contact: brief ? null : e.contact,
    slotMinutes: e.slotMinutes,
    positions: e.positions,
    coverRoles: e.coverRoles,
    confirmations: e.confirmations,
    rules: e.rules,
    sharing: e.sharing,
    service: svc ? { id: svc.id, name: svc.name, startsOn: svc.startsOn, endsOn: svc.endsOn } : null,
    slotList: e.slots.map(({ internalNote: _n, publicNote: _p, ...s }) => s),
    days,
    gaps,
    readiness: readiness(e, now),
    grants: brief
      ? null
      : e.grants.map((g) => ({
          id: g.id,
          staffId: g.staffId,
          name: nameOf(g.staffId),
          role: g.role,
          contacts: g.contacts,
          expiresAt: g.expiresAt,
          expired: !!g.expiresAt && Date.parse(g.expiresAt) <= now,
          grantedBy: nameOf(g.grantedById),
          grantedAt: g.grantedAt,
        })),
    teamCount: e.grants.filter((g) => !g.expiresAt || Date.parse(g.expiresAt) > now).length,
    history: brief ? [] : [...e.history].reverse().map((h) => ({ at: h.at, by: nameOf(h.byId), action: h.action, note: h.note })),
    createdBy: nameOf(e.createdById),
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    everPublished: e.everPublished,
    publish: publishStateOf(u, e, now).state,
    summaryOnly: brief,
    can: {
      ...publishStateOf(u, e, now).can,
      programme: !brief && e.type === "programmed",
      live: accessTo(u, e, now).ops && !brief && e.type === "programmed",
      edit: mine,
      grants: mine,
      grantOwner: grantsOwner(u, e),
      template: allowed(u, "event.template") && !brief,
      delete: mine && !e.everPublished,
      approval: allowed(u, "event.manage"),
    },
    options: {
      staff: mine ? teamCandidates() : [],
      services: mine
        ? db.services
            .filter((s) => s.kind === "special" && s.active)
            .map((s) => ({ id: s.id, name: s.name, startsOn: s.startsOn, endsOn: s.endsOn, linkedTo: db.events.find((x) => x.serviceId === s.id && x.id !== e.id)?.name ?? null }))
        : [],
      series: db.eventSeries.map((s) => ({ id: s.id, name: s.name })),
      departments: departmentsFor(u),
    },
    rowVer: e.rowVer,
  };
}

/* ======================================================= reads */

export function listEvents(u: StaffRecord, q: Partial<EventsQuery> = {}, now = Date.now()): Result<EventsResponse> {
  if (!allowed(u, "events.view")) return no(403, "FORBIDDEN", FORBIDDEN);
  tickPublishing(now);
  const visible = db.events.filter((e) => sees(u, e, now));
  const isPast = (e: EventRecord) => whenOf(e, now) === "past";
  const isDraft = (e: EventRecord) => e.visibility === "draft" && !isPast(e);
  const isUpcoming = (e: EventRecord) => !isPast(e) && !!e.startsAt;
  const when = q.when ?? "upcoming";
  const term = (q.q ?? "").trim().toLowerCase();
  const items = visible
    .filter((e) => (when === "upcoming" ? isUpcoming(e) : when === "drafts" ? isDraft(e) : when === "past" ? isPast(e) : true))
    .filter((e) => !q.type || e.type === q.type)
    .filter((e) => !term || `${e.name} ${e.department} ${seriesName(e.seriesId) ?? ""}`.toLowerCase().includes(term))
    .sort((a, b) => {
      const da = a.startsAt ?? "9999";
      const dbb = b.startsAt ?? "9999";
      return when === "past" ? dbb.localeCompare(da) : da.localeCompare(dbb);
    })
    .map((e) => summary(e, now));
  const upcoming = visible.filter(isUpcoming).sort((a, b) => a.startsAt!.localeCompare(b.startsAt!));
  const next = upcoming.find((e) => Date.parse(e.startsAt!) > now) ?? null;
  return ok({
    items,
    counts: { upcoming: upcoming.length, drafts: visible.filter(isDraft).length, past: visible.filter(isPast).length, all: visible.length },
    stats: { upcomingSlots: upcoming.reduce((n, e) => n + e.slots.length, 0), next: next ? { id: next.id, name: next.name, startsAt: next.startsAt! } : null },
    scope: allowed(u, "events.all") ? "all" : allowed(u, "event.view_summary") ? "summary" : "mine",
    can: { create: allowed(u, "event.create") && departmentsFor(u).length > 0, departments: departmentsFor(u), directory: directoryAccess(u, now).view },
  });
}

export function getEvent(u: StaffRecord, id: string, now = Date.now()): Result<EventDetail> {
  tickPublishing(now);
  const e = find(id);
  if (!e) return no(404, "NOT_FOUND", GONE);
  if (!sees(u, e, now)) return no(403, "FORBIDDEN", FORBIDDEN);
  return ok(detail(u, e, now));
}

const toTemplate = (t: TemplateRecord): Template => ({
  id: t.id,
  name: t.name,
  description: t.description,
  builtIn: t.builtIn,
  type: t.type,
  slotMinutes: t.slotMinutes,
  slotCount: t.slotCount,
  positions: t.positions,
  coverRoles: t.coverRoles,
  createdBy: t.createdById ? nameOf(t.createdById) : null,
});

/** EV-3: the built-in 168 Hours of Praise template first, then saved ones. */
export function listTemplates(u: StaffRecord): Result<TemplatesResponse> {
  if (!allowed(u, "event.create")) return no(403, "FORBIDDEN", FORBIDDEN);
  return ok({
    items: [...db.eventTemplates].sort((a, b) => Number(b.builtIn) - Number(a.builtIn) || a.name.localeCompare(b.name)).map(toTemplate),
    series: db.eventSeries.map((s) => ({ id: s.id, name: s.name })),
    departments: departmentsFor(u),
  });
}

/* ======================================================= validation */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const digits = (s: string) => s.replace(/\D/g, "");

function checkBasics(u: StaffRecord, b: Partial<BasicsInput>, current: EventRecord | null) {
  const f: Record<string, string[]> = {};
  const name = (b.name ?? "").trim();
  if (name.length < 3) f.name = ["Give the event a name (3 characters or more)."];
  else if (name.length > 80) f.name = ["Keep the name to 80 characters."];
  if ((b.description ?? "").length > 1500) f.description = ["Keep the description to 1,500 characters."];
  if (!b.place || !(b.place in PLACE_LABEL)) f.place = ["Choose where it happens."];
  if ((b.venue ?? "").length > 120) f.venue = ["Keep the venue to 120 characters."];
  const url = (b.streamUrl ?? "").trim();
  if (url && !/^https:\/\/[^\s]+\.[^\s]+$/.test(url)) f.streamUrl = ["Use a full link that starts with https://"];
  const depts = departmentsFor(u);
  const dept = b.department ?? "";
  // A Department Leader keeps their event in their department; an admin may move it.
  if (!DEPARTMENTS.includes(dept as never)) f.department = ["Choose the department that owns it."];
  else if (!depts.includes(dept) && dept !== current?.department) f.department = ["You can only create events for your own department."];
  const c = b.contact ?? { name: "", email: "", phone: "" };
  if (c.name.length > 80) f["contact.name"] = ["Keep the name to 80 characters."];
  if (c.email.trim() && !EMAIL.test(c.email.trim())) f["contact.email"] = ["Enter an email address like name@example.com."];
  if (c.phone.trim() && (digits(c.phone).length < 10 || digits(c.phone).length > 15)) f["contact.phone"] = ["Enter a phone number with its area code."];
  if (!TIME_ZONES.some((z) => z.id === b.timeZone)) f.timeZone = ["Choose a time zone."];
  if (b.seriesId && !db.eventSeries.some((s) => s.id === b.seriesId)) f.seriesId = ["That series no longer exists."];
  const ns = (b.newSeries ?? "").trim();
  if (!b.seriesId && ns && (ns.length < 3 || ns.length > 60)) f.newSeries = ["A series name is 3 to 60 characters."];
  return f;
}

/** One edition per year in a series (EV-1). */
function editionClash(e: Pick<EventRecord, "id" | "seriesId" | "timeZone">, startsAt: string | null): string | null {
  if (!e.seriesId || !startsAt) return null;
  const year = zoneYear(startsAt, e.timeZone);
  const other = db.events.find((x) => x.id !== e.id && x.seriesId === e.seriesId && x.startsAt && zoneYear(x.startsAt, x.timeZone) === year);
  return other ? `${seriesName(e.seriesId)} already has a ${year} edition (${other.name}).` : null;
}

function seriesFor(u: StaffRecord, b: Partial<BasicsInput>): string | null {
  if (b.seriesId) return b.seriesId;
  const ns = (b.newSeries ?? "").trim();
  if (!ns) return null;
  const existing = db.eventSeries.find((s) => s.name.toLowerCase() === ns.toLowerCase());
  if (existing) return existing.id;
  const id = `ser-${crypto.randomUUID().slice(0, 8)}`;
  db.eventSeries.push({ id, name: ns });
  audit(u.id, "events.series", id, { after: { name: ns } });
  return id;
}

const cleanBasics = (b: Partial<BasicsInput>) => ({
  name: (b.name ?? "").trim(),
  description: (b.description ?? "").trim(),
  place: b.place!,
  venue: (b.venue ?? "").trim(),
  streamUrl: (b.streamUrl ?? "").trim(),
  department: b.department!,
  contact: { name: (b.contact?.name ?? "").trim(), email: (b.contact?.email ?? "").trim().toLowerCase(), phone: (b.contact?.phone ?? "").trim() },
  timeZone: b.timeZone!,
  cover: b.cover ?? null,
});

/* ======================================================= mutations */

type Guard = { e: EventRecord } | { error: Result<never> };
function guard(u: StaffRecord, id: string, rowVer: number | undefined, now: number): Guard {
  const e = find(id);
  if (!e) return { error: no(404, "NOT_FOUND", GONE) };
  if (!sees(u, e, now) || !manages(u, e, now)) return { error: no(403, "FORBIDDEN", FORBIDDEN) };
  if (rowVer !== e.rowVer) return { error: no(409, "STALE", STALE) };
  return { e };
}

function touch(u: StaffRecord, e: EventRecord, step: SetupStep, now: number, action: string | null = null, note: string | null = null) {
  e.rowVer += 1;
  e.updatedAt = new Date(now).toISOString();
  // The furthest step reached: the next one opens once this one is saved.
  const next = Math.min(6, step + (e.type === "standard" && step === 4 ? 2 : 1)) as SetupStep;
  if (next > e.setupStep) e.setupStep = next;
  if (action) e.history.push({ at: e.updatedAt, byId: u.id, action, note });
}

/** Keep a linked special service on the event's dates (EV-36): the guest form and the QR check use them. */
function syncService(e: EventRecord) {
  const svc = e.serviceId ? db.services.find((s) => s.id === e.serviceId) : null;
  if (!svc || svc.kind !== "special" || !e.startsAt || !e.endsAt) return;
  svc.startsOn = churchDate(e.startsAt);
  svc.endsOn = churchDate(new Date(Date.parse(e.endsAt) - 1));
  svc.rowVer += 1;
  svc.updatedAt = new Date().toISOString();
}

/** EV-2 step 1, and EV-3: an event starts as a Draft, from a template or blank. */
export function createEvent(u: StaffRecord, b: Partial<CreateEventInput>, now = Date.now()): Result<EventDetail> {
  if (!allowed(u, "event.create") || !departmentsFor(u).length) return no(403, "FORBIDDEN", FORBIDDEN);
  const tpl = b.templateId ? db.eventTemplates.find((t) => t.id === b.templateId) : null;
  if (b.templateId && !tpl) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", { templateId: ["That template no longer exists."] });
  const type = tpl?.type ?? b.type;
  const f = checkBasics(u, b, null);
  if (type !== "standard" && type !== "programmed") f.type = ["Choose the kind of event."];
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  const at = new Date(now).toISOString();
  const id = `evt-${crypto.randomUUID().slice(0, 8)}`;
  const e: EventRecord = {
    id,
    type: type!,
    ...cleanBasics(b),
    visibility: "draft",
    seriesId: seriesFor(u, b),
    startsAt: null,
    endsAt: null,
    slotMinutes: tpl?.slotMinutes ?? 60,
    slots: [],
    positions: tpl ? positionsFrom(tpl.positions, id) : type === "programmed" ? [] : [],
    coverRoles: tpl ? coverFrom(tpl.coverRoles, id) : [],
    bands: [],
    coverShifts: [],
    publishAt: null,
    publishTarget: null,
    publishedAt: null,
    publishedById: null,
    approval: null,
    feeds: [],
    handover: [],
    confirmations: structuredClone(tpl?.confirmations ?? DEFAULT_CONFIRMATIONS),
    rules: { ...(tpl?.rules ?? DEFAULT_RULES) },
    sharing: { ...(tpl?.sharing ?? DEFAULT_SHARING) },
    serviceId: null,
    // Whoever creates the event owns it until they hand it on.
    grants: [{ id: `g-${crypto.randomUUID().slice(0, 8)}`, staffId: u.id, role: "owner", contacts: true, expiresAt: null, grantedById: u.id, grantedAt: at }],
    setupStep: 2,
    setupDone: false,
    everPublished: false,
    templateId: tpl?.id ?? null,
    pattern: tpl?.pattern ?? null,
    createdById: u.id,
    createdAt: at,
    updatedAt: at,
    rowVer: 1,
    history: [{ at, byId: u.id, action: tpl ? `Created from the ${tpl.name} template` : "Created", note: null }],
  };
  db.events.unshift(e);
  audit(u.id, "events.create", id, { after: { name: e.name, type: e.type, template: tpl?.name ?? null } });
  return ok(detail(u, e, now), 201);
}

export function saveBasics(u: StaffRecord, id: string, b: Partial<BasicsInput> & { rowVer?: number }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  const f = checkBasics(u, b, e);
  const clash = !f.seriesId ? editionClash({ ...e, seriesId: b.seriesId ?? null, timeZone: b.timeZone ?? e.timeZone }, e.startsAt) : null;
  if (clash && b.seriesId) f.seriesId = [clash];
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  const before = { name: e.name, department: e.department, place: e.place, timeZone: e.timeZone };
  Object.assign(e, cleanBasics(b));
  e.seriesId = seriesFor(u, b);
  touch(u, e, 1, now);
  audit(u.id, "events.basics", id, { before, after: { name: e.name, department: e.department, place: e.place, timeZone: e.timeZone } });
  return ok(detail(u, e, now));
}

function checkWindow(startsAt: string, endsAt: string): string | null {
  if (Date.parse(endsAt) <= Date.parse(startsAt)) return "End after the start.";
  if (Date.parse(endsAt) - Date.parse(startsAt) > MAX_WINDOW_DAYS * 86_400_000) return `An event runs ${MAX_WINDOW_DAYS} days at most.`;
  return null;
}

/** Step 2 for a standard event: its start and end. */
export function saveDates(u: StaffRecord, id: string, b: Partial<DatesInput> & { rowVer?: number }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  if (e.type !== "standard") return no(409, "PROGRAMMED", "A programmed event's dates come from its slots.");
  const f: Record<string, string[]> = {};
  const s = b.startsAt && !Number.isNaN(Date.parse(b.startsAt)) ? b.startsAt : null;
  const en = b.endsAt && !Number.isNaN(Date.parse(b.endsAt)) ? b.endsAt : null;
  if (!s) f.startsAt = ["Choose when it starts."];
  if (!en) f.endsAt = ["Choose when it ends."];
  if (s && en) {
    const w = checkWindow(s, en);
    if (w) f.endsAt = [w];
    const c = editionClash(e, s);
    if (c) f.startsAt = [c];
  }
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  const before = { startsAt: e.startsAt, endsAt: e.endsAt };
  e.startsAt = new Date(s!).toISOString();
  e.endsAt = new Date(en!).toISOString();
  syncService(e);
  touch(u, e, 2, now);
  audit(u.id, "events.dates", id, { before, after: { startsAt: e.startsAt, endsAt: e.endsAt } });
  return ok(detail(u, e, now));
}

/** How many slots a plan makes (EV-4: a count, or every whole slot up to an end). */
export function slotCount(p: Pick<SlotPlan, "firstStart" | "slotMinutes" | "count" | "until">): number {
  if (p.count != null) return p.count;
  if (!p.until) return 0;
  return Math.floor((Date.parse(p.until) - Date.parse(p.firstStart)) / (p.slotMinutes * 60000));
}

/** EV-4: generate the slots. Replacing slots that already exist needs `replace: true` (the screen asks first). */
export function generateSlots(u: StaffRecord, id: string, b: Partial<SlotPlan> & { rowVer?: number }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  if (e.type !== "programmed") return no(409, "STANDARD", "Only a programmed event has slots.");
  const f: Record<string, string[]> = {};
  const start = b.firstStart && !Number.isNaN(Date.parse(b.firstStart)) ? new Date(b.firstStart).toISOString() : null;
  const mins = Number(b.slotMinutes);
  if (!start) f.firstStart = ["Choose when the first slot starts."];
  if (!Number.isInteger(mins) || mins < 15 || mins > 480) f.slotMinutes = ["A slot is 15 minutes to 8 hours long."];
  const byCount = b.count != null;
  if (byCount === (b.until != null && b.until !== "")) f.count = ["Give either the number of slots or when the last one ends."];
  else if (byCount && (!Number.isInteger(b.count) || b.count! < 1 || b.count! > MAX_SLOTS)) f.count = [`Between 1 and ${MAX_SLOTS.toLocaleString()} slots.`];
  else if (!byCount && start && Number.isFinite(mins) && (Number.isNaN(Date.parse(b.until!)) || Date.parse(b.until!) <= Date.parse(start))) f.until = ["End after the first slot starts."];
  if (!Object.keys(f).length) {
    const n = slotCount({ firstStart: start!, slotMinutes: mins, count: byCount ? b.count! : null, until: byCount ? null : b.until! });
    if (n < 1) f.until = ["That's not long enough for one slot."];
    else if (n > MAX_SLOTS) f.until = [`That makes ${n.toLocaleString()} slots; the most is ${MAX_SLOTS.toLocaleString()}.`];
    else {
      const w = checkWindow(start!, new Date(Date.parse(start!) + n * mins * 60000).toISOString());
      if (w) f[byCount ? "count" : "until"] = [w];
      const c = editionClash(e, start);
      if (c) f.firstStart = [c];
    }
  }
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  if (e.slots.length && !b.replace) return no(409, "SLOTS_EXIST", `This programme already has ${e.slots.length} slots. Confirm to replace them.`);
  const n = slotCount({ firstStart: start!, slotMinutes: mins, count: byCount ? b.count! : null, until: byCount ? null : b.until! });
  const tpl = e.templateId ? db.eventTemplates.find((t) => t.id === e.templateId) : null;
  const pick = (i: number, s: string): PatternSlot =>
    e.pattern?.[i] ?? (tpl?.id === HOP_TEMPLATE_ID ? { title: "", type: hopTypeAt(s, e.timeZone) } : { title: "", type: "ministration" });
  const prefix = `${e.id}-${e.rowVer + 1}`;
  const replaced = e.slots.length;
  e.slots = buildSlots(prefix, start!, mins, n, pick);
  // Cover shifts are tied to slot times, so new slots start without them (EV-10).
  e.coverShifts = [];
  e.slotMinutes = mins;
  e.startsAt = e.slots[0]!.startsAt;
  e.endsAt = e.slots.at(-1)!.endsAt;
  syncService(e);
  touch(u, e, 2, now, replaced ? `Replaced ${replaced} slots with ${n}` : `Generated ${n} slots`);
  audit(u.id, "events.slots", id, { before: { slots: replaced }, after: { slots: n, startsAt: e.startsAt, slotMinutes: mins } });
  return ok(detail(u, e, now));
}

/** Step 3: the music positions (EV-8: add, rename, reorder, hide) and the cover roles (EV-10). */
export function saveRoles(u: StaffRecord, id: string, b: Partial<RolesInput> & { rowVer?: number }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  const f: Record<string, string[]> = {};
  const positions = (b.positions ?? []).map((p) => ({ ...p, label: (p.label ?? "").trim() }));
  const roles = (b.coverRoles ?? []).map((r) => ({ ...r, label: (r.label ?? "").trim() }));
  if (positions.length > 20) f.positions = ["20 music positions at most."];
  positions.forEach((p, i) => {
    if (!p.label) f[`positions.${i}`] = ["Name this position."];
    else if (p.label.length > 40) f[`positions.${i}`] = ["Keep it to 40 characters."];
    else if (positions.findIndex((x) => x.label.toLowerCase() === p.label.toLowerCase()) !== i) f[`positions.${i}`] = ["Two positions have this name. Number them, like Piano 1 and Piano 2."];
  });
  // Positions are hidden, never removed, so line-ups that use them keep their history.
  const dropped = e.positions.filter((p) => !positions.some((x) => x.id === p.id));
  if (dropped.length) f.positions = [`Hide ${dropped.map((p) => p.label).join(", ")} instead of removing it.`];
  if (roles.length > 6) f.coverRoles = ["6 cover roles at most."];
  roles.forEach((r, i) => {
    if (!r.label) f[`coverRoles.${i}`] = ["Name this role."];
    else if (r.label.length > 40) f[`coverRoles.${i}`] = ["Keep it to 40 characters."];
    else if (roles.findIndex((x) => x.label.toLowerCase() === r.label.toLowerCase()) !== i) f[`coverRoles.${i}`] = ["Two cover roles have this name."];
    if (!["choir_director", "duty_manager", "custom"].includes(r.kind)) f[`coverRoles.${i}`] = ["Choose the kind of role."];
  });
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  const before = { positions: e.positions.map((p) => p.label).join(", "), coverRoles: e.coverRoles.map((r) => r.label).join(", ") };
  e.positions = positions.map((p): MusicPosition => ({ id: p.id || `${e.id}-pos-${crypto.randomUUID().slice(0, 6)}`, label: p.label, hidden: !!p.hidden }));
  e.coverRoles = roles.map((r): CoverRole => ({ id: r.id || `${e.id}-cov-${crypto.randomUUID().slice(0, 6)}`, label: r.label, kind: r.kind }));
  touch(u, e, 3, now);
  audit(u.id, "events.roles", id, { before, after: { positions: e.positions.map((p) => p.label + (p.hidden ? " (hidden)" : "")).join(", "), coverRoles: e.coverRoles.map((r) => r.label).join(", ") } });
  return ok(detail(u, e, now));
}

/** EV-33, A-3: put someone on the event team with a role, optionally until a time. */
export function addGrant(u: StaffRecord, id: string, b: Partial<GrantInput> & { rowVer?: number }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  const f: Record<string, string[]> = {};
  const person = db.staff.find((s) => s.id === b.staffId);
  if (!person || !teamCandidates().some((c) => c.id === person.id)) f.staffId = ["Choose someone who can open Events."];
  if (!b.role || !GRANT_ROLES.includes(b.role)) f.role = ["Choose their role on this event."];
  else if (b.role === "owner" && !grantsOwner(u, e)) f.role = ["Only Church Admin or the department's leader can add an event owner."];
  const exp = b.expiresAt ? Date.parse(b.expiresAt) : null;
  if (b.role === "duty" && exp === null) f.expiresAt = ["A duty manager's access needs an end: the end of their last shift plus a little time."];
  else if (exp !== null && (Number.isNaN(exp) || exp <= now)) f.expiresAt = ["Choose a time in the future."];
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  if (e.grants.some((x) => x.staffId === person!.id && x.role === b.role && (!x.expiresAt || Date.parse(x.expiresAt) > now)))
    return no(409, "ALREADY_ON_TEAM", `${person!.fullName} is already ${GRANT_LABEL[b.role!]} on this event.`);
  const grant = {
    id: `g-${crypto.randomUUID().slice(0, 8)}`,
    staffId: person!.id,
    role: b.role!,
    contacts: !!b.contacts,
    expiresAt: exp !== null ? new Date(exp).toISOString() : null,
    grantedById: u.id,
    grantedAt: new Date(now).toISOString(),
  };
  e.grants.push(grant);
  touch(u, e, 3, now, `Added ${person!.fullName} as ${GRANT_LABEL[grant.role]}`, grant.expiresAt ? `Until ${zoneWhen(grant.expiresAt, e.timeZone)}` : null);
  audit(u.id, "events.grant", id, { after: { person: person!.fullName, role: GRANT_LABEL[grant.role], contacts: grant.contacts ? "Yes" : "No", until: grant.expiresAt ?? "No end" } });
  return ok(detail(u, e, now));
}

export function removeGrant(u: StaffRecord, id: string, grantId: string, b: { rowVer?: number }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  const grant = e.grants.find((x) => x.id === grantId);
  if (!grant) return no(404, "NOT_FOUND", "That person is no longer on the team.");
  if (grant.role === "owner" && !grantsOwner(u, e)) return no(403, "FORBIDDEN", "Only Church Admin or the department's leader can remove an event owner.");
  e.grants = e.grants.filter((x) => x.id !== grantId);
  touch(u, e, 3, now, `Removed ${nameOf(grant.staffId)} (${GRANT_LABEL[grant.role]})`);
  audit(u.id, "events.revoke", id, { before: { person: nameOf(grant.staffId), role: GRANT_LABEL[grant.role] } });
  return ok(detail(u, e, now));
}

/** Step 4: who it's for, publishing approval, what the public sees (EV-15, EV-16), and the service link (EV-36). */
export function saveAudience(u: StaffRecord, id: string, b: Partial<AudienceInput> & { rowVer?: number }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  const s = b.sharing;
  const f: Record<string, string[]> = {};
  if (!s || (s.audience !== "internal" && s.audience !== "public")) f.audience = ["Choose who it's for."];
  // PRD 8.4 answer 3: approval stays on for public events unless Church Admin turns it off.
  else if (s.audience === "public" && !s.approvalRequired && !allowed(u, "event.manage")) f.approvalRequired = ["Only Church Admin can publish public events without approval."];
  const svc = b.serviceId ? db.services.find((x) => x.id === b.serviceId) : null;
  if (b.serviceId && (!svc || svc.kind !== "special" || !svc.active)) f.serviceId = ["Choose an active special service."];
  else if (svc) {
    const other = db.events.find((x) => x.id !== e.id && x.serviceId === svc.id);
    if (other) f.serviceId = [`${svc.name} is already linked to ${other.name}.`];
  }
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  const before = { ...e.sharing, service: e.serviceId };
  e.sharing = { audience: s!.audience, approvalRequired: s!.audience === "public" ? !!s!.approvalRequired : false, namesAfterConfirmed: !!s!.namesAfterConfirmed, showBand: !!s!.showBand, showBackup: !!s!.showBackup };
  const linked = (b.serviceId ?? null) !== e.serviceId;
  e.serviceId = b.serviceId ?? null;
  if (linked) syncService(e);
  touch(u, e, 4, now, linked ? (svc ? `Linked to the ${svc.name} service` : "Unlinked the service") : null);
  audit(u.id, "events.audience", id, { before, after: { ...e.sharing, service: e.serviceId } });
  return ok(detail(u, e, now));
}

/** EV-36: create a special service for the event, on its dates, so it shows on the guest form. */
export function createEventService(u: StaffRecord, id: string, b: { rowVer?: number }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  if (e.serviceId) return no(409, "LINKED", "This event is already linked to a service.");
  if (!e.startsAt || !e.endsAt) return no(409, "NO_DATES", e.type === "programmed" ? "Generate the slots first, so the service has dates." : "Add the dates first, so the service has dates.");
  if (db.services.some((s) => s.name.toLowerCase() === e.name.toLowerCase()))
    return no(409, "NAME_TAKEN", `There's already a service called ${e.name}. Link to it instead.`);
  const svcId = `svc-${db.services.length + 1}-${crypto.randomUUID().slice(0, 4)}`;
  db.services.push({
    id: svcId,
    name: e.name,
    shortName: e.name.slice(0, 24),
    kind: "special",
    day: null,
    time: null,
    startsOn: null,
    endsOn: null,
    shortForm: true,
    active: true,
    sortOrder: Math.max(0, ...db.services.map((s) => s.sortOrder)) + 1,
    rowVer: 1,
    updatedAt: new Date(now).toISOString(),
  });
  e.serviceId = svcId;
  syncService(e);
  touch(u, e, 4, now, `Created the ${e.name} service`);
  audit(u.id, "events.service", id, { after: { service: e.name } });
  audit(u.id, "welcome.service.create", svcId, { after: { name: e.name, kind: "special" } });
  return ok(detail(u, e, now));
}

/** Step 5 (programmed): the programme checks (EV-13) and the confirmation timing (EV-14). */
export function saveProgramme(u: StaffRecord, id: string, b: Partial<ProgrammeInput> & { rowVer?: number }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  if (e.type !== "programmed") return no(409, "STANDARD", "Only a programmed event has a programme.");
  const f: Record<string, string[]> = {};
  const r = b.rules;
  const c = b.confirmations;
  const int = (n: unknown, lo: number, hi: number) => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;
  if (!r || !int(r.consecutiveLimit, 1, 24)) f.consecutiveLimit = ["Between 1 and 24 slots."];
  if (!r || !int(r.unconfirmedDays, 1, 60)) f.unconfirmedDays = ["Between 1 and 60 days."];
  if (!c || !int(c.askDays, 1, 90)) f.askDays = ["Between 1 and 90 days before."];
  else if (c.reminderHours.some((h) => !REMINDER_CHOICES.includes(h as never))) f.reminderHours = ["Choose from the reminders listed."];
  else if (c.reminderHours.some((h) => h >= c.askDays * 24)) f.reminderHours = ["A reminder must come after the request is sent."];
  if (!c || !c.channels.length) f.channels = ["Choose at least one way to ask."];
  else if (c.channels.some((x) => !(x in CHANNEL_LABEL))) f.channels = ["Choose from the channels listed."];
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  const before = { ...e.rules, askDays: e.confirmations.askDays, reminders: e.confirmations.reminderHours.join(", "), channels: e.confirmations.channels.join(", ") };
  e.rules = { consecutiveLimit: r!.consecutiveLimit, unconfirmedDays: r!.unconfirmedDays };
  e.confirmations = { askDays: c!.askDays, reminderHours: [...new Set(c!.reminderHours)].sort((a, b2) => b2 - a), channels: [...new Set(c!.channels)] as Channel[] };
  touch(u, e, 5, now);
  audit(u.id, "events.programme", id, { before, after: { ...e.rules, askDays: e.confirmations.askDays, reminders: e.confirmations.reminderHours.join(", "), channels: e.confirmations.channels.join(", ") } });
  return ok(detail(u, e, now));
}

/** Step 6: the setup is finished. It stays a Draft until it's published. */
export function finishSetup(u: StaffRecord, id: string, b: { rowVer?: number }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  const first = !e.setupDone;
  e.setupDone = true;
  touch(u, e, 6, now, first ? "Finished the setup" : null);
  if (first) audit(u.id, "events.finish", id);
  return ok(detail(u, e, now));
}

/** EV-3: church_admin saves any event as a template: its slot pattern, positions, cover roles and settings. */
export function saveTemplate(u: StaffRecord, id: string, b: { name?: string }, now = Date.now()): Result<{ template: Template }> {
  const e = find(id);
  if (!e) return no(404, "NOT_FOUND", GONE);
  if (!sees(u, e, now) || !allowed(u, "event.template")) return no(403, "FORBIDDEN", FORBIDDEN);
  const name = (b.name ?? "").trim();
  if (name.length < 3 || name.length > 60) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", { name: ["A template name is 3 to 60 characters."] });
  if (db.eventTemplates.some((t) => t.name.toLowerCase() === name.toLowerCase())) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", { name: ["There's already a template with this name."] });
  const slots = [...e.slots].sort((a, x) => a.startsAt.localeCompare(x.startsAt));
  const t: TemplateRecord = {
    id: `tpl-${crypto.randomUUID().slice(0, 8)}`,
    name,
    description:
      e.type === "programmed"
        ? `${slots.length} slots of ${e.slotMinutes} minutes, ${e.positions.filter((p) => !p.hidden).length} music positions, from ${e.name}.`
        : `A standard event, from ${e.name}.`,
    builtIn: false,
    type: e.type,
    slotMinutes: e.slotMinutes,
    slotCount: slots.length,
    positions: e.positions.filter((p) => !p.hidden).map((p) => p.label),
    coverRoles: e.coverRoles.map((r) => ({ label: r.label, kind: r.kind })),
    confirmations: structuredClone(e.confirmations),
    rules: { ...e.rules },
    sharing: { ...e.sharing },
    // The slot types and titles, never the people, notes or statuses.
    pattern: slots.length ? slots.map((s) => ({ title: s.title, type: s.type })) : null,
    createdById: u.id,
    createdAt: new Date(now).toISOString(),
  };
  db.eventTemplates.push(t);
  e.history.push({ at: t.createdAt, byId: u.id, action: `Saved as the template “${name}”`, note: null });
  audit(u.id, "events.template", id, { after: { template: name } });
  return ok({ template: toTemplate(t) }, 201);
}

/** A draft that was never published can be deleted (the screen asks first). */
export function deleteEvent(u: StaffRecord, id: string, b: { rowVer?: number }, now = Date.now()): Result<{ deleted: string }> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  if (e.everPublished) return no(409, "PUBLISHED", "This event has been published, so it's kept for the record.");
  db.events = db.events.filter((x) => x.id !== id);
  audit(u.id, "events.delete", id, { before: { name: e.name, slots: e.slots.length } });
  return ok({ deleted: e.name });
}

/* ======================================================= copy from a previous edition (M10 step 4, EV-30) */

/** Earlier programmed events to copy from: the same series first, then any other the user can see. */
export function listEditions(u: StaffRecord, id: string, now = Date.now()): Result<EditionsResponse> {
  const e = find(id);
  if (!e) return no(404, "NOT_FOUND", GONE);
  if (!sees(u, e, now) || !manages(u, e, now)) return no(403, "FORBIDDEN", FORBIDDEN);
  const items = db.events
    .filter((x) => x.id !== e.id && x.type === "programmed" && x.slots.length && sees(u, x, now) && !summaryOnly(u, x, now))
    .sort((a, b) => Number(b.seriesId === e.seriesId && !!e.seriesId) - Number(a.seriesId === e.seriesId && !!e.seriesId) || (b.startsAt ?? "").localeCompare(a.startsAt ?? ""))
    .map((x) => ({
      id: x.id,
      name: x.name,
      startsAt: x.slots[0]!.startsAt,
      endsAt: x.slots.at(-1)!.endsAt,
      slots: x.slots.length,
      people: x.slots.filter((s) => s.participants.length).length,
      bands: x.bands.length,
      shifts: x.coverShifts.length,
    }));
  return ok({ items });
}

/**
 * EV-30: copy the slot structure, music positions, bands and cover roles
 * from an earlier edition, every time moved by one offset so the order of
 * days is kept. With `people`, ministers come over as Pencilled and the
 * line-ups, backup and cover shifts come too. Statuses (confirmations),
 * notes, honorarium and history are never copied.
 */
export function copyEdition(u: StaffRecord, id: string, b: Partial<CopyEditionInput> & { replace?: boolean }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  if (e.type !== "programmed") return no(409, "STANDARD", "Only a programmed event can copy a programme.");
  if (e.everPublished) return no(409, "PUBLISHED", "This event has been published. Copy into a new draft instead.");
  const src = db.events.find((x) => x.id === b.sourceId && x.id !== e.id && x.type === "programmed");
  if (!src || !src.slots.length || !sees(u, src, now) || summaryOnly(u, src, now)) return no(422, "VALIDATION_FAILED", "Choose the edition to copy.", { sourceId: ["Choose the edition to copy."] });
  const start = b.firstStart && !Number.isNaN(Date.parse(b.firstStart)) ? new Date(b.firstStart).toISOString() : null;
  if (!start) return no(422, "VALIDATION_FAILED", "Choose when the first slot starts.", { firstStart: ["Choose when the first slot starts."] });
  const sorted = [...src.slots].sort((x, y) => x.startsAt.localeCompare(y.startsAt));
  const offset = Date.parse(start) - Date.parse(sorted[0]!.startsAt);
  const move = (iso: string) => new Date(Date.parse(iso) + offset).toISOString();
  const clash = editionClash(e, start);
  if (clash) return no(422, "VALIDATION_FAILED", clash, { firstStart: [clash] });
  if (e.slots.length && !b.replace) return no(409, "SLOTS_EXIST", `This programme already has ${e.slots.length} slots. Confirm to replace them.`);
  const people = !!b.people;
  const tag = `${e.id}-c${e.rowVer + 1}`;
  const pos = new Map(src.positions.map((p, i) => [p.id, `${tag}-pos-${i + 1}`]));
  const band = new Map(src.bands.map((x, i) => [x.id, `${tag}-band-${i + 1}`]));
  const role = new Map(src.coverRoles.map((r, i) => [r.id, `${tag}-cov-${i + 1}`]));
  const replaced = e.slots.length;
  e.positions = src.positions.map((p) => ({ ...p, id: pos.get(p.id)! }));
  e.bands = src.bands.map((x) => ({ ...x, id: band.get(x.id)!, version: 1 }));
  e.coverRoles = src.coverRoles.map((r) => ({ ...r, id: role.get(r.id)! }));
  let k = 0;
  e.slots = sorted.map((s) => ({
    id: `${tag}-s${String(++k).padStart(3, "0")}`,
    startsAt: move(s.startsAt),
    endsAt: move(s.endsAt),
    title: s.title,
    type: s.type,
    status: people && s.participants.length ? "pencilled" : "open",
    isPublic: s.isPublic,
    version: 1,
    internalNote: "",
    publicNote: "",
    participants: people ? s.participants.map((x) => ({ ...x, id: `pa-${crypto.randomUUID().slice(0, 8)}` })) : [],
    invitedAt: null,
    bandId: s.bandId ? (band.get(s.bandId) ?? null) : null,
    // Without people, a seat someone had is Open again; Not needed stays.
    lineup: s.lineup.map((c) => (people || c.state !== "assigned" ? { ...c, positionId: pos.get(c.positionId) ?? c.positionId } : { positionId: pos.get(c.positionId) ?? c.positionId, state: "open" as const, personId: null, freeText: null })),
    backup: people ? s.backup.map((x) => ({ ...x, id: `bk-${crypto.randomUUID().slice(0, 8)}` })) : [],
    live: null,
    opsNotes: [],
  }));
  e.coverShifts = people ? src.coverShifts.map((sh) => ({ ...sh, id: `sh-${crypto.randomUUID().slice(0, 8)}`, roleId: role.get(sh.roleId) ?? sh.roleId, startsAt: move(sh.startsAt), endsAt: move(sh.endsAt), version: 1 })) : [];
  e.slotMinutes = src.slotMinutes;
  e.startsAt = e.slots[0]!.startsAt;
  e.endsAt = e.slots.at(-1)!.endsAt;
  syncService(e);
  touch(u, e, 2, now, `Copied ${e.slots.length} slots from ${src.name}${people ? ", with people as Pencilled" : ""}`, replaced ? `Replaced ${replaced} slots` : null);
  audit(u.id, "events.copy", id, { before: { slots: replaced }, after: { from: src.name, slots: e.slots.length, people: people ? "Copied as Pencilled" : "Not copied", startsAt: e.startsAt } });
  return ok(detail(u, e, now));
}
