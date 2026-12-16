import type {
  AccountStatus,
  Department,
  DepartmentDetail,
  DepartmentForm,
  ImportPreview,
  ImportResult,
  ImportRow,
  InviteResult,
  MemberForm,
  MemberRow,
  Notification,
  NotificationsResponse,
  PeopleUser,
  PersonMatch,
  Profile,
  ProfileForm,
  Registration,
  RoleCard,
  SubAdmin,
  TemplateForm,
  UserForm,
  UsersList,
  UsersQuery,
} from "@/features/people/people-types";
import { INVITE_DAYS } from "@/features/people/people-types";
import { checkPassword } from "@/lib/password-policy";
import {
  ADMIN_ROLES,
  MGT_MODULES,
  PERMISSIONS,
  PERMISSION_LABEL,
  ROLES,
  ROLE_LABEL,
  ROLE_PERMISSIONS,
  ROLE_SUMMARY,
  TEMPLATE_AREAS,
  extraPermissions,
  permissionsFor,
  type MgtModule,
  type Permission,
  type Role,
} from "@/lib/permissions";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import type { DepartmentRecord, NotificationRecord } from "./seed/mgt";
import type { StaffRecord } from "./seed/staff";

/**
 * User management, departments, members, TKP 360 sub-admins, the personal
 * Settings page and notifications (TKP Management 360 PRD, Dec 2026, §1–3,
 * §8.7, §8.8). Email is the identity key everywhere. Every change is audited.
 */

export const ok = <T,>(body: T, status = 200): Result<T> => ({ ok: true, status, body });
export const no = (status: number, code: string, message: string, fields?: Record<string, string[]>): Result<never> => ({ ok: false, status, code, message, ...(fields ? { fields } : {}) });
const FORBIDDEN = "You don't have access to this.";
const DAY = 86_400_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const store = () => db.mgt;

/* ----------------------------------------------------------- permissions */

/** Departments this person heads or deputises (the HOD flag, §2). */
export const headOf = (u: StaffRecord) => store().departments.filter((d) => d.status === "active" && (d.hodId === u.id || d.deputyId === u.id)).map((d) => d.id);

/** Roles plus role templates plus TKP 360 sub-admin modules (§1 "modular permissions"). */
export function effectivePermissions(u: StaffRecord): Set<Permission> {
  const set = permissionsFor(u.roles);
  const tpl = store().templates.filter((t) => u.templateIds?.includes(t.id));
  const modules = u.roles.includes("mgt_subadmin") ? (u.mgtModules ?? []) : [];
  for (const p of extraPermissions(tpl, modules)) set.add(p);
  if (headOf(u).length) for (const p of ROLE_PERMISSIONS.hod) set.add(p);
  return set;
}
export const allowed = (u: StaffRecord, p: Permission) => effectivePermissions(u).has(p);

/** What the browser gets with the person: the extras that apply whatever role is active. */
export function extrasFor(u: StaffRecord): Permission[] {
  const base = permissionsFor(u.roles);
  return [...effectivePermissions(u)].filter((p) => !base.has(p));
}

/* ---------------------------------------------------------------- helpers */

export const findStaff = (id: string | null | undefined) => (id ? db.staff.find((s) => s.id === id) : undefined);
export const nameOf = (id: string | null | undefined) => findStaff(id)?.fullName ?? null;
export const deptName = (id: string | null | undefined) => (id ? (store().departments.find((d) => d.id === id)?.name ?? null) : null);
const splitName = (s: StaffRecord) => {
  const parts = s.fullName.trim().split(/\s+/);
  return { firstName: s.firstName ?? parts[0] ?? "", lastName: s.lastName ?? parts.slice(1).join(" ") };
};
const isMember = (s: StaffRecord) => s.roles.length === 1 && (s.roles[0] === "tkp_member" || s.roles[0] === "hop_member");

/** Expires a sent invitation once its 7 days are up. */
function sweepInvite(s: StaffRecord, now = Date.now()) {
  if (s.invite?.status === "sent" && Date.parse(s.invite.expiresAt) <= now) s.invite = { ...s.invite, status: "expired" };
}
export const registered = (s: StaffRecord) => !s.invite || s.invite.status === "confirmed";
export function accountStatus(s: StaffRecord): AccountStatus {
  sweepInvite(s);
  if (!s.isActive) return "deactivated";
  return registered(s) ? "active" : "invited";
}

const openTasksOf = (id: string) => store().entries.filter((e) => e.kind === "task" && e.assigneeId === id && e.status === "open").length;

/** A Church Admin may change anyone below Super Admin level, never themselves' roles (§1). */
function canEditUser(viewer: StaffRecord, s: StaffRecord) {
  if (allowed(viewer, "people.admins")) return true;
  return !s.roles.includes("super_admin") && !s.roles.includes("tech_admin");
}

export function toPeopleUser(s: StaffRecord, viewer: StaffRecord): PeopleUser {
  const { firstName, lastName } = splitName(s);
  return {
    id: s.id,
    firstName,
    lastName,
    fullName: s.fullName,
    email: s.email,
    phone: s.phone || null,
    roles: [...s.roles],
    templateIds: [...(s.templateIds ?? [])],
    departmentId: s.departmentId ?? null,
    departmentName: deptName(s.departmentId),
    otherDepartmentIds: [...(s.otherDepartmentIds ?? [])],
    jobTitle: s.jobTitle ?? null,
    startDate: s.startDate ?? null,
    status: accountStatus(s),
    invite: s.invite ? { ...s.invite } : null,
    registered: registered(s),
    mgtModules: [...(s.mgtModules ?? [])],
    openTasks: openTasksOf(s.id),
    lastSignInAt: s.lastSignInAt,
    createdAt: s.createdAt,
    rowVer: s.rowVer,
    canEdit: canEditUser(viewer, s),
  };
}

/** Notifications (`to`: a person's id or a permission). */
export function notify(to: string, kind: NotificationRecord["kind"], title: string, body: string, link: string | null) {
  store().notifications.unshift({ id: crypto.randomUUID(), to, kind, title, body, link, at: new Date().toISOString(), readBy: [] });
}

const token = () => `inv-${crypto.randomUUID().slice(0, 12)}`;
const inviteLink = (t: string) => `/invite/${t}`;
function sendInvite(s: StaffRecord, by: StaffRecord) {
  const now = new Date();
  s.invite = { status: "sent", sentAt: now.toISOString(), expiresAt: new Date(now.getTime() + INVITE_DAYS * DAY).toISOString(), confirmedAt: null, sentBy: by.id };
  s.inviteToken = token();
  s.password = "";
  // A real backend sends this through the church's Brevo SMTP (§1 step 4).
  return inviteLink(s.inviteToken);
}

