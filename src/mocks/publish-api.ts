import { zoneDate, zoneRange, zoneWhen } from "@/features/events/event-time";
import type { Channel, EventDetail } from "@/features/events/event-types";
import type { ChangeInput, OutboxKind, PublicProgramme, PublicSlot, PublishInput } from "@/features/events/publish-types";
import { can } from "@/lib/permissions";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { accessTo, getEvent, readiness } from "./event-api";
import { nameOf as refName } from "./music-core";
import type { EventRecord, SlotRecord } from "./seed/events";
import type { StaffRecord } from "./seed/staff";

/**
 * Publishing (M10 step 5, PRD EV-15, EV-16, EV-22; docs/API.md §24): publish
 * now or on a schedule, a publish request that goes to Church Admin when
 * approval is on, unpublish, the public programme's allow-list, the outbox
 * of messages the team is sent, and change control for a published programme.
 */

const ok = <T,>(body: T, status = 200): Result<T> => ({ ok: true, status, body });
const no = (status: number, code: string, message: string, fields?: Record<string, string[]>): Result<never> => ({ ok: false, status, code, message, ...(fields ? { fields } : {}) });
const allowed = (u: StaffRecord, p: Parameters<typeof can>[1]) => u.roles.some((r) => can(r, p));
const staffName = (id: string | null) => (id ? (db.staff.find((s) => s.id === id)?.fullName ?? "Former staff") : "TKP Hub");
const STALE = "Someone else changed this event while you were looking. Reload to see it, then try again.";

/* ======================================================= the outbox (stands in for the notification engine) */

export type OutboxRecord = {
  id: string;
  eventId: string;
  at: string;
  kind: OutboxKind;
  channel: Channel | "in_app";
  toName: string;
  toAddress: string;
  subject: string;
  body: string;
  status: "sent" | "prepared" | "skipped";
  reason: string | null;
  slotId: string | null;
  open: string | null;
};

export function post(r: Omit<OutboxRecord, "id">): OutboxRecord {
  const x = { id: `ob-${crypto.randomUUID().slice(0, 8)}`, ...r };
  db.eventOutbox.unshift(x);
  return x;
}

/** The event's owners and programme coordinators: who hears about declines and changes. */
export function teamOf(e: EventRecord, now: number): StaffRecord[] {
  const ids = new Set(e.grants.filter((g) => (g.role === "owner" || g.role === "programme") && (!g.expiresAt || Date.parse(g.expiresAt) > now)).map((g) => g.staffId));
  return db.staff.filter((s) => ids.has(s.id) && s.isActive);
}

/* ======================================================= publishing (EV-15) */

export const slugOf = (e: EventRecord) => e.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const targetOf = (e: EventRecord) => e.sharing.audience;

/** Who may publish without asking: Church Admin and Tech Admin always; the owner and the department's leader when approval isn't needed. */
export function publishRights(u: StaffRecord, e: EventRecord, now: number) {
  const a = accessTo(u, e, now);
  const admin = allowed(u, "event.publish");
  const needsApproval = targetOf(e) === "public" && e.sharing.approvalRequired;
  return { direct: admin || (a.manages && !needsApproval), request: a.manages && !admin && needsApproval, approve: admin };
}

function apply(e: EventRecord, byId: string | null, at: string, note: string) {
  e.visibility = e.publishTarget ?? targetOf(e);
  e.publishedAt = at;
  e.publishedById = byId;
  e.everPublished = true;
  e.publishAt = null;
  e.publishTarget = null;
  e.updatedAt = at;
  e.rowVer += 1;
  e.history.push({ at, byId, action: e.visibility === "public" ? "Published to the public" : "Published to staff (internal)", note });
}

/** A scheduled publish happens when its time comes (the real backend runs a job; the mock checks on every read). */
export function tickPublishing(now = Date.now()) {
  for (const e of db.events)
    if (e.publishAt && Date.parse(e.publishAt) <= now) {
      const by = e.approval?.state === "approved" ? e.approval.decidedById : e.publishedById;
      apply(e, by, e.publishAt, "As scheduled");
      audit(by, "events.publish", e.id, { after: { visibility: e.visibility, scheduled: "Yes" } });
    }
}

