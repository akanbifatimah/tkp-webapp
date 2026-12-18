import { hopPermissionsFor, type Contact, type DeliveryKind, type HopEventSummary, type HopMemberRow, type HopPermission, type HopRole, type SlotView } from "@/features/hop/hop-types";
import { permissionsFor } from "@/lib/permissions";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { seatsOf, stripLive } from "./hop-model";
import type { HopEventRecord, HopMemberRecord, HopSlotRecord } from "./seed/hop";
import type { StaffRecord } from "./seed/staff";

/**
 * 168HOP plumbing (docs/API.md §26): results, who the caller is on the roster,
 * what they may see, and the delivery log. The route files build on this.
 */

export const ok = <T,>(body: T, status = 200): Result<T> => ({ ok: true, status, body });
export const no = (status: number, code: string, message: string, fields?: Record<string, string[]>): Result<never> => ({ ok: false, status, code, message, ...(fields ? { fields } : {}) });
export { audit };

export const NOT_ON_ROSTER = "You're not on the 168 Hours of Praise roster. Ask the Choir Director.";
const FORBIDDEN = "You don't have access to this.";

/** The time to work with: the server's own, or a practice time in the mock (`at`). */
export const clock = (at: string | undefined, now: number) => (at && !Number.isNaN(Date.parse(at)) ? Date.parse(at) : now);

export type Caller = { u: StaffRecord; e: HopEventRecord; me: HopMemberRecord | null; perms: Set<HopPermission> };

/**
 * The caller on this event. Only the roster gets in (brief: "Only people the
 * Choir Director has added can open the module"). People who may start a year
 * (`hop.create`: Tech Admin, Church Admin) get the director's setup powers, so
 * they can appoint the first Choir Director; they don't appear on the roster.
 */
export function load(u: StaffRecord, eventId: string, need: HopPermission = "hop.access"): Caller | { error: Result<never> } {
  const e = db.hopEvents.find((x) => x.id === eventId);
  if (!e) return { error: no(404, "NOT_FOUND", "That 168HOP event no longer exists.") };
  const me = e.members.find((m) => m.userId === u.id && m.active) ?? null;
  const roles: HopRole[] = me ? me.roles : [];
  const perms = new Set(hopPermissionsFor(roles));
  // Admins also see everything on the roster: who is on, when, their hours (review, 18 Dec 2026).
  if (permissionsFor(u.roles).has("hop.create")) for (const p of ["hop.access", "hop.admin", "hop.roster.all", "hop.contacts.all"] as const) perms.add(p);
  if (!perms.has("hop.access")) return { error: no(403, "NOT_ON_ROSTER", NOT_ON_ROSTER) };
  if (!perms.has(need)) return { error: no(403, "FORBIDDEN", FORBIDDEN) };
  return { u, e, me, perms };
}

export const isErr = <T,>(x: T | { error: Result<never> }): x is { error: Result<never> } => typeof x === "object" && x !== null && "error" in x;

export const member = (e: HopEventRecord, id: string | null) => (id ? e.members.find((m) => m.id === id) : undefined);
export const nameOf = (e: HopEventRecord, id: string | null) => member(e, id)?.shortName ?? (id ? "Someone removed" : "");
export const slotOf = (e: HopEventRecord, id: string) => e.slots.find((s) => s.id === id);
export const positionLabel = (e: HopEventRecord, id: string | null) => (id ? (e.positions.find((p) => p.id === id)?.label ?? null) : null);

/** Who may see a member's email and phone. Protocol sees ministers' only. */
export function contactFor(c: Caller, m: HopMemberRecord | undefined): Contact {
  if (!m) return null;
  const all = c.perms.has("hop.contacts.all") || c.perms.has("hop.admin");
  const minister = c.perms.has("hop.contacts.ministers") && m.roles.includes("minister");
  return all || minister || c.me?.id === m.id ? { email: m.email, phone: m.phone } : null;
}

export const summaryOf = (e: HopEventRecord): HopEventSummary => ({
  id: e.id,
  name: e.name,
  year: e.year,
  timeZone: e.timeZone,
  startsAt: e.startsAt,
  endsAt: e.endsAt,
  status: e.status,
  publishedAt: e.publishedAt,
  unpublishedChanges: unpublishedOf(e).length,
});

