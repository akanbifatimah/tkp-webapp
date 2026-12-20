/**
 * Roles and permissions: the one place access rules live (TKP Connect AC-08).
 *
 * The UI never checks role names. It checks permission keys, and roles are
 * templates that bundle keys. Welcome and Connect follow TKP Connect's
 * doc 02 matrix exactly (integration-app/harris-consult/02-roles-and-access.md).
 */

export const ROLES = [
  // The 11 TKP Connect roles (doc 02 §1)
  "tech_admin",
  "tech_team",
  "lead_pastor",
  "church_admin",
  "church_office_admin",
  "church_office",
  "integration_admin",
  "integration_team",
  "welcome_lead",
  "welcome_team",
  "tkp_member",
  // Added for the PRD modules (Part 2)
  "registrar",
  "course_author",
  "grader",
  "project_lead",
  "prayer_coordinator",
  // M10 Events (PRD EV-33): "leader" leads a department; the event team's powers come from grants on each event
  "department_leader",
  "event_team",
  // 168HOP (docs/API.md §26): an account on a 168 Hours of Praise roster. The six roles
  // (Choir Director, Duty Manager, …) belong to each 168HOP event, from its roster.
  "hop_member",
  // TKP Management 360 (PRD Dec 2026 §4): the church office head is the primary
  // Super Admin; the COO hands out tasks and is the TKP 360 Admin; HODs run their
  // department; Staff are workers flagged by an admin; sub-admins get TKP 360 modules.
  "super_admin",
  "coo",
  "hod",
  "staff",
  "mgt_subadmin",
  // Finance (TKP review, Dec 2026): the church accountant and whoever counts the offering
  "finance_team",
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  tech_admin: "Tech Admin",
  tech_team: "Tech Team",
  lead_pastor: "Senior Pastor",
  church_admin: "Church Admin",
  church_office_admin: "Church Office Admin",
  church_office: "Church Office",
  integration_admin: "Integration Admin",
  integration_team: "Integration Team",
  welcome_lead: "Welcome Lead",
  welcome_team: "Welcome Team",
  tkp_member: "TKP Member",
  registrar: "Registrar",
  course_author: "Course Author",
  grader: "Grader",
  project_lead: "Project Lead",
  prayer_coordinator: "Prayer Coordinator",
  department_leader: "Department Leader",
  event_team: "Event Team",
  hop_member: "168HOP member",
  super_admin: "Super Admin",
  coo: "COO",
  hod: "Head of Department",
  staff: "Staff",
  mgt_subadmin: "TKP 360 Sub-admin",
  finance_team: "Finance Team",
};

/** Follow-up team membership, separate from role (doc 02). */
export type ConnectTeam = "church_office" | "integration" | "both";
export type Team = "church_office" | "integration";

export const TEAM_LABEL: Record<Team, string> = {
  church_office: "Church Office",
  integration: "Integration Team",
};

/* ------------------------------------------------------------ permission keys */

