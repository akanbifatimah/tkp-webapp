import type { LucideIcon } from "lucide-react";
import {
  BookOpen,
  Building2,
  FileText,
  MapPinned,
  UsersRound,
  CalendarRange,
  Compass,
  Crown,
  FileChartColumn,
  HandHeart,
  HeartHandshake,
  Home,
  LayoutDashboard,
  Link2,
  Music,
  ShieldCheck,
  Sparkles,
  Sprout,
  Users,
  Wallet,
} from "lucide-react";
import type { Permission } from "./permissions";

/**
 * The sidebar, built from permissions ("hidden means hidden").
 * Groups follow TKP Connect's journey (1 Welcome … 9 Transform); inside Welcome
 * and Connect the tabs are the live app's tabs (FI-07). Planned tabs stay hidden
 * until they are built.
 */
export type NavTab = {
  label: string;
  to: string;
  permission: Permission;
  end?: boolean;
  /** Also shown for any of these. */
  anyOf?: Permission[];
  /** Not built yet: shown greyed out, not clickable. */
  planned?: boolean;
};
export type NavGroup = {
  id: string;
  step?: number;
  label: string;
  icon: LucideIcon;
  /** Group landing path. For groups with `anyTab`, the first visible tab. */
  to: string;
  permission: Permission;
  /** Show the group when any of its tabs is allowed (Admin: Tech Team sees only the audit log), and open its first allowed tab. */
  anyTab?: boolean;
  tabs?: NavTab[];
  /** Not built yet: shown greyed out in the sidebar, not clickable. */
  planned?: boolean;
};