function guard(u: StaffRecord, id: string, rowVer: number | undefined, now: number): { e: EventRecord } | { error: Result<never> } {
  tickPublishing(now);
  const e = db.events.find((x) => x.id === id);
  if (!e) return { error: no(404, "NOT_FOUND", "That event no longer exists.") };
  const a = accessTo(u, e, now);
  if (!a.sees || a.summary) return { error: no(403, "FORBIDDEN", "You don't have access to this.") };
  if (rowVer !== e.rowVer) return { error: no(409, "STALE", STALE) };
  return { e };
}
const detailOf = (u: StaffRecord, e: EventRecord, now: number) => getEvent(u, e.id, now) as Result<EventDetail>;

/** Publish now, or at `publishAt`. Needs every readiness item done. Without the right to publish directly, it becomes a request to Church Admin. */
export function publishEvent(u: StaffRecord, id: string, b: Partial<PublishInput>, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  const r = publishRights(u, e, now);
  if (!r.direct && !r.request) return no(403, "FORBIDDEN", "Only the event's owner, its department's leader or Church Admin can publish it.");
  if (e.visibility !== "draft") return no(409, "ALREADY_PUBLISHED", "This event is already published.");
  const todo = readiness(e, now).filter((x) => !x.done);
  if (todo.length) return no(409, "NOT_READY", "Finish the readiness checklist first.", { readiness: todo.map((x) => x.label) });
  const at = new Date(now).toISOString();
  const when = b.publishAt ? new Date(b.publishAt) : null;
  if (when && Number.isNaN(when.getTime())) return no(422, "VALIDATION_FAILED", "Choose when to publish.", { publishAt: ["Choose when to publish."] });
  if (when && when.getTime() <= now) return no(422, "VALIDATION_FAILED", "Choose a time in the future, or publish now.", { publishAt: ["Choose a time in the future, or publish now."] });
  if (when && e.endsAt && when.toISOString() >= e.endsAt) return no(422, "VALIDATION_FAILED", "That's after the event ends.", { publishAt: ["That's after the event ends."] });
  const target = targetOf(e);

  if (r.request) {
    if (e.approval?.state === "pending") return no(409, "PENDING", "A publish request is already waiting for Church Admin.");
    e.approval = { state: "pending", target, publishAt: when?.toISOString() ?? null, requestedById: u.id, requestedAt: at, decidedById: null, decidedAt: null, note: null };
    e.rowVer += 1;
    e.updatedAt = at;
    e.history.push({ at, byId: u.id, action: `Asked Church Admin to publish ${target === "public" ? "to the public" : "to staff"}`, note: when ? `For ${zoneWhen(when.toISOString(), e.timeZone)}` : null });
    for (const s of db.staff.filter((x) => x.isActive && x.roles.some((role) => can(role, "event.publish")) && x.roles.includes("church_admin")))
      post({ eventId: e.id, at, kind: "approval", channel: "in_app", toName: s.fullName, toAddress: s.email, subject: `Publish request: ${e.name}`, body: `${u.fullName} asked to publish ${e.name} ${target === "public" ? "to the public" : "to staff"}${when ? ` on ${zoneWhen(when.toISOString(), e.timeZone)}` : ""}.`, status: "sent", reason: null, slotId: null, open: null });
    audit(u.id, "events.publish.request", e.id, { after: { target, publishAt: when?.toISOString() ?? "Now" } });
    return detailOf(u, e, now);
  }

  e.approval = null;
  if (when) {
    e.publishAt = when.toISOString();
    e.publishTarget = target;
    e.publishedById = u.id;
    e.rowVer += 1;
    e.updatedAt = at;
    e.history.push({ at, byId: u.id, action: `Scheduled to publish ${target === "public" ? "to the public" : "to staff"}`, note: zoneWhen(e.publishAt, e.timeZone) });
    audit(u.id, "events.publish.schedule", e.id, { after: { target, publishAt: e.publishAt } });
  } else {
    e.publishTarget = target;
    apply(e, u.id, at, "");
    audit(u.id, "events.publish", e.id, { after: { visibility: e.visibility } });
  }
  return detailOf(u, e, now);
}