export const PERMISSIONS = [
  "welcome.overview.view",
  "welcome.lookup.view",
  "welcome.lcm.view",
  "welcome.export",
  "connect.queue.view",
  "connect.log.view",
  "connect.scripts.view",
  "connect.guestTrack.view",
  "connect.journey.view",
  "connect.phaseBoard.view",
  "connect.metrics.view",
  "belong.view",
  "grow.view",
  "care.view",
  "serve.view",
  "lead.view",
  "go.view",
  "transform.view",
  "member.home",
  // M6 Admin (PRD SA-3, CA-3, F-12)
  "dashboard.view",
  "admin.users",
  "admin.audit",
  "admin.settings",
  // M7 configuration (PRD W-12, W-13, IL-5, CA-2)
  "config.cells",
  "config.services",
  // M7 QR codes (PRD 5.8): see and count, print, create and change
  "qr.view",
  "qr.print",
  "qr.manage",
  "welcome.duplicates.view",
  "welcome.duplicates.merge",
  "welcome.import",
  "welcome.import.followups",
  "reports.view",
  "reports.share",
  // M8 Grow, the Learn admin (PRD 2 rule 3, U11-U13, RG-1 to RG-5)
  "learn.view",
  "learn.all",
  "learn.manage",
  "learn.author",
  "learn.export",
  // M9 Care: Prayer Wall moderation (PRD PR-4, PR-5, PR-7, PR-9, PR-11, OS-1, OS-2)
  "prayer.view",
  "prayer.moderate",
  "prayer.private",
  "prayer.settings",
  // M9 Serve: Projects, following the Figma (member posts reviewed by the pastoral team)
  "projects.view",
  "projects.all",
  "projects.review",
  "projects.lead",
  // M10 Events and the programme builder (PRD EV-33). Roles on one event are grants scoped to it.
  "events.view",
  "events.all",
  "event.create",
  "event.manage",
  "event.template",
  "event.view_summary",
  "event.publish",
  "event.contacts.export",
  // 168HOP (docs/API.md §26): open the module (what they can do comes from the roster), and start a new year
  "hop.view",
  "hop.create",
  // User management (PRD Dec 2026 §1–3): people, the admins themselves, role templates, departments, members
  "people.users",
  "people.admins",
  "people.roles",
  "people.departments",
  "people.departments.view",
  "people.members",
  // TKP Management 360 (§4, §8): open it; see every area; one key per module
  "mgt.view",
  "mgt.all",
  "mgt.burden",
  "mgt.pastoral",
  "mgt.assets",
  "mgt.incidents",
  "mgt.incidents.report",
  "mgt.reports",
  "mgt.calendar",
  "mgt.tasks",
  "mgt.subadmins",
  "mgt.announce",
  "mgt.kpis",
  "mgt.facilities",
  "mgt.checks",
  "mgt.import",
  "mgt.donor.identity",
  "mgt.statements",
  // Give an Item and My Donations (every signed-in person)
  "give.item",
  // Go › Burden Bearers (TKP review, Dec 2026): Super Admin and Church Admin add, remove and deactivate the team
  "burden.team",
  // Finance (TKP review, Dec 2026): totals only; who gives and how much; record gifts and send statements
  "finance.view",
  "finance.donors",
  "finance.manage",
  // Documents and SOPs (review, 18 Dec 2026): read a section's documents; add them; approve them (Super Admin)
  "docs.view",
  "docs.upload",
  "docs.approve",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const WELCOME_ALL: Permission[] = ["welcome.overview.view", "welcome.lookup.view", "welcome.lcm.view"];
const CONNECT_TABS: Permission[] = [
  "connect.queue.view",
  "connect.log.view",
  "connect.scripts.view",
  "connect.guestTrack.view",
  "connect.journey.view",
  "connect.phaseBoard.view",
  "connect.metrics.view",
];
/**
 * PRD 5.8: church_admin and the integration lead create and edit; the welcome
 * team views and prints; the pastor sees scan counts only.
 */
const QR_MANAGE: Permission[] = ["qr.view", "qr.print", "qr.manage"];
const QR_PRINT: Permission[] = ["qr.view", "qr.print"];
/** PRD W-14: the admins and the welcome lead merge (TKP, 2026-11-25); Tech Team sees the list. */
const DUP_MERGE: Permission[] = ["welcome.duplicates.view", "welcome.duplicates.merge"];
/** PRD PL-4, PL-5: the Reports hub. Everyone who sees LCM sees the hub; leadership and the admins share. */
const REPORTS_SHARE: Permission[] = ["reports.view", "reports.share"];
/**
 * PRD 2 rule 3: the Registrar owns students, courses, exams and results; Church
 * Admin views and exports, never edits. Course authors and graders see only the
 * classes they are assigned to (U12), so they lack learn.all.
 */
const LEARN_OWNER: Permission[] = ["learn.view", "learn.all", "learn.manage", "learn.author", "learn.export"];
/**
 * Prayer Wall (TKP, 2026-11-26): Prayer Coordinators, Church Admin and Tech Admin
 * moderate; Tech Team looks; private requests go to the Prayer Coordinators only.
 */
const PRAYER_ADMIN: Permission[] = ["prayer.view", "prayer.moderate", "prayer.settings"];
/** The pastoral team reviews member project posts (Figma PJ5 "Reviewed by the pastoral team within 3 days"). */
const PROJECT_REVIEW: Permission[] = ["projects.view", "projects.all", "projects.review"];
/**
 * PRD EV-33: church_admin and system_admin manage every event and save templates;
 * a Department Leader creates and runs their own department's events; the
 * Lead Pastor (pastor_exec) sees totals and readiness only. Programme and music
 * coordinators, duty managers and viewers get their powers from grants on one event.
 */
const EVENTS_ADMIN: Permission[] = ["events.view", "events.all", "event.create", "event.manage", "event.template", "event.publish", "event.contacts.export", "hop.view", "hop.create"];
/** §4: Super Admin and Church Admin run users, departments and members. Only the Super Admin manages the admins. */
const PEOPLE_ADMIN: Permission[] = ["people.users", "people.roles", "people.departments", "people.departments.view", "people.members"];
/** §4 "Full" Management 360. The anonymous donor's identity is the Super Admin's alone (§5, §8.4). */
const MGT_ALL: Permission[] = ["mgt.view", "mgt.all", "mgt.burden", "mgt.pastoral", "mgt.assets", "mgt.incidents", "mgt.incidents.report", "mgt.reports", "mgt.calendar", "mgt.tasks", "mgt.subadmins", "mgt.announce", "mgt.kpis", "mgt.facilities", "mgt.checks", "mgt.import"];
/** Finance: totals, givers, and recording gifts and sending statements. */
const FINANCE_ALL: Permission[] = ["finance.view", "finance.donors", "finance.manage"];
const LATER_ALL: Permission[] = ["grow.view", "care.view", "serve.view", "lead.view", "go.view", "transform.view"];

/**
 * Guest PDF export (D8: enabled, overriding TKP Connect FI-40).
 * Which roles may export is still to be confirmed with the product owner;
 * until then: the roles that lead a team or the church.
 */
const EXPORT: Permission[] = ["welcome.export"];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  tech_admin: [...PEOPLE_ADMIN, "people.admins", ...MGT_ALL, "burden.team", ...FINANCE_ALL, "give.item", "dashboard.view", ...WELCOME_ALL, ...EXPORT, ...CONNECT_TABS, "belong.view", ...LATER_ALL, "admin.users", "admin.audit", "admin.settings", "config.cells", "config.services", ...QR_MANAGE, ...DUP_MERGE, "welcome.import", "welcome.import.followups", ...REPORTS_SHARE, ...LEARN_OWNER, ...PRAYER_ADMIN, ...PROJECT_REVIEW, ...EVENTS_ADMIN],
  tech_team: ["people.departments.view", ...WELCOME_ALL, ...CONNECT_TABS, "belong.view", ...LATER_ALL, "admin.audit", "qr.view", "welcome.duplicates.view", "reports.view", "learn.view", "learn.all", "prayer.view", "projects.view", "projects.all", "events.view", "events.all"],
  // §4: reads everything in Management 360, assigns tasks and approves.
  // Finance: totals only, never who gave what.
  lead_pastor: ["finance.view", "mgt.view", "mgt.all", "mgt.tasks", "mgt.calendar", "mgt.reports", "mgt.announce", "people.departments.view", "give.item", ...WELCOME_ALL, ...EXPORT, ...CONNECT_TABS, "belong.view", ...LATER_ALL, "qr.view", ...REPORTS_SHARE, ...PROJECT_REVIEW, "events.view", "event.view_summary"],
  church_admin: [...PEOPLE_ADMIN, ...MGT_ALL, "burden.team", ...FINANCE_ALL, "give.item", "dashboard.view", ...WELCOME_ALL, ...EXPORT, ...CONNECT_TABS, "belong.view", ...LATER_ALL, "config.cells", "config.services", ...QR_MANAGE, ...DUP_MERGE, "welcome.import", "welcome.import.followups", ...REPORTS_SHARE, "learn.view", "learn.all", "learn.export", ...PRAYER_ADMIN, ...PROJECT_REVIEW, ...EVENTS_ADMIN],
  church_office_admin: [...WELCOME_ALL, ...EXPORT, ...CONNECT_TABS, "belong.view", "reports.view"],
  church_office: [...WELCOME_ALL, ...CONNECT_TABS, "belong.view"],
  // PRD IL-5 / IL-6: the integration lead keeps the cell and ZIP map.
  integration_admin: [...WELCOME_ALL, ...EXPORT, ...CONNECT_TABS, "config.cells", ...QR_MANAGE, ...DUP_MERGE, "welcome.import", "welcome.import.followups", ...REPORTS_SHARE],
  integration_team: ["welcome.overview.view", "welcome.lookup.view", ...CONNECT_TABS],
  welcome_lead: [...WELCOME_ALL, ...EXPORT, "connect.journey.view", ...QR_PRINT, ...DUP_MERGE, "welcome.import", ...REPORTS_SHARE],
  welcome_team: ["welcome.overview.view", "welcome.lookup.view", "connect.journey.view", ...QR_PRINT],
  tkp_member: ["give.item", "member.home", "belong.view", ...LATER_ALL],
  // PRD roles: their module keys arrive with Part 2.
  registrar: ["grow.view", ...LEARN_OWNER],
  course_author: ["grow.view", "learn.view", "learn.author"],
  grader: ["grow.view", "learn.view"],
  project_lead: ["serve.view", "projects.view", "projects.lead"],
  prayer_coordinator: ["care.view", "prayer.view", "prayer.moderate", "prayer.private"],
  department_leader: ["events.view", "event.create"],
  event_team: ["events.view"],
  hop_member: ["hop.view"],
  super_admin: [], // filled in below: everything the Tech Admin has, plus the anonymous donor's identity
  coo: ["mgt.view", "mgt.all", "mgt.tasks", "mgt.calendar", "mgt.subadmins", "mgt.burden", "mgt.pastoral", "mgt.assets", "mgt.incidents", "mgt.incidents.report", "mgt.reports", "mgt.announce", "mgt.kpis", "mgt.facilities", "mgt.checks", "mgt.import", "people.departments.view", "give.item"],
  // §2: their own department only (the server scopes every list to it).
  hod: ["mgt.view", "mgt.tasks", "mgt.incidents.report", "people.departments.view", "give.item"],
  staff: ["mgt.view", "mgt.incidents.report", "give.item"],
  // §8.8: the modules come from what the TKP 360 Admin ticks for each sub-admin.
  mgt_subadmin: ["mgt.view", "give.item"],
  finance_team: [...FINANCE_ALL, "give.item"],
};
ROLE_PERMISSIONS.super_admin = [...ROLE_PERMISSIONS.tech_admin, "mgt.donor.identity", "mgt.statements"];

