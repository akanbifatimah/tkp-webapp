import { HOP_ROLES, type HopMemberRow, type HopRole, type InviteStatus, type Match, type Position } from "@/features/hop/hop-types";
import type { Result } from "./connect-api";
import { db } from "./db";
import { audit, isErr, load, memberRow, nextId, no, notify, ok, tempPassword } from "./hop-core";
import { syncAssignments } from "./hop-model";
import type { HopEventRecord, HopMemberRecord } from "./seed/hop";
import type { StaffRecord } from "./seed/staff";

/** Members, matching and invites (docs/API.md §26 "Members, matching and invites"). */

export type MemberInput = { shortName: string; fullName: string; email: string; phone: string; roles: HopRole[]; positionIds: string[] };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164 = /^\+[1-9]\d{7,14}$/;
const digits = (p: string) => p.replace(/\D/g, "").slice(-10);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The checks a member must pass, by form or CSV. Returns field errors (empty when fine). */
export function memberErrors(e: HopEventRecord, x: Partial<MemberInput>, selfId: string | null, positions: Position[] = e.positions): Record<string, string[]> {
  const f: Record<string, string[]> = {};
  const add = (k: string, m: string) => (f[k] ??= []).push(m);
  if (!x.shortName?.trim()) add("shortName", "Enter a short name.");
  else if (e.members.some((m) => m.id !== selfId && same(m.shortName, x.shortName!))) add("shortName", "Someone on the roster already has that short name.");
  if (!x.fullName?.trim()) add("fullName", "Enter their full name.");
  if (!x.email?.trim()) add("email", "Enter their email.");
  else if (!EMAIL.test(x.email.trim())) add("email", "That email doesn't look right.");
  if (!x.phone?.trim()) add("phone", "Enter their phone number.");
  else if (!E164.test(x.phone.trim())) add("phone", "Use the international format, starting with + and the country code.");
  if (!x.roles?.length) add("roles", "Choose at least one role.");
  else if (x.roles.some((r) => !HOP_ROLES.includes(r))) add("roles", "Unknown role.");
  if (x.positionIds?.some((p) => !positions.some((q) => q.id === p))) add("positionIds", "Unknown position.");
  return f;
}

/** Brief step 2: email first, then phone. A phone-only match is flagged, never merged. */
export function matchPerson(e: HopEventRecord, email: string, phone: string, selfId: string | null): { match: Match; user: StaffRecord | null } {
  const byEmail = db.staff.find((s) => same(s.email, email));
  if (byEmail) return { match: "existing_user", user: byEmail };
  const d = digits(phone);
  const phoneHit = db.staff.some((s) => s.phone && digits(s.phone) === d) || e.members.some((m) => m.id !== selfId && digits(m.phone) === d);
  return { match: phoneHit ? "phone_conflict" : "new", user: null };
}

/** A 168HOP-only account with a temporary password (brief step 3). Ministers never get one: they may never sign in. */
function newAccount(m: Pick<HopMemberRecord, "fullName" | "email" | "phone">): StaffRecord {
  const s: StaffRecord = {
    id: nextId("h", db.staff.map((x) => x.id)),
    fullName: m.fullName,
    email: m.email,
    phone: m.phone,
    roles: ["hop_member"],
    connectTeam: null,
    isActive: true,
    mustChangePassword: true,
    password: tempPassword(),
    sessionsRevokedAt: 0,
    createdAt: new Date().toISOString(),
    lastSignInAt: null,
    rowVer: 1,
    signature: null,
  };
  db.staff.push(s);
  return s;
}

const giveRole = (s: StaffRecord) => {
  if (!s.roles.includes("hop_member")) s.roles.push("hop_member");
};
const onlyMinister = (roles: HopRole[]) => roles.every((r) => r === "minister");

/** Saves a matched person on the roster (shared by the form and the People import). */
export function placeMember(e: HopEventRecord, x: MemberInput, id = nextId("m", e.members.map((m) => m.id))): { member: HopMemberRecord; match: Match } {
  const { match, user } = matchPerson(e, x.email, x.phone, null);
  let userId: string | null = null;
  if (match === "existing_user") {
    giveRole(user!);
    userId = user!.id;
  } else if (match === "new" && !onlyMinister(x.roles)) userId = newAccount({ fullName: x.fullName.trim(), email: x.email.trim(), phone: x.phone.trim() }).id;
  const member: HopMemberRecord = {
    id, userId, shortName: x.shortName.trim(), fullName: x.fullName.trim(), email: x.email.trim(), phone: x.phone.trim(), roles: [...new Set(x.roles)], positionIds: x.positionIds,
    active: true, invite: { status: "not_sent", sentAt: null, failReason: null }, flag: match === "phone_conflict" ? "phone_conflict" : null, hasApp: false, rowVer: 1,
  };
  e.members.push(member);
  return { member, match };
}