/* ================================================================== users */

export function listUsers(u: StaffRecord, q: UsersQuery): Result<UsersList> {
  if (!allowed(u, "people.users")) return no(403, "FORBIDDEN", FORBIDDEN);
  const term = (q.q ?? "").trim().toLowerCase();
  const people = db.staff.filter((s) => !isMember(s));
  const counts: Record<AccountStatus, number> = { invited: 0, active: 0, deactivated: 0 };
  for (const s of people) counts[accountStatus(s)]++;
  const items = people
    .filter((s) => !term || s.fullName.toLowerCase().includes(term) || s.email.includes(term) || (s.jobTitle ?? "").toLowerCase().includes(term))
    .filter((s) => !q.role || s.roles.includes(q.role as Role) || s.templateIds?.includes(q.role))
    .filter((s) => !q.status || accountStatus(s) === q.status)
    .filter((s) => !q.departmentId || s.departmentId === q.departmentId || s.otherDepartmentIds?.includes(q.departmentId))
    .sort((a, b) => a.fullName.localeCompare(b.fullName))
    .map((s) => toPeopleUser(s, u));
  return ok({ items, counts, canManageAdmins: allowed(u, "people.admins") });
}

/** §1 step 2 and §3: email first, then phone. */
export function checkPerson(u: StaffRecord, b: { email?: string; phone?: string }): Result<{ match: PersonMatch | null }> {
  if (!allowed(u, "people.users") && !allowed(u, "people.members") && !allowed(u, "mgt.subadmins")) return no(403, "FORBIDDEN", FORBIDDEN);
  const email = (b.email ?? "").trim().toLowerCase();
  const digits = (b.phone ?? "").replace(/\D/g, "").slice(-10);
  let by: PersonMatch["by"] = "email";
  let s = email ? db.staff.find((x) => x.email === email) : undefined;
  if (!s && digits.length >= 7) {
    s = db.staff.find((x) => x.phone.replace(/\D/g, "").slice(-10) === digits);
    by = "phone";
  }
  return ok({ match: s ? { id: s.id, fullName: s.fullName, email: s.email, phone: s.phone || null, kind: isMember(s) ? "member" : "staff", by, status: accountStatus(s) } : null });
}