/**
 * Documents and SOPs (review, 18 Dec 2026): every staff role reads the approved
 * documents of the sections it can open; the admins and team leads add them;
 * only the Super Admin approves, and nothing opens until then. Members don't see them.
 */
const DOCS_ADD: Role[] = ["super_admin", "tech_admin", "church_admin", "lead_pastor", "coo", "hod", "church_office_admin", "integration_admin", "welcome_lead", "registrar", "prayer_coordinator", "project_lead", "department_leader", "finance_team"];
for (const r of Object.keys(ROLE_PERMISSIONS) as Role[]) {
  if (r === "tkp_member") continue;
  ROLE_PERMISSIONS[r] = [...ROLE_PERMISSIONS[r], "docs.view", ...(DOCS_ADD.includes(r) ? (["docs.upload"] as const) : [])];
}
ROLE_PERMISSIONS.super_admin = [...ROLE_PERMISSIONS.super_admin, "docs.approve"];
// Everyone with an account can give: tithes, offerings and items are open to every
// member and worker, whatever their role (a Choir Director gives too).
for (const r of Object.keys(ROLE_PERMISSIONS) as Role[]) {
  if (!ROLE_PERMISSIONS[r].includes("give.item")) ROLE_PERMISSIONS[r] = [...ROLE_PERMISSIONS[r], "give.item"];
}