/** Slots changed (or added, or removed) since the last publish. */
export function unpublishedOf(e: HopEventRecord): string[] {
  if (e.status === "draft") return [];
  const now = new Map(e.slots.map((s) => [s.id, stripLiveJson(s)]));
  const ids = new Set<string>();
  for (const [id, v] of now) if (e.published[id] !== v) ids.add(id);
  for (const id of Object.keys(e.published)) if (!now.has(id)) ids.add(id);
  return [...ids];
}

export const stripLiveJson = (s: HopSlotRecord) => JSON.stringify(stripLive(s));

export const memberRow = (c: Caller, m: HopMemberRecord): HopMemberRow => ({
  id: m.id,
  userId: m.userId,
  shortName: m.shortName,
  fullName: m.fullName,
  contact: contactFor(c, m),
  roles: m.roles,
  positionIds: m.positionIds,
  active: m.active,
  invite: m.invite,
  flag: m.flag,
  conflictWith: m.flag === "phone_conflict" ? db.staff.filter((s) => s.id !== m.userId && s.phone && s.phone.replace(/\D/g, "").slice(-10) === m.phone.replace(/\D/g, "").slice(-10)).map((s) => ({ userId: s.id, name: s.fullName })) : [],
  hasApp: m.hasApp,
  rowVer: m.rowVer,
});

export function slotView(c: Caller, s: HopSlotRecord, only?: (role: HopRole) => boolean): SlotView {
  const e = c.e;
  const people = seatsOf(s)
    .filter((x) => !only || only(x.role))
    .map((x) => {
      const a = e.assignments.find((y) => y.slotId === s.id && y.memberId === x.memberId && y.role === x.role && y.positionId === x.positionId);
      return { assignmentId: a?.id ?? "", memberId: x.memberId, name: nameOf(e, x.memberId), role: x.role, positionId: x.positionId, answer: a?.answer ?? "pending", reason: a?.reason ?? null, contact: contactFor(c, member(e, x.memberId)) };
    });
  return { id: s.id, startsAt: s.startsAt, endsAt: s.endsAt, bandId: s.bandId, lineup: s.lineup, people, ministerStatus: s.ministerStatus, statusVersion: s.statusVersion, actualStart: s.actualStart, actualEnd: s.actualEnd, liveNote: s.liveNote, note: s.note, rowVer: s.rowVer };
}

/**
 * Records a notification in the delivery log (brief: "Log delivery status").
 * Push goes to people with the app; email covers invites, assignments and
 * changes, and reminders for people without the app. The mock "delivers"
 * everything except to the bounced address.
 */
export function notify(e: HopEventRecord, kind: DeliveryKind, memberIds: string[], at = new Date().toISOString()) {
  const emailAlways: DeliveryKind[] = ["invite", "published", "changed", "call_prompt", "missed_clock_in", "approval_waiting", "approval_result", "declined"];
  for (const id of new Set(memberIds)) {
    const m = member(e, id);
    if (!m) continue;
    const channels = [...(m.hasApp && kind !== "invite" ? (["push"] as const) : []), ...(emailAlways.includes(kind) || !m.hasApp ? (["email"] as const) : [])];
    for (const channel of channels) {
      const bounced = channel === "email" && m.invite.status === "failed";
      e.deliveries.unshift({ id: crypto.randomUUID(), kind, memberId: id, channel, status: bounced ? "failed" : "sent", at, error: bounced ? m.invite.failReason : null });
    }
  }
}

/** Random, readable temporary passwords that pass the password rules once changed (API-A7). */
export function tempPassword(rand: () => number = Math.random) {
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
  const word = pick(["Psalm", "Choir", "Praise", "Anthem", "Chorus", "Hymn"]);
  return `${word}${Math.floor(1000 + rand() * 9000)}${pick([..."!#$?"])}${pick([..."abcdefghjkmnpqrstuvwxyz"])}`;
}

/** The next free id with a prefix (`h` for 168HOP-only accounts, `m` for members). */
export function nextId(prefix: string, ids: string[]) {
  const n = Math.max(0, ...ids.filter((x) => x.startsWith(prefix)).map((x) => Number(x.slice(prefix.length)) || 0)) + 1;
  return `${prefix}${String(n).padStart(2, "0")}`;
}
