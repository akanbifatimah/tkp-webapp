import { zoneRange } from "@/features/events/event-time";
import { PARTICIPANT_ROLE_LABEL } from "@/features/events/event-types";
import type { AskResult, ConfirmationsResponse, ConfirmLink, ConfirmRow, ConfirmStatus, OutboxItem, ReplyVia } from "@/features/events/publish-types";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { accessTo } from "./event-api";
import { nationalPhone } from "./programme-api";
import { post, teamOf, type OutboxRecord } from "./publish-api";
import type { PersonRecord } from "./seed/event-people";
import type { EventRecord, SlotRecord } from "./seed/events";
import type { StaffRecord } from "./seed/staff";
import { channelsOf, type ConfirmationRecord } from "./seed/confirmations";

export type { ConfirmationRecord };

/**
 * Confirmations (M10 step 5, PRD EV-14; docs/API.md §24). A request goes by
 * email with a single-use link that needs no sign-in (Confirm or Can't make
 * it, with a reason). For WhatsApp or text, a prepared message is made for a
 * person to send. Only channels the person agreed to are used (F-4, C-15).
 * Every reply is recorded with its time and channel. A slot is Confirmed when
 * everyone in it has confirmed; one "can't make it" sets it to Declined and
 * alerts the team.
 */

const ok = <T,>(body: T, status = 200): Result<T> => ({ ok: true, status, body });
const no = (status: number, code: string, message: string, fields?: Record<string, string[]>): Result<never> => ({ ok: false, status, code, message, ...(fields ? { fields } : {}) });
const H = 3_600_000;
const DAY = 24 * H;



const nameOf = (p: PersonRecord | undefined) => (p ? [p.title, p.name].filter(Boolean).join(" ") : "Someone removed from the directory");
const staffName = (id: string | null) => (id ? (db.staff.find((s) => s.id === id)?.fullName ?? "Former staff") : null);
const person = (id: string) => db.eventPeople.find((p) => p.id === id);
const linkOf = (token: string) => `/confirm/${token}`;
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 28);
const latest = (eventId: string, slotId: string, personId: string) =>
  db.confirmations.filter((c) => c.eventId === eventId && c.slotId === slotId && c.personId === personId && c.status !== "withdrawn").sort((a, b) => b.askedAt.localeCompare(a.askedAt))[0];
/** Statuses that come before a reply. */
const ASKABLE = new Set(["open", "pencilled", "invited"]);

function load(u: StaffRecord, id: string, now: number, edit: boolean): { e: EventRecord; a: ReturnType<typeof accessTo> } | { error: Result<never> } {
  const e = db.events.find((x) => x.id === id);
  if (!e) return { error: no(404, "NOT_FOUND", "That event no longer exists.") };
  const a = accessTo(u, e, now);
  if (!a.sees || a.summary) return { error: no(403, "FORBIDDEN", "You don't have access to this.") };
  if (edit && !a.schedule) return { error: no(403, "FORBIDDEN", "Only the event's owner or programme coordinator can ask for confirmations.") };
  return { e, a };
}

function slotLabel(e: EventRecord, s: { startsAt: string; endsAt: string }) {
  return zoneRange(s.startsAt, s.endsAt, e.timeZone);
}

/** The prepared message for WhatsApp or text, with the native link (mobile) or the text to copy (desktop). */
function prepared(e: EventRecord, s: SlotRecord, p: PersonRecord, token: string, origin: string) {
  const text = `Hello ${nameOf(p)}, you're on the ${e.name} programme: ${slotLabel(e, s)} (church time). Please confirm or let us know you can't make it: ${origin}${linkOf(token)}`;
  const digits = p.phone.replace(/\D/g, "");
  return { text, whatsapp: `https://wa.me/${digits}?text=${encodeURIComponent(text)}`, sms: `sms:${p.phone}?body=${encodeURIComponent(text)}` };
}

const toOutbox = (r: OutboxRecord, contacts: boolean): OutboxItem => ({
  id: r.id,
  at: r.at,
  kind: r.kind,
  channel: r.channel,
  to: r.toName,
  address: !r.toAddress ? null : contacts ? (r.toAddress.startsWith("+") ? nationalPhone(r.toAddress) : r.toAddress) : r.toAddress.includes("@") ? `${r.toAddress[0]}•••@${r.toAddress.split("@")[1]}` : `•••-••${r.toAddress.slice(-2)}`,
  subject: r.subject,
  body: contacts ? r.body : r.body.replace(/https?:\/\/\S+/g, "(link)"),
  status: r.status,
  reason: r.reason,
  open: contacts ? r.open : null,
});

/* ======================================================= the list */

