import { env } from "./env";
import type { CoverOptions, LiveContact, LiveResponse, LiveState, NowNext, SummaryResponse } from "@/features/events/live-types";
import type { AskResult, ChangeInput, ConfirmationsResponse, ConfirmLink, ExportInput, ExportResult, ExportsResponse, IcsScope, PublicProgramme, PublishInput, ReplyVia } from "@/features/events/publish-types";
import type { CopyEditionInput, DupResponse, EditionsResponse, ImportListResponse as ProgImportList, ImportMode, ImportPatch as ProgImportPatch, PersonMergeField, ProgrammeImport } from "@/features/events/import-types";
import type { Contribution, ContributionForm, ContributionsQuery, FinanceOverview, FinanceStatementsQuery, FinanceStatementsResponse, Giver, Period as FinancePeriod, StatementSendResult } from "@/features/finance/finance-types";
import type { ActionForm, ActionItem, ChecksResponse, Facility, FacilityForm, Kpi, KpiUpdate, MgtImportJob, MgtImportListItem, MgtImportPatch, MonitoringItem, MonitoringUpdate, OpCheck, OpCheckUpdate, ProcessForm, ProcessItem } from "@/features/mgt/tracker-types";
import type { Announcement, AnnouncementForm, AnnouncementsResponse, AssetAudit, AuditsResponse, CheckResult, ReportKind, ReportResult, ReportSchedule, ScheduleForm, MgtSchedulesResponse, StatementsResponse, Transfer, TransferForm, Asset, CalendarResponse, CalEntry, DistributionForm, EntryForm, Incident, IncidentForm, IncidentStatus, IncidentsList, MgtOverview, Offer, OfferForm, OffersList, OffersQuery, StockResponse, TasksResponse, NewStockForm, AdjustStockForm, WalkInForm, Store, StoreForm, BurdenTeam } from "@/features/mgt/mgt-types";
import type {
  Department as PeopleDepartment,
  DepartmentDetail,
  DepartmentForm,
  ImportPreview as MemberImportPreview,
  ImportResult as MemberImportResult,
  InviteResult,
  MemberForm,
  MemberRow,
  NotificationsResponse,
  PeopleUser,
  PersonMatch,
  Profile,
  ProfileForm,
  RoleCard,
  SubAdmin,
  TemplateForm,
  UserForm,
  UsersList,
  UsersQuery,
} from "@/features/people/people-types";
import type { MgtModule, Permission } from "./permissions";
import { session } from "./session";
import type { Answer, Band as HopBand, Check as HopCheck, DeliveryRow, HopEventDetail, HopEventSummary, HopMemberRow, HopRole, HopSettings, ImportKind as HopImportKind, ImportPreview, InviteStatus, LiveResponse as HopLiveResponse, Match, MeResponse, MinisterStatus as HopMinisterStatus, Position as HopPosition, SlotInput, SlotView, TimeLogRow, TimeReport } from "@/features/hop/hop-types";
import type {
  AssignResponse,
  Department,
  GuestEntry,
  GuestResponse,
  GuestTrackResponse,
  JourneyResponse,
  MetricsResponse,
  LogsResponse,
  QueueResponse,
  SaveLogBody,
  SaveLogResponse,
} from "@/features/connect/types";
import type { FeatureCollection, Geometry } from "geojson";
import type { CellMapResponse, CellName, Service, ServiceInput, ServicesResponse, SetZipResponse } from "@/features/admin/config-types";
import type { DuplicatesResponse, MergeInput, MergeResult, UnmergeResult } from "@/features/welcome/duplicate-types";
import type { ImportJob, ImportKind, ImportListResponse, ImportPatch, ImportSummary } from "@/features/welcome/import-types";
import type { LcmResponse } from "@/features/welcome/lcm-types";
import type { Period, Recipient, ReportData, ReportId, ReportRun, ReportsResponse, Schedule, ScheduleInput, SchedulesResponse, ShareInput } from "@/features/reports/report-types";
import type {
  Assessment,
  AssessmentInput,
  AttendanceInput,
  AttendanceSheet,
  Certificate,
  CertificateCheck,
  CertificatesResponse,
  CourseDetail,
  CourseInput,
  DropOffPeriod,
  DropOffReport,
  ForumFilter,
  ForumResponse,
  ForumSort,
  NewPromptInput,
  ThreadDetail,
  ReviewInput,
  SubmissionDetail,
  SubmissionsResponse,
  CoursesResponse,
  Enrolment,
  GrowOverview,
  PersonHit,
  RosterResponse,
  Session,
  SessionDetail,
  SessionInput,
  Upload,
} from "@/features/grow/grow-types";
import type { ProjectDetail, ProjectInput, ProjectsResponse } from "@/features/serve/project-types";
import type {
  AudienceInput,
  BasicsInput,
  CreateEventInput,
  DatesInput,
  Band,
  BandInput,
  CoverResponse,
  EventDetail,
  EventsQuery,
  LineupInput,
  MusicResponse,
  MusicSaved,
  NameRef,
  ShiftInput,
  UnlinkedName,
  EventsResponse,
  GrantInput,
  ProgrammeInput,
  RolesInput,
  SlotPlan,
  Template,
  TemplatesResponse,
  BulkResult,
  DirectoryResponse,
  ParticipantInput,
  PersonInput,
  DirectoryLists,
  DirectoryPerson,
  ProgrammeResponse,
  Revealed,
  SlotPatch,
  SlotSaved,
} from "@/features/events/event-types";
import type { PosterIdentity, PrayerFilter, PrayerListResponse, PrayerPost, PrayerSettings, PrivateListResponse, PrivateRequest, PrivateStatus } from "@/features/care/prayer-types";
import type { PrintLayout, QrCode, QrDatesInput, QrDetail, QrInput, QrListResponse, QrResolve } from "@/features/welcome/qr-types";
import type { GuestRecord, GuestSearch, GuestSearchResponse, OverviewResponse, Scope } from "@/features/welcome/types";
import type {
  AdminSettings,
  AdminUser,
  AuditQuery,
  AuditResponse,
  DashboardResponse,
  SettingsInput,
  TempPasswordResponse,
  UserInput,
  UserQuery,
  UsersResponse,
} from "@/features/admin/types";
import type { DocForm, DocItem, DocsResponse } from "@/features/documents/doc-types";
import type { Team } from "./permissions";
import type { Member, PublicSettings } from "./types";

/**
 * The ONLY module in the app that calls fetch.
 * Point VITE_API_BASE_URL at the real backend (and set VITE_USE_MOCKS=false) to leave the mocks.
 * Error envelope (docs/API.md): { "error": { "code", "message", "fields" } }
 */

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string[]>,
    /** Anything else the server put in the error object (e.g. the failed password rules). */
    public details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
  get isUnauthorized() {
    return this.status === 401;
  }
  get isForbidden() {
    return this.status === 403;
  }
  get isConflict() {
    return this.status === 409;
  }
}

/** Repo wording (UI-S1): say plainly when the server cannot be reached. */
export const NETWORK_MESSAGE = "TKP Hub cannot reach its server. Check your connection and try again.";
const FALLBACK_MESSAGE = "Something went wrong. Please try again.";

type Query = Record<string, string | number | boolean | null | undefined>;

export type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
  /** Idempotency key for writes (TKP Connect BR-18: a double click makes one log). */
  clientRequestId?: string;
};

let onUnauthorized: (() => void) | null = null;
/** The auth layer registers what to do when any call comes back 401. */
export const setUnauthorizedHandler = (fn: (() => void) | null) => {
  onUnauthorized = fn;
};