export const NAV: NavGroup[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    to: "/dashboard",
    permission: "dashboard.view",
  },
  {
    id: "home",
    label: "Member Home",
    icon: Home,
    to: "/home",
    permission: "member.home",
  },
  {
    id: "welcome",
    step: 1,
    label: "Welcome",
    icon: HandHeart,
    to: "/welcome",
    permission: "welcome.overview.view",
    tabs: [
      { label: "Overview", to: "/welcome", permission: "welcome.overview.view", end: true },
      { label: "Guest Lookup", to: "/welcome/lookup", permission: "welcome.lookup.view" },
      { label: "LCM", to: "/welcome/lcm", permission: "welcome.lcm.view" },
      // PRD 5.8: QR codes sit under Welcome (the welcome team prints them).
      { label: "QR Codes", to: "/welcome/qr", permission: "qr.view" },
      // PRD W-14 / WT-7: duplicate review and merge.
      { label: "Duplicates", to: "/welcome/duplicates", permission: "welcome.duplicates.view" },
      // PRD W-16 / WT-7: the import wizard and its history.
      { label: "Import", to: "/welcome/import", permission: "welcome.import" },
    ],
  },
  {
    id: "connect",
    step: 2,
    label: "Connect",
    icon: Link2,
    to: "/connect/queue",
    permission: "connect.queue.view",
    tabs: [
      { label: "Work Queue", to: "/connect/queue", permission: "connect.queue.view" },
      { label: "Log Follow-Up", to: "/connect/log", permission: "connect.log.view" },
      { label: "Scripts", to: "/connect/scripts", permission: "connect.scripts.view" },
      // PLANNED tabs (TKP Connect UI-C4…C7), drafts awaiting sign-off.
      { label: "Guest Track", to: "/connect/guest-track", permission: "connect.guestTrack.view" },
      { label: "Guest Journey", to: "/connect/journey", permission: "connect.journey.view" },
      { label: "Phase Board", to: "/connect/board", permission: "connect.phaseBoard.view" },
      { label: "Team Metrics", to: "/connect/metrics", permission: "connect.metrics.view" },
    ],
  },
  {
    // PRD PL-5, 8.3: the Reports hub, for leadership and the admins.
    id: "reports",
    label: "Reports",
    icon: FileChartColumn,
    to: "/reports",
    permission: "reports.view",
    tabs: [
      { label: "Library", to: "/reports", permission: "reports.view", end: true },
      { label: "Schedules", to: "/reports/schedules", permission: "reports.view" },
    ],
  },
  {
    // M10: events and the programme builder (PRD 5.9). 168 Hours of Praise is the first template.
    id: "events",
    label: "Events",
    icon: CalendarRange,
    to: "/events",
    permission: "events.view",
  },
  {
    // The 168 Hours of Praise roster module (docs/API.md §26): standalone, not under Events.
    id: "hop",
    label: "168 Hours of Praise",
    icon: Music,
    to: "/hop",
    permission: "hop.view",
  },
  { id: "belong", step: 3, label: "Belong", icon: Users, to: "/belong", permission: "belong.view", planned: true },
  {
    // M8: the Learn admin (Figma Grow screens). People with grow.view but no
    // learn.view (members) still see the "coming" page for the learner side.
    id: "grow",
    step: 4,
    label: "Grow",
    icon: Sprout,
    to: "/grow",
    permission: "grow.view",
    tabs: [
      { label: "Dashboard", to: "/grow", permission: "learn.view", end: true },
      { label: "Classes", to: "/grow/classes", permission: "learn.view" },
      { label: "Certificates", to: "/grow/certificates", permission: "learn.view" },
      { label: "Drop-Off Report", to: "/grow/drop-off", permission: "learn.all" },
    ],
  },
  {
    // M9: Prayer Wall moderation. Members (care.view only) still see the "coming" page.
    // Pastoral Care moved here from Management 360 (TKP review, Dec 2026); it has its own permission.
    id: "care",
    step: 5,
    label: "Care",
    icon: HeartHandshake,
    to: "/care",
    permission: "care.view",
    anyTab: true,
    tabs: [
      { label: "Prayer Wall", to: "/care", permission: "prayer.view", end: true },
      { label: "Private Requests", to: "/care/private", permission: "prayer.private" },
      { label: "Pastoral Care", to: "/care/pastoral", permission: "mgt.pastoral", anyOf: ["mgt.all"] },
    ],
  },
  {
    // M9: Projects (Figma PJ1–PJ5). Members (serve.view only) still see the "coming" page.
    id: "serve",
    step: 6,
    label: "Serve",
    icon: Sparkles,
    to: "/serve",
    permission: "serve.view",
    tabs: [{ label: "Projects", to: "/serve", permission: "projects.view", end: true }],
  },
  { id: "lead", step: 7, label: "Lead", icon: Crown, to: "/lead", permission: "lead.view", planned: true },
  {
    // Burden Bearers moved here from Management 360 (TKP review, Dec 2026), alongside outreach and missions.
    id: "go",
    step: 8,
    label: "Go",
    icon: Compass,
    to: "/go",
    permission: "go.view",
    anyTab: true,
    tabs: [
      { label: "Burden Bearers", to: "/go/burden", permission: "mgt.burden", anyOf: ["mgt.all", "burden.team"] },
      { label: "Outreach and Missions", to: "/go", permission: "go.view", end: true, planned: true },
    ],
  },
  { id: "transform", step: 9, label: "Transform", icon: BookOpen, to: "/transform", permission: "transform.view", planned: true },
  // TKP Management 360 (PRD Dec 2026): only for staff an admin has added.
  {
    id: "mgt",
    label: "Management 360",
    icon: Building2,
    to: "/mgt",
    permission: "mgt.view",
    tabs: [
      { label: "Overview", to: "/mgt", permission: "mgt.view", end: true },
      { label: "Tasks", to: "/mgt/tasks", permission: "mgt.view" },
      { label: "TKP 360 Calendar", to: "/mgt/calendar", permission: "mgt.calendar" },
      { label: "Asset Register", to: "/mgt/assets", permission: "mgt.assets", anyOf: ["mgt.all", "mgt.tasks"] },
      { label: "Facilities", to: "/mgt/facilities", permission: "mgt.facilities", anyOf: ["mgt.assets", "mgt.all"] },
      { label: "Checks and Monitoring", to: "/mgt/checks", permission: "mgt.checks" },
      { label: "KPIs", to: "/mgt/kpis", permission: "mgt.kpis" },
      { label: "Incidents", to: "/mgt/incidents", permission: "mgt.incidents.report", anyOf: ["mgt.incidents", "mgt.all"] },
      { label: "Announcements", to: "/mgt/announcements", permission: "mgt.view" },
      { label: "Operations Reports", to: "/mgt/reports", permission: "mgt.reports" },
      { label: "Giving Statements", to: "/mgt/statements", permission: "mgt.statements" },
      { label: "Sub-admins", to: "/mgt/subadmins", permission: "mgt.subadmins" },
      { label: "Import", to: "/mgt/import", permission: "mgt.import" },
    ],
  },
  // Finance (TKP review, Dec 2026): money giving. Giving itself (items, tithes, offerings) is in the TKP Hub app.
  {
    id: "finance",
    label: "Finance",
    icon: Wallet,
    to: "/finance",
    permission: "finance.view",
  },
  // Documents and SOPs for every section above (review, 18 Dec 2026)
  {
    id: "documents",
    label: "Documents",
    icon: FileText,
    to: "/documents",
    permission: "docs.view",
  },
  // User management (PRD Dec 2026 §1–3)
  {
    id: "people",
    label: "User Management",
    icon: UsersRound,
    to: "/people/users",
    permission: "people.users",
    anyTab: true,
    tabs: [
      { label: "Users and roles", to: "/people/users", permission: "people.users" },
      { label: "Departments", to: "/people/departments", permission: "people.departments.view" },
      { label: "Members", to: "/people/members", permission: "people.members" },
    ],
  },
  // §8.1: the cell map and services, renamed from Admin.
  {
    id: "cell-mgt",
    label: "Cell Mgt",
    icon: MapPinned,
    to: "/cell-mgt/cells",
    permission: "config.cells",
    anyTab: true,
    tabs: [
      { label: "Cells and ZIPs", to: "/cell-mgt/cells", permission: "config.cells" },
      { label: "Services", to: "/cell-mgt/services", permission: "config.services" },
    ],
  },
  {
    id: "admin",
    label: "Admin",
    icon: ShieldCheck,
    to: "/admin/audit",
    permission: "admin.audit",
    anyTab: true,
    tabs: [
      { label: "Audit Log", to: "/admin/audit", permission: "admin.audit" },
      { label: "Settings", to: "/admin/settings", permission: "admin.settings" },
    ],
  },
];

/** Groups and tabs this person may see. */
export function visibleNav(has: (p: Permission) => boolean): NavGroup[] {
  const out: NavGroup[] = [];
  for (const g of NAV) {
    const tabs = g.tabs?.filter((t) => has(t.permission) || !!t.anyOf?.some(has));
    // With `anyTab`, the group opens its first built page this person may see (Go: Burden Bearers, not the planned one).
    const live = tabs?.filter((t) => !t.planned);
    const to = g.anyTab && live?.length ? live[0]!.to : g.to;
    // A group whose every page is still planned is planned too.
    const planned = g.planned || (!!tabs?.length && !live?.length);
    if (has(g.permission) || (g.anyTab && tabs?.length)) out.push({ ...g, to, tabs, planned });
  }
  return out;
}