function rowsOf(e: EventRecord, now: number): ConfirmRow[] {
  const out: ConfirmRow[] = [];
  for (const s of [...e.slots].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    if (s.status === "cancelled" || s.status === "completed") continue;
    for (const x of s.participants) {
      const p = person(x.personId);
      const c = latest(e.id, s.id, x.personId);
      const start = Date.parse(s.startsAt);
      const next = c?.status === "pending" ? e.confirmations.reminderHours.filter((h) => !c.reminders.includes(h) && start - h * H > now).sort((a, b) => b - a)[0] : undefined;
      out.push({
        key: `${s.id}|${x.personId}`,
        slotId: s.id,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        slotStatus: s.status,
        personId: x.personId,
        name: nameOf(p),
        role: PARTICIPANT_ROLE_LABEL[x.role],
        channels: channelsOf(p),
        hasEmail: !!p?.email,
        hasPhone: !!p?.phone,
        request: c
          ? { id: c.id, status: c.status, askedAt: c.askedAt, askedBy: staffName(c.askedById), channel: c.channel, repliedAt: c.repliedAt, via: c.via, reason: c.reason, reminders: c.reminders, link: linkOf(c.token) }
          : null,
        dueAt: new Date(start - e.confirmations.askDays * DAY).toISOString(),
        nextReminder: next !== undefined ? { hours: next, at: new Date(start - next * H).toISOString() } : null,
      });
    }
  }
  return out;
}

const remindersDue = (e: EventRecord, now: number) =>
  db.confirmations.filter((c) => {
    if (c.eventId !== e.id || c.status !== "pending") return false;
    const s = e.slots.find((x) => x.id === c.slotId);
    if (!s || !s.participants.some((x) => x.personId === c.personId) || Date.parse(s.startsAt) <= now) return false;
    return e.confirmations.reminderHours.some((h) => !c.reminders.includes(h) && Date.parse(s.startsAt) - h * H <= now);
  });

function view(e: EventRecord, a: ReturnType<typeof accessTo>, now: number): ConfirmationsResponse {
  const rows = rowsOf(e, now);
  return {
    event: { id: e.id, name: e.name, timeZone: e.timeZone, askDays: e.confirmations.askDays, reminderHours: e.confirmations.reminderHours, channels: e.confirmations.channels },
    rows,
    counts: {
      people: rows.length,
      notAsked: rows.filter((r) => !r.request && ASKABLE.has(r.slotStatus)).length,
      due: rows.filter((r) => !r.request && ASKABLE.has(r.slotStatus) && Date.parse(r.dueAt) <= now).length,
      waiting: rows.filter((r) => r.request?.status === "pending").length,
      confirmed: rows.filter((r) => r.request?.status === "confirmed").length,
      declined: rows.filter((r) => r.request?.status === "declined").length,
      remindersDue: remindersDue(e, now).length,
    },
    outbox: db.eventOutbox.filter((o) => o.eventId === e.id).slice(0, 300).map((o) => toOutbox(o, a.contacts)),
    can: { ask: a.schedule, contacts: a.contacts },
  };
}

export function getConfirmations(u: StaffRecord, id: string, now = Date.now()): Result<ConfirmationsResponse> {
  const g = load(u, id, now, false);
  if ("error" in g) return g.error;
  return ok(view(g.e, g.a, now));
}

/* ======================================================= asking */

/**
 * Ask the people in the chosen slots (`keys` are "slotId|personId"), or
 * everyone due (`due: true`). Email goes straight out; WhatsApp and text come
 * back as prepared messages to send; nobody is contacted on a channel they
 * didn't agree to.
 */