/** Church Admin approves (publishing now or at the requested time) or declines with a reason. */
export function decideApproval(u: StaffRecord, id: string, b: { approve?: boolean; note?: string; rowVer?: number }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  if (!publishRights(u, e, now).approve) return no(403, "FORBIDDEN", "Only Church Admin can approve publishing.");
  if (e.approval?.state !== "pending") return no(409, "NO_REQUEST", "There's no publish request waiting.");
  const note = (b.note ?? "").trim();
  if (!b.approve && note.length < 3) return no(422, "VALIDATION_FAILED", "Say why, so the team knows what to change.", { note: ["Say why, so the team knows what to change."] });
  const at = new Date(now).toISOString();
  const req = e.approval;
  if (b.approve) {
    const todo = readiness(e, now).filter((x) => !x.done);
    if (todo.length) return no(409, "NOT_READY", "The readiness checklist isn't finished any more.", { readiness: todo.map((x) => x.label) });
    e.approval = { ...req, state: "approved", decidedById: u.id, decidedAt: at, note: note || null };
    e.publishTarget = req.target;
    if (req.publishAt && Date.parse(req.publishAt) > now) {
      e.publishAt = req.publishAt;
      e.rowVer += 1;
      e.history.push({ at, byId: u.id, action: "Approved the publish request", note: `Publishes ${zoneWhen(req.publishAt, e.timeZone)}` });
    } else {
      e.history.push({ at, byId: u.id, action: "Approved the publish request", note: note || null });
      apply(e, u.id, at, "");
    }
  } else {
    e.approval = { ...req, state: "declined", decidedById: u.id, decidedAt: at, note };
    e.rowVer += 1;
    e.history.push({ at, byId: u.id, action: "Declined the publish request", note });
  }
  e.updatedAt = at;
  const asker = db.staff.find((s) => s.id === req.requestedById);
  if (asker)
    post({ eventId: e.id, at, kind: "decision", channel: "in_app", toName: asker.fullName, toAddress: asker.email, subject: `${e.name}: publish request ${b.approve ? "approved" : "declined"}`, body: b.approve ? `${u.fullName} approved publishing ${e.name}.` : `${u.fullName} declined publishing ${e.name}: ${note}`, status: "sent", reason: null, slotId: null, open: null });
  audit(u.id, b.approve ? "events.publish.approve" : "events.publish.decline", e.id, { after: { note: note || "—" } });
  return detailOf(u, e, now);
}

export function cancelSchedule(u: StaffRecord, id: string, b: { rowVer?: number }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  const r = publishRights(u, e, now);
  const mine = e.approval?.state === "pending" && e.approval.requestedById === u.id;
  if (!r.direct && !mine && !r.approve) return no(403, "FORBIDDEN", "You can't change when this event publishes.");
  const at = new Date(now).toISOString();
  if (e.publishAt) {
    e.publishAt = null;
    e.publishTarget = null;
    e.history.push({ at, byId: u.id, action: "Cancelled the scheduled publish", note: null });
  } else if (e.approval?.state === "pending") {
    e.approval = null;
    e.history.push({ at, byId: u.id, action: "Withdrew the publish request", note: null });
  } else return no(409, "NOTHING", "Nothing is scheduled.");
  e.rowVer += 1;
  e.updatedAt = at;
  audit(u.id, "events.publish.cancel", e.id);
  return detailOf(u, e, now);
}

