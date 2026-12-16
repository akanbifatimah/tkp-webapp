import type { MgtModule, Permission, Role } from "@/lib/permissions";

/**
 * User management, departments and members (TKP Management 360 PRD, Dec 2026,
 * §1–3, §8.7). Nobody signs themselves up: an admin adds them by email and they
 * confirm an invitation. Email is the unique key.
 */

/* ------------------------------------------------------------------ users */

export type AccountStatus = "invited" | "active" | "deactivated";
export const ACCOUNT_STATUS_LABEL: Record<AccountStatus, string> = { invited: "Invited", active: "Active", deactivated: "Deactivated" };

export type InviteStatus = "sent" | "confirmed" | "expired" | "revoked";
export const INVITE_LABEL: Record<InviteStatus, string> = { sent: "Sent", confirmed: "Confirmed", expired: "Expired", revoked: "Revoked" };

/** §1: invitation links last 7 days. */
export const INVITE_DAYS = 7;

export type Invite = { status: InviteStatus; sentAt: string; expiresAt: string; confirmedAt: string | null; sentBy: string | null };

export type PeopleUser = {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  phone: string | null;
  roles: Role[];
  templateIds: string[];
  departmentId: string | null;
  departmentName: string | null;
  otherDepartmentIds: string[];
  jobTitle: string | null;
  startDate: string | null;
  status: AccountStatus;
  invite: Invite | null;
  /** False until they confirm an invitation and choose a password ("Not yet registered"). */
  registered: boolean;
  mgtModules: MgtModule[];
  openTasks: number;
  lastSignInAt: string | null;
  createdAt: string;
  rowVer: number;
  /** The caller may change this person (a Church Admin can't touch a Super Admin). */
  canEdit: boolean;
};

export type UsersQuery = { q?: string; role?: string; status?: AccountStatus | ""; departmentId?: string };
export type UsersList = { items: PeopleUser[]; counts: Record<AccountStatus, number>; canManageAdmins: boolean };

export type UserForm = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  roles: Role[];
  templateIds: string[];
  departmentId: string | null;
  jobTitle: string;
  startDate: string;
};

/** §1 step 2: someone already on TKP Hub with this email (or phone). */
export type PersonMatch = { id: string; fullName: string; email: string; phone: string | null; kind: "staff" | "member"; by: "email" | "phone"; status: AccountStatus };

/** Mock only: the link the invitation email carries, so a demo can open it. */
export type InviteResult = { user: PeopleUser; demoLink?: string };

/* ----------------------------------------------------------- role templates */

/** A role card on Roles & permissions: a built-in role or a template an admin made. */
export type RoleCard = {
  id: string;
  name: string;
  description: string;
  permissions: Permission[];
  builtIn: boolean;
  userCount: number;
};

export type TemplateForm = { name: string; description: string; permissions: Permission[] };

/* -------------------------------------------------------------- departments */

export type DepartmentStatus = "active" | "inactive";

export type Department = {
  id: string;
  name: string;
  description: string;
  status: DepartmentStatus;
  hodId: string | null;
  hodName: string | null;
  deputyId: string | null;
  deputyName: string | null;
  memberCount: number;
  openTasks: number;
  /** Tasks, assets and incidents attached: a department with any can't be deleted (§2). */
  records: number;
  createdAt: string;
  rowVer: number;
};

export type DepartmentForm = { name: string; description: string; hodId: string | null; deputyId: string | null };

export type DeptMember = { id: string; fullName: string; email: string; jobTitle: string | null; roles: Role[]; primary: boolean; isHod: boolean; isDeputy: boolean };

export type DepartmentDetail = Department & { members: DeptMember[]; canEdit: boolean; canAddMembers: boolean };

/* ------------------------------------------------------------------ members */

export type Registration = "registered" | "invited" | "expired" | "not_invited";
export const REGISTRATION_LABEL: Record<Registration, string> = {
  registered: "Registered",
  invited: "Invited",
  expired: "Invitation expired",
  not_invited: "Not yet registered",
};

export type MemberRow = {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  phone: string | null;
  memberNo: string;
  membershipDate: string | null;
  departmentId: string | null;
  departmentName: string | null;
  notes: string;
  registration: Registration;
  /** Also flagged as a worker, so they see Management 360. */
  worker: boolean;
  createdAt: string;
};

export type MemberForm = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  membershipDate: string;
  departmentId: string | null;
  notes: string;
  sendInvite: boolean;
};

export type ImportOutcome = "create" | "duplicate_file" | "duplicate_system" | "error";
export const IMPORT_OUTCOME_LABEL: Record<ImportOutcome, string> = {
  create: "Will be added",
  duplicate_file: "Duplicate in the file",
  duplicate_system: "Already on TKP Hub",
  error: "Fix this row",
};
export type ImportRow = {
  row: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  membershipDate: string;
  department: string;
  outcome: ImportOutcome;
  message: string;
};
export type ImportPreview = { rows: ImportRow[]; counts: Record<ImportOutcome, number> };
export type ImportResult = { rows: (ImportRow & { result: "created" | "skipped"; memberNo: string | null })[]; created: number; skipped: number; invited: number };

export const MEMBER_CSV_COLUMNS = ["first_name", "last_name", "email", "phone", "membership_date", "department"] as const;

/* -------------------------------------------------------- sub-admins (§8.8) */

export type SubAdmin = {
  id: string;
  fullName: string;
  email: string;
  modules: MgtModule[];
  active: boolean;
  since: string;
  addedBy: string | null;
};

/* -------------------------------------------------- settings and notifications */

export type Profile = {
  id: string;
  fullName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  photo: string | null;
  jobTitle: string | null;
  departmentName: string | null;
  roles: Role[];
  /** People who sign Grow certificates keep a signature in Settings. */
  signsCertificates: boolean;
};

export type ProfileForm = { firstName: string; lastName: string; phone: string; photo: string | null };

export type Notification = {
  id: string;
  kind: "invite" | "donation" | "incident" | "task" | "stock" | "system";
  title: string;
  body: string;
  link: string | null;
  at: string;
  read: boolean;
};
export type NotificationsResponse = { items: Notification[]; unread: number };