export function askConfirmations(u: StaffRecord, id: string, b: { keys?: string[]; due?: boolean; origin?: string }, now = Date.now()): Result<AskResult> {
  const g = load(u, id, now, true);
  if ("error" in g) return g.error;
  const { e, a } = g;
  const origin = b.origin ?? "https://hub.tkp.example";
  const at = new Date(now).toISOString();
  const rows = rowsOf(e, now).filter((r) => ASKABLE.has(r.slotStatus) && Date.parse(r.startsAt) > now && (!r.request || r.request.status === "declined"));
  const chosen = b.due ? rows.filter((r) => !r.request && Date.parse(r.dueAt) <= now) : rows.filter((r) => (b.keys ?? []).includes(r.key));
  if (!chosen.length) return no(422, "NOTHING", b.due ? "Nobody is due to be asked yet." : "Choose who to ask. People already asked or confirmed are left out.");
  const skipped: AskResult["skipped"] = [];
  const preparedOut: OutboxRecord[] = [];
  let asked = 0;
  const allowedChannels = new Set(e.confirmations.channels);
  for (const r of chosen) {
    const p = person(r.personId)!;
    const s = e.slots.find((x) => x.id === r.slotId)!;
    const chans = channelsOf(p).filter((c) => allowedChannels.has(c));
    if (!chans.length) {
      const reason = !p.email && !p.phone ? "No phone number or email" : "Hasn't agreed to be contacted by a channel this event uses";
      skipped.push({ name: r.name, reason });
      post({ eventId: e.id, at, kind: "request", channel: "email", toName: r.name, toAddress: p.email || p.phone, subject: `Please confirm: ${e.name}`, body: "", status: "skipped", reason, slotId: s.id, open: null });
      continue;
    }
    const token = newToken();
    const c: ConfirmationRecord = { id: `cf-${crypto.randomUUID().slice(0, 8)}`, eventId: e.id, slotId: s.id, personId: p.id, token, channel: chans[0]!, status: "pending", askedAt: at, askedById: u.id, repliedAt: null, via: null, reason: null, reminders: [] };
    db.confirmations.push(c);
    asked += 1;
    const msg = prepared(e, s, p, token, origin);
    for (const ch of chans) {
      if (ch === "email")
        post({ eventId: e.id, at, kind: "request", channel: "email", toName: r.name, toAddress: p.email, subject: `Please confirm: ${e.name}, ${slotLabel(e, s)}`, body: msg.text, status: "sent", reason: null, slotId: s.id, open: null });
      else preparedOut.push(post({ eventId: e.id, at, kind: "request", channel: ch, toName: r.name, toAddress: p.phone, subject: `Please confirm: ${e.name}`, body: msg.text, status: "prepared", reason: null, slotId: s.id, open: ch === "whatsapp" ? msg.whatsapp : msg.sms }));
    }
    if (s.status === "open" || s.status === "pencilled") {
      s.status = "invited";
      s.version += 1;
    }
    s.invitedAt = at;
  }
  if (asked) audit(u.id, "events.confirm.ask", e.id, { after: { asked, skipped: skipped.length } });
  return ok({ asked, prepared: preparedOut.map((o) => toOutbox(o, a.contacts)), skipped, confirmations: view(e, a, now) });
}

/** Reminders (7 days, 48 hours and 2 hours before, by default) for people who haven't replied. The real backend sends them on a schedule. */
export function sendReminders(u: StaffRecord, id: string, b: { origin?: string }, now = Date.now()): Result<ConfirmationsResponse> {
  const g = load(u, id, now, true);
  if ("error" in g) return g.error;
  const { e, a } = g;
  const at = new Date(now).toISOString();
  let n = 0;
  for (const c of remindersDue(e, now)) {
    const s = e.slots.find((x) => x.id === c.slotId)!;
    const p = person(c.personId)!;
    const hours = e.confirmations.reminderHours.filter((h) => !c.reminders.includes(h) && Date.parse(s.startsAt) - h * H <= now);
    c.reminders.push(...hours);
    const ch = c.channel && channelsOf(p).includes(c.channel) ? c.channel : null;
    const msg = prepared(e, s, p, c.token, b.origin ?? "https://hub.tkp.example");
    post({ eventId: e.id, at, kind: "reminder", channel: ch ?? "email", toName: nameOf(p), toAddress: ch === "email" ? p.email : p.phone, subject: `Reminder: please confirm ${e.name}, ${slotLabel(e, s)}`, body: `Reminder. ${msg.text}`, status: !ch ? "skipped" : ch === "email" ? "sent" : "prepared", reason: ch ? null : "Their consent for this channel was withdrawn", slotId: s.id, open: ch === "whatsapp" ? msg.whatsapp : ch === "text" ? msg.sms : null });
    n += 1;
  }
  if (!n) return no(422, "NOTHING", "No reminders are due.");
  audit(u.id, "events.confirm.remind", e.id, { after: { reminders: n } });
  return ok(view(e, a, now));
}

/* ======================================================= replies */

/** Apply a reply to the slot: everyone confirmed makes it Confirmed; one decline makes it Declined at once and tells the team. */
function settle(e: EventRecord, s: SlotRecord, c: ConfirmationRecord, now: number) {
  const at = new Date(now).toISOString();
  if (c.status === "declined") {
    s.status = "declined";
    s.version += 1;
    const p = person(c.personId);
    for (const t of teamOf(e, now))
      post({ eventId: e.id, at, kind: "declined", channel: "in_app", toName: t.fullName, toAddress: t.email, subject: `Can't make it: ${e.name}, ${slotLabel(e, s)}`, body: `${nameOf(p)} can't make ${slotLabel(e, s)}.${c.reason ? ` They said: "${c.reason}".` : ""} Find someone else on the programme.`, status: "sent", reason: null, slotId: s.id, open: null });
    e.history.push({ at, byId: null, action: `${nameOf(p)} can't make ${slotLabel(e, s)}`, note: c.reason });
    return;
  }
  const all = s.participants.every((x) => latest(e.id, s.id, x.personId)?.status === "confirmed");
  if (all && s.status !== "confirmed") {
    s.status = "confirmed";
    s.version += 1;
  }
}