/* ------------------------------------------------------- TKP 360 sub-admins */

/**
 * §8.8: the modules a TKP 360 Admin can give a sub-admin: every Management 360
 * page (TKP review, Dec 2026), in menu order, then Burden Bearers and Pastoral
 * Care, which moved to Go and Care but are still handed out here.
 * Overview and the announcements board are open to everyone in Management 360.
 */
export const MGT_MODULES = ["tasks", "calendar", "assets", "facilities", "checks", "kpis", "incidents", "announcements", "reports", "import", "burden", "pastoral"] as const;
export type MgtModule = (typeof MGT_MODULES)[number];
export const MGT_MODULE_LABEL: Record<MgtModule, string> = {
  tasks: "Tasks",
  calendar: "TKP 360 Calendar",
  assets: "Asset Register",
  facilities: "Facilities",
  checks: "Checks and Monitoring",
  kpis: "KPIs",
  incidents: "Incidents",
  announcements: "Announcements",
  reports: "Operations Reports",
  import: "Import",
  burden: "Burden Bearers",
  pastoral: "Pastoral Care",
};
/** What each module lets them do, shown under its name when choosing. */
export const MGT_MODULE_HINT: Record<MgtModule, string> = {
  tasks: "Create and assign tasks; approve them in their department",
  calendar: "The TKP 360 admin calendar",
  assets: "The Asset Register, transfers and asset checks",
  facilities: "The church's rooms and grounds",
  checks: "Operational checks, monitoring items and the action log",
  kpis: "Enter KPI actuals and evidence; see the scores",
  incidents: "Triage, assign and close incidents",
  announcements: "Post announcements to staff",
  reports: "Run and schedule operations reports; the Process Register",
  import: "Import the management tracker from a spreadsheet",
  burden: "Now under Go: gifts, stock, give-outs and stores",
  pastoral: "Now under Care: gifts for our pastors",
};
export const MGT_MODULE_PERMISSIONS: Record<MgtModule, readonly Permission[]> = {
  tasks: ["mgt.tasks"],
  calendar: ["mgt.calendar"],
  assets: ["mgt.assets"],
  facilities: ["mgt.facilities"],
  checks: ["mgt.checks"],
  kpis: ["mgt.kpis"],
  incidents: ["mgt.incidents", "mgt.incidents.report"],
  announcements: ["mgt.announce"],
  reports: ["mgt.reports"],
  import: ["mgt.import"],
  burden: ["mgt.burden"],
  pastoral: ["mgt.pastoral"],
};