/** Invite status moves to Accepted once a new user has signed in after the invite. */
function refresh(e: HopEventRecord) {
  for (const m of e.members) {
    const u = m.userId ? db.staff.find((s) => s.id === m.userId) : undefined;
    if (m.invite.status === "sent" && u?.lastSignInAt && m.invite.sentAt && u.lastSignInAt > m.invite.sentAt) m.invite.status = "accepted";
  }
}

export function listMembers(u: StaffRecord, eventId: string, q: { q?: string; role?: HopRole | ""; invite?: InviteStatus | ""; active?: boolean } = {}): Result<{ items: HopMemberRow[] }> {
  const c = load(u, eventId);
  if (isErr(c)) return c.error;
  if (!c.perms.has("hop.admin") && !c.perms.has("hop.roster.all")) return no(403, "FORBIDDEN", "You don't have access to this.");
  refresh(c.e);
  const needle = q.q?.trim().toLowerCase() ?? "";
  const items = c.e.members
    .filter((m) => (q.active === false ? true : m.active))
    .filter((m) => !q.role || m.roles.includes(q.role))
    .filter((m) => !q.invite || m.invite.status === q.invite)
    .filter((m) => !needle || `${m.shortName} ${m.fullName} ${m.email} ${m.phone}`.toLowerCase().includes(needle))
    .sort((a, b) => a.fullName.localeCompare(b.fullName))
    .map((m) => masked(memberRow(c, m)));
  return ok({ items });
}

const maskEmail = (v: string) => (v ? `${v[0]}•••@${v.split("@")[1] ?? ""}` : "");
const maskPhone = (v: string) => (v ? `•••-••${v.replace(/\D/g, "").slice(-2)}` : "");
/** The Members list masks emails and phone numbers, like the Events People Directory; Reveal is logged. */
const masked = (r: HopMemberRow): HopMemberRow => (r.contact ? { ...r, contact: { email: maskEmail(r.contact.email), phone: maskPhone(r.contact.phone) }, masked: true } : r);

/** Shows one member's email and phone, and writes it to the access log. */
export function revealMember(u: StaffRecord, eventId: string, mid: string, via = "Members"): Result<{ email: string; phone: string }> {
  const c = load(u, eventId);
  if (isErr(c)) return c.error;
  if (!c.perms.has("hop.admin") && !c.perms.has("hop.contacts.all")) return no(403, "FORBIDDEN", "You don't have access to this.");
  const m = c.e.members.find((x) => x.id === mid);
  if (!m) return no(404, "NOT_FOUND", "That person isn't on the roster.");
  audit(u.id, "hop.contacts.reveal", m.id, { after: { name: m.fullName, via } });
  return ok({ email: m.email, phone: m.phone });
}

export function addMember(u: StaffRecord, eventId: string, x: Partial<MemberInput>): Result<{ member: HopMemberRow; match: Match }> {
  const c = load(u, eventId, "hop.admin");
  if (isErr(c)) return c.error;
  const f = memberErrors(c.e, x, null);
  if (f.shortName?.some((m) => m.includes("already"))) return no(409, "SHORT_NAME_TAKEN", f.shortName[0]!);
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  const r = placeMember(c.e, { positionIds: [], ...x } as MemberInput);
  audit(u.id, "hop.member.add", r.member.id, { after: { name: r.member.fullName, roles: r.member.roles, match: r.match } });
  return ok({ member: memberRow(c, r.member), match: r.match }, 201);
}