function validateUser(u: StaffRecord, f: Partial<UserForm>, selfId: string | null): Result<UserForm> {
  const fields: Record<string, string[]> = {};
  const firstName = (f.firstName ?? "").trim();
  const lastName = (f.lastName ?? "").trim();
  const email = (f.email ?? "").trim().toLowerCase();
  const roles = [...new Set(f.roles ?? [])].filter((r): r is Role => (ROLES as readonly string[]).includes(r));
  const templateIds = [...new Set(f.templateIds ?? [])].filter((t) => store().templates.some((x) => x.id === t));
  if (!firstName) fields.firstName = ["Enter their first name"];
  if (!lastName) fields.lastName = ["Enter their last name"];
  if (!EMAIL_RE.test(email)) fields.email = ["Enter a valid email address"];
  else if (db.staff.some((s) => s.email === email && s.id !== selfId)) fields.email = ["Someone already uses this email address"];
  if (!roles.length && !templateIds.length) fields.roles = ["Choose at least one role"];
  if (roles.some((r) => ADMIN_ROLES.includes(r)) && !allowed(u, "people.admins")) fields.roles = ["Only the Super Admin can give an admin role"];
  if (f.departmentId && !store().departments.some((d) => d.id === f.departmentId)) fields.departmentId = ["Choose a department"];
  if (Object.keys(fields).length) {
    const taken = fields.email?.[0] === "Someone already uses this email address";
    return no(taken ? 409 : 422, taken ? "EMAIL_TAKEN" : "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  }
  return ok({ firstName, lastName, email, phone: (f.phone ?? "").trim(), roles, templateIds, departmentId: f.departmentId || null, jobTitle: (f.jobTitle ?? "").trim(), startDate: f.startDate || "" });
}

const nextId = () => `u${Math.max(...db.staff.filter((s) => /^u\d+$/.test(s.id)).map((s) => Number(s.id.slice(1)))) + 1}`;

/** §1 steps 3–4: add a person and send the invitation (or invite an existing member instead of a duplicate). */
export function inviteUser(u: StaffRecord, b: Partial<UserForm> & { existingId?: string }): Result<InviteResult> {
  if (!allowed(u, "people.users")) return no(403, "FORBIDDEN", FORBIDDEN);
  const existing = b.existingId ? findStaff(b.existingId) : undefined;
  const v = validateUser(u, b, existing?.id ?? null);
  if (!v.ok) return v;
  const f = v.body;
  const now = new Date().toISOString();
  const rec: StaffRecord = existing ?? {
    id: nextId(),
    fullName: "",
    email: f.email,
    phone: "",
    roles: [],
    connectTeam: null,
    isActive: true,
    mustChangePassword: false,
    password: "",
    sessionsRevokedAt: 0,
    createdAt: now,
    lastSignInAt: null,
    rowVer: 0,
    signature: null,
  };
  const keepMember = existing && registered(existing);
  Object.assign(rec, {
    firstName: f.firstName,
    lastName: f.lastName,
    fullName: `${f.firstName} ${f.lastName}`,
    email: f.email,
    phone: f.phone || rec.phone,
    roles: [...new Set([...(existing ? existing.roles.filter((r) => r !== "tkp_member") : []), ...f.roles])],
    templateIds: f.templateIds,
    departmentId: f.departmentId,
    jobTitle: f.jobTitle || null,
    startDate: f.startDate || null,
    rowVer: rec.rowVer + 1,
  });
  if (!rec.roles.length) rec.roles = ["staff"];
  if (!existing) db.staff.push(rec);
  // A member who already has the app keeps their password: the new access applies at their next sign-in.
  const link = keepMember ? undefined : sendInvite(rec, u);
  audit(u.id, existing ? "user.promote" : "user.invite", rec.id, { after: { email: rec.email, roles: rec.roles, templates: rec.templateIds, department: deptName(rec.departmentId) } });
  return ok({ user: toPeopleUser(rec, u), ...(link ? { demoLink: link } : {}) }, existing ? 200 : 201);
}

export function updateUser(u: StaffRecord, id: string, b: Partial<UserForm> & { rowVer?: number }): Result<{ user: PeopleUser }> {
  if (!allowed(u, "people.users")) return no(403, "FORBIDDEN", FORBIDDEN);
  const rec = findStaff(id);
  if (!rec) return no(404, "NOT_FOUND", "That person no longer exists.");
  if (!canEditUser(u, rec)) return no(403, "FORBIDDEN", "Only the Super Admin can change a Super Admin.");
  if (b.rowVer !== rec.rowVer) return no(409, "CONFLICT", `Someone else changed ${rec.fullName} while you were editing. Reopen to see their changes.`);
  const v = validateUser(u, b, rec.id);
  if (!v.ok) return v;
  const f = v.body;
  const rolesChanged = JSON.stringify([...rec.roles].sort()) !== JSON.stringify([...f.roles].sort());
  if (rec.id === u.id && rolesChanged) return no(409, "SELF_ROLE", "You can't change your own role. Ask another admin.");
  const supers = db.staff.filter((s) => s.isActive && s.roles.includes("super_admin"));
  if (rec.roles.includes("super_admin") && !f.roles.includes("super_admin") && supers.length <= 1) return no(409, "LAST_SUPER_ADMIN", "TKP Hub must keep at least one active Super Admin.");
  const before = { roles: rec.roles, templates: rec.templateIds ?? [], department: deptName(rec.departmentId), jobTitle: rec.jobTitle ?? null };
  Object.assign(rec, { firstName: f.firstName, lastName: f.lastName, fullName: `${f.firstName} ${f.lastName}`, phone: f.phone, roles: f.roles, templateIds: f.templateIds, departmentId: f.departmentId, jobTitle: f.jobTitle || null, startDate: f.startDate || null });
  rec.rowVer++;
  audit(u.id, "user.update", rec.id, { before, after: { roles: rec.roles, templates: rec.templateIds, department: deptName(rec.departmentId), jobTitle: rec.jobTitle } });
  return ok({ user: toPeopleUser(rec, u) });
}

/** §1: Resend works for Sent and Expired invitations; a Confirmed one can be resent too. */
export function resendInvite(u: StaffRecord, id: string): Result<InviteResult> {
  if (!allowed(u, "people.users") && !allowed(u, "people.members")) return no(403, "FORBIDDEN", FORBIDDEN);
  const rec = findStaff(id);
  if (!rec) return no(404, "NOT_FOUND", "That person no longer exists.");
  if (!rec.isActive) return no(409, "DEACTIVATED", "Reactivate them before sending an invitation.");
  if (rec.invite?.status === "confirmed") {
    audit(u.id, "user.invite.resend", rec.id, { after: { confirmed: true } });
    return ok({ user: toPeopleUser(rec, u) });
  }
  const link = sendInvite(rec, u);
  audit(u.id, "user.invite.resend", rec.id);
  return ok({ user: toPeopleUser(rec, u), demoLink: link });
}

/** §1: revoke an unused invitation. Nothing else about the person changes. */
export function revokeInvite(u: StaffRecord, id: string): Result<{ user: PeopleUser }> {
  if (!allowed(u, "people.users")) return no(403, "FORBIDDEN", FORBIDDEN);
  const rec = findStaff(id);
  if (!rec?.invite) return no(404, "NOT_FOUND", "There's no invitation to revoke.");
  if (rec.invite.status === "confirmed") return no(409, "CONFIRMED", "They've already accepted. Deactivate them instead.");
  rec.invite = { ...rec.invite, status: "revoked" };
  rec.inviteToken = null;
  audit(u.id, "user.invite.revoke", rec.id);
  return ok({ user: toPeopleUser(rec, u) });
}

export function setActive(u: StaffRecord, id: string, active: boolean): Result<{ user: PeopleUser }> {
  if (!allowed(u, "people.users")) return no(403, "FORBIDDEN", FORBIDDEN);
  const rec = findStaff(id);
  if (!rec) return no(404, "NOT_FOUND", "That person no longer exists.");
  if (!canEditUser(u, rec)) return no(403, "FORBIDDEN", "Only the Super Admin can change a Super Admin.");
  if (rec.id === u.id) return no(409, "SELF_DEACTIVATE", "You can't deactivate your own account.");
  if (!active && rec.roles.includes("super_admin") && db.staff.filter((s) => s.isActive && s.roles.includes("super_admin")).length <= 1)
    return no(409, "LAST_SUPER_ADMIN", "TKP Hub must keep at least one active Super Admin.");
  if (rec.isActive === active) return ok({ user: toPeopleUser(rec, u) });
  rec.isActive = active;
  if (!active) rec.sessionsRevokedAt = Date.now() + 1;
  rec.rowVer++;
  audit(u.id, active ? "user.reactivate" : "user.deactivate", rec.id, { before: { isActive: !active }, after: { isActive: active } });
  return ok({ user: toPeopleUser(rec, u) });
}

/** §1: a password reset link sent on their behalf (by email, through Brevo). */
export function sendResetLink(u: StaffRecord, id: string): Result<{ sentTo: string }> {
  if (!allowed(u, "people.users")) return no(403, "FORBIDDEN", FORBIDDEN);
  const rec = findStaff(id);
  if (!rec) return no(404, "NOT_FOUND", "That person no longer exists.");
  if (!canEditUser(u, rec)) return no(403, "FORBIDDEN", "Only the Super Admin can change a Super Admin.");
  if (!registered(rec)) return no(409, "NOT_REGISTERED", "They haven't registered yet. Resend the invitation instead.");
  audit(u.id, "user.password.reset_link", rec.id);
  return ok({ sentTo: rec.email });
}

/** §1: bulk-reassign a deactivated person's open tasks. */
export function reassignTasks(u: StaffRecord, id: string, b: { toId?: string }): Result<{ moved: number }> {
  if (!allowed(u, "people.users")) return no(403, "FORBIDDEN", FORBIDDEN);
  const to = findStaff(b.toId);
  if (!to || !to.isActive) return no(422, "VALIDATION_FAILED", "Choose who takes the tasks.", { toId: ["Choose who takes the tasks"] });
  const open = store().entries.filter((e) => e.kind === "task" && e.assigneeId === id && e.status === "open");
  for (const e of open) e.assigneeId = to.id;
  if (open.length) notify(to.id, "task", `${open.length} task${open.length === 1 ? "" : "s"} passed to you`, `From ${nameOf(id)}, who is no longer active.`, "/mgt/tasks");
  audit(u.id, "user.tasks.reassign", id, { after: { to: to.fullName, moved: open.length } });
  return ok({ moved: open.length });
}

/* ---------------------------------------------------- invitations (public) */

export function readInvite(t: string): Result<{ fullName: string; email: string; expired: boolean }> {
  const s = db.staff.find((x) => x.inviteToken === t);
  if (!s || !s.invite || s.invite.status === "revoked" || s.invite.status === "confirmed") return no(404, "NOT_FOUND", "This invitation link isn't valid any more. Ask the church office to send a new one.");
  sweepInvite(s);
  return ok({ fullName: s.fullName, email: s.email, expired: s.invite.status === "expired" });
}

/** §1 step 5: the person confirms and chooses a password; Invited becomes Active. */
export function acceptInvite(t: string, b: { password?: string }): Result<{ email: string }> {
  const s = db.staff.find((x) => x.inviteToken === t);
  if (!s?.invite || s.invite.status === "revoked" || s.invite.status === "confirmed") return no(404, "NOT_FOUND", "This invitation link isn't valid any more. Ask the church office to send a new one.");
  sweepInvite(s);
  if (s.invite.status === "expired") return no(410, "EXPIRED", "This invitation has expired. Ask the church office to send a new one.");
  const check = checkPassword(b.password ?? "");
  if (!check.ok) return no(422, "VALIDATION_FAILED", "Choose a password that meets every rule.", { password: ["Choose a password that meets every rule"] });
  s.password = b.password!;
  s.invite = { ...s.invite, status: "confirmed", confirmedAt: new Date().toISOString() };
  s.inviteToken = null;
  s.mustChangePassword = false;
  s.rowVer++;
  audit(s.id, "user.invite.confirm", s.id);
  if (s.invite.sentBy) notify(s.invite.sentBy, "invite", `${s.fullName} accepted the invitation`, "Their account is active now.", "/people/users");
  return ok({ email: s.email });
}

/* ========================================================= role templates */

export function listRoles(u: StaffRecord): Result<{ items: RoleCard[]; grantable: Permission[] }> {
  if (!allowed(u, "people.users")) return no(403, "FORBIDDEN", FORBIDDEN);
  const builtIn: RoleCard[] = ROLES.filter((r) => r !== "hop_member").map((r) => ({
    id: r,
    name: ROLE_LABEL[r],
    description: ROLE_SUMMARY[r],
    permissions: [...ROLE_PERMISSIONS[r]],
    builtIn: true,
    userCount: db.staff.filter((s) => s.isActive && s.roles.includes(r)).length,
  }));
  const custom: RoleCard[] = store().templates.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    permissions: [...t.permissions],
    builtIn: false,
    userCount: db.staff.filter((s) => s.isActive && s.templateIds?.includes(t.id)).length,
  }));
  const grantable = PERMISSIONS.filter((p) => (TEMPLATE_AREAS as readonly string[]).includes(PERMISSION_LABEL[p].area) && p !== "people.admins" && p !== "mgt.donor.identity" && p !== "mgt.statements");
  return ok({ items: [...custom, ...builtIn], grantable });
}