/**
 * Permissions a person holds on top of their roles (PRD Dec 2026 §1 "modular
 * permissions"): from role templates an admin made, and from TKP 360 sub-admin
 * modules. The server sends them with the person; they apply whatever role is active.
 */
export function extraPermissions(templates: readonly { permissions: readonly Permission[] }[], modules: readonly MgtModule[] = []): Permission[] {
  const set = new Set<Permission>();
  for (const t of templates) for (const p of t.permissions) set.add(p);
  for (const m of modules) for (const p of MGT_MODULE_PERMISSIONS[m]) set.add(p);
  return [...set];
}

/** What a role template may grant: the areas whose checks read these extra permissions. */
export const TEMPLATE_AREAS = ["People", "Management 360", "Giving"] as const;
/** Burden Bearers (now under Go) and Pastoral Care (now under Care) can still be granted by a template. */
const TEMPLATE_EXTRA: readonly Permission[] = ["mgt.burden", "mgt.pastoral"];
const NEVER_BY_TEMPLATE: readonly Permission[] = ["people.admins", "mgt.donor.identity", "mgt.statements"];
export const templateGrantable = (p: Permission) => !NEVER_BY_TEMPLATE.includes(p) && ((TEMPLATE_AREAS as readonly string[]).includes(PERMISSION_LABEL[p].area) || TEMPLATE_EXTRA.includes(p));

/* ------------------------------------------------------------- Connect policy */

/** Whose guests a role sees in Connect (AC-01). */
export type Scope = "all" | "team" | "mine";

export type ConnectPolicy = {
  /** Work Queue / log reading scope. */
  scope: Scope;
  /** Teams this role may assign within (AC-02). */
  assignTeams: readonly Team[];
  /** May save logs for guests assigned to them (AC-05). Never for anyone else's. */
  savesOwn: boolean;
  /** Can switch between both teams' queues (AC-04). */
  switchesTeams: boolean;
};

const BOTH: readonly Team[] = ["church_office", "integration"];

export const CONNECT_POLICY: Partial<Record<Role, ConnectPolicy>> = {
  tech_admin: { scope: "all", assignTeams: BOTH, savesOwn: true, switchesTeams: true },
  // Sees everything (review, 18 Dec 2026).
  super_admin: { scope: "all", assignTeams: BOTH, savesOwn: true, switchesTeams: true },
  tech_team: { scope: "all", assignTeams: [], savesOwn: false, switchesTeams: true },
  lead_pastor: { scope: "all", assignTeams: BOTH, savesOwn: true, switchesTeams: true },
  church_admin: { scope: "all", assignTeams: BOTH, savesOwn: false, switchesTeams: true },
  church_office_admin: { scope: "team", assignTeams: ["church_office"], savesOwn: true, switchesTeams: false },
  church_office: { scope: "mine", assignTeams: [], savesOwn: true, switchesTeams: false },
  integration_admin: { scope: "team", assignTeams: ["integration"], savesOwn: true, switchesTeams: false },
  integration_team: { scope: "mine", assignTeams: [], savesOwn: true, switchesTeams: false },
};

