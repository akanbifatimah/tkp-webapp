import { lazy, Suspense } from "react";
import { Navigate, Outlet, createBrowserRouter, type RouteObject } from "react-router";
import { Skeleton } from "@/components/ui/misc";
import { ChangePasswordPage } from "@/features/account/ChangePasswordPage";
import { useAuth } from "@/features/auth/auth";
import { SignInPage } from "@/features/auth/SignInPage";
import { MemberHomePage } from "@/features/member/MemberHomePage";
import { AccessDenied, NotFound } from "@/features/placeholder/AccessDenied";
import { COMING_LATER, ModuleComing } from "@/features/placeholder/ModuleComing";
import { env } from "@/lib/env";
import { visibleNav } from "@/lib/nav";
import { landingPath, type Permission } from "@/lib/permissions";
import { AppShell } from "./AppShell";
import { CHANGE_PASSWORD_PATH, RequireAuth, RequirePermission } from "./guards";
import { HopTab } from "@/features/hop/HopTab";

/**
 * Module pages load on first visit, so charts and maps only download where
 * they are used (LCM carries the map library).
 */
const OverviewPage = lazy(() => import("@/features/welcome/OverviewPage").then((m) => ({ default: m.OverviewPage })));
const LookupPage = lazy(() => import("@/features/welcome/LookupPage").then((m) => ({ default: m.LookupPage })));
const LcmPage = lazy(() => import("@/features/welcome/LcmPage").then((m) => ({ default: m.LcmPage })));
const QrCodesPage = lazy(() => import("@/features/welcome/QrCodesPage").then((m) => ({ default: m.QrCodesPage })));
const DuplicatesPage = lazy(() => import("@/features/welcome/DuplicatesPage").then((m) => ({ default: m.DuplicatesPage })));
const ImportsPage = lazy(() => import("@/features/welcome/ImportsPage").then((m) => ({ default: m.ImportsPage })));
const ImportWizardPage = lazy(() => import("@/features/welcome/ImportWizardPage").then((m) => ({ default: m.ImportWizardPage })));
const ReportsPage = lazy(() => import("@/features/reports/ReportsPage").then((m) => ({ default: m.ReportsPage })));
const ReportPage = lazy(() => import("@/features/reports/ReportPage").then((m) => ({ default: m.ReportPage })));
const SchedulesPage = lazy(() => import("@/features/reports/SchedulesPage").then((m) => ({ default: m.SchedulesPage })));
const SignaturePage = lazy(() => import("@/features/account/SignaturePage").then((m) => ({ default: m.SignaturePage })));
const QrPrintPage = lazy(() => import("@/features/welcome/QrPrintPage").then((m) => ({ default: m.QrPrintPage })));
const QueuePage = lazy(() => import("@/features/connect/QueuePage").then((m) => ({ default: m.QueuePage })));
const LogPage = lazy(() => import("@/features/connect/LogPage").then((m) => ({ default: m.LogPage })));
const ScriptsPage = lazy(() => import("@/features/connect/ScriptsPage").then((m) => ({ default: m.ScriptsPage })));
const GuestTrackPage = lazy(() => import("@/features/connect/GuestTrackPage").then((m) => ({ default: m.GuestTrackPage })));
const JourneyPage = lazy(() => import("@/features/connect/JourneyPage").then((m) => ({ default: m.JourneyPage })));
const PhaseBoardPage = lazy(() => import("@/features/connect/PhaseBoardPage").then((m) => ({ default: m.PhaseBoardPage })));
const MetricsPage = lazy(() => import("@/features/connect/MetricsPage").then((m) => ({ default: m.MetricsPage })));
const DashboardPage = lazy(() => import("@/features/admin/DashboardPage").then((m) => ({ default: m.DashboardPage })));
const PeopleUsersPage = lazy(() => import("@/features/people/UsersPage").then((m) => ({ default: m.UsersPage })));
const DepartmentsPage = lazy(() => import("@/features/people/DepartmentsPage").then((m) => ({ default: m.DepartmentsPage })));
const DepartmentDetailPage = lazy(() => import("@/features/people/DepartmentsPage").then((m) => ({ default: m.DepartmentDetailPage })));
const MembersPage = lazy(() => import("@/features/people/MembersPage").then((m) => ({ default: m.MembersPage })));
const InviteAcceptPage = lazy(() => import("@/features/people/InviteAcceptPage").then((m) => ({ default: m.InviteAcceptPage })));
const SettingsLayout = lazy(() => import("@/features/account/SettingsPages").then((m) => ({ default: m.SettingsLayout })));
const ProfilePage = lazy(() => import("@/features/account/SettingsPages").then((m) => ({ default: m.ProfilePage })));
const SecurityPage = lazy(() => import("@/features/account/SettingsPages").then((m) => ({ default: m.SecurityPage })));
const MgtOverviewPage = lazy(() => import("@/features/mgt/OverviewPage").then((m) => ({ default: m.MgtOverviewPage })));
const TasksPage = lazy(() => import("@/features/mgt/CalendarPages").then((m) => ({ default: m.TasksPage })));
const MgtCalendarPage = lazy(() => import("@/features/mgt/CalendarPages").then((m) => ({ default: m.CalendarPage })));
const BurdenPage = lazy(() => import("@/features/mgt/BurdenPages").then((m) => ({ default: m.BurdenPage })));
const PastoralPage = lazy(() => import("@/features/mgt/OffersPages").then((m) => ({ default: m.PastoralPage })));
const AssetsPage = lazy(() => import("@/features/mgt/OffersPages").then((m) => ({ default: m.AssetsPage })));
const IncidentsPage = lazy(() => import("@/features/mgt/IncidentsPage").then((m) => ({ default: m.IncidentsPage })));
const SubAdminsPage = lazy(() => import("@/features/mgt/SubAdminsPage").then((m) => ({ default: m.SubAdminsPage })));
const MgtReportsPage = lazy(() => import("@/features/mgt/ReportsPages").then((m) => ({ default: m.MgtReportsPage })));
const AnnouncementsPage = lazy(() => import("@/features/mgt/AnnouncementsPage").then((m) => ({ default: m.AnnouncementsPage })));
const StatementsPage = lazy(() => import("@/features/mgt/StatementsPage").then((m) => ({ default: m.StatementsPage })));
const FacilitiesPage = lazy(() => import("@/features/mgt/TrackerPages").then((m) => ({ default: m.FacilitiesPage })));
const KpisPage = lazy(() => import("@/features/mgt/TrackerPages").then((m) => ({ default: m.KpisPage })));
const ChecksPage = lazy(() => import("@/features/mgt/TrackerPages").then((m) => ({ default: m.ChecksPage })));
const MgtImportsPage = lazy(() => import("@/features/mgt/MgtImportPage").then((m) => ({ default: m.MgtImportsPage })));
const MgtImportJobPage = lazy(() => import("@/features/mgt/MgtImportPage").then((m) => ({ default: m.MgtImportJobPage })));
const GiveInAppPage = lazy(() => import("@/features/mgt/GivePages").then((m) => ({ default: m.GiveInAppPage })));
const DocumentsPage = lazy(() => import("@/features/documents/DocumentsPage").then((m) => ({ default: m.DocumentsPage })));
const FinancePage = lazy(() => import("@/features/finance/FinancePages").then((m) => ({ default: m.FinancePage })));
const AuditPage = lazy(() => import("@/features/admin/AuditPage").then((m) => ({ default: m.AuditPage })));
const CellsPage = lazy(() => import("@/features/admin/CellsPage").then((m) => ({ default: m.CellsPage })));
const ServicesPage = lazy(() => import("@/features/admin/ServicesPage").then((m) => ({ default: m.ServicesPage })));
const SettingsPage = lazy(() => import("@/features/admin/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const GrowDashboardPage = lazy(() => import("@/features/grow/GrowDashboardPage").then((m) => ({ default: m.GrowDashboardPage })));
const ClassesPage = lazy(() => import("@/features/grow/ClassesPage").then((m) => ({ default: m.ClassesPage })));
const ClassPage = lazy(() => import("@/features/grow/ClassPage").then((m) => ({ default: m.ClassPage })));
const ClassFormPage = lazy(() => import("@/features/grow/ClassFormPage").then((m) => ({ default: m.ClassFormPage })));
const SessionEditorPage = lazy(() => import("@/features/grow/SessionEditorPage").then((m) => ({ default: m.SessionEditorPage })));
const SessionDetailPage = lazy(() => import("@/features/grow/SessionDetailPage").then((m) => ({ default: m.SessionDetailPage })));
const AttendancePage = lazy(() => import("@/features/grow/AttendancePage").then((m) => ({ default: m.AttendancePage })));
const AssessmentBuilderPage = lazy(() => import("@/features/grow/AssessmentBuilderPage").then((m) => ({ default: m.AssessmentBuilderPage })));
const SubmissionsPage = lazy(() => import("@/features/grow/SubmissionsPage").then((m) => ({ default: m.SubmissionsPage })));
const ReviewPage = lazy(() => import("@/features/grow/ReviewPage").then((m) => ({ default: m.ReviewPage })));
const CertificatesPage = lazy(() => import("@/features/grow/CertificatesPage").then((m) => ({ default: m.CertificatesPage })));
const DropOffPage = lazy(() => import("@/features/grow/DropOffPage").then((m) => ({ default: m.DropOffPage })));
const ForumPage = lazy(() => import("@/features/grow/ForumPage").then((m) => ({ default: m.ForumPage })));
const ThreadPage = lazy(() => import("@/features/grow/ThreadPage").then((m) => ({ default: m.ThreadPage })));
const PrayerWallPage = lazy(() => import("@/features/care/PrayerWallPage").then((m) => ({ default: m.PrayerWallPage })));
const PrivateRequestsPage = lazy(() => import("@/features/care/PrivateRequestsPage").then((m) => ({ default: m.PrivateRequestsPage })));
const ProjectsPage = lazy(() => import("@/features/serve/ProjectsPage").then((m) => ({ default: m.ProjectsPage })));
const ProjectPage = lazy(() => import("@/features/serve/ProjectPage").then((m) => ({ default: m.ProjectPage })));
const EventsPage = lazy(() => import("@/features/events/EventsPage").then((m) => ({ default: m.EventsPage })));
const EventPage = lazy(() => import("@/features/events/EventPage").then((m) => ({ default: m.EventPage })));
const ProgrammePage = lazy(() => import("@/features/events/ProgrammePage").then((m) => ({ default: m.ProgrammePage })));
const MusicPage = lazy(() => import("@/features/events/MusicPage").then((m) => ({ default: m.MusicPage })));
const CoverPage = lazy(() => import("@/features/events/CoverPage").then((m) => ({ default: m.CoverPage })));
const ProgrammeImportsPage = lazy(() => import("@/features/events/ImportPages").then((m) => ({ default: m.ImportsPage })));
const ProgrammeImportWizardPage = lazy(() => import("@/features/events/ImportPages").then((m) => ({ default: m.ImportWizardPage })));
const PeopleDuplicatesPage = lazy(() => import("@/features/events/PeopleDuplicatesPage").then((m) => ({ default: m.PeopleDuplicatesPage })));
const ConfirmationsPage = lazy(() => import("@/features/events/ConfirmationsPage").then((m) => ({ default: m.ConfirmationsPage })));
const ExportsPage = lazy(() => import("@/features/events/ExportsPage").then((m) => ({ default: m.ExportsPage })));
const PublicPreviewPage = lazy(() => import("@/features/events/PublicPreviewPage").then((m) => ({ default: m.PublicPreviewPage })));
const ConfirmLinkPage = lazy(() => import("@/features/events/ConfirmLinkPage").then((m) => ({ default: m.ConfirmLinkPage })));
const LivePage = lazy(() => import("@/features/events/LivePage").then((m) => ({ default: m.LivePage })));
const SummaryPage = lazy(() => import("@/features/events/SummaryPage").then((m) => ({ default: m.SummaryPage })));
const DirectoryPage = lazy(() => import("@/features/events/DirectoryPage").then((m) => ({ default: m.DirectoryPage })));
const EventSetupPage = lazy(() => import("@/features/events/EventSetupPage").then((m) => ({ default: m.EventSetupPage })));
const HopLayout = lazy(() => import("@/features/hop/HopLayout").then((m) => ({ default: m.HopLayout })));
const HopMySchedulePage = lazy(() => import("@/features/hop/MySchedulePage").then((m) => ({ default: m.MySchedulePage })));
const HopLivePage = lazy(() => import("@/features/hop/LiveBoardPage").then((m) => ({ default: m.LiveBoardPage })));
const HopRosterPage = lazy(() => import("@/features/hop/RosterPage").then((m) => ({ default: m.RosterPage })));
const HopSchedulePage = lazy(() => import("@/features/hop/SchedulePage").then((m) => ({ default: m.SchedulePage })));
const HopMembersPage = lazy(() => import("@/features/hop/MembersPage").then((m) => ({ default: m.MembersPage })));
const HopApprovalsPage = lazy(() => import("@/features/hop/ApprovalsPage").then((m) => ({ default: m.ApprovalsPage })));
const HopHoursPage = lazy(() => import("@/features/hop/HoursPage").then((m) => ({ default: m.HoursPage })));
const HopSetupPage = lazy(() => import("@/features/hop/SetupPage").then((m) => ({ default: m.SetupPage })));
const HopConfirmPage = lazy(() => import("@/features/hop/HopConfirmPage").then((m) => ({ default: m.HopConfirmPage })));
const ProjectFormPage = lazy(() => import("@/features/serve/ProjectFormPage").then((m) => ({ default: m.ProjectFormPage })));
const UiKitPage = lazy(() => import("@/features/dev/UiKitPage").then((m) => ({ default: m.UiKitPage })));

const loading = <Skeleton className="mt-6 h-96 w-full rounded-3xl" />;

/** Route names follow TKP Connect's pages so the backend developer and TKP can match them up. */

function Landing() {
  const { activeRole } = useAuth();
  return <Navigate to={activeRole ? landingPath(activeRole) : "/no-access"} replace />;
}

/** /admin opens the first Admin page this person may see (Tech Team: the audit log). */
function AdminIndex() {
  const { has } = useAuth();
  const admin = visibleNav(has).find((g) => g.id === "admin");
  return admin ? <Navigate to={admin.to} replace /> : <AccessDenied />;
}

/** Care: staff with the Prayer Wall queue see it; members see what is coming. */
function CareIndex() {
  const { has } = useAuth();
  return has("prayer.view") ? (
    <Suspense fallback={loading}>
      <PrayerWallPage />
    </Suspense>
  ) : (
    <ModuleComing spec={COMING_LATER.care!} />
  );
}

/** Serve: staff with Projects see them; members see what is coming. */
function ServeIndex() {
  const { has } = useAuth();
  return has("projects.view") ? (
    <Suspense fallback={loading}>
      <ProjectsPage />
    </Suspense>
  ) : (
    <ModuleComing spec={COMING_LATER.serve!} />
  );
}

/** Grow: staff with the Learn admin see the dashboard; members see what is coming for learners. */
function GrowIndex() {
  const { has } = useAuth();
  return has("learn.view") ? (
    <Suspense fallback={loading}>
      <GrowDashboardPage />
    </Suspense>
  ) : (
    <ModuleComing spec={COMING_LATER.grow!} />
  );
}

const page = (permission: Permission, element: React.ReactNode, kind: "connect" | "generic" = "generic", anyOf?: Permission[]) => (
  <RequirePermission permission={permission} kind={kind} anyOf={anyOf}>
    <Suspense fallback={loading}>{element}</Suspense>
  </RequirePermission>
);

const laterRoutes: RouteObject[] = (
  [
    ["belong", "belong.view"],
    ["lead", "lead.view"],
    ["transform", "transform.view"],
  ] as const
).map(([id, perm]) => ({ path: id, element: page(perm, <ModuleComing spec={COMING_LATER[id]!} />) }));

export const router = createBrowserRouter([
  { path: "/sign-in", element: <SignInPage /> },
  // The confirmation link (EV-14): no sign-in, the single-use token is the key.
  // 168HOP: a minister's single-use confirmation link (docs/API.md §26).
  {
    path: "/hop/confirm/:token",
    element: (
      <Suspense fallback={null}>
        <HopConfirmPage />
      </Suspense>
    ),
  },
  {
    // An invitation link (Management 360 PRD §1): confirm the account and choose a password.
    path: "/invite/:token",
    element: (
      <Suspense fallback={null}>
        <InviteAcceptPage />
      </Suspense>
    ),
  },
  {
    path: "/confirm/:token",
    element: (
      <Suspense fallback={null}>
        <ConfirmLinkPage />
      </Suspense>
    ),
  },
  {
    // Standalone (no sidebar): also the forced first-sign-in step (API-A7).
    path: CHANGE_PASSWORD_PATH,
    element: (
      <RequireAuth>
        <ChangePasswordPage />
      </RequireAuth>
    ),
  },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Landing /> },
      { path: "home", element: page("member.home", <MemberHomePage />) },
      {
        // Personal settings for everyone signed in: profile, password, and (for certificate signers) a signature.
        path: "account",
        element: (
          <Suspense fallback={loading}>
            <SettingsLayout />
          </Suspense>
        ),
        children: [
          { index: true, element: <Navigate to="settings" replace /> },
          { path: "settings", element: <ProfilePage /> },
          { path: "security", element: <SecurityPage /> },
          { path: "signature", element: <SignaturePage embedded /> },
        ],
      },
      {
        // User Management (Management 360 PRD §1–3).
        path: "people",
        children: [
          { index: true, element: <Navigate to="users" replace /> },
          { path: "users", element: page("people.users", <PeopleUsersPage tab="staff" />) },
          { path: "users/invites", element: page("people.users", <PeopleUsersPage tab="invites" />) },
          { path: "users/roles", element: page("people.users", <PeopleUsersPage tab="roles" />) },
          { path: "departments", element: page("people.departments.view", <DepartmentsPage />) },
          { path: "departments/:id", element: page("people.departments.view", <DepartmentDetailPage />) },
          { path: "members", element: page("people.members", <MembersPage />) },
        ],
      },
      {
        // TKP Management 360 (PRD Dec 2026 §8).
        path: "mgt",
        children: [
          { index: true, element: page("mgt.view", <MgtOverviewPage />) },
          { path: "tasks", element: page("mgt.view", <TasksPage />) },
          { path: "calendar", element: page("mgt.calendar", <MgtCalendarPage />) },
          // Old addresses (links, notifications, tasks): Burden Bearers moved to Go, Pastoral Care to Care.
          { path: "burden", element: <Navigate to="/go/burden" replace /> },
          { path: "burden/stock", element: <Navigate to="/go/burden/stock" replace /> },
          { path: "burden/give-outs", element: <Navigate to="/go/burden/give-outs" replace /> },
          { path: "pastoral", element: <Navigate to="/care/pastoral" replace /> },
          { path: "assets", element: page("mgt.assets", <AssetsPage tab="register" />, "generic", ["mgt.all", "mgt.tasks"]) },
          { path: "assets/transfers", element: page("mgt.assets", <AssetsPage tab="transfers" />, "generic", ["mgt.all", "mgt.tasks"]) },
          { path: "assets/audit", element: page("mgt.assets", <AssetsPage tab="audit" />, "generic", ["mgt.all"]) },
          { path: "assets/intake", element: page("mgt.assets", <AssetsPage tab="intake" />, "generic", ["mgt.all"]) },
          { path: "reports", element: page("mgt.reports", <MgtReportsPage tab="run" />) },
          { path: "reports/schedules", element: page("mgt.reports", <MgtReportsPage tab="schedules" />) },
          { path: "announcements", element: page("mgt.view", <AnnouncementsPage tab="board" />) },
          { path: "announcements/manage", element: page("mgt.announce", <AnnouncementsPage tab="manage" />) },
          { path: "statements", element: page("mgt.statements", <StatementsPage />) },
          { path: "incidents", element: page("mgt.incidents.report", <IncidentsPage />, "generic", ["mgt.incidents", "mgt.all"]) },
          { path: "subadmins", element: page("mgt.subadmins", <SubAdminsPage />) },
          { path: "facilities", element: page("mgt.facilities", <FacilitiesPage />, "generic", ["mgt.assets", "mgt.all"]) },
          { path: "kpis", element: page("mgt.kpis", <KpisPage />) },
          { path: "checks", element: page("mgt.checks", <ChecksPage tab="operational" />) },
          { path: "checks/monitoring", element: page("mgt.checks", <ChecksPage tab="monitoring" />) },
          { path: "checks/actions", element: page("mgt.checks", <ChecksPage tab="actions" />) },
          { path: "reports/processes", element: page("mgt.reports", <MgtReportsPage tab="processes" />) },
          { path: "import", element: page("mgt.import", <MgtImportsPage />) },
          { path: "import/:id", element: page("mgt.import", <MgtImportJobPage />) },
        ],
      },
      {
        // Giving moved to the TKP Hub app (TKP review, Dec 2026). Old links and notifications explain where it went.
        path: "give",
        children: [
          { index: true, element: page("give.item", <GiveInAppPage />) },
          { path: "mine", element: page("give.item", <GiveInAppPage />) },
        ],
      },
      {
        // Finance (TKP review, Dec 2026): totals for leadership; givers and statements for the finance team.
        path: "finance",
        children: [
          { index: true, element: page("finance.view", <FinancePage tab="overview" />) },
          { path: "contributions", element: page("finance.donors", <FinancePage tab="contributions" />) },
          { path: "givers", element: page("finance.donors", <FinancePage tab="givers" />) },
          { path: "statements", element: page("finance.donors", <FinancePage tab="statements" />) },
        ],
      },
      // Documents and SOPs for each admin section (review, 18 Dec 2026).
      { path: "documents", element: page("docs.view", <DocumentsPage />) },
      {
        // Cell Mgt (was under Admin, PRD §8.1).
        path: "cell-mgt",
        children: [
          { index: true, element: <Navigate to="cells" replace /> },
          { path: "cells", element: page("config.cells", <CellsPage />) },
          { path: "services", element: page("config.services", <ServicesPage />) },
        ],
      },
      { path: "dashboard", element: page("dashboard.view", <DashboardPage />) },
      {
        path: "admin",
        element: <Outlet />,
        children: [
          { index: true, element: <AdminIndex /> },
          // Old addresses, moved in Dec 2026.
          { path: "users", element: <Navigate to="/people/users" replace /> },
          { path: "roles", element: <Navigate to="/people/users/roles" replace /> },
          { path: "cells", element: <Navigate to="/cell-mgt/cells" replace /> },
          { path: "services", element: <Navigate to="/cell-mgt/services" replace /> },
          { path: "audit", element: page("admin.audit", <AuditPage />) },
          { path: "settings", element: page("admin.settings", <SettingsPage />) },
        ],
      },
      {
        path: "welcome",
        element: <Outlet />,
        children: [
          { index: true, element: page("welcome.overview.view", <OverviewPage />) },
          { path: "lookup", element: page("welcome.lookup.view", <LookupPage />) },
          { path: "lcm", element: page("welcome.lcm.view", <LcmPage />) },
          { path: "qr", element: page("qr.view", <QrCodesPage />) },
          { path: "qr/print", element: page("qr.print", <QrPrintPage />) },
          { path: "duplicates", element: page("welcome.duplicates.view", <DuplicatesPage />) },
          { path: "import", element: page("welcome.import", <ImportsPage />) },
          { path: "import/:id", element: page("welcome.import", <ImportWizardPage />) },
        ],
      },
      {
        path: "reports",
        children: [
          { index: true, element: page("reports.view", <ReportsPage />) },
          { path: "schedules", element: page("reports.view", <SchedulesPage />) },
          { path: ":id", element: page("reports.view", <ReportPage />) },
        ],
      },
      {
        path: "connect",
        element: <Outlet />,
        children: [
          { index: true, element: <Navigate to="queue" replace /> },
          { path: "queue", element: page("connect.queue.view", <QueuePage />, "connect") },
          { path: "log/:journeyId?", element: page("connect.log.view", <LogPage />, "connect") },
          { path: "scripts", element: page("connect.scripts.view", <ScriptsPage />, "connect") },
          { path: "guest-track", element: page("connect.guestTrack.view", <GuestTrackPage />, "connect") },
          { path: "journey/:connectId?", element: page("connect.journey.view", <JourneyPage />, "connect") },
          { path: "board", element: page("connect.phaseBoard.view", <PhaseBoardPage />, "connect") },
          { path: "metrics", element: page("connect.metrics.view", <MetricsPage />, "connect") },
        ],
      },
      {
        // M10: events and the programme builder (PRD 5.9). Setup steps are /events/:id/setup/1…6.
        path: "events",
        children: [
          { index: true, element: page("events.view", <EventsPage />) },
          { path: "new", element: page("event.create", <EventSetupPage />) },
          { path: "people", element: page("events.view", <DirectoryPage />) },
          { path: "people/duplicates", element: page("events.view", <PeopleDuplicatesPage />) },
          { path: ":id", element: page("events.view", <EventPage />) },
          { path: ":id/setup/:step", element: page("events.view", <EventSetupPage />) },
          { path: ":id/programme", element: page("events.view", <ProgrammePage />) },
          { path: ":id/music", element: page("events.view", <MusicPage />) },
          { path: ":id/cover", element: page("events.view", <CoverPage />) },
          { path: ":id/import", element: page("events.view", <ProgrammeImportsPage />) },
          { path: ":id/confirmations", element: page("events.view", <ConfirmationsPage />) },
          { path: ":id/exports", element: page("events.view", <ExportsPage />) },
          { path: ":id/public", element: page("events.view", <PublicPreviewPage />) },
          { path: ":id/live", element: page("events.view", <LivePage />) },
          { path: ":id/summary", element: page("events.view", <SummaryPage />) },
          { path: ":id/import/:jid", element: page("events.view", <ProgrammeImportWizardPage />) },
        ],
      },
      {
        // 168 Hours of Praise: its own module (docs/API.md §26). Tabs follow the caller's roles on the roster.
        path: "hop",
        element: page("hop.view", <HopLayout />),
        children: [
          { index: true, element: <HopMySchedulePage /> },
          { path: "live", element: <HopTab path="/hop/live"><HopLivePage /></HopTab> },
          { path: "roster", element: <HopTab path="/hop/roster"><HopRosterPage /></HopTab> },
          { path: "schedule", element: <HopTab path="/hop/schedule"><HopSchedulePage /></HopTab> },
          { path: "members", element: <HopTab path="/hop/members"><HopMembersPage /></HopTab> },
          { path: "approvals", element: <HopTab path="/hop/approvals"><HopApprovalsPage /></HopTab> },
          { path: "hours", element: <HopTab path="/hop/hours"><HopHoursPage /></HopTab> },
          { path: "setup", element: <HopTab path="/hop/setup"><HopSetupPage /></HopTab> },
        ],
      },
      {
        path: "serve",
        children: [
          { index: true, element: page("serve.view", <ServeIndex />) },
          { path: "projects/new", element: page("projects.view", <ProjectFormPage />) },
          { path: "projects/:id", element: page("projects.view", <ProjectPage />) },
          { path: "projects/:id/edit", element: page("projects.view", <ProjectFormPage />) },
        ],
      },
      {
        // Go: Burden Bearers (moved from Management 360; access is its own, not go.view), and outreach and missions to come.
        path: "go",
        children: [
          { index: true, element: page("go.view", <ModuleComing spec={COMING_LATER.go!} />) },
          { path: "burden", element: page("mgt.burden", <BurdenPage tab="offers" />, "generic", ["mgt.all", "burden.team"]) },
          { path: "burden/stock", element: page("mgt.burden", <BurdenPage tab="stock" />, "generic", ["mgt.all", "burden.team"]) },
          { path: "burden/give-outs", element: page("mgt.burden", <BurdenPage tab="giveouts" />, "generic", ["mgt.all", "burden.team"]) },
          { path: "burden/stores", element: page("mgt.burden", <BurdenPage tab="stores" />, "generic", ["mgt.all", "burden.team"]) },
          { path: "burden/team", element: page("mgt.burden", <BurdenPage tab="team" />, "generic", ["mgt.all", "burden.team"]) },
        ],
      },
      {
        path: "care",
        children: [
          { index: true, element: page("care.view", <CareIndex />) },
          { path: "private", element: page("prayer.private", <PrivateRequestsPage />) },
          // Pastoral Care: gifts for our pastors (moved from Management 360). Its own permission, not care.view.
          { path: "pastoral", element: page("mgt.pastoral", <PastoralPage />, "generic", ["mgt.all"]) },
        ],
      },
      {
        path: "grow",
        children: [
          { index: true, element: page("grow.view", <GrowIndex />) },
          { path: "classes", element: page("learn.view", <ClassesPage />) },
          { path: "certificates", element: page("learn.view", <CertificatesPage />) },
          { path: "drop-off", element: page("learn.all", <DropOffPage />) },
          { path: "classes/new", element: page("learn.manage", <ClassFormPage />) },
          { path: "classes/:id", element: page("learn.view", <ClassPage />) },
          { path: "classes/:id/edit", element: page("learn.manage", <ClassFormPage />) },
          { path: "classes/:id/forum", element: page("learn.view", <ForumPage />) },
          { path: "classes/:id/forum/:tid", element: page("learn.view", <ThreadPage />) },
          { path: "classes/:id/sessions/new", element: page("learn.author", <SessionEditorPage />) },
          { path: "classes/:id/sessions/:sid", element: page("learn.view", <SessionDetailPage />) },
          { path: "classes/:id/sessions/:sid/edit", element: page("learn.view", <SessionEditorPage />) },
          { path: "classes/:id/sessions/:sid/attendance", element: page("learn.view", <AttendancePage />) },
          { path: "classes/:id/assessments/new", element: page("learn.author", <AssessmentBuilderPage />) },
          { path: "classes/:id/assessments/:aid", element: page("learn.view", <AssessmentBuilderPage />) },
          { path: "classes/:id/assessments/:aid/submissions", element: page("learn.view", <SubmissionsPage />) },
          { path: "classes/:id/assessments/:aid/submissions/:subId", element: page("learn.view", <ReviewPage />) },
        ],
      },
      ...laterRoutes,
      ...(env.showUiKit
        ? [
            {
              path: "dev/ui",
              element: (
                <Suspense fallback={loading}>
                  <UiKitPage />
                </Suspense>
              ),
            },
          ]
        : []),
      { path: "no-access", element: <AccessDenied /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