/** Unpublish: back to a draft. It stays "ever published", so it can't be deleted. */
export function unpublishEvent(u: StaffRecord, id: string, b: { rowVer?: number; reason?: string }, now = Date.now()): Result<EventDetail> {
  const g = guard(u, id, b.rowVer, now);
  if ("error" in g) return g.error;
  const e = g.e;
  const r = publishRights(u, e, now);
  if (!r.direct && !r.approve) return no(403, "FORBIDDEN", "Only Church Admin, or the owner when approval isn't needed, can unpublish.");
  if (e.visibility === "draft") return no(409, "NOT_PUBLISHED", "This event isn't published.");
  const reason = (b.reason ?? "").trim();
  if (reason.length < 3) return no(422, "VALIDATION_FAILED", "Say why it's coming down.", { reason: ["Say why it's coming down."] });
  const at = new Date(now).toISOString();
  const was = e.visibility;
  e.visibility = "draft";
  e.approval = null;
  e.rowVer += 1;
  e.updatedAt = at;
  e.history.push({ at, byId: u.id, action: "Unpublished", note: reason });
  audit(u.id, "events.unpublish", e.id, { before: { visibility: was }, after: { visibility: "draft", reason } });
  return detailOf(u, e, now);
}

/** What the event page needs about publishing. */
export function publishStateOf(u: StaffRecord, e: EventRecord, now: number) {
  const r = publishRights(u, e, now);
  return {
    state: {
      target: targetOf(e),
      publishAt: e.publishAt,
      publishedAt: e.publishedAt,
      publishedBy: e.publishedAt ? staffName(e.publishedById) : null,
      approval: e.approval
        ? { state: e.approval.state, target: e.approval.target, publishAt: e.approval.publishAt, requestedBy: staffName(e.approval.requestedById), requestedAt: e.approval.requestedAt, decidedBy: e.approval.decidedById ? staffName(e.approval.decidedById) : null, decidedAt: e.approval.decidedAt, note: e.approval.note }
        : null,
      slug: slugOf(e),
    },
    can: { publish: r.direct, requestPublish: r.request, approve: r.approve, unpublish: r.direct || r.approve },
  };
}

/* ======================================================= the public programme (EV-16) */

const NAMED = new Set(["confirmed", "completed"]);

/** One slot as the public sees it: an allow-list of fields, never contacts, notes or (by default) band and backup names. */
export function publicSlot(e: EventRecord, s: SlotRecord): PublicSlot {
  const showName = s.participants.length > 0 && (!e.sharing.namesAfterConfirmed || NAMED.has(s.status)) && s.status !== "declined";
  let who: string | null = null;
  if (showName) {
    const first = s.participants[0]!;
    // Youth choirs show the group's name only (EV-35); a label stands for the slot.
    who =
      first.label ??
      s.participants
        .map((x) => {
          const p = db.eventPeople.find((y) => y.id === x.personId);
          return p ? (p.youth ? p.name : [p.title, p.name].filter(Boolean).join(" ")) : null;
        })
        .filter(Boolean)
        .join(" / ");
  }
  const band = e.sharing.showBand ? (e.bands.find((b) => b.id === s.bandId)?.name ?? null) : null;
  return {
    id: s.id,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    title: s.title,
    type: s.type,
    who: who || null,
    note: s.publicNote || null,
    band,
    backup: e.sharing.showBackup ? s.backup.map(refName) : null,
    open: !s.participants.length,
  };
}

export function publicProgramme(e: EventRecord, q: { q?: string; day?: string } = {}, now = Date.now()): PublicProgramme {
  const term = (q.q ?? "").trim().toLowerCase();
  const slots = [...e.slots]
    .filter((s) => s.isPublic && s.status !== "cancelled")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map((s) => publicSlot(e, s))
    .filter((s) => (!q.day || zoneDate(s.startsAt, e.timeZone) === q.day) && (!term || `${s.who ?? ""} ${s.title}`.toLowerCase().includes(term)));
  const days = new Map<string, PublicSlot[]>();
  for (const s of slots) days.set(zoneDate(s.startsAt, e.timeZone), [...(days.get(zoneDate(s.startsAt, e.timeZone)) ?? []), s]);
  const live = !!e.startsAt && !!e.endsAt && Date.parse(e.startsAt) <= now && now < Date.parse(e.endsAt);
  return {
    event: { slug: slugOf(e), name: e.name, description: e.description, place: e.place, venue: e.venue, streamUrl: e.streamUrl, timeZone: e.timeZone, startsAt: e.startsAt, endsAt: e.endsAt, live },
    days: [...days.entries()].map(([date, s]) => ({ date, slots: s })),
    maxAge: live ? 30 : 300,
  };
}