/** Team roles open only their own team; they need a follow-up team set (AC-04). */
export const TEAM_OF_ROLE: Partial<Record<Role, Team>> = {
  church_office_admin: "church_office",
  church_office: "church_office",
  integration_admin: "integration",
  integration_team: "integration",
};

/* ----------------------------------------------------------------- checks */

export function permissionsFor(roles: readonly Role[]): Set<Permission> {
  const set = new Set<Permission>();
  for (const r of roles) for (const p of ROLE_PERMISSIONS[r]) set.add(p);
  return set;
}

export const can = (role: Role, permission: Permission) => ROLE_PERMISSIONS[role].includes(permission);

/** Exact wording, doc 02 §2. */
export const CONNECT_ACCESS_DENIED =
  "Access Denied, restricted to the church office or integration team members only";

/** Exact wording, doc 02 AC-04. */
export const NO_FOLLOW_UP_TEAM = "You are not on a follow-up team yet. Ask the team lead to add you.";

/** Where a role lands after sign-in (doc 02 §1). The Figma dashboard is the Church Admin / Tech Admin home (M6). */
export function landingPath(role: Role): string {
  if (can(role, "dashboard.view")) return "/dashboard";
  if (can(role, "welcome.overview.view")) return "/welcome";
  if (can(role, "member.home")) return "/home";
  if (can(role, "mgt.view")) return "/mgt";
  if (can(role, "finance.view")) return "/finance";
  if (can(role, "learn.view") || can(role, "grow.view")) return "/grow";
  if (can(role, "serve.view")) return "/serve";
  if (can(role, "care.view")) return "/care";
  if (can(role, "events.view")) return "/events";
  if (can(role, "hop.view")) return "/hop";
  return "/no-access";
}

/* ------------------------------------------------------------------ M6 Admin */

/**
 * PRD §2 rule 6: staff and admin accounts require MFA. Members do not (optional, PRD U4),
 * and neither do people who are only on a 168HOP roster (band, backup, protocol…).
 */
export const isStaff = (roles: readonly Role[]) => roles.some((r) => r !== "tkp_member" && r !== "hop_member");

/** Roles that hand out full control. Granting one asks for a second confirmation (PRD SA-1 sensitive-grant guard). */
export const SENSITIVE_ROLES: readonly Role[] = ["tech_admin", "super_admin"];

/** §1: roles only the Super Admin may give, change or take away. */
export const ADMIN_ROLES: readonly Role[] = ["super_admin", "tech_admin", "church_admin"];

/** Plain-words summary of each role template, for Users and roles. */
export const ROLE_SUMMARY: Record<Role, string> = {
  tech_admin: "Everything, including users, audit log and settings. Saves logs for guests assigned to them.",
  tech_team: "Sees every module to support and test it. Reads the audit log. Cannot save or assign.",
  lead_pastor: "Sees Welcome and both Connect teams; assigns guests and saves logs for guests assigned to them.",
  church_admin: "Church dashboard, Welcome and both Connect teams; assigns guests; keeps the services, cell map and QR codes; merges duplicate guests; imports past records. Sees and exports Grow, never edits it. Never saves logs.",
  church_office_admin: "Leads the Church Office team: sees and assigns the team's guests.",
  church_office: "Church Office caller: works the guests assigned to them.",
  integration_admin: "Leads the Integration Team: sees and assigns the team's guests; keeps the cell map and QR codes; merges duplicate guests; imports past records.",
  integration_team: "Integration caller: works the guests assigned to them.",
  welcome_lead: "Welcome overview, guest lookup and LCM Metrics; exports guest PDFs; prints QR codes; merges duplicate guests; imports past guest entries.",
  welcome_team: "Welcome overview and guest lookup; prints QR codes.",
  tkp_member: "Member Home only. No staff areas.",
  registrar: "Owns Grow: creates and publishes classes, assigns teachers and graders, keeps the rosters and waitlists, exports.",
  course_author: "Teaches the classes the Registrar assigns: builds their sessions and content. Sees only those classes.",
  grader: "Marks the classes the Registrar assigns. Sees only those classes.",
  project_lead: "Coordinates their own projects: edits them, and marks positions filled or closed. Can't approve posts.",
  prayer_coordinator: "Coordinates the Prayer Wall and prays over the private requests sent to the prayer team.",
  department_leader: "Creates and runs their own department's events, such as 168 Hours of Praise for Music, and chooses who is on each event's team.",
  event_team: "Sees the events they're on the team for. What they can change comes from their role on each event: programme or music coordinator, duty manager or viewer.",
  hop_member: "On a 168 Hours of Praise roster. Sees the 168HOP module; what they can do there comes from their roles on the roster (Choir Director, Duty Manager, Band and so on).",
  super_admin: "The church office head (primary account). Everything, including the other admins, and the only one who sees who an anonymous donor is.",
  coo: "Hands out and tracks tasks for anyone (replaces Task Assigner). Runs Management 360 as the TKP 360 Admin: its calendar, incidents and sub-admins, and sees Burden Bearers (Go) and Pastoral Care (Care).",
  hod: "Head of a department: their department's tasks, members and incidents only. Adds existing people to their department; can't change roles or departments.",
  staff: "A worker flagged by an admin: their own tasks, and reports incidents.",
  mgt_subadmin: "Helps run Management 360 in the modules the TKP 360 Admin gives them (Tasks, Calendar, Asset Register, Incidents, Announcements, Operations Reports, Burden Bearers, Pastoral Care). No other administration.",
  finance_team: "Runs Finance: sees every contribution and who gave it, records cash and checks, and sends contribution statements. No other administration.",
};