function byToken(token: string) {
  const c = db.confirmations.find((x) => x.token === token);
  if (!c) return null;
  const e = db.events.find((x) => x.id === c.eventId);
  const s = e?.slots.find((x) => x.id === c.slotId);
  return e && s ? { c, e, s } : null;
}

/** GET /public/confirm/{token}: what the link shows. No sign-in. */
export function readLink(token: string, now = Date.now()): Result<ConfirmLink> {
  const f = byToken(token);
  if (!f) return no(404, "NOT_FOUND", "This link isn't valid. Ask the programme team for a new one.");
  const { c, e, s } = f;
  const p = person(c.personId);
  const inSlot = s.participants.find((x) => x.personId === c.personId);
  const status: ConfirmStatus = !inSlot ? "withdrawn" : c.status;
  return ok({ event: e.name, slot: slotLabel(e, s), timeZone: e.timeZone, startsAt: s.startsAt, endsAt: s.endsAt, name: nameOf(p), role: inSlot ? PARTICIPANT_ROLE_LABEL[inSlot.role] : "", status, repliedAt: c.repliedAt, open: status === "pending" && Date.parse(s.startsAt) > now });
}

/** POST /public/confirm/{token}: a single-use reply. */
export function answerLink(token: string, b: { answer?: "confirm" | "decline"; reason?: string }, now = Date.now()): Result<ConfirmLink> {
  const f = byToken(token);
  if (!f) return no(404, "NOT_FOUND", "This link isn't valid. Ask the programme team for a new one.");
  const { c, e, s } = f;
  if (!s.participants.some((x) => x.personId === c.personId)) return no(410, "WITHDRAWN", "You're no longer in this slot, so there's nothing to confirm.");
  if (c.status !== "pending") return no(409, "USED", "This link has already been used. Contact the programme team to change your answer.");
  if (Date.parse(s.startsAt) <= now) return no(410, "EXPIRED", "This slot has started, so the link has expired.");
  if (b.answer !== "confirm" && b.answer !== "decline") return no(422, "VALIDATION_FAILED", "Choose Confirm or Can't make it.");
  if ((b.reason ?? "").length > 500) return no(422, "VALIDATION_FAILED", "Keep the reason to 500 characters.", { reason: ["Keep the reason to 500 characters."] });
  c.status = b.answer === "confirm" ? "confirmed" : "declined";
  c.repliedAt = new Date(now).toISOString();
  c.via = "link";
  c.reason = (b.reason ?? "").trim() || null;
  settle(e, s, c, now);
  audit(null, b.answer === "confirm" ? "events.confirm.yes" : "events.confirm.no", e.id, { after: { slot: slotLabel(e, s), name: nameOf(person(c.personId)), via: "link" } });
  return readLink(token, now);
}

/** A coordinator records a reply that came another way (a call, a WhatsApp reply), with its channel. */
export function recordReply(u: StaffRecord, id: string, b: { key?: string; answer?: "confirm" | "decline"; via?: ReplyVia; reason?: string }, now = Date.now()): Result<ConfirmationsResponse> {
  const g = load(u, id, now, true);
  if ("error" in g) return g.error;
  const { e, a } = g;
  const [slotId, personId] = (b.key ?? "").split("|");
  const s = e.slots.find((x) => x.id === slotId);
  if (!s || !s.participants.some((x) => x.personId === personId)) return no(404, "NOT_FOUND", "That person is no longer in the slot.");
  if (b.answer !== "confirm" && b.answer !== "decline") return no(422, "VALIDATION_FAILED", "Choose the answer.");
  if (!b.via || !["email", "whatsapp", "text", "phone", "in_person"].includes(b.via)) return no(422, "VALIDATION_FAILED", "Choose how they told you.", { via: ["Choose how they told you."] });
  const at = new Date(now).toISOString();
  let c = latest(e.id, s.id, personId!);
  if (!c || c.status !== "pending") {
    c = { id: `cf-${crypto.randomUUID().slice(0, 8)}`, eventId: e.id, slotId: s.id, personId: personId!, token: newToken(), channel: null, status: "pending", askedAt: at, askedById: u.id, repliedAt: null, via: null, reason: null, reminders: [] };
    db.confirmations.push(c);
  }
  c.status = b.answer === "confirm" ? "confirmed" : "declined";
  c.repliedAt = at;
  c.via = b.via;
  c.reason = (b.reason ?? "").trim() || null;
  settle(e, s, c, now);
  audit(u.id, "events.confirm.record", e.id, { after: { slot: slotLabel(e, s), name: nameOf(person(personId!)), answer: c.status, via: b.via } });
  return ok(view(e, a, now));
}