function validateTemplate(f: Partial<TemplateForm>, selfId: string | null): Result<TemplateForm> {
  const name = (f.name ?? "").trim();
  const allowedKeys = new Set(PERMISSIONS.filter((p) => (TEMPLATE_AREAS as readonly string[]).includes(PERMISSION_LABEL[p].area) && p !== "people.admins" && p !== "mgt.donor.identity" && p !== "mgt.statements"));
  const permissions = [...new Set(f.permissions ?? [])].filter((p) => allowedKeys.has(p));
  const fields: Record<string, string[]> = {};
  if (name.length < 2) fields.name = ["Name the role"];
  else if (store().templates.some((t) => t.name.toLowerCase() === name.toLowerCase() && t.id !== selfId) || Object.values(ROLE_LABEL).some((l) => l.toLowerCase() === name.toLowerCase()))
    fields.name = ["A role already has this name"];
  if (!permissions.length) fields.permissions = ["Tick at least one permission"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  return ok({ name, description: (f.description ?? "").trim(), permissions });
}

export function createTemplate(u: StaffRecord, f: Partial<TemplateForm>): Result<{ id: string }> {
  if (!allowed(u, "people.roles")) return no(403, "FORBIDDEN", FORBIDDEN);
  const v = validateTemplate(f, null);
  if (!v.ok) return v;
  const id = `t-${crypto.randomUUID().slice(0, 8)}`;
  store().templates.push({ id, ...v.body, createdAt: new Date().toISOString(), createdBy: u.id });
  audit(u.id, "role.template.create", id, { after: { ...v.body } });
  return ok({ id }, 201);
}

export function updateTemplate(u: StaffRecord, id: string, f: Partial<TemplateForm>): Result<{ id: string }> {
  if (!allowed(u, "people.roles")) return no(403, "FORBIDDEN", FORBIDDEN);
  const t = store().templates.find((x) => x.id === id);
  if (!t) return no(404, "NOT_FOUND", "That role no longer exists.");
  const v = validateTemplate(f, id);
  if (!v.ok) return v;
  const before = { name: t.name, permissions: t.permissions };
  Object.assign(t, v.body);
  audit(u.id, "role.template.update", id, { before, after: { name: t.name, permissions: t.permissions } });
  return ok({ id });
}

export function deleteTemplate(u: StaffRecord, id: string): Result<{ deleted: true }> {
  if (!allowed(u, "people.roles")) return no(403, "FORBIDDEN", FORBIDDEN);
  const t = store().templates.find((x) => x.id === id);
  if (!t) return no(404, "NOT_FOUND", "That role no longer exists.");
  const users = db.staff.filter((s) => s.templateIds?.includes(id));
  if (users.length) return no(409, "IN_USE", `${users.length} ${users.length === 1 ? "person has" : "people have"} this role. Give them another role first.`);
  store().templates = store().templates.filter((x) => x.id !== id);
  audit(u.id, "role.template.delete", id, { before: { name: t.name } });
  return ok({ deleted: true });
}

/* ============================================================ departments */

const membersOf = (d: DepartmentRecord) => db.staff.filter((s) => s.departmentId === d.id || s.otherDepartmentIds?.includes(d.id));
const recordsOf = (id: string) =>
  store().entries.filter((e) => e.departmentId === id).length + store().incidents.filter((i) => i.departmentId === id).length + store().assets.filter((a) => a.departmentId === id).length;

function toDepartment(d: DepartmentRecord): Department {
  return {
    id: d.id,
    name: d.name,
    description: d.description,
    status: d.status,
    hodId: d.hodId,
    hodName: nameOf(d.hodId),
    deputyId: d.deputyId,
    deputyName: nameOf(d.deputyId),
    memberCount: membersOf(d).filter((s) => s.isActive).length,
    openTasks: store().entries.filter((e) => e.departmentId === d.id && e.kind === "task" && e.status !== "approved").length,
    records: recordsOf(d.id),
    createdAt: d.createdAt,
    rowVer: d.rowVer,
  };
}

/** §2: admins and Senior Pastor see every department; a HOD sees their own. */
export function listDepartments(u: StaffRecord): Result<{ items: Department[]; canEdit: boolean }> {
  if (!allowed(u, "people.departments.view")) return no(403, "FORBIDDEN", FORBIDDEN);
  const all = allowed(u, "people.departments") || allowed(u, "mgt.all") || allowed(u, "people.users");
  const mine = new Set([...headOf(u), u.departmentId ?? "", ...(u.otherDepartmentIds ?? [])]);
  const items = store().departments.filter((d) => all || mine.has(d.id)).sort((a, b) => a.name.localeCompare(b.name)).map(toDepartment);
  return ok({ items, canEdit: allowed(u, "people.departments") });
}

export function getDepartment(u: StaffRecord, id: string): Result<DepartmentDetail> {
  const list = listDepartments(u);
  if (!list.ok) return list;
  const d = store().departments.find((x) => x.id === id);
  if (!d || !list.body.items.some((x) => x.id === id)) return no(404, "NOT_FOUND", "That department doesn't exist or isn't yours.");
  const members = membersOf(d)
    .filter((s) => s.isActive)
    .map((s) => ({ id: s.id, fullName: s.fullName, email: s.email, jobTitle: s.jobTitle ?? null, roles: [...s.roles], primary: s.departmentId === d.id, isHod: d.hodId === s.id, isDeputy: d.deputyId === s.id }))
    .sort((a, b) => Number(b.isHod) - Number(a.isHod) || Number(b.isDeputy) - Number(a.isDeputy) || a.fullName.localeCompare(b.fullName));
  return ok({ ...toDepartment(d), members, canEdit: allowed(u, "people.departments"), canAddMembers: allowed(u, "people.departments") || headOf(u).includes(id) });
}

/** The HOD role follows the department records: it goes when they head nothing (§2, "takes effect on their next screen load"). */
function syncHodRole(ids: (string | null)[]) {
  for (const id of ids) {
    const s = findStaff(id);
    if (!s) continue;
    const heads = headOf(s).length > 0;
    if (heads && !s.roles.includes("hod")) s.roles = [...s.roles, "hod"];
    if (!heads && s.roles.includes("hod")) s.roles = s.roles.filter((r) => r !== "hod");
    if (!s.roles.length) s.roles = ["staff"];
  }
}

function validateDept(f: Partial<DepartmentForm>, selfId: string | null): Result<DepartmentForm> {
  const name = (f.name ?? "").trim();
  const fields: Record<string, string[]> = {};
  if (name.length < 2) fields.name = ["Name the department"];
  else if (store().departments.some((d) => d.name.toLowerCase() === name.toLowerCase() && d.id !== selfId)) fields.name = ["A department already has this name"];
  for (const k of ["hodId", "deputyId"] as const) {
    const s = findStaff(f[k]);
    if (f[k] && (!s || !s.isActive)) fields[k] = ["Choose an active person"];
  }
  if (f.hodId && f.hodId === f.deputyId) fields.deputyId = ["The deputy can't also be the HOD"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  return ok({ name, description: (f.description ?? "").trim().slice(0, 240), hodId: f.hodId || null, deputyId: f.deputyId || null });
}

/** Whoever leads a department is also in it. */
function ensureIn(id: string | null, deptId: string) {
  const s = findStaff(id);
  if (!s || s.departmentId === deptId || s.otherDepartmentIds?.includes(deptId)) return;
  if (!s.departmentId) s.departmentId = deptId;
  else s.otherDepartmentIds = [...(s.otherDepartmentIds ?? []), deptId];
}

export function createDepartment(u: StaffRecord, f: Partial<DepartmentForm>): Result<Department> {
  if (!allowed(u, "people.departments")) return no(403, "FORBIDDEN", "Only the Super Admin and Church Admin create departments.");
  const v = validateDept(f, null);
  if (!v.ok) return v;
  const d: DepartmentRecord = { id: `d-${crypto.randomUUID().slice(0, 8)}`, ...v.body, status: "active", createdAt: new Date().toISOString(), rowVer: 1 };
  store().departments.push(d);
  ensureIn(d.hodId, d.id);
  ensureIn(d.deputyId, d.id);
  syncHodRole([d.hodId, d.deputyId]);
  audit(u.id, "department.create", d.id, { after: { name: d.name, hod: nameOf(d.hodId), deputy: nameOf(d.deputyId) } });
  return ok(toDepartment(d), 201);
}

export function updateDepartment(u: StaffRecord, id: string, f: Partial<DepartmentForm> & { rowVer?: number }): Result<Department> {
  if (!allowed(u, "people.departments")) return no(403, "FORBIDDEN", "Only the Super Admin and Church Admin change departments.");
  const d = store().departments.find((x) => x.id === id);
  if (!d) return no(404, "NOT_FOUND", "That department no longer exists.");
  if (f.rowVer !== d.rowVer) return no(409, "CONFLICT", "Someone else changed this department. Reopen it to see their changes.");
  const v = validateDept(f, id);
  if (!v.ok) return v;
  const before = { name: d.name, hod: nameOf(d.hodId), deputy: nameOf(d.deputyId) };
  const old = [d.hodId, d.deputyId];
  Object.assign(d, v.body);
  d.rowVer++;
  ensureIn(d.hodId, d.id);
  ensureIn(d.deputyId, d.id);
  syncHodRole([...old, d.hodId, d.deputyId]);
  audit(u.id, "department.update", d.id, { before, after: { name: d.name, hod: nameOf(d.hodId), deputy: nameOf(d.deputyId) } });
  return ok(toDepartment(d));
}

export function setDepartmentStatus(u: StaffRecord, id: string, active: boolean): Result<Department> {
  if (!allowed(u, "people.departments")) return no(403, "FORBIDDEN", FORBIDDEN);
  const d = store().departments.find((x) => x.id === id);
  if (!d) return no(404, "NOT_FOUND", "That department no longer exists.");
  d.status = active ? "active" : "inactive";
  d.rowVer++;
  syncHodRole([d.hodId, d.deputyId]);
  audit(u.id, active ? "department.reactivate" : "department.deactivate", d.id, { after: { name: d.name } });
  return ok(toDepartment(d));
}

/** §2: a department with tasks, assets or incidents can't be deleted, only deactivated. */
export function deleteDepartment(u: StaffRecord, id: string): Result<{ deleted: true }> {
  if (!allowed(u, "people.departments")) return no(403, "FORBIDDEN", FORBIDDEN);
  const d = store().departments.find((x) => x.id === id);
  if (!d) return no(404, "NOT_FOUND", "That department no longer exists.");
  const n = recordsOf(id);
  if (n) return no(409, "HAS_RECORDS", `${d.name} has ${n} task${n === 1 ? "" : "s"}, assets or incidents attached. Deactivate it instead.`);
  store().departments = store().departments.filter((x) => x.id !== id);
  for (const s of db.staff) {
    if (s.departmentId === id) s.departmentId = null;
    if (s.otherDepartmentIds?.includes(id)) s.otherDepartmentIds = s.otherDepartmentIds.filter((x) => x !== id);
  }
  syncHodRole([d.hodId, d.deputyId]);
  audit(u.id, "department.delete", id, { before: { name: d.name } });
  return ok({ deleted: true });
}

/** §2: admins map anyone; a HOD adds existing users to their own department. */
export function addDepartmentMembers(u: StaffRecord, id: string, b: { userIds?: string[]; primary?: boolean }): Result<{ added: number }> {
  const d = store().departments.find((x) => x.id === id);
  if (!d) return no(404, "NOT_FOUND", "That department no longer exists.");
  if (!allowed(u, "people.departments") && !headOf(u).includes(id)) return no(403, "FORBIDDEN", "Only admins and this department's HOD add people to it.");
  let added = 0;
  for (const uid of b.userIds ?? []) {
    const s = findStaff(uid);
    if (!s || s.departmentId === id || s.otherDepartmentIds?.includes(id)) continue;
    if (b.primary || !s.departmentId) {
      if (s.departmentId) s.otherDepartmentIds = [...(s.otherDepartmentIds ?? []), s.departmentId];
      s.departmentId = id;
    } else s.otherDepartmentIds = [...(s.otherDepartmentIds ?? []), id];
    added++;
  }
  audit(u.id, "department.members.add", id, { after: { added } });
  return ok({ added });
}

export function removeDepartmentMember(u: StaffRecord, id: string, userId: string): Result<{ removed: true }> {
  if (!allowed(u, "people.departments")) return no(403, "FORBIDDEN", "Only admins remove people from a department.");
  const d = store().departments.find((x) => x.id === id);
  const s = findStaff(userId);
  if (!d || !s) return no(404, "NOT_FOUND", "That person or department no longer exists.");
  if (d.hodId === userId || d.deputyId === userId) return no(409, "IS_HEAD", "Choose another HOD or deputy first.");
  if (s.departmentId === id) {
    s.departmentId = s.otherDepartmentIds?.[0] ?? null;
    s.otherDepartmentIds = (s.otherDepartmentIds ?? []).slice(1);
  } else s.otherDepartmentIds = (s.otherDepartmentIds ?? []).filter((x) => x !== id);
  audit(u.id, "department.members.remove", id, { after: { person: s.fullName } });
  return ok({ removed: true });
}

/** §2: map people to departments from a CSV of email, department. */
export function mapDepartmentsCsv(u: StaffRecord, b: { csv?: string }): Result<{ mapped: number; problems: string[] }> {
  if (!allowed(u, "people.departments")) return no(403, "FORBIDDEN", FORBIDDEN);
  const lines = (b.csv ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const problems: string[] = [];
  let mapped = 0;
  lines.forEach((line, i) => {
    const [email = "", dept = ""] = line.split(",").map((x) => x.trim().replace(/^"|"$/g, ""));
    if (i === 0 && email.toLowerCase() === "email") return;
    const s = db.staff.find((x) => x.email === email.toLowerCase());
    const d = store().departments.find((x) => x.name.toLowerCase() === dept.toLowerCase());
    if (!s) return void problems.push(`Row ${i + 1}: nobody on TKP Hub uses ${email || "that email"}.`);
    if (!d) return void problems.push(`Row ${i + 1}: there's no department called "${dept}".`);
    if (s.departmentId !== d.id) {
      if (s.departmentId && !s.otherDepartmentIds?.includes(s.departmentId)) s.otherDepartmentIds = [...(s.otherDepartmentIds ?? []), s.departmentId];
      s.departmentId = d.id;
      s.otherDepartmentIds = (s.otherDepartmentIds ?? []).filter((x) => x !== d.id);
      mapped++;
    }
  });
  audit(u.id, "department.members.csv", null, { after: { mapped, problems: problems.length } });
  return ok({ mapped, problems });
}

/* ================================================================ members */

export const registrationOf = (s: StaffRecord): Registration => {
  sweepInvite(s);
  if (!s.invite) return s.password ? "registered" : "not_invited";
  return s.invite.status === "confirmed" ? "registered" : s.invite.status === "expired" ? "expired" : s.invite.status === "sent" ? "invited" : "not_invited";
};

function toMemberRow(s: StaffRecord): MemberRow {
  const { firstName, lastName } = splitName(s);
  return {
    id: s.id,
    firstName,
    lastName,
    fullName: s.fullName,
    email: s.email,
    phone: s.phone || null,
    memberNo: s.memberNo ?? `TKP-${s.id.toUpperCase()}`,
    membershipDate: s.membershipDate ?? null,
    departmentId: s.departmentId ?? null,
    departmentName: deptName(s.departmentId),
    notes: s.notes ?? "",
    registration: registrationOf(s),
    worker: !isMember(s),
    createdAt: s.createdAt,
  };
}

export function listMembers(u: StaffRecord): Result<{ items: MemberRow[] }> {
  if (!allowed(u, "people.members")) return no(403, "FORBIDDEN", "Only the Super Admin and Church Admin add members. Ask an admin.");
  const items = db.staff.filter((s) => s.roles.includes("tkp_member") || s.memberNo).sort((a, b) => a.fullName.localeCompare(b.fullName)).map(toMemberRow);
  return ok({ items });
}

const nextMemberNo = () => `TKP-${String(++store().seq.member).padStart(5, "0")}`;

function newMember(f: { firstName: string; lastName: string; email: string; phone: string; membershipDate: string | null; departmentId: string | null; notes: string }): StaffRecord {
  const rec: StaffRecord = {
    id: nextId(),
    fullName: `${f.firstName} ${f.lastName}`,
    firstName: f.firstName,
    lastName: f.lastName,
    email: f.email,
    phone: f.phone,
    roles: ["tkp_member"],
    connectTeam: null,
    isActive: true,
    mustChangePassword: false,
    password: "",
    sessionsRevokedAt: 0,
    createdAt: new Date().toISOString(),
    lastSignInAt: null,
    rowVer: 1,
    signature: null,
    memberNo: nextMemberNo(),
    membershipDate: f.membershipDate,
    departmentId: f.departmentId,
    notes: f.notes,
    invite: null,
  };
  db.staff.push(rec);
  return rec;
}

/** §3: one member at a time. Created members never see Management 360 unless flagged as workers. */
export function createMember(u: StaffRecord, f: Partial<MemberForm>): Result<{ member: MemberRow; demoLink?: string }> {
  if (!allowed(u, "people.members")) return no(403, "FORBIDDEN", "Only the Super Admin and Church Admin add members. Ask an admin.");
  const fields: Record<string, string[]> = {};
  const firstName = (f.firstName ?? "").trim();
  const lastName = (f.lastName ?? "").trim();
  const email = (f.email ?? "").trim().toLowerCase();
  if (!firstName) fields.firstName = ["Enter their first name"];
  if (!lastName) fields.lastName = ["Enter their last name"];
  if (!EMAIL_RE.test(email)) fields.email = ["Enter a valid email address"];
  else if (db.staff.some((s) => s.email === email)) fields.email = ["Someone already uses this email address"];
  if (Object.keys(fields).length) return no(fields.email?.[0]?.startsWith("Someone") ? 409 : 422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  const rec = newMember({ firstName, lastName, email, phone: (f.phone ?? "").trim(), membershipDate: f.membershipDate || null, departmentId: f.departmentId || null, notes: (f.notes ?? "").trim() });
  const link = f.sendInvite ? sendInvite(rec, u) : undefined;
  audit(u.id, "member.create", rec.id, { after: { email: rec.email, memberNo: rec.memberNo, invited: !!f.sendInvite } });
  return ok({ member: toMemberRow(rec), ...(link ? { demoLink: link } : {}) }, 201);
}

/** Splits one CSV line, keeping commas inside quotes. */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === "," && !q) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** §3 bulk upload step 2: a preview with every problem, before anything is created. */
export function previewMembers(u: StaffRecord, b: { csv?: string }): Result<ImportPreview> {
  if (!allowed(u, "people.members")) return no(403, "FORBIDDEN", FORBIDDEN);
  const lines = (b.csv ?? "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return no(422, "VALIDATION_FAILED", "The file is empty.");
  const head = cells(lines[0]!.toLowerCase()).map((h) => h.replace(/\s+/g, "_"));
  const col = (name: string) => head.indexOf(name);
  if (col("email") < 0 || col("first_name") < 0) return no(422, "VALIDATION_FAILED", "Use the template: the first row must name the columns (first_name, last_name, email, phone, membership_date, department).");
  const seen = new Set<string>();
  const rows: ImportRow[] = lines.slice(1).map((line, i) => {
    const c = cells(line);
    const get = (n: string) => (col(n) >= 0 ? (c[col(n)] ?? "") : "");
    const email = get("email").toLowerCase();
    const r: ImportRow = { row: i + 2, firstName: get("first_name"), lastName: get("last_name"), email, phone: get("phone"), membershipDate: get("membership_date"), department: get("department"), outcome: "create", message: "" };
    if (!email) Object.assign(r, { outcome: "error", message: "Missing email" });
    else if (!EMAIL_RE.test(email)) Object.assign(r, { outcome: "error", message: "The email isn't valid" });
    else if (!r.firstName || !r.lastName) Object.assign(r, { outcome: "error", message: "Missing first or last name" });
    else if (r.membershipDate && Number.isNaN(Date.parse(r.membershipDate))) Object.assign(r, { outcome: "error", message: "Membership date must look like 2025-06-01" });
    else if (r.department && !store().departments.some((d) => d.name.toLowerCase() === r.department.toLowerCase())) Object.assign(r, { outcome: "error", message: `No department called "${r.department}"` });
    else if (seen.has(email)) Object.assign(r, { outcome: "duplicate_file", message: "This email is already higher up in the file" });
    else if (db.staff.some((s) => s.email === email)) Object.assign(r, { outcome: "duplicate_system", message: "Already on TKP Hub: skipped" });
    if (email) seen.add(email);
    return r;
  });
  const counts = { create: 0, duplicate_file: 0, duplicate_system: 0, error: 0 };
  for (const r of rows) counts[r.outcome]++;
  return ok({ rows, counts });
}

/** §3 steps 3–4: create the valid rows, skip the rest, and optionally invite everyone new at once. */
export function importMembers(u: StaffRecord, b: { csv?: string; sendInvites?: boolean }): Result<ImportResult> {
  const p = previewMembers(u, b);
  if (!p.ok) return p;
  let created = 0;
  let invited = 0;
  const rows = p.body.rows.map((r) => {
    if (r.outcome !== "create") return { ...r, result: "skipped" as const, memberNo: null };
    const dept = store().departments.find((d) => d.name.toLowerCase() === r.department.toLowerCase());
    const rec = newMember({ firstName: r.firstName, lastName: r.lastName, email: r.email, phone: r.phone, membershipDate: r.membershipDate || null, departmentId: dept?.id ?? null, notes: "" });
    created++;
    if (b.sendInvites) {
      sendInvite(rec, u);
      invited++;
    }
    return { ...r, result: "created" as const, memberNo: rec.memberNo ?? null };
  });
  audit(u.id, "member.import", null, { after: { created, skipped: rows.length - created, invited } });
  return ok({ rows, created, skipped: rows.length - created, invited });
}

/** §3 step 4: resend to everyone still unregistered. */
export function inviteUnregistered(u: StaffRecord): Result<{ invited: number }> {
  if (!allowed(u, "people.members")) return no(403, "FORBIDDEN", FORBIDDEN);
  const todo = db.staff.filter((s) => s.isActive && (s.roles.includes("tkp_member") || s.memberNo) && registrationOf(s) !== "registered" && registrationOf(s) !== "invited");
  for (const s of todo) sendInvite(s, u);
  audit(u.id, "member.invite.bulk", null, { after: { invited: todo.length } });
  return ok({ invited: todo.length });
}

/* ============================================================ sub-admins */

export function listSubAdmins(u: StaffRecord): Result<{ items: SubAdmin[] }> {
  if (!allowed(u, "mgt.subadmins")) return no(403, "FORBIDDEN", FORBIDDEN);
  const items = db.staff
    .filter((s) => s.mgtModules?.length || s.roles.includes("mgt_subadmin"))
    .map((s) => ({ id: s.id, fullName: s.fullName, email: s.email, modules: [...(s.mgtModules ?? [])], active: s.isActive && s.roles.includes("mgt_subadmin"), since: s.mgtModulesSince ?? s.createdAt, addedBy: nameOf(s.mgtModulesBy) }))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.fullName.localeCompare(b.fullName));
  return ok({ items });
}

const cleanModules = (m: unknown): MgtModule[] => (Array.isArray(m) ? [...new Set(m)].filter((x): x is MgtModule => (MGT_MODULES as readonly string[]).includes(x)) : []);

/** §8.8: a TKP 360 Admin makes an existing member a sub-admin, with module permissions. */
export function addSubAdmin(u: StaffRecord, b: { personId?: string; modules?: MgtModule[] }): Result<SubAdmin> {
  if (!allowed(u, "mgt.subadmins")) return no(403, "FORBIDDEN", "Only the TKP 360 Admin and the Super Admin add sub-admins.");
  const s = findStaff(b.personId);
  const modules = cleanModules(b.modules);
  if (!s || !s.isActive) return no(422, "VALIDATION_FAILED", "Choose an active person.", { personId: ["Choose an active person"] });
  if (!modules.length) return no(422, "VALIDATION_FAILED", "Tick at least one module.", { modules: ["Tick at least one module"] });
  if (s.roles.includes("mgt_subadmin")) return no(409, "ALREADY", `${s.fullName} is already a sub-admin. Change their modules instead.`);
  s.roles = [...s.roles.filter((r) => r !== "tkp_member"), "mgt_subadmin"];
  Object.assign(s, { mgtModules: modules, mgtModulesSince: new Date().toISOString(), mgtModulesBy: u.id });
  audit(u.id, "mgt.subadmin.add", s.id, { after: { modules } });
  notify(s.id, "system", "You're a TKP 360 sub-admin", `You can now use: ${modules.join(", ")}.`, "/mgt");
  const r = listSubAdmins(u);
  return r.ok ? ok(r.body.items.find((x) => x.id === s.id)!, 201) : r;
}

export function updateSubAdmin(u: StaffRecord, id: string, b: { modules?: MgtModule[]; active?: boolean }): Result<SubAdmin> {
  if (!allowed(u, "mgt.subadmins")) return no(403, "FORBIDDEN", FORBIDDEN);
  const s = findStaff(id);
  if (!s?.mgtModules) return no(404, "NOT_FOUND", "That sub-admin no longer exists.");
  if (b.modules) {
    const modules = cleanModules(b.modules);
    if (!modules.length) return no(422, "VALIDATION_FAILED", "Tick at least one module.", { modules: ["Tick at least one module"] });
    audit(u.id, "mgt.subadmin.modules", s.id, { before: { modules: s.mgtModules }, after: { modules } });
    s.mgtModules = modules;
  }
  if (b.active !== undefined) {
    // History is kept: the record stays, only the access goes (§8.8).
    if (b.active && !s.roles.includes("mgt_subadmin")) s.roles = [...s.roles, "mgt_subadmin"];
    if (!b.active) s.roles = s.roles.filter((r) => r !== "mgt_subadmin");
    if (!s.roles.length) s.roles = ["tkp_member"];
    audit(u.id, b.active ? "mgt.subadmin.reactivate" : "mgt.subadmin.deactivate", s.id);
  }
  const r = listSubAdmins(u);
  return r.ok ? ok(r.body.items.find((x) => x.id === s.id)!) : r;
}

/* =================================================== settings (§8.7) */

const CERT_ROLES: Role[] = ["lead_pastor", "course_author", "registrar", "tech_admin", "super_admin"];

export function getProfile(u: StaffRecord): Result<Profile> {
  const { firstName, lastName } = splitName(u);
  return ok({
    id: u.id,
    fullName: u.fullName,
    firstName,
    lastName,
    email: u.email,
    phone: u.phone || null,
    photo: u.photo ?? null,
    jobTitle: u.jobTitle ?? null,
    departmentName: deptName(u.departmentId),
    roles: [...u.roles],
    signsCertificates: u.roles.some((r) => CERT_ROLES.includes(r)) || !!u.signature,
  });
}

/** §8.7: name, phone and photo. The email is the identity and only an admin changes it. */
export function updateProfile(u: StaffRecord, f: Partial<ProfileForm>): Result<Profile> {
  const firstName = (f.firstName ?? "").trim();
  const lastName = (f.lastName ?? "").trim();
  const fields: Record<string, string[]> = {};
  if (!firstName) fields.firstName = ["Enter your first name"];
  if (!lastName) fields.lastName = ["Enter your last name"];
  if (f.photo && (typeof f.photo !== "string" || !/^data:image\/(png|jpeg|webp);base64,/.test(f.photo) || f.photo.length > 400_000)) fields.photo = ["Use a JPG or PNG under 300 KB"];
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", Object.values(fields)[0]![0]!, fields);
  const before = { fullName: u.fullName, phone: u.phone };
  Object.assign(u, { firstName, lastName, fullName: `${firstName} ${lastName}`, phone: (f.phone ?? "").trim(), photo: f.photo ?? null });
  u.rowVer++;
  audit(u.id, "account.profile.update", u.id, { before, after: { fullName: u.fullName, phone: u.phone, photo: !!u.photo } });
  return getProfile(u);
}

/* ===================================================== notifications */

const visibleTo = (u: StaffRecord, n: NotificationRecord) => n.to === u.id || ((PERMISSIONS as readonly string[]).includes(n.to) && allowed(u, n.to as Permission));

export function listNotifications(u: StaffRecord): Result<NotificationsResponse> {
  const items: Notification[] = store()
    .notifications.filter((n) => visibleTo(u, n))
    .slice(0, 40)
    .map(({ to: _to, readBy, ...n }) => ({ ...n, read: readBy.includes(u.id) }));
  return ok({ items, unread: items.filter((n) => !n.read).length });
}

export function markNotifications(u: StaffRecord, b: { ids?: string[]; all?: boolean }): Result<NotificationsResponse> {
  for (const n of store().notifications)
    if (visibleTo(u, n) && (b.all || b.ids?.includes(n.id)) && !n.readBy.includes(u.id)) n.readBy.push(u.id);
  return listNotifications(u);
}