function buildUrl(path: string, query?: Query) {
  const url = `${env.apiBaseUrl}${path.startsWith("/") ? path : `/${path}`}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

export async function parseError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
  const e = body?.error;
  if (e && typeof e === "object") {
    const { code, message, fields, ...details } = e as {
      code?: string;
      message?: string;
      fields?: Record<string, string[]>;
    } & Record<string, unknown>;
    return new ApiError(res.status, code ?? "UNKNOWN", message ?? FALLBACK_MESSAGE, fields, details);
  }
  // Tolerate the TKP Connect style { "error": "message" } as well.
  if (typeof e === "string") return new ApiError(res.status, "UNKNOWN", e);
  return new ApiError(res.status, "UNKNOWN", FALLBACK_MESSAGE);
}

/** Corrections from the review step. Signatures: missing = the saved one, null = none, an image = this one. */
export type IssueCertificateBody = { name?: string; teacher?: string; pastor?: string; teacherSignature?: string | null; pastorSignature?: string | null };

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  // A file upload goes as multipart; the browser sets the boundary.
  const form = typeof FormData !== "undefined" && opts.body instanceof FormData;
  if (opts.body !== undefined && !form) headers["Content-Type"] = "application/json";
  const token = session.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.clientRequestId) headers["Idempotency-Key"] = opts.clientRequestId;

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
      headers,
      body: form ? (opts.body as FormData) : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
      credentials: "include",
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(0, "NETWORK", NETWORK_MESSAGE);
  }

  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    const error = await parseError(res);
    if (error.isUnauthorized && token) onUnauthorized?.();
    throw error;
  }
  return (await res.json()) as T;
}

/** A fresh idempotency key for one user action. */
export const newClientRequestId = () => crypto.randomUUID();

/** A text download (a CSV template), with the same sign-in and errors as `request`. */
export async function requestText(path: string): Promise<string> {
  const token = session.get();
  const res = await fetch(buildUrl(path), { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" }).catch(() => {
    throw new ApiError(0, "NETWORK", NETWORK_MESSAGE);
  });
  if (!res.ok) throw await parseError(res);
  return res.text();
}

export type HopMemberInput = { shortName: string; fullName: string; email: string; phone: string; roles: HopRole[]; positionIds: string[] };
export type HopConfirmView = { eventName: string; minister: string; startsAt: string; endsAt: string; timeZone: string; answer: Answer; reason: string | null };

/* ---------------------------------------------------------------- endpoints */

export type SignInResponse = { token: string; expiresAt: string; member: Member };

/** Staff get a second step instead of a session (PRD A-2). docs/API.md §2. */
export type MfaChallenge = { ticket: string; method: "email"; sentTo: string; expiresAt: string; resendAt: string };
export type SignInStep = SignInResponse | { mfa: MfaChallenge };

/** Static public files shipped with the front end (not the API). */
async function staticJson<T>(url: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new ApiError(0, "NETWORK", NETWORK_MESSAGE);
  }
  if (!res.ok) throw new ApiError(res.status, "NOT_FOUND", "A map file could not be loaded.");
  return (await res.json()) as T;
}

export const api = {
  geo: {
    /** US state or world country outlines for LCM Map 2 (public data in /geo). */
    outlines: (name: "us-states" | "world-countries") =>
      staticJson<FeatureCollection<Geometry, { n: string; lat?: number; lon?: number }>>(`/geo/${name}.json`),
  },
  auth: {
    signIn: (email: string, password: string, deviceToken?: string) => request<SignInStep>("/auth/sign-in", { body: { email, password, ...(deviceToken ? { deviceToken } : {}) } }),
    verifyMfa: (ticket: string, code: string, remember: boolean, deviceLabel: string) =>
      request<SignInResponse & { device?: { token: string; expiresAt: string } }>("/auth/mfa/verify", { body: { ticket, code, remember, deviceLabel } }),
    resendMfa: (ticket: string) => request<MfaChallenge>("/auth/mfa/resend", { body: { ticket } }),
    renew: () => request<SignInResponse>("/auth/token/renew", { method: "POST" }),
    signOut: () => request<void>("/auth/sign-out", { method: "POST" }),
    me: (signal?: AbortSignal) => request<{ member: Member }>("/me", { signal }),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<{ signedOut: true }>("/auth/change-password", { body: { currentPassword, newPassword } }),
  },
  /** My Signature, printed on certificates. */
  signature: {
    get: (signal?: AbortSignal) => request<{ signature: string | null }>("/me/signature", { signal }),
    save: (signature: string) => request<{ signature: string }>("/me/signature", { method: "PUT", body: { signature } }),
    remove: () => request<{ signature: null }>("/me/signature", { method: "DELETE" }),
  },
  settings: {
    public: () => request<PublicSettings>("/settings/public"),
  },
  /** Settings (PRD Dec 2026 §8.7) and the notification bell. */
  me: {
    profile: (signal?: AbortSignal) => request<Profile>("/me/profile", { signal }),
    saveProfile: (body: ProfileForm) => request<Profile>("/me/profile", { method: "PUT", body }),
    notifications: (signal?: AbortSignal) => request<NotificationsResponse>("/me/notifications", { signal }),
    markRead: (body: { ids?: string[]; all?: boolean }) => request<NotificationsResponse>("/me/notifications/read", { body }),
  },
  /** User management, departments and members (PRD Dec 2026 §1–3). */
  people: {
    users: (q: UsersQuery, signal?: AbortSignal) => request<UsersList>("/people/users", { query: q, signal }),
    check: (body: { email?: string; phone?: string }) => request<{ match: PersonMatch | null }>("/people/check", { body }),
    invite: (body: UserForm & { existingId?: string }) => request<InviteResult>("/people/users", { body }),
    update: (id: string, body: UserForm & { rowVer: number }) => request<{ user: PeopleUser }>(`/people/users/${id}`, { method: "PUT", body }),
    resend: (id: string) => request<InviteResult>(`/people/users/${id}/resend`, { method: "POST" }),
    revoke: (id: string) => request<{ user: PeopleUser }>(`/people/users/${id}/revoke`, { method: "POST" }),
    deactivate: (id: string) => request<{ user: PeopleUser }>(`/people/users/${id}/deactivate`, { method: "POST" }),
    reactivate: (id: string) => request<{ user: PeopleUser }>(`/people/users/${id}/reactivate`, { method: "POST" }),
    resetLink: (id: string) => request<{ sentTo: string }>(`/people/users/${id}/reset-link`, { method: "POST" }),
    reassign: (id: string, toId: string) => request<{ moved: number }>(`/people/users/${id}/reassign`, { body: { toId } }),
    roles: (signal?: AbortSignal) => request<{ items: RoleCard[]; grantable: Permission[] }>("/people/roles", { signal }),
    createRole: (body: TemplateForm) => request<{ id: string }>("/people/roles", { body }),
    updateRole: (id: string, body: TemplateForm) => request<{ id: string }>(`/people/roles/${id}`, { method: "PUT", body }),
    deleteRole: (id: string) => request<{ deleted: true }>(`/people/roles/${id}`, { method: "DELETE" }),
    departments: (signal?: AbortSignal) => request<{ items: PeopleDepartment[]; canEdit: boolean }>("/people/departments", { signal }),
    department: (id: string, signal?: AbortSignal) => request<DepartmentDetail>(`/people/departments/${id}`, { signal }),
    createDepartment: (body: DepartmentForm) => request<PeopleDepartment>("/people/departments", { body }),
    updateDepartment: (id: string, body: DepartmentForm & { rowVer: number }) => request<PeopleDepartment>(`/people/departments/${id}`, { method: "PUT", body }),
    setDepartmentActive: (id: string, active: boolean) => request<PeopleDepartment>(`/people/departments/${id}/${active ? "reactivate" : "deactivate"}`, { method: "POST" }),
    deleteDepartment: (id: string) => request<{ deleted: true }>(`/people/departments/${id}`, { method: "DELETE" }),
    addToDepartment: (id: string, userIds: string[], primary = false) => request<{ added: number }>(`/people/departments/${id}/members`, { body: { userIds, primary } }),
    removeFromDepartment: (id: string, userId: string) => request<{ removed: true }>(`/people/departments/${id}/members/${userId}`, { method: "DELETE" }),
    mapCsv: (csv: string) => request<{ mapped: number; problems: string[] }>("/people/departments/map-csv", { body: { csv } }),
    members: (signal?: AbortSignal) => request<{ items: MemberRow[] }>("/people/members", { signal }),
    createMember: (body: MemberForm) => request<{ member: MemberRow; demoLink?: string }>("/people/members", { body }),
    previewMembers: (csv: string) => request<MemberImportPreview>("/people/members/preview", { body: { csv } }),
    importMembers: (csv: string, sendInvites: boolean) => request<MemberImportResult>("/people/members/import", { body: { csv, sendInvites } }),
    inviteUnregistered: () => request<{ invited: number }>("/people/members/invite-unregistered", { method: "POST" }),
    readInvite: (token: string) => request<{ fullName: string; email: string; expired: boolean }>(`/public/invites/${encodeURIComponent(token)}`),
    acceptInvite: (token: string, password: string) => request<{ email: string }>(`/public/invites/${encodeURIComponent(token)}`, { body: { password } }),
  },
  /** Finance (TKP review, Dec 2026): money giving, givers and contribution statements. */
  documents: {
    list: (signal?: AbortSignal) => request<DocsResponse>("/documents", { signal }),
    create: (body: DocForm) => request<DocItem>("/documents", { body }),
    update: (id: string, body: DocForm) => request<DocItem>(`/documents/${id}`, { method: "PUT", body }),
    remove: (id: string) => request<{ deleted: true }>(`/documents/${id}`, { method: "DELETE" }),
    approve: (id: string) => request<DocItem>(`/documents/${id}/approve`, { method: "POST" }),
    reject: (id: string, note: string) => request<DocItem>(`/documents/${id}/reject`, { body: { note } }),
  },
  finance: {
    overview: (p: { from: string; to: string }, signal?: AbortSignal) => request<FinanceOverview>("/finance/overview", { query: p, signal }),
    contributions: (q: ContributionsQuery, signal?: AbortSignal) => request<{ items: Contribution[]; total: number; canManage: boolean; people: { id: string; name: string; memberNo: string | null }[] }>("/finance/contributions", { query: q, signal }),
    record: (body: ContributionForm) => request<Contribution>("/finance/contributions", { body }),
    update: (id: string, body: ContributionForm) => request<Contribution>(`/finance/contributions/${id}`, { method: "PUT", body }),
    void: (id: string, reason: string) => request<Contribution>(`/finance/contributions/${id}/void`, { body: { reason } }),
    givers: (p: { from: string; to: string }, signal?: AbortSignal) => request<{ items: Giver[]; period: FinancePeriod }>("/finance/givers", { query: p, signal }),
    statements: (body: FinanceStatementsQuery) => request<FinanceStatementsResponse>("/finance/statements", { body }),
    sendStatements: (body: FinanceStatementsQuery) => request<StatementSendResult>("/finance/statements/send", { body }),
  },
  /** Give an Item and My Donations (PRD Dec 2026 §8.4). */
  give: {
    offer: (body: OfferForm) => request<Offer>("/give", { body }),
    mine: (signal?: AbortSignal) => request<{ items: Offer[] }>("/give/mine", { signal }),
    answer: (id: string, answer: string) => request<Offer>(`/give/${id}/answer`, { body: { answer } }),
  },
  /** TKP Management 360 (PRD Dec 2026 §5, §8). */
  mgt: {
    overview: (signal?: AbortSignal) => request<MgtOverview>("/mgt/overview", { signal }),
    offers: (q: OffersQuery, signal?: AbortSignal) => request<OffersList>("/mgt/offers", { query: q, signal }),
    review: (id: string, body: { action: "accept" | "decline" | "ask" | "receive"; reason?: string; question?: string; location?: string; departmentId?: string | null; fundingSource?: string; maintainedBy?: string }) =>
      request<Offer>(`/mgt/offers/${id}/review`, { body }),
    stock: (signal?: AbortSignal) => request<StockResponse>("/mgt/stock", { signal }),
    distribute: (body: DistributionForm) => request<StockResponse>("/mgt/stock/distributions", { body }),
    /** Go › Burden Bearers (TKP review, Dec 2026). */
    addStock: (body: NewStockForm) => request<StockResponse>("/mgt/stock", { body }),
    adjustStock: (body: AdjustStockForm) => request<StockResponse>("/mgt/stock/adjustments", { body }),
    moveStock: (id: string, location: string) => request<StockResponse>(`/mgt/stock/${id}/move`, { body: { location } }),
    recordGift: (body: WalkInForm) => request<Offer>("/mgt/burden/gifts", { body }),
    places: (signal?: AbortSignal) => request<{ items: string[] }>("/mgt/places", { signal }),
    addPlace: (name: string) => request<{ items: string[]; name: string }>("/mgt/places", { body: { name } }),
    stores: (signal?: AbortSignal) => request<{ items: Store[] }>("/mgt/stores", { signal }),
    createStore: (body: StoreForm) => request<{ store: Store; items: Store[] }>("/mgt/stores", { body }),
    updateStore: (id: string, body: StoreForm) => request<{ items: Store[] }>(`/mgt/stores/${id}`, { method: "PUT", body }),
    setStoreOpen: (id: string, open: boolean) => request<{ items: Store[] }>(`/mgt/stores/${id}/${open ? "reopen" : "close"}`, { method: "POST" }),
    team: (signal?: AbortSignal) => request<BurdenTeam>("/mgt/burden/team", { signal }),
    addTeamMember: (userId: string) => request<BurdenTeam>("/mgt/burden/team", { body: { userId } }),
    setTeamActive: (userId: string, active: boolean) => request<BurdenTeam>(`/mgt/burden/team/${userId}/${active ? "reactivate" : "deactivate"}`, { method: "POST" }),
    removeTeamMember: (userId: string) => request<BurdenTeam>(`/mgt/burden/team/${userId}`, { method: "DELETE" }),
    assets: (signal?: AbortSignal) => request<{ items: Asset[] }>("/mgt/assets", { signal }),
    incidents: (signal?: AbortSignal) => request<IncidentsList>("/mgt/incidents", { signal }),
    report: (body: IncidentForm) => request<Incident>("/mgt/incidents", { body }),
    updateIncident: (id: string, body: { status?: IncidentStatus; assigneeIds?: string[]; note?: string }) => request<Incident>(`/mgt/incidents/${id}`, { method: "PUT", body }),
    calendar: (signal?: AbortSignal) => request<CalendarResponse>("/mgt/calendar", { signal }),
    tasks: (signal?: AbortSignal) => request<TasksResponse>("/mgt/tasks", { signal }),
    createEntry: (body: EntryForm & { from: "calendar" | "tasks" }) => request<CalEntry>("/mgt/entries", { body }),
    updateEntry: (id: string, body: EntryForm) => request<CalEntry>(`/mgt/entries/${id}`, { method: "PUT", body }),
    deleteEntry: (id: string) => request<{ deleted: true }>(`/mgt/entries/${id}`, { method: "DELETE" }),
    taskStatus: (id: string, action: "done" | "approve" | "reopen") => request<CalEntry>(`/mgt/entries/${id}/status`, { body: { action } }),
    transfers: (signal?: AbortSignal) => request<{ items: Transfer[]; canRequest: boolean }>("/mgt/transfers", { signal }),
    requestTransfer: (body: TransferForm) => request<Transfer>("/mgt/transfers", { body }),
    decideTransfer: (id: string, approve: boolean, note: string) => request<Transfer>(`/mgt/transfers/${id}/decide`, { body: { approve, note } }),
    audits: (signal?: AbortSignal) => request<AuditsResponse>("/mgt/audits", { signal }),
    startAudit: (body: { name: string; deadline: string; scheduledId?: string }) => request<AssetAudit>("/mgt/audits", { body }),
    checkAsset: (id: string, body: { assetId: string; result: CheckResult; note: string }) => request<AssetAudit>(`/mgt/audits/${id}/checks`, { body }),
    closeAudit: (id: string) => request<AssetAudit>(`/mgt/audits/${id}/close`, { method: "POST" }),
    runReport: (body: { kind: ReportKind; from: string; to: string }) => request<ReportResult>("/mgt/reports/run", { body }),
    sendReport: (body: { scheduleId?: string; kind?: ReportKind; recipients?: string[] }) => request<{ sentTo: string[] }>("/mgt/reports/send", { body }),
    schedules: (signal?: AbortSignal) => request<MgtSchedulesResponse>("/mgt/reports/schedules", { signal }),
    createSchedule: (body: ScheduleForm) => request<ReportSchedule>("/mgt/reports/schedules", { body }),
    updateSchedule: (id: string, body: Partial<ScheduleForm> & { active?: boolean }) => request<ReportSchedule>(`/mgt/reports/schedules/${id}`, { method: "PUT", body }),
    deleteSchedule: (id: string) => request<{ deleted: true }>(`/mgt/reports/schedules/${id}`, { method: "DELETE" }),
    announcements: (signal?: AbortSignal) => request<AnnouncementsResponse>("/mgt/announcements", { signal }),
    createAnnouncement: (body: AnnouncementForm) => request<Announcement>("/mgt/announcements", { body }),
    updateAnnouncement: (id: string, body: AnnouncementForm) => request<Announcement>(`/mgt/announcements/${id}`, { method: "PUT", body }),
    deleteAnnouncement: (id: string) => request<{ deleted: true }>(`/mgt/announcements/${id}`, { method: "DELETE" }),
    readAnnouncement: (id: string) => request<{ read: true }>(`/mgt/announcements/${id}/read`, { method: "POST" }),
    statements: (year: number | null, signal?: AbortSignal) => request<StatementsResponse>("/mgt/statements", { query: year ? { year: String(year) } : {}, signal }),
    sendStatements: (year: number, donorIds?: string[]) => request<{ sent: number }>("/mgt/statements/send", { body: { year, donorIds } }),
    subadmins: (signal?: AbortSignal) => request<{ items: SubAdmin[] }>("/mgt/subadmins", { signal }),
    addSubadmin: (personId: string, modules: MgtModule[]) => request<SubAdmin>("/mgt/subadmins", { body: { personId, modules } }),
    updateSubadmin: (id: string, body: { modules?: MgtModule[]; active?: boolean }) => request<SubAdmin>(`/mgt/subadmins/${id}`, { method: "PUT", body }),
    /** The 2027 management tracker pages (review, 18 Dec 2026). */
    facilities: (signal?: AbortSignal) => request<{ items: Facility[]; canEdit: boolean }>("/mgt/facilities", { signal }),
    createFacility: (body: FacilityForm) => request<Facility>("/mgt/facilities", { body }),
    updateFacility: (id: string, body: FacilityForm) => request<Facility>(`/mgt/facilities/${id}`, { method: "PUT", body }),
    deleteFacility: (id: string) => request<{ deleted: true }>(`/mgt/facilities/${id}`, { method: "DELETE" }),
    kpis: (signal?: AbortSignal) => request<{ items: Kpi[]; canEdit: boolean }>("/mgt/kpis", { signal }),
    updateKpi: (id: string, body: KpiUpdate) => request<Kpi>(`/mgt/kpis/${id}`, { method: "PUT", body }),
    processes: (signal?: AbortSignal) => request<{ items: ProcessItem[]; canEdit: boolean; people: { id: string; name: string }[] }>("/mgt/processes", { signal }),
    createProcess: (body: ProcessForm) => request<ProcessItem>("/mgt/processes", { body }),
    updateProcess: (id: string, body: ProcessForm) => request<ProcessItem>(`/mgt/processes/${id}`, { method: "PUT", body }),
    deleteProcess: (id: string) => request<{ deleted: true }>(`/mgt/processes/${id}`, { method: "DELETE" }),
    checks: (signal?: AbortSignal) => request<ChecksResponse>("/mgt/checks", { signal }),
    updateOpCheck: (id: string, body: OpCheckUpdate) => request<OpCheck>(`/mgt/checks/${id}`, { method: "PUT", body }),
    updateMonitoring: (id: string, body: MonitoringUpdate) => request<MonitoringItem>(`/mgt/monitoring/${id}`, { method: "PUT", body }),
    createAction: (body: ActionForm) => request<ActionItem>("/mgt/actions", { body }),
    updateAction: (id: string, body: ActionForm) => request<ActionItem>(`/mgt/actions/${id}`, { method: "PUT", body }),
    deleteAction: (id: string) => request<{ deleted: true }>(`/mgt/actions/${id}`, { method: "DELETE" }),
    imports: (signal?: AbortSignal) => request<{ items: MgtImportListItem[] }>("/mgt/imports", { signal }),
    uploadImport: (file: File) => {
      const body = new FormData();
      body.append("file", file);
      return request<MgtImportJob>("/mgt/imports", { body });
    },
    getImport: (id: string, signal?: AbortSignal) => request<MgtImportJob>(`/mgt/imports/${id}`, { signal }),
    patchImport: (id: string, body: MgtImportPatch) => request<MgtImportJob>(`/mgt/imports/${id}`, { method: "PATCH", body }),
    commitImport: (id: string) => request<MgtImportJob>(`/mgt/imports/${id}/commit`, { method: "POST" }),
    undoImport: (id: string) => request<MgtImportJob>(`/mgt/imports/${id}/undo`, { method: "POST" }),
    discardImport: (id: string) => request<{ discarded: true }>(`/mgt/imports/${id}`, { method: "DELETE" }),
  },

  dashboard: (signal?: AbortSignal) => request<DashboardResponse>("/dashboard", { signal }),
  admin: {
    users: (q: UserQuery, signal?: AbortSignal) => request<UsersResponse>("/admin/users", { query: q, signal }),
    createUser: (body: UserInput) => request<TempPasswordResponse>("/admin/users", { body }),
    updateUser: (id: string, body: UserInput & { rowVer: number }) => request<{ user: AdminUser }>(`/admin/users/${id}`, { method: "PUT", body }),
    deactivate: (id: string) => request<{ user: AdminUser }>(`/admin/users/${id}/deactivate`, { method: "POST" }),
    reactivate: (id: string) => request<{ user: AdminUser }>(`/admin/users/${id}/reactivate`, { method: "POST" }),
    resetPassword: (id: string) => request<TempPasswordResponse>(`/admin/users/${id}/reset-password`, { method: "POST" }),
    signOutEverywhere: (id: string) => request<{ user: AdminUser }>(`/admin/users/${id}/sign-out-everywhere`, { method: "POST" }),
    audit: (q: AuditQuery, signal?: AbortSignal) => request<AuditResponse>("/admin/audit", { query: q, signal }),
    settings: (signal?: AbortSignal) => request<{ settings: AdminSettings }>("/admin/settings", { signal }),
    saveSettings: (body: SettingsInput) => request<{ settings: AdminSettings }>("/admin/settings", { method: "PUT", body }),
  },
  /** M7 configuration: cell and ZIP map (PRD W-12), services and special events (W-13). docs/API.md §8. */
  config: {
    cellMap: (signal?: AbortSignal) => request<CellMapResponse>("/welcome/cell-map", { signal }),
    setZip: (zip: string, cell: CellName, rowVer: number) => request<SetZipResponse>(`/welcome/cell-map/zips/${zip}`, { method: "PUT", body: { cell, rowVer } }),
    removeZip: (zip: string, rowVer: number) => request<SetZipResponse>(`/welcome/cell-map/zips/${zip}`, { method: "DELETE", query: { rowVer } }),
    services: (signal?: AbortSignal) => request<ServicesResponse>("/welcome/services", { signal }),
    createService: (body: ServiceInput) => request<{ service: Service }>("/welcome/services", { body }),
    updateService: (id: string, body: ServiceInput & { rowVer: number }) =>
      request<{ service: Service; renamedEntries: number }>(`/welcome/services/${id}`, { method: "PUT", body }),
    retireService: (id: string) => request<{ service: Service }>(`/welcome/services/${id}/retire`, { method: "POST" }),
    restoreService: (id: string) => request<{ service: Service }>(`/welcome/services/${id}/restore`, { method: "POST" }),
    deleteService: (id: string) => request<{ deleted: true }>(`/welcome/services/${id}`, { method: "DELETE" }),
    reorderServices: (ids: string[]) => request<ServicesResponse>("/welcome/services/order", { method: "PUT", body: { ids } }),
  },
  /** QR codes (PRD 5.8), docs/API.md §9. */
  qr: {
    list: (signal?: AbortSignal) => request<QrListResponse>("/welcome/qr-codes", { signal }),
    get: (id: string, signal?: AbortSignal) => request<QrDetail>(`/welcome/qr-codes/${id}`, { signal }),
    create: (body: QrInput) => request<{ code: QrCode }>("/welcome/qr-codes", { body }),
    update: (id: string, body: QrInput & { rowVer: number }) => request<{ code: QrCode }>(`/welcome/qr-codes/${id}`, { method: "PUT", body }),
    setDates: (id: string, body: QrDatesInput) => request<{ code: QrCode }>(`/welcome/qr-codes/${id}/dates`, { method: "PUT", body }),
    setState: (id: string, verb: "publish" | "pause" | "resume", rowVer: number) =>
      request<{ code: QrCode }>(`/welcome/qr-codes/${id}/${verb}`, { method: "POST", body: { rowVer } }),
    remove: (id: string) => request<{ deleted: true }>(`/welcome/qr-codes/${id}`, { method: "DELETE" }),
    check: (body: Partial<QrInput> & { id?: string }, signal?: AbortSignal) =>
      request<{ fields: Record<string, string> }>("/welcome/qr-codes/check", { body, signal }),
    logPrint: (ids: string[], layout: PrintLayout, copies: number) => request<{ logged: true }>("/welcome/qr-codes/print", { body: { ids, layout, copies } }),
    /** Mock mode only: what the short address would do now. */
    resolve: (slug: string) => request<QrResolve>(`/public/qr/${slug}`),
  },
  reports: {
    list: (signal?: AbortSignal) => request<ReportsResponse>("/reports", { signal }),
    get: (id: ReportId, q: { period?: Period; type?: string }, signal?: AbortSignal) => request<ReportData>(`/reports/${id}`, { query: q, signal }),
    logExport: (id: ReportId, b: { format: "pdf" | "csv"; period?: Period; type?: string | null }) => request<{ logged: true }>(`/reports/${id}/export`, { body: b }),
    recipients: (id: ReportId, signal?: AbortSignal) => request<{ items: Recipient[] }>(`/reports/${id}/recipients`, { signal }),
    share: (id: ReportId, b: ShareInput) => request<ReportRun>(`/reports/${id}/share`, { body: b }),
    schedules: (signal?: AbortSignal) => request<SchedulesResponse>("/reports/schedules", { signal }),
    createSchedule: (b: ScheduleInput) => request<Schedule>("/reports/schedules", { body: b }),
    updateSchedule: (id: string, b: ScheduleInput & { rowVer: number }) => request<Schedule>(`/reports/schedules/${id}`, { method: "PUT", body: b }),
    setActive: (id: string, active: boolean, rowVer: number) => request<Schedule>(`/reports/schedules/${id}/${active ? "resume" : "pause"}`, { body: { rowVer } }),
    runNow: (id: string) => request<ReportRun>(`/reports/schedules/${id}/run`, { method: "POST" }),
    deleteSchedule: (id: string) => request<{ deleted: true }>(`/reports/schedules/${id}`, { method: "DELETE" }),
  },
  /** Serve: Projects (docs/API.md §19). */
  /** Events and the programme builder (docs/API.md §20). */
  events: {
    list: (q: EventsQuery, signal?: AbortSignal) => request<EventsResponse>("/events", { query: q, signal }),
    templates: (signal?: AbortSignal) => request<TemplatesResponse>("/events/templates", { signal }),
    get: (id: string, signal?: AbortSignal) => request<EventDetail>(`/events/${id}`, { signal }),
    create: (body: CreateEventInput) => request<EventDetail>("/events", { body }),
    remove: (id: string, rowVer: number) => request<{ deleted: string }>(`/events/${id}`, { method: "DELETE", body: { rowVer } }),
    basics: (id: string, body: BasicsInput & { rowVer: number }) => request<EventDetail>(`/events/${id}/basics`, { method: "PUT", body }),
    dates: (id: string, body: DatesInput & { rowVer: number }) => request<EventDetail>(`/events/${id}/dates`, { method: "PUT", body }),
    generate: (id: string, body: SlotPlan & { rowVer: number }) => request<EventDetail>(`/events/${id}/slots/generate`, { body }),
    roles: (id: string, body: RolesInput & { rowVer: number }) => request<EventDetail>(`/events/${id}/roles`, { method: "PUT", body }),
    addGrant: (id: string, body: GrantInput & { rowVer: number }) => request<EventDetail>(`/events/${id}/grants`, { body }),
    removeGrant: (id: string, grantId: string, rowVer: number) => request<EventDetail>(`/events/${id}/grants/${grantId}`, { method: "DELETE", body: { rowVer } }),
    audience: (id: string, body: AudienceInput & { rowVer: number }) => request<EventDetail>(`/events/${id}/audience`, { method: "PUT", body }),
    createService: (id: string, rowVer: number) => request<EventDetail>(`/events/${id}/service`, { body: { rowVer } }),
    programme: (id: string, body: ProgrammeInput & { rowVer: number }) => request<EventDetail>(`/events/${id}/programme`, { method: "PUT", body }),
    finish: (id: string, rowVer: number) => request<EventDetail>(`/events/${id}/finish`, { body: { rowVer } }),
    saveTemplate: (id: string, name: string) => request<{ template: Template }>(`/events/${id}/template`, { body: { name } }),
    getProgramme: (id: string, signal?: AbortSignal) => request<ProgrammeResponse>(`/events/${id}/programme`, { signal }),
    patchSlot: (id: string, slotId: string, body: SlotPatch & { version: number; change?: ChangeInput }) => request<SlotSaved>(`/events/${id}/slots/${slotId}`, { method: "PATCH", body }),
    setPeople: (id: string, slotId: string, participants: ParticipantInput[], version: number, change?: ChangeInput) =>
      request<SlotSaved>(`/events/${id}/slots/${slotId}/people`, { method: "PUT", body: { participants, version, change } }),
    bulk: (id: string, items: { id: string; version: number }[], patch: Pick<SlotPatch, "status" | "type" | "isPublic">, change?: ChangeInput) =>
      request<BulkResult>(`/events/${id}/slots/bulk`, { body: { items, patch, change } }),
    split: (id: string, slotId: string, version: number) => request<ProgrammeResponse>(`/events/${id}/slots/${slotId}/split`, { body: { version } }),
    merge: (id: string, slotId: string, version: number, nextVersion: number) => request<ProgrammeResponse>(`/events/${id}/slots/${slotId}/merge`, { body: { version, nextVersion } }),
    people: (q: { q: string; tag: string; inactive: boolean }, signal?: AbortSignal) => request<DirectoryResponse>("/events/people", { query: { ...q, inactive: String(q.inactive) }, signal }),
    addPerson: (body: PersonInput) => request<{ person: DirectoryPerson; assumedUs: boolean }>("/events/people", { body }),
    editPerson: (pid: string, body: PersonInput & { rowVer: number }) => request<{ person: DirectoryPerson; assumedUs: boolean }>(`/events/people/${pid}`, { method: "PUT", body }),
    reveal: (pid: string) => request<Revealed>(`/events/people/${pid}/reveal`, { body: {} }),
    /** The directory's managed tags and titles. */
    lists: (signal?: AbortSignal) => request<DirectoryLists>("/events/people/lists", { signal }),
    addTag: (label: string) => request<DirectoryLists>("/events/people/tags", { body: { label } }),
    renameTag: (key: string, label: string) => request<DirectoryLists>(`/events/people/tags/${encodeURIComponent(key)}`, { method: "PUT", body: { label } }),
    deleteTag: (key: string) => request<DirectoryLists>(`/events/people/tags/${encodeURIComponent(key)}`, { method: "DELETE" }),
    addTitle: (label: string) => request<DirectoryLists>("/events/people/titles", { body: { label } }),
    deleteTitle: (label: string) => request<DirectoryLists>(`/events/people/titles/${encodeURIComponent(label)}`, { method: "DELETE" }),
    /* Bands, line-ups, backup singers and cover shifts (M10 step 3, docs/API.md §22). */
    music: (id: string, signal?: AbortSignal) => request<MusicResponse>(`/events/${id}/music`, { signal }),
    addBand: (id: string, body: BandInput) => request<{ bands: Band[] }>(`/events/${id}/bands`, { body }),
    editBand: (id: string, bandId: string, body: BandInput & { version: number }) => request<{ bands: Band[] }>(`/events/${id}/bands/${bandId}`, { method: "PUT", body }),
    removeBand: (id: string, bandId: string, version: number) => request<{ bands: Band[] }>(`/events/${id}/bands/${bandId}`, { method: "DELETE", body: { version } }),
    setLineup: (id: string, slotId: string, body: { bandId: string | null; lineup: LineupInput[]; backup: NameRef[]; version: number }) =>
      request<MusicSaved>(`/events/${id}/slots/${slotId}/music`, { method: "PUT", body }),
    copyLineup: (id: string, body: { fromSlotId: string; items: { id: string; version: number }[]; backup: boolean }) =>
      request<{ music: MusicResponse; changed: number; skipped: { id: string; reason: string }[] }>(`/events/${id}/music/copy`, { body }),
    bandBulk: (id: string, body: { items: { id: string; version: number }[]; bandId: string | null }) =>
      request<{ music: MusicResponse; changed: number; skipped: { id: string; reason: string }[] }>(`/events/${id}/music/band`, { body }),
    linkName: (id: string, freeText: string, personId: string) => request<{ linked: number; unlinked: UnlinkedName[] }>(`/events/${id}/music/link`, { body: { freeText, personId } }),
    cover: (id: string, signal?: AbortSignal) => request<CoverResponse>(`/events/${id}/cover`, { signal }),
    addShift: (id: string, body: ShiftInput) => request<{ cover: CoverResponse; assumedUs: boolean }>(`/events/${id}/cover-shifts`, { body }),
    editShift: (id: string, shiftId: string, body: ShiftInput & { version: number; keepPhone: boolean }) =>
      request<{ cover: CoverResponse; assumedUs: boolean }>(`/events/${id}/cover-shifts/${shiftId}`, { method: "PATCH", body }),
    removeShift: (id: string, shiftId: string, version: number) => request<{ cover: CoverResponse }>(`/events/${id}/cover-shifts/${shiftId}`, { method: "DELETE", body: { version } }),
    revealShift: (id: string, shiftId: string) => request<Revealed>(`/events/${id}/cover-shifts/${shiftId}/reveal`, { body: {} }),
    /* Imports, copying an edition and directory duplicates (M10 step 4, docs/API.md §23). */
    imports: (id: string, signal?: AbortSignal) => request<ProgImportList>(`/events/${id}/imports`, { signal }),
    uploadImport: (id: string, file: File) => {
      const body = new FormData();
      body.append("file", file);
      return request<ProgrammeImport>(`/events/${id}/imports`, { body });
    },
    getImport: (jid: string, signal?: AbortSignal) => request<ProgrammeImport>(`/programme-imports/${jid}`, { signal }),
    patchImport: (jid: string, body: ProgImportPatch) => request<ProgrammeImport>(`/programme-imports/${jid}`, { method: "PATCH", body }),
    discardImport: (jid: string) => request<{ discarded: true }>(`/programme-imports/${jid}`, { method: "DELETE" }),
    commitImport: (jid: string, body: { mode: ImportMode; confirmName?: string; idempotencyKey: string }) => request<ProgrammeImport>(`/programme-imports/${jid}/commit`, { body }),
    undoImport: (jid: string, force: boolean) => request<ProgrammeImport>(`/programme-imports/${jid}/undo`, { body: { force } }),
    editions: (id: string, signal?: AbortSignal) => request<EditionsResponse>(`/events/${id}/editions`, { signal }),
    copyEdition: (id: string, body: CopyEditionInput & { replace: boolean }) => request<EventDetail>(`/events/${id}/copy`, { body }),
    duplicates: (signal?: AbortSignal) => request<DupResponse>("/events/people/duplicates", { signal }),
    mergePeople: (body: { keepId: string; ids: string[]; fields: Partial<Record<PersonMergeField, string>>; rowVers: Record<string, number> }) => request<DupResponse>("/events/people/merge", { body }),
    unmergePeople: (mid: string, force: boolean) => request<DupResponse>(`/events/people/merges/${mid}/undo`, { body: { force } }),
    notDuplicates: (ids: string[]) => request<DupResponse>("/events/people/not-duplicates", { body: { ids } }),
    /* Publishing, confirmations, change control and exports (M10 step 5, docs/API.md §24). */
    publish: (id: string, body: PublishInput) => request<EventDetail>(`/events/${id}/publish`, { body }),
    decide: (id: string, body: { approve: boolean; note: string; rowVer: number }) => request<EventDetail>(`/events/${id}/approval`, { body }),
    unpublish: (id: string, body: { reason: string; rowVer: number }) => request<EventDetail>(`/events/${id}/unpublish`, { body }),
    cancelSchedule: (id: string, rowVer: number) => request<EventDetail>(`/events/${id}/schedule`, { method: "DELETE", body: { rowVer } }),
    publicPreview: (id: string, signal?: AbortSignal) => request<PublicProgramme>(`/events/${id}/public-preview`, { signal }),
    confirmations: (id: string, signal?: AbortSignal) => request<ConfirmationsResponse>(`/events/${id}/confirmations`, { signal }),
    ask: (id: string, body: { keys?: string[]; due?: boolean; origin: string }) => request<AskResult>(`/events/${id}/confirmations`, { body }),
    remind: (id: string, origin: string) => request<ConfirmationsResponse>(`/events/${id}/confirmations/reminders`, { body: { origin } }),
    recordReply: (id: string, body: { key: string; answer: "confirm" | "decline"; via: ReplyVia; reason: string }) => request<ConfirmationsResponse>(`/events/${id}/confirmations/record`, { body }),
    exports: (id: string, signal?: AbortSignal) => request<ExportsResponse>(`/events/${id}/exports`, { signal }),
    runExport: (id: string, body: ExportInput & { format: string; confirmed?: boolean }) => request<ExportResult>(`/events/${id}/exports`, { body }),
    calendar: (id: string, q: { scope: IcsScope; day?: string; slotId?: string; personId?: string }) => request<{ fileName: string; text: string }>(`/events/${id}/calendar`, { query: q }),
    createFeed: (id: string) => request<ExportsResponse>(`/events/${id}/feeds`, { body: {} }),
    revokeFeed: (id: string, fid: string) => request<ExportsResponse>(`/events/${id}/feeds/${fid}`, { method: "DELETE" }),
    readConfirmLink: (token: string, signal?: AbortSignal) => request<ConfirmLink>(`/public/confirm/${token}`, { signal }),
    answerConfirmLink: (token: string, body: { answer: "confirm" | "decline"; reason: string }) => request<ConfirmLink>(`/public/confirm/${token}`, { body }),
    /* The live view, now and next, and the leadership summary (M10 step 6, docs/API.md §25). */
    live: (id: string, at?: string, signal?: AbortSignal) => request<LiveResponse>(`/events/${id}/live`, { query: at ? { at } : {}, signal }),
    liveStatus: (id: string, slotId: string, body: { state: LiveState; lateMinutes?: number; version: number; at?: string }) => request<LiveResponse>(`/events/${id}/live/${slotId}/status`, { body }),
    liveNote: (id: string, slotId: string, body: { text: string; at?: string }) => request<LiveResponse>(`/events/${id}/live/${slotId}/notes`, { body }),
    handover: (id: string, body: { text: string; at?: string }) => request<LiveResponse>(`/events/${id}/live/handover`, { body }),
    liveContact: (id: string, body: { personId: string; at?: string }) => request<LiveContact>(`/events/${id}/live/contact`, { body }),
    coverOptions: (id: string, slotId: string) => request<CoverOptions>(`/events/${id}/live/cover`, { query: { slotId } }),
    coverSlot: (id: string, slotId: string, body: { personId: string; version: number; at?: string }) => request<LiveResponse>(`/events/${id}/live/${slotId}/cover`, { body }),
    now: (id: string, at?: string, signal?: AbortSignal) => request<NowNext>(`/events/${id}/now`, { query: at ? { at } : {}, signal }),
    summary: (id: string, at?: string, signal?: AbortSignal) => request<SummaryResponse>(`/events/${id}/summary`, { query: at ? { at } : {}, signal }),
    restorePair: (key: string) => request<DupResponse>(`/events/people/not-duplicates/${encodeURIComponent(key)}`, { method: "DELETE" }),
  },
  projects: {
    list: (q: { status: string; q: string; ministry: string }, signal?: AbortSignal) => request<ProjectsResponse>("/serve/projects", { query: q, signal }),
    get: (id: string, signal?: AbortSignal) => request<ProjectDetail>(`/serve/projects/${id}`, { signal }),
    create: (body: ProjectInput) => request<ProjectDetail>("/serve/projects", { body }),
    update: (id: string, body: ProjectInput & { rowVer: number }) => request<ProjectDetail>(`/serve/projects/${id}`, { method: "PUT", body }),
    approve: (id: string, rowVer: number) => request<ProjectDetail>(`/serve/projects/${id}/approve`, { body: { rowVer } }),
    changes: (id: string, message: string, rowVer: number) => request<ProjectDetail>(`/serve/projects/${id}/changes`, { body: { message, rowVer } }),
    decline: (id: string, reason: string, rowVer: number) => request<ProjectDetail>(`/serve/projects/${id}/decline`, { body: { reason, rowVer } }),
    feature: (id: string, on: boolean, rowVer: number) => request<ProjectDetail>(`/serve/projects/${id}/featured`, { method: "PUT", body: { on, rowVer } }),
    close: (id: string, reason: string, rowVer: number) => request<ProjectDetail>(`/serve/projects/${id}/close`, { body: { reason, rowVer } }),
    reopen: (id: string, rowVer: number) => request<ProjectDetail>(`/serve/projects/${id}/reopen`, { body: { rowVer } }),
    lead: (id: string, leadId: string | null, rowVer: number) => request<ProjectDetail>(`/serve/projects/${id}/lead`, { method: "PUT", body: { leadId, rowVer } }),
    position: (id: string, pid: string, state: "open" | "filled" | "closed", rowVer: number) =>
      request<ProjectDetail>(`/serve/projects/${id}/positions/${pid}`, { method: "PUT", body: { state, rowVer } }),
  },
  /** Care: Prayer Wall moderation (docs/API.md §18). */
  prayer: {
    list: (q: { filter: PrayerFilter; q: string; category: string }, signal?: AbortSignal) => request<PrayerListResponse>("/care/prayer", { query: q, signal }),
    poster: (id: string) => request<PosterIdentity>(`/care/prayer/${id}/poster`),
    approve: (id: string, rowVer: number) => request<{ post: PrayerPost }>(`/care/prayer/${id}/approve`, { body: { rowVer } }),
    edit: (id: string, body: { text: string; category: string; reason: string; rowVer: number }) => request<{ post: PrayerPost }>(`/care/prayer/${id}`, { method: "PUT", body }),
    remove: (id: string, reason: string, rowVer: number) => request<{ post: PrayerPost }>(`/care/prayer/${id}/remove`, { body: { reason, rowVer } }),
    restore: (id: string, rowVer: number) => request<{ post: PrayerPost }>(`/care/prayer/${id}/restore`, { body: { rowVer } }),
    note: (id: string, text: string) => request<{ post: PrayerPost }>(`/care/prayer/${id}/notes`, { body: { text } }),
    answered: (id: string, answered: boolean, rowVer: number) => request<{ post: PrayerPost }>(`/care/prayer/${id}/answered`, { method: "PUT", body: { answered, rowVer } }),
    settings: (body: PrayerSettings) => request<{ settings: PrayerSettings }>("/care/prayer/settings", { method: "PUT", body }),
    private: (status: string, signal?: AbortSignal) => request<PrivateListResponse>("/care/prayer/private", { query: { status }, signal }),
    prayOver: (id: string) => request<{ request: PrivateRequest }>(`/care/prayer/private/${id}/prayed`, { method: "POST" }),
    privateStatus: (id: string, body: { status: PrivateStatus; rowVer: number; note?: string }) => request<{ request: PrivateRequest }>(`/care/prayer/private/${id}/status`, { method: "PUT", body }),
    privateNote: (id: string, text: string) => request<{ request: PrivateRequest }>(`/care/prayer/private/${id}/notes`, { body: { text } }),
  },
  /** Grow, the Learn admin (docs/API.md §13). */
  learn: {
    overview: (signal?: AbortSignal) => request<GrowOverview>("/learn/overview", { signal }),
    courses: (signal?: AbortSignal) => request<CoursesResponse>("/learn/courses", { signal }),
    course: (id: string, signal?: AbortSignal) => request<CourseDetail>(`/learn/courses/${id}`, { signal }),
    create: (body: CourseInput) => request<{ course: CourseDetail }>("/learn/courses", { body }),
    update: (id: string, body: CourseInput & { rowVer: number }) =>
      request<{ course: CourseDetail; moved: number; promoted: string[] }>(`/learn/courses/${id}`, { method: "PUT", body }),
    publish: (id: string, rowVer: number) => request<{ course: CourseDetail }>(`/learn/courses/${id}/publish`, { body: { rowVer } }),
    registration: (id: string, open: boolean, rowVer: number) => request<{ course: CourseDetail }>(`/learn/courses/${id}/registration`, { body: { open, rowVer } }),
    archive: (id: string, rowVer: number) => request<{ course: CourseDetail }>(`/learn/courses/${id}/archive`, { body: { rowVer } }),
    remove: (id: string) => request<{ deleted: true }>(`/learn/courses/${id}`, { method: "DELETE" }),
    createSession: (courseId: string, body: Partial<SessionInput>) => request<{ session: Session; course: CourseDetail }>(`/learn/courses/${courseId}/sessions`, { body }),
    updateSession: (id: string, body: SessionInput & { rowVer: number; applyTo?: "new" | "everyone" }) =>
      request<{ session: Session }>(`/learn/sessions/${id}`, { method: "PUT", body }),
    publishSession: (id: string, rowVer: number, publish = true) => request<{ session: Session }>(`/learn/sessions/${id}/${publish ? "publish" : "unpublish"}`, { body: { rowVer } }),
    deleteSession: (id: string) => request<{ deleted: true }>(`/learn/sessions/${id}`, { method: "DELETE" }),
    upload: (purpose: "video" | "handout" | "resource", file: File) => {
      const body = new FormData();
      body.append("purpose", purpose);
      body.append("file", file);
      return request<{ file: Upload }>("/learn/uploads", { body });
    },
    addResource: (courseId: string, file: Upload) => request<{ course: CourseDetail }>(`/learn/courses/${courseId}/resources`, { body: { file } }),
    removeResource: (courseId: string, fileId: string) => request<{ course: CourseDetail }>(`/learn/courses/${courseId}/resources/${fileId}`, { method: "DELETE" }),
    roster: (courseId: string, signal?: AbortSignal) => request<RosterResponse>(`/learn/courses/${courseId}/roster`, { signal }),
    people: (courseId: string, q: string, signal?: AbortSignal) => request<{ items: PersonHit[] }>(`/learn/courses/${courseId}/people`, { query: { q }, signal }),
    enrol: (courseId: string, body: { personId: string; waive?: string }) => request<{ enrolment: Enrolment }>(`/learn/courses/${courseId}/roster`, { body }),
    withdraw: (enrolmentId: string, reason: string) => request<{ enrolment: Enrolment; promoted: string[] }>(`/learn/enrolments/${enrolmentId}/withdraw`, { body: { reason } }),
    promote: (enrolmentId: string) => request<{ enrolment: Enrolment }>(`/learn/enrolments/${enrolmentId}/promote`, { method: "POST" }),
    session: (id: string, signal?: AbortSignal) => request<SessionDetail>(`/learn/sessions/${id}`, { signal }),
    attendance: (sessionId: string, signal?: AbortSignal) => request<AttendanceSheet>(`/learn/sessions/${sessionId}/attendance`, { signal }),
    saveAttendance: (sessionId: string, body: AttendanceInput) => request<AttendanceSheet>(`/learn/sessions/${sessionId}/attendance`, { method: "PUT", body }),
    assessment: (id: string, signal?: AbortSignal) => request<Assessment>(`/learn/assessments/${id}`, { signal }),
    createAssessment: (courseId: string, body: AssessmentInput) => request<{ assessment: Assessment; movedFinal: string | null }>(`/learn/courses/${courseId}/assessments`, { body }),
    updateAssessment: (id: string, body: AssessmentInput & { rowVer: number }) =>
      request<{ assessment: Assessment; movedFinal: string | null }>(`/learn/assessments/${id}`, { method: "PUT", body }),
    publishAssessment: (id: string, rowVer: number, publish = true) => request<{ assessment: Assessment }>(`/learn/assessments/${id}/${publish ? "publish" : "unpublish"}`, { body: { rowVer } }),
    deleteAssessment: (id: string) => request<{ deleted: true }>(`/learn/assessments/${id}`, { method: "DELETE" }),
    submissions: (assessmentId: string, signal?: AbortSignal) => request<SubmissionsResponse>(`/learn/assessments/${assessmentId}/submissions`, { signal }),
    submission: (id: string, signal?: AbortSignal) => request<SubmissionDetail>(`/learn/submissions/${id}`, { signal }),
    review: (id: string, body: ReviewInput) => request<SubmissionDetail>(`/learn/submissions/${id}/review`, { method: "PUT", body }),
    remind: (assessmentId: string) => request<{ sent: number }>(`/learn/assessments/${assessmentId}/remind`, { method: "POST" }),
    excuse: (assessmentId: string, enrolmentId: string, reason: string | null) =>
      reason === null
        ? request<{ excused: boolean }>(`/learn/assessments/${assessmentId}/excused/${enrolmentId}`, { method: "DELETE" })
        : request<{ excused: boolean }>(`/learn/assessments/${assessmentId}/excused/${enrolmentId}`, { method: "PUT", body: { reason } }),
    certificates: (signal?: AbortSignal) => request<CertificatesResponse>("/learn/certificates", { signal }),
    issueCertificate: (enrolmentId: string, body: IssueCertificateBody = {}) =>
      request<{ certificate: Certificate }>(`/learn/enrolments/${enrolmentId}/certificate`, { method: "POST", body }),
    reissueCertificate: (id: string, body: { reason: string; name: string }) => request<{ certificate: Certificate }>(`/learn/certificates/${id}/reissue`, { body }),
    revokeCertificate: (id: string, reason: string) => request<{ certificate: Certificate }>(`/learn/certificates/${id}/revoke`, { body: { reason } }),
    logCertificatePrint: (id: string) => request<{ logged: true }>(`/learn/certificates/${id}/print`, { method: "POST" }),
    dropOff: (period: DropOffPeriod, signal?: AbortSignal) => request<DropOffReport>("/learn/reports/drop-off", { query: { period }, signal }),
    logDropOffCopy: (list: string) => request<{ logged: true }>("/learn/reports/drop-off/copy", { body: { list } }),
    /** Public, no sign-in (PRD G-12). */
    verifyCertificate: (serial: string) => request<CertificateCheck>(`/public/certificates/${encodeURIComponent(serial)}`),
    forum: (courseId: string, q: { filter: ForumFilter; q: string; sort: ForumSort; page: number; pageSize?: number }, signal?: AbortSignal) =>
      request<ForumResponse>(`/learn/courses/${courseId}/forum`, { query: q, signal }),
    thread: (id: string, signal?: AbortSignal) => request<ThreadDetail>(`/learn/forum/threads/${id}`, { signal }),
    replyToThread: (id: string, body: string) => request<ThreadDetail>(`/learn/forum/threads/${id}/replies`, { body: { body } }),
    createPrompt: (courseId: string, body: NewPromptInput) => request<ThreadDetail>(`/learn/courses/${courseId}/forum`, { body }),
    editPrompt: (id: string, body: { title: string; body: string }) => request<ThreadDetail>(`/learn/forum/threads/${id}`, { method: "PUT", body }),
    setThreadFlag: (id: string, flag: "pinned" | "locked" | "shepherdDone", on: boolean) => request<ThreadDetail>(`/learn/forum/threads/${id}/${flag}`, { method: "PUT", body: { on } }),
    setHidden: (kind: "threads" | "posts", id: string, reason: string | null) => request<{ hidden: boolean }>(`/learn/forum/${kind}/${id}/hidden`, { method: "PUT", body: { reason } }),
    logRosterExport: (courseId: string) => request<{ logged: true }>(`/learn/courses/${courseId}/roster/export`, { method: "POST" }),
  },
  imports: {
    list: (signal?: AbortSignal) => request<ImportListResponse>("/welcome/imports", { signal }),
    get: (id: string, signal?: AbortSignal) => request<ImportJob>(`/welcome/imports/${id}`, { signal }),
    upload: (kind: ImportKind, file: File) => {
      const body = new FormData();
      body.append("kind", kind);
      body.append("file", file);
      return request<ImportJob>("/welcome/imports", { body });
    },
    patch: (id: string, body: ImportPatch) => request<ImportJob>(`/welcome/imports/${id}`, { method: "PATCH", body }),
    commit: (id: string, mode: "add" | "update", idempotencyKey: string) =>
      request<ImportSummary>(`/welcome/imports/${id}/commit`, { body: { mode, idempotencyKey }, clientRequestId: idempotencyKey }),
    undo: (id: string, force = false) => request<ImportSummary>(`/welcome/imports/${id}/undo`, { body: { force } }),
    discard: (id: string) => request<{ discarded: true }>(`/welcome/imports/${id}`, { method: "DELETE" }),
  },
  duplicates: {
    list: (signal?: AbortSignal) => request<DuplicatesResponse>("/welcome/duplicates", { signal }),
    merge: (body: MergeInput) => request<MergeResult>("/welcome/duplicates/merge", { body }),
    unmerge: (mergeId: string) => request<UnmergeResult>(`/welcome/duplicates/merges/${mergeId}/undo`, { method: "POST" }),
    dismiss: (ids: number[], note: string | null) => request<{ dismissed: string[] }>("/welcome/duplicates/dismiss", { body: { ids, note } }),
    restore: (key: string) => request<{ restored: true }>(`/welcome/duplicates/dismissed/${key}`, { method: "DELETE" }),
  },
  connect: {
    queue: (q: { team?: Team; date?: string; type?: string }, signal?: AbortSignal) =>
      request<QueueResponse>("/connect/queue", { query: q, signal }),
    assign: (connectId: number, team: Team, memberId: string | null) =>
      request<AssignResponse>("/connect/assign", { body: { connectId, team, memberId } }),
    guest: (connectId: number, team: Team | undefined, signal?: AbortSignal) =>
      request<GuestResponse>(`/connect/guests/${connectId}`, { query: { team }, signal }),
    saveLog: (body: SaveLogBody) =>
      request<SaveLogResponse>("/connect/log", { body, clientRequestId: body.clientRequestId }),
    logs: (q: { team?: Team; connectId?: number }, signal?: AbortSignal) =>
      request<LogsResponse>("/connect/logs", { query: q, signal }),
    departments: () => request<{ departments: Department[] }>("/connect/departments"),
    /** DRAFT · planned tabs (TKP Connect UI-C4, C5, C7). */
    guestTrack: (signal?: AbortSignal) => request<GuestTrackResponse>("/connect/guest-track", { signal }),
    journey: (connectId: number, signal?: AbortSignal) => request<JourneyResponse>(`/connect/journey/${connectId}`, { signal }),
    metrics: (period: string | undefined, signal?: AbortSignal) => request<MetricsResponse>("/connect/metrics", { query: { period }, signal }),
  },
  welcome: {
    overview: (q: { date?: string; scope?: Scope }, signal?: AbortSignal) =>
      request<OverviewResponse>("/welcome/overview", { query: q, signal }),
    search: (q: GuestSearch, signal?: AbortSignal) => request<GuestSearchResponse>("/welcome/guests", { query: q, signal }),
    guest: (id: number, signal?: AbortSignal) => request<{ guest: GuestRecord }>(`/welcome/guests/${id}`, { signal }),
    /** View entry: the guest's form exactly as submitted (TKP Connect API-W4). */
    entry: (guestId: number, signal?: AbortSignal) =>
      request<{ entry: GuestEntry }>(`/welcome/guests/${guestId}/entry`, { signal }),
    /** Logs an LCM report export before the browser prints it. */
    lcmExport: (month: string, type?: string) => request<{ logged: true }>("/welcome/lcm/export", { body: { month, type: type ?? null } }),
    /** LCM Metrics: the monthly leadership report (TKP Connect API-W5). */
    lcm: (q: { month?: string; type?: string }, signal?: AbortSignal) => request<LcmResponse>("/welcome/lcm", { query: q, signal }),
    /** Greater Houston ZIP outlines for LCM Map 1. */
    zipgeo: (signal?: AbortSignal) =>
      request<{ features: { zip: string; county: string | null; cellGroup: string | null; lat: number; lon: number; geometry: Geometry }[] }>("/welcome/zipgeo", {
        query: { all: 1 },
        signal,
      }),
    /** Logs a guest PDF export before the browser prints it (D8). */
    logExport: (guestId: number) => request<{ logged: true }>(`/welcome/guests/${guestId}/export`, { method: "POST" }),
  },  /** 168 Hours of Praise (docs/API.md §26). `at` is a practice time (mock and demo builds only). */
  hop: {
    events: (signal?: AbortSignal) => request<{ items: HopEventSummary[]; canCreate: boolean }>("/hop/events", { signal }),
    create: (b: { name: string; year: number; startsLocal: string; timeZone?: string }) => request<HopEventSummary>("/hop/events", { body: b }),
    event: (id: string, signal?: AbortSignal) => request<HopEventDetail>(`/hop/events/${id}`, { signal }),
    update: (id: string, b: { name?: string; settings?: Partial<HopSettings>; rowVer: number }) => request<HopEventDetail>(`/hop/events/${id}`, { method: "PUT", body: b }),
    positions: (id: string, items: { id?: string; key: string; label: string; active: boolean }[]) => request<HopPosition[]>(`/hop/events/${id}/positions`, { method: "PUT", body: { items } }),
    saveBand: (id: string, b: Omit<HopBand, "id"> & { id?: string }) =>
      b.id ? request<HopBand>(`/hop/events/${id}/bands/${b.id}`, { method: "PUT", body: b }) : request<HopBand>(`/hop/events/${id}/bands`, { body: b }),
    deleteBand: (id: string, bandId: string) => request<{ removed: true }>(`/hop/events/${id}/bands/${bandId}`, { method: "DELETE" }),
    duplicate: (id: string, b: { year: number; startsLocal: string; withSlots?: boolean }) => request<HopEventSummary>(`/hop/events/${id}/duplicate`, { body: b }),
    members: (id: string, q: { q?: string; role?: string; invite?: string; active?: boolean }, signal?: AbortSignal) =>
      request<{ items: HopMemberRow[] }>(`/hop/events/${id}/members`, { query: q, signal }),
    addMember: (id: string, b: HopMemberInput) => request<{ member: HopMemberRow; match: Match }>(`/hop/events/${id}/members`, { body: b }),
    updateMember: (id: string, mid: string, b: HopMemberInput & { rowVer: number }) =>
      request<{ member: HopMemberRow; match: Match | null }>(`/hop/events/${id}/members/${mid}`, { method: "PUT", body: b }),
    setActive: (id: string, mid: string, active: boolean) =>
      request<{ member: HopMemberRow; freedSlots: number }>(`/hop/events/${id}/members/${mid}/${active ? "reactivate" : "deactivate"}`, { method: "POST" }),
    /** Shows a member's email and phone (written to the access log). */
    revealMember: (id: string, mid: string, via?: string) => request<{ email: string; phone: string }>(`/hop/events/${id}/members/${mid}/reveal`, { body: { via } }),
    resolve: (id: string, mid: string, b: { action: "use_existing"; userId: string } | { action: "new_account" }) => request<{ member: HopMemberRow }>(`/hop/events/${id}/members/${mid}/resolve`, { body: b }),
    invite: (id: string, b: { memberIds?: string[]; all?: boolean }) =>
      request<{ results: { memberId: string; status: InviteStatus; error: string | null; demoPassword?: string }[] }>(`/hop/events/${id}/invites`, { body: b }),
    deliveries: (id: string, status: string, signal?: AbortSignal) => request<{ items: DeliveryRow[] }>(`/hop/events/${id}/deliveries`, { query: { status }, signal }),
    template: (id: string, kind: HopImportKind) => requestText(`/hop/events/${id}/templates/${kind}.csv`),
    startImport: (id: string, kind: HopImportKind, file: File) => {
      const body = new FormData();
      body.append("kind", kind);
      body.append("file", file);
      return request<ImportPreview>(`/hop/events/${id}/imports`, { body });
    },
    commitImport: (id: string, importId: string) => request<{ created: number; updated: number; removed: number }>(`/hop/events/${id}/imports/${importId}/commit`, { method: "POST" }),
    discardImport: (id: string, importId: string) => request<{ removed: true }>(`/hop/events/${id}/imports/${importId}`, { method: "DELETE" }),
    slots: (id: string, day: string, signal?: AbortSignal) => request<{ items: SlotView[] }>(`/hop/events/${id}/slots`, { query: { day }, signal }),
    createSlot: (id: string, b: SlotInput) => request<SlotView>(`/hop/events/${id}/slots`, { body: b }),
    updateSlot: (id: string, sid: string, b: SlotInput & { rowVer: number }) => request<SlotView>(`/hop/events/${id}/slots/${sid}`, { method: "PUT", body: b }),
    deleteSlot: (id: string, sid: string, rowVer: number) => request<{ removed: true }>(`/hop/events/${id}/slots/${sid}`, { method: "DELETE", query: { rowVer } }),
    replace: (id: string, sid: string, b: { assignmentId: string; memberId: string }) => request<SlotView>(`/hop/events/${id}/slots/${sid}/replace`, { body: b }),
    checks: (id: string, signal?: AbortSignal) => request<{ items: HopCheck[] }>(`/hop/events/${id}/checks`, { signal }),
    publish: (id: string) => request<{ event: HopEventSummary; notified: number; changedSlots: number }>(`/hop/events/${id}/publish`, { method: "POST" }),
    roster: (id: string, q: { day?: string; role?: string; bandId?: string; memberId?: string }, signal?: AbortSignal) =>
      request<{ items: SlotView[] }>(`/hop/events/${id}/roster`, { query: q, signal }),
    live: (id: string, at: string | undefined, signal?: AbortSignal) => request<HopLiveResponse>(`/hop/events/${id}/live`, { query: { at }, signal }),
    ministerStatus: (id: string, sid: string, b: { status: HopMinisterStatus; version: number; at?: string }) => request<SlotView>(`/hop/events/${id}/slots/${sid}/minister-status`, { body: b }),
    actual: (id: string, sid: string, b: { actualStart: string | null; actualEnd: string | null; note?: string }) =>
      request<{ slot: SlotView; ministerLog: TimeLogRow | null }>(`/hop/events/${id}/slots/${sid}/actual`, { method: "PUT", body: b }),
    ackPrompt: (id: string, pid: string, at?: string) => request<{ ackAt: string }>(`/hop/events/${id}/prompts/${pid}/ack`, { body: { at } }),
    clockOnBehalf: (id: string, b: { memberId: string; blockId?: string; slotId?: string; clockIn: string; clockOut?: string | null }) => request<TimeLogRow>(`/hop/events/${id}/clock-on-behalf`, { body: b }),
    handover: (id: string, text: string, at?: string) => request<HopLiveResponse["handovers"]>(`/hop/events/${id}/handover`, { body: { text, at } }),
    logs: (id: string, q: { status?: string; memberId?: string; day?: string; flag?: string; at?: string }, signal?: AbortSignal) =>
      request<{ items: TimeLogRow[] }>(`/hop/events/${id}/time-logs`, { query: q, signal }),
    approve: (id: string, ids: string[], at?: string) => request<{ approved: string[]; skipped: { id: string; reason: string }[] }>(`/hop/events/${id}/time-logs/approve`, { body: { ids, at } }),
    adjust: (id: string, lid: string, b: { clockIn: string; clockOut: string; reason: string; rowVer: number; at?: string }) => request<TimeLogRow>(`/hop/events/${id}/time-logs/${lid}/adjust`, { body: b }),
    reject: (id: string, lid: string, b: { reason: string; at?: string }) => request<TimeLogRow>(`/hop/events/${id}/time-logs/${lid}/reject`, { body: b }),
    report: (id: string, q: { from?: string; to?: string; memberId?: string }, signal?: AbortSignal) => request<TimeReport>(`/hop/events/${id}/time-report`, { query: q, signal }),
    exportHours: (id: string) => request<{ fileName: string; csv: string; rows: number }>(`/hop/events/${id}/time-report/export`, { method: "POST" }),
    me: (at: string | undefined, signal?: AbortSignal) => request<MeResponse>("/hop/me", { query: { at }, signal }),
    answer: (aid: string, b: { answer: "confirm" | "decline"; reason?: string; at?: string }) => request<{ answer: Answer }>(`/hop/me/assignments/${encodeURIComponent(aid)}/answer`, { body: b }),
    clockIn: (b: { eventId: string; blockId: string; clientTime: string; offline?: boolean; at?: string }) =>
      request<TimeLogRow>("/hop/me/clock-in", { body: b, clientRequestId: newClientRequestId() }),
    clockOut: (b: { eventId: string; timeLogId: string; clientTime: string; offline?: boolean; at?: string }) => request<TimeLogRow>("/hop/me/clock-out", { body: b }),
    resubmit: (lid: string, b: { eventId: string; clockIn: string; clockOut: string; note?: string; at?: string }) => request<TimeLogRow>(`/hop/me/time-logs/${lid}/resubmit`, { body: b }),
    readConfirm: (token: string, signal?: AbortSignal) => request<HopConfirmView & { used: boolean }>(`/public/hop/confirm/${token}`, { signal }),
    answerConfirm: (token: string, b: { answer: "confirm" | "decline"; reason?: string }) => request<HopConfirmView>(`/public/hop/confirm/${token}`, { body: b }),
  },
};