/** GET /public/events/{slug}/programme: no sign-in; only a Public event. */
export function getPublicProgramme(slug: string, q: { q?: string; day?: string } = {}, now = Date.now()): Result<PublicProgramme> {
  tickPublishing(now);
  const e = db.events.find((x) => slugOf(x) === slug && x.visibility === "public" && x.type === "programmed");
  if (!e) return no(404, "NOT_FOUND", "That programme isn't published.");
  return ok(publicProgramme(e, q, now));
}

/** The admin's preview of the public programme, before or after publishing. */
export function previewPublic(u: StaffRecord, id: string, now = Date.now()): Result<PublicProgramme> {
  const e = db.events.find((x) => x.id === id);
  if (!e) return no(404, "NOT_FOUND", "That event no longer exists.");
  const a = accessTo(u, e, now);
  if (!a.sees || a.summary) return no(403, "FORBIDDEN", "You don't have access to this.");
  return ok(publicProgramme(e, {}, now));
}

/* ======================================================= change control (EV-22) */

const DAY = 86_400_000;
/** Fields the public or the people in a slot would notice. Internal notes aren't one. */
export const NOTICED = new Set(["title", "type", "status", "isPublic", "publicNote", "people", "times"]);

/**
 * On a published programme, a change the public or the people would notice
 * needs `change`: a reason (always, for a slot starting within 24 hours or
 * in the past), who to tell, or a quiet edit for typos. Returns an error, or
 * a function that sends the notices once the change is saved.
 */
export function changeGate(
  u: StaffRecord,
  e: EventRecord,
  slots: SlotRecord[],
  fields: string[],
  change: Partial<ChangeInput> | undefined,
  now: number,
): { error: Result<never> } | { after: (what: string) => void } {
  if (e.visibility === "draft" || !fields.some((f) => NOTICED.has(f))) return { after: () => {} };
  const soon = slots.some((s) => Date.parse(s.startsAt) < now + DAY);
  if (!change) return { error: no(428, "CHANGE_CONTROL", `${e.name} is published. Say who to tell about this change, or make it a quiet edit.`) };
  const reason = (change.reason ?? "").trim();
  if (soon && reason.length < 3) return { error: no(422, "REASON_NEEDED", "This slot starts within 24 hours (or has passed), so the change needs a reason.", { reason: ["Say why it's changing."] }) };
  const at = new Date(now).toISOString();
  return {
    after: (what: string) => {
      e.history.push({ at, byId: u.id, action: `${change.quiet ? "Quiet edit" : "Changed"}: ${what}`, note: reason || null });
      if (change.quiet) return;
      const notify = new Set(change.notify ?? []);
      const when = slots.map((s) => zoneRange(s.startsAt, s.endsAt, e.timeZone)).join("; ");
      const body = `${e.name}, ${when}: ${what}.${reason ? ` ${reason}` : ""}`;
      if (notify.has("people"))
        for (const s of slots)
          for (const x of s.participants) {
            const p = db.eventPeople.find((y) => y.id === x.personId);
            if (!p) continue;
            const ch: Channel | null = p.consent.email.given && p.email ? "email" : p.consent.whatsapp.given && p.phone ? "whatsapp" : p.consent.text.given && p.phone ? "text" : null;
            post({
              eventId: e.id,
              at,
              kind: "change",
              channel: ch ?? "email",
              toName: [p.title, p.name].filter(Boolean).join(" "),
              toAddress: ch === "email" ? p.email : p.phone,
              subject: `Programme change: ${e.name}`,
              body,
              status: !ch ? "skipped" : ch === "email" ? "sent" : "prepared",
              reason: !ch ? "No consent to contact them, or no contact details" : null,
              slotId: s.id,
              open: null,
            });
          }
      if (notify.has("team"))
        for (const t of teamOf(e, now)) if (t.id !== u.id) post({ eventId: e.id, at, kind: "change", channel: "in_app", toName: t.fullName, toAddress: t.email, subject: `Programme change: ${e.name}`, body, status: "sent", reason: null, slotId: null, open: null });
    },
  };
}