/** Where each permission key sits, for the read-only Roles page. */
export const PERMISSION_LABEL: Record<Permission, { area: string; label: string }> = {
  "dashboard.view": { area: "Dashboard", label: "Church dashboard" },
  "welcome.overview.view": { area: "Welcome", label: "Overview" },
  "welcome.lookup.view": { area: "Welcome", label: "Guest Lookup" },
  "welcome.lcm.view": { area: "Welcome", label: "Leadership Church Metrics (LCM)" },
  "welcome.export": { area: "Welcome", label: "Export guest PDF" },
  "connect.queue.view": { area: "Connect", label: "Work Queue" },
  "connect.log.view": { area: "Connect", label: "Log Follow-Up" },
  "connect.scripts.view": { area: "Connect", label: "Scripts" },
  "connect.guestTrack.view": { area: "Connect", label: "Guest Track" },
  "connect.journey.view": { area: "Connect", label: "Guest Journey" },
  "connect.phaseBoard.view": { area: "Connect", label: "Phase Board" },
  "connect.metrics.view": { area: "Connect", label: "Team Metrics" },
  "belong.view": { area: "Journey", label: "Belong" },
  "grow.view": { area: "Journey", label: "Grow" },
  "care.view": { area: "Journey", label: "Care" },
  "serve.view": { area: "Journey", label: "Serve" },
  "lead.view": { area: "Journey", label: "Lead" },
  "go.view": { area: "Journey", label: "Go" },
  "transform.view": { area: "Journey", label: "Transform" },
  "member.home": { area: "Member", label: "Member Home" },
  "admin.users": { area: "Admin", label: "Users and roles" },
  "admin.audit": { area: "Admin", label: "Audit Log" },
  "admin.settings": { area: "Admin", label: "Settings" },
  "config.cells": { area: "Admin", label: "Cells and ZIPs" },
  "config.services": { area: "Admin", label: "Services" },
  "qr.view": { area: "Welcome", label: "QR codes and scan counts" },
  "qr.print": { area: "Welcome", label: "Print QR codes" },
  "qr.manage": { area: "Welcome", label: "Create and change QR codes" },
  "welcome.duplicates.view": { area: "Welcome", label: "Duplicate Guests" },
  "welcome.duplicates.merge": { area: "Welcome", label: "Merge duplicate guests" },
  "welcome.import": { area: "Welcome", label: "Import past guest entries" },
  "welcome.import.followups": { area: "Welcome", label: "Import follow-up tracker records" },
  "reports.view": { area: "Reports", label: "Reports hub" },
  "reports.share": { area: "Reports", label: "Share reports and schedule them" },
  "learn.view": { area: "Grow", label: "Grow dashboard and classes" },
  "learn.all": { area: "Grow", label: "Every class, not only assigned ones" },
  "learn.manage": { area: "Grow", label: "Create and publish classes; rosters and waitlists" },
  "learn.author": { area: "Grow", label: "Build class sessions and content" },
  "learn.export": { area: "Grow", label: "Export rosters" },
  "prayer.view": { area: "Care", label: "Prayer Wall moderation queue" },
  "prayer.moderate": { area: "Care", label: "Approve, edit, remove and restore prayer requests" },
  "prayer.private": { area: "Care", label: "Private requests to the prayer team" },
  "prayer.settings": { area: "Care", label: "Prayer Wall settings" },
  "projects.view": { area: "Serve", label: "Projects" },
  "projects.all": { area: "Serve", label: "Every project, not only their own" },
  "projects.review": { area: "Serve", label: "Review member project posts; publish, feature and close projects" },
  "projects.lead": { area: "Serve", label: "Manage the projects they coordinate" },
  "events.view": { area: "Events", label: "Events" },
  "events.all": { area: "Events", label: "Every event, not only their own" },
  "event.create": { area: "Events", label: "Create events (a Department Leader: for their department)" },
  "event.manage": { area: "Events", label: "Manage every event and its team" },
  "event.template": { area: "Events", label: "Save an event as a template" },
  "event.view_summary": { area: "Events", label: "Event totals and readiness, without names or phone numbers" },
  "event.publish": { area: "Events", label: "Publish and unpublish any event, and approve publish requests" },
  "event.contacts.export": { area: "Events", label: "Export programmes with phone numbers and emails (confirmed and logged)" },
  "hop.view": { area: "168 Hours of Praise", label: "Open the 168HOP module (what they can do comes from the roster)" },
  "hop.create": { area: "168 Hours of Praise", label: "Start a 168HOP year and appoint its Choir Director" },
  "people.users": { area: "People", label: "Add, invite and manage users" },
  "people.admins": { area: "People", label: "Manage the admins themselves (Super Admin only)" },
  "people.roles": { area: "People", label: "Create and change role templates" },
  "people.departments": { area: "People", label: "Create, rename and deactivate departments; choose HODs" },
  "people.departments.view": { area: "People", label: "See departments" },
  "people.members": { area: "People", label: "Add members, one by one or by CSV" },
  "mgt.view": { area: "Management 360", label: "Open Management 360" },
  "mgt.all": { area: "Management 360", label: "See every area and every department" },
  "mgt.burden": { area: "Go", label: "Burden Bearers: gifts offered, stock, give-outs and stores" },
  "mgt.pastoral": { area: "Care", label: "Pastoral Care: gifts for our pastors" },
  "mgt.assets": { area: "Management 360", label: "Asset Register: durable donations" },
  "mgt.incidents": { area: "Management 360", label: "Triage, assign and close incidents" },
  "mgt.incidents.report": { area: "Management 360", label: "Report incidents and follow their own" },
  "mgt.reports": { area: "Management 360", label: "Operations Reports" },
  "mgt.calendar": { area: "Management 360", label: "TKP 360 admin calendar" },
  "mgt.tasks": { area: "Management 360", label: "Create and assign tasks; approve completions" },
  "mgt.subadmins": { area: "Management 360", label: "Add TKP 360 sub-admins and choose their modules" },
  "mgt.announce": { area: "Management 360", label: "Post announcements to staff" },
  "mgt.kpis": { area: "Management 360", label: "KPIs: actuals, evidence and scores" },
  "mgt.facilities": { area: "Management 360", label: "Facilities: the church's rooms and grounds" },
  "mgt.checks": { area: "Management 360", label: "Operational checks, monitoring and the action log" },
  "mgt.import": { area: "Management 360", label: "Import the management tracker" },
  "mgt.donor.identity": { area: "Management 360", label: "See who an anonymous donor is (Super Admin only)" },
  "mgt.statements": { area: "Management 360", label: "Giving statements and tax receipts (Super Admin only)" },
  "give.item": { area: "Giving", label: "Give an Item and My Donations" },
  "burden.team": { area: "Go", label: "Add, remove and deactivate Burden Bearers team members" },
  "finance.view": { area: "Finance", label: "Giving totals by fund and month (no names)" },
  "finance.donors": { area: "Finance", label: "Who gives and how much; each member's giving" },
  "finance.manage": { area: "Finance", label: "Record cash and checks, void with a reason, send statements" },
  "docs.view": { area: "Documents", label: "Read the approved documents and SOPs of the sections they can open" },
  "docs.upload": { area: "Documents", label: "Add documents and SOPs (they wait for the Super Admin's approval)" },
  "docs.approve": { area: "Documents", label: "Approve documents so people can preview and download them (Super Admin only)" },
};