export function updateMember(u: StaffRecord, eventId: string, mid: string, x: Partial<MemberInput> & { rowVer: number }): Result<{ member: HopMemberRow; match: Match | null }> {
  const c = load(u, eventId, "hop.admin");
  if (isErr(c)) return c.error;
  const m = c.e.members.find((y) => y.id === mid);
  if (!m) return no(404, "NOT_FOUND", "That person is no longer on the roster.");
  if (x.rowVer !== m.rowVer) return no(409, "CONFLICT", "Someone else changed this person. Reload to see their changes.");
  const next = { ...m, ...x, positionIds: x.positionIds ?? m.positionIds };
  const f = memberErrors(c.e, next, m.id);
  if (f.shortName?.some((s) => s.includes("already"))) return no(409, "SHORT_NAME_TAKEN", f.shortName[0]!);
  if (Object.keys(f).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", f);
  let match: Match | null = null;
  const contactChanged = !same(next.email, m.email) || digits(next.phone) !== digits(m.phone);
  Object.assign(m, { shortName: next.shortName.trim(), fullName: next.fullName.trim(), email: next.email.trim(), phone: next.phone.trim(), roles: next.roles, positionIds: next.positionIds, rowVer: m.rowVer + 1 });
  if (contactChanged && !m.userId) {
    const r = matchPerson(c.e, m.email, m.phone, m.id);
    match = r.match;
    if (r.match === "existing_user") {
      giveRole(r.user!);
      Object.assign(m, { userId: r.user!.id, flag: null });
    } else m.flag = r.match === "phone_conflict" ? "phone_conflict" : null;
  }
  audit(u.id, "hop.member.edit", m.id, { after: { name: m.fullName, roles: m.roles } });
  return ok({ member: memberRow(c, m), match });
}

/** Deactivating ends their access at once; their future places become open, and their time logs stay. */
export function setActive(u: StaffRecord, eventId: string, mid: string, active: boolean, now = Date.now()): Result<{ member: HopMemberRow; freedSlots: number }> {
  const c = load(u, eventId, "hop.admin");
  if (isErr(c)) return c.error;
  const m = c.e.members.find((y) => y.id === mid);
  if (!m) return no(404, "NOT_FOUND", "That person is no longer on the roster.");
  m.active = active;
  m.rowVer++;
  let freed = 0;
  if (!active)
    for (const s of c.e.slots.filter((x) => Date.parse(x.startsAt) > now)) {
      const before = JSON.stringify(s);
      if (s.ministerId === mid) s.ministerId = null;
      s.lineup = s.lineup.map((l) => (l.memberId === mid ? { ...l, memberId: null, state: "open" } : l));
      s.backupIds = s.backupIds.filter((id) => id !== mid);
      for (const k of ["choirDirectorId", "dutyManagerId", "protocolId"] as const) if (s[k] === mid) s[k] = null;
      if (JSON.stringify(s) !== before) {
        freed++;
        s.rowVer++;
        syncAssignments(c.e, s);
      }
    }
  audit(u.id, active ? "hop.member.reactivate" : "hop.member.deactivate", m.id, { after: { name: m.fullName, freedSlots: freed } });
  return ok({ member: memberRow(c, m), freedSlots: freed });
}

/** A phone-only match: link the existing account, or give them their own. */
export function resolveMember(u: StaffRecord, eventId: string, mid: string, b: { action: "use_existing"; userId: string } | { action: "new_account" }): Result<{ member: HopMemberRow }> {
  const c = load(u, eventId, "hop.admin");
  if (isErr(c)) return c.error;
  const m = c.e.members.find((y) => y.id === mid);
  if (!m) return no(404, "NOT_FOUND", "That person is no longer on the roster.");
  if (m.flag !== "phone_conflict") return no(409, "CONFLICT", "There's nothing to resolve for this person.");
  if (b.action === "use_existing") {
    const s = db.staff.find((x) => x.id === b.userId);
    if (!s) return no(404, "NOT_FOUND", "That account no longer exists.");
    giveRole(s);
    m.userId = s.id;
  } else if (!onlyMinister(m.roles)) m.userId = newAccount(m).id;
  m.flag = null;
  m.rowVer++;
  audit(u.id, "hop.member.resolve", m.id, { after: { action: b.action, userId: m.userId } });
  return ok({ member: memberRow(c, m) });
}

/**
 * Send invite, or resend (brief steps 4 and 5). A new user gets a fresh temporary
 * password with their email; an existing user or a minister gets their assignment.
 * `demoPassword` is mock only, so a demo can sign in as the new person.
 */
export function sendInvites(u: StaffRecord, eventId: string, b: { memberIds?: string[]; all?: boolean }, now = new Date().toISOString()): Result<{ results: { memberId: string; status: InviteStatus; error: string | null; demoPassword?: string }[] }> {
  const c = load(u, eventId, "hop.admin");
  if (isErr(c)) return c.error;
  const targets = c.e.members.filter((m) => m.active && (b.all || b.memberIds?.includes(m.id)));
  if (!targets.length) return no(422, "VALIDATION_FAILED", "Choose who to invite.");
  const results = targets.map((m) => {
    const s = m.userId ? db.staff.find((x) => x.id === m.userId) : undefined;
    const isNew = !!s && m.invite.status !== "accepted" && !s.lastSignInAt && s.roles.every((r) => r === "hop_member");
    let demoPassword: string | undefined;
    if (isNew) {
      demoPassword = tempPassword();
      Object.assign(s, { password: demoPassword, mustChangePassword: true });
    }
    // Mock: a ".con" address bounces.
    const bounced = /\.con$/i.test(m.email);
    m.invite = { status: bounced ? "failed" : "sent", sentAt: now, failReason: bounced ? "The mailbox doesn't exist." : null };
    notify(c.e, isNew ? "invite" : "published", [m.id], now);
    return { memberId: m.id, status: m.invite.status, error: m.invite.failReason, ...(demoPassword ? { demoPassword } : {}) };
  });
  audit(u.id, "hop.invite.send", c.e.id, { after: { count: results.length } });
  return ok({ results });
}
