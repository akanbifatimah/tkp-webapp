import { http, type HttpResponseResolver } from "msw";
import type { Result } from "../connect-api";
import { authenticate, latency, path } from "../http";
import * as mgt from "../mgt-api";
import * as burden from "../mgt-burden-api";
import * as finance from "../finance-api";
import * as more from "../mgt-more-api";
import * as people from "../people-api";
import type { StaffRecord } from "../seed/staff";
import { send } from "./connect";

/**
 * HTTP wrappers for user management, Settings, notifications and TKP
 * Management 360 (PRD Dec 2026). Each route calls one mock server function.
 */
type Ctx = { params: Record<string, string>; query: URLSearchParams; body: Record<string, unknown> };
type Fn = (u: StaffRecord, c: Ctx) => Result<unknown>;

const signedIn =
  (fn: Fn): HttpResponseResolver =>
  async ({ request, params }) => {
    await latency();
    const auth = authenticate(request);
    if (auth instanceof Response) return auth;
    const body = request.method === "GET" || request.method === "DELETE" ? {} : (((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>);
    return send(fn(auth.user, { params: params as Record<string, string>, query: new URL(request.url).searchParams, body }));
  };
const open =
  (fn: (c: Ctx) => Result<unknown>): HttpResponseResolver =>
  async ({ request, params }) => {
    await latency();
    const body = request.method === "GET" ? {} : (((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>);
    return send(fn({ params: params as Record<string, string>, query: new URL(request.url).searchParams, body }));
  };
// The bodies are checked field by field inside each mock function.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const b = (c: Ctx) => c.body as any;
const q = (c: Ctx, k: string) => c.query.get(k) ?? "";

export const peopleHandlers = [
  // Users (§1)
  http.get(path("/people/users"), signedIn((u, c) => people.listUsers(u, { q: q(c, "q"), role: q(c, "role"), status: q(c, "status") as never, departmentId: q(c, "departmentId") }))),
  http.post(path("/people/check"), signedIn((u, c) => people.checkPerson(u, b(c)))),
  http.post(path("/people/users"), signedIn((u, c) => people.inviteUser(u, b(c)))),
  http.put(path("/people/users/:id"), signedIn((u, c) => people.updateUser(u, c.params.id!, b(c)))),
  http.post(path("/people/users/:id/resend"), signedIn((u, c) => people.resendInvite(u, c.params.id!))),
  http.post(path("/people/users/:id/revoke"), signedIn((u, c) => people.revokeInvite(u, c.params.id!))),
  http.post(path("/people/users/:id/deactivate"), signedIn((u, c) => people.setActive(u, c.params.id!, false))),
  http.post(path("/people/users/:id/reactivate"), signedIn((u, c) => people.setActive(u, c.params.id!, true))),
  http.post(path("/people/users/:id/reset-link"), signedIn((u, c) => people.sendResetLink(u, c.params.id!))),
  http.post(path("/people/users/:id/reassign"), signedIn((u, c) => people.reassignTasks(u, c.params.id!, b(c)))),
  // Role templates
  http.get(path("/people/roles"), signedIn((u) => people.listRoles(u))),
  http.post(path("/people/roles"), signedIn((u, c) => people.createTemplate(u, b(c)))),
  http.put(path("/people/roles/:id"), signedIn((u, c) => people.updateTemplate(u, c.params.id!, b(c)))),
  http.delete(path("/people/roles/:id"), signedIn((u, c) => people.deleteTemplate(u, c.params.id!))),
  // Departments (§2)
  http.get(path("/people/departments"), signedIn((u) => people.listDepartments(u))),
  http.post(path("/people/departments"), signedIn((u, c) => people.createDepartment(u, b(c)))),
  http.post(path("/people/departments/map-csv"), signedIn((u, c) => people.mapDepartmentsCsv(u, b(c)))),
  http.get(path("/people/departments/:id"), signedIn((u, c) => people.getDepartment(u, c.params.id!))),
  http.put(path("/people/departments/:id"), signedIn((u, c) => people.updateDepartment(u, c.params.id!, b(c)))),
  http.delete(path("/people/departments/:id"), signedIn((u, c) => people.deleteDepartment(u, c.params.id!))),
  http.post(path("/people/departments/:id/deactivate"), signedIn((u, c) => people.setDepartmentStatus(u, c.params.id!, false))),
  http.post(path("/people/departments/:id/reactivate"), signedIn((u, c) => people.setDepartmentStatus(u, c.params.id!, true))),
  http.post(path("/people/departments/:id/members"), signedIn((u, c) => people.addDepartmentMembers(u, c.params.id!, b(c)))),
  http.delete(path("/people/departments/:id/members/:userId"), signedIn((u, c) => people.removeDepartmentMember(u, c.params.id!, c.params.userId!))),
  // Members (§3)
  http.get(path("/people/members"), signedIn((u) => people.listMembers(u))),
  http.post(path("/people/members"), signedIn((u, c) => people.createMember(u, b(c)))),
  http.post(path("/people/members/preview"), signedIn((u, c) => people.previewMembers(u, b(c)))),
  http.post(path("/people/members/import"), signedIn((u, c) => people.importMembers(u, b(c)))),
  http.post(path("/people/members/invite-unregistered"), signedIn((u) => people.inviteUnregistered(u))),
  // Invitation links (public: the person isn't signed in yet)
  http.get(path("/public/invites/:token"), open((c) => people.readInvite(c.params.token!))),
  http.post(path("/public/invites/:token"), open((c) => people.acceptInvite(c.params.token!, b(c)))),
  // Settings (§8.7) and notifications
  http.get(path("/me/profile"), signedIn((u) => people.getProfile(u))),
  http.put(path("/me/profile"), signedIn((u, c) => people.updateProfile(u, b(c)))),
  http.get(path("/me/notifications"), signedIn((u) => people.listNotifications(u))),
  http.post(path("/me/notifications/read"), signedIn((u, c) => people.markNotifications(u, b(c)))),
];

export const mgtHandlers = [
  http.get(path("/mgt/overview"), signedIn((u) => mgt.overview(u))),
  // Give an Item (§8.4)
  http.post(path("/give"), signedIn((u, c) => mgt.giveItem(u, b(c)))),
  http.get(path("/give/mine"), signedIn((u) => mgt.myOffers(u))),
  http.post(path("/give/:id/answer"), signedIn((u, c) => mgt.answerOffer(u, c.params.id!, b(c)))),
  http.put(path("/give/:id"), signedIn((u, c) => mgt.updateOffer(u, c.params.id!, b(c)))),
  http.post(path("/give/:id/withdraw"), signedIn((u, c) => mgt.withdrawOffer(u, c.params.id!, b(c)))),
  http.get(path("/mgt/offers"), signedIn((u, c) => mgt.listOffers(u, { destination: q(c, "destination") as never, status: q(c, "status") as never }))),
  http.post(path("/mgt/offers/:id/review"), signedIn((u, c) => mgt.reviewOffer(u, c.params.id!, b(c)))),
  // Burden Bearers (§8.3) and assets
  http.get(path("/mgt/stock"), signedIn((u) => mgt.getStock(u))),
  http.post(path("/mgt/stock/distributions"), signedIn((u, c) => mgt.addDistribution(u, b(c)))),
  // Go › Burden Bearers (TKP review, Dec 2026): stores, stock changes, walk-in gifts and the team
  http.post(path("/mgt/stock"), signedIn((u, c) => burden.addStock(u, b(c)))),
  http.post(path("/mgt/stock/adjustments"), signedIn((u, c) => burden.adjustStock(u, b(c)))),
  http.post(path("/mgt/stock/:id/move"), signedIn((u, c) => burden.moveStock(u, c.params.id!, b(c)))),
  http.post(path("/mgt/burden/gifts"), signedIn((u, c) => burden.recordGift(u, b(c)))),
  http.get(path("/mgt/places"), signedIn((u) => more.listPlaces(u))),
  http.post(path("/mgt/places"), signedIn((u, c) => more.addPlace(u, b(c)))),
  http.get(path("/mgt/stores"), signedIn((u) => burden.listStores(u))),
  http.post(path("/mgt/stores"), signedIn((u, c) => burden.createStore(u, b(c)))),
  http.put(path("/mgt/stores/:id"), signedIn((u, c) => burden.updateStore(u, c.params.id!, b(c)))),
  http.post(path("/mgt/stores/:id/close"), signedIn((u, c) => burden.setStoreActive(u, c.params.id!, false))),
  http.post(path("/mgt/stores/:id/reopen"), signedIn((u, c) => burden.setStoreActive(u, c.params.id!, true))),
  http.get(path("/mgt/burden/team"), signedIn((u) => burden.getTeam(u))),
  http.post(path("/mgt/burden/team"), signedIn((u, c) => burden.addTeamMember(u, b(c)))),
  http.post(path("/mgt/burden/team/:id/deactivate"), signedIn((u, c) => burden.setTeamActive(u, c.params.id!, false))),
  http.post(path("/mgt/burden/team/:id/reactivate"), signedIn((u, c) => burden.setTeamActive(u, c.params.id!, true))),
  http.delete(path("/mgt/burden/team/:id"), signedIn((u, c) => burden.removeTeamMember(u, c.params.id!))),
  http.get(path("/mgt/assets"), signedIn((u) => mgt.listAssets(u))),
  // Incidents (§8.2)
  http.get(path("/mgt/incidents"), signedIn((u) => mgt.listIncidents(u))),
  http.post(path("/mgt/incidents"), signedIn((u, c) => mgt.reportIncident(u, b(c)))),
  http.put(path("/mgt/incidents/:id"), signedIn((u, c) => mgt.updateIncident(u, c.params.id!, b(c)))),
  // Calendar and tasks (§8.5)
  http.get(path("/mgt/calendar"), signedIn((u) => mgt.getCalendar(u))),
  http.get(path("/mgt/tasks"), signedIn((u) => mgt.getTasks(u))),
  http.post(path("/mgt/entries"), signedIn((u, c) => mgt.createEntry(u, b(c)))),
  http.put(path("/mgt/entries/:id"), signedIn((u, c) => mgt.updateEntry(u, c.params.id!, b(c)))),
  http.delete(path("/mgt/entries/:id"), signedIn((u, c) => mgt.deleteEntry(u, c.params.id!))),
  http.post(path("/mgt/entries/:id/status"), signedIn((u, c) => mgt.setTaskStatus(u, c.params.id!, b(c)))),
  // Asset transfers and the yearly asset check (§8.3)
  http.get(path("/mgt/transfers"), signedIn((u) => more.listTransfers(u))),
  http.post(path("/mgt/transfers"), signedIn((u, c) => more.requestTransfer(u, b(c)))),
  http.post(path("/mgt/transfers/:id/decide"), signedIn((u, c) => more.decideTransfer(u, c.params.id!, b(c)))),
  http.get(path("/mgt/audits"), signedIn((u) => more.getAudits(u))),
  http.post(path("/mgt/audits"), signedIn((u, c) => more.startAudit(u, b(c)))),
  http.post(path("/mgt/audits/:id/checks"), signedIn((u, c) => more.checkAsset(u, c.params.id!, b(c)))),
  http.post(path("/mgt/audits/:id/close"), signedIn((u, c) => more.closeAudit(u, c.params.id!))),
  // Reports and schedules (§8.6)
  http.post(path("/mgt/reports/run"), signedIn((u, c) => more.runReport(u, b(c)))),
  http.post(path("/mgt/reports/send"), signedIn((u, c) => more.sendReport(u, b(c)))),
  http.get(path("/mgt/reports/schedules"), signedIn((u) => more.listSchedules(u))),
  http.post(path("/mgt/reports/schedules"), signedIn((u, c) => more.createSchedule(u, b(c)))),
  http.put(path("/mgt/reports/schedules/:id"), signedIn((u, c) => more.updateSchedule(u, c.params.id!, b(c)))),
  http.delete(path("/mgt/reports/schedules/:id"), signedIn((u, c) => more.deleteSchedule(u, c.params.id!))),
  // Announcements
  http.get(path("/mgt/announcements"), signedIn((u) => more.listAnnouncements(u))),
  http.post(path("/mgt/announcements"), signedIn((u, c) => more.createAnnouncement(u, b(c)))),
  http.put(path("/mgt/announcements/:id"), signedIn((u, c) => more.updateAnnouncement(u, c.params.id!, b(c)))),
  http.delete(path("/mgt/announcements/:id"), signedIn((u, c) => more.deleteAnnouncement(u, c.params.id!))),
  http.post(path("/mgt/announcements/:id/read"), signedIn((u, c) => more.readAnnouncement(u, c.params.id!))),
  // Giving statements and tax receipts (§8.6)
  http.get(path("/mgt/statements"), signedIn((u, c) => more.listStatements(u, q(c, "year")))),
  http.post(path("/mgt/statements/send"), signedIn((u, c) => more.sendStatements(u, b(c)))),
  // Sub-admins (§8.8)
  http.get(path("/mgt/subadmins"), signedIn((u) => people.listSubAdmins(u))),
  http.post(path("/mgt/subadmins"), signedIn((u, c) => people.addSubAdmin(u, b(c)))),
  http.put(path("/mgt/subadmins/:id"), signedIn((u, c) => people.updateSubAdmin(u, c.params.id!, b(c)))),
];

/** Finance (TKP review, Dec 2026): money giving, givers, statements; and My giving in the app. */
const period = (c: Ctx) => ({ from: q(c, "from"), to: q(c, "to") });
export const financeHandlers = [
  http.get(path("/finance/overview"), signedIn((u, c) => finance.overview(u, period(c)))),
  http.get(path("/finance/contributions"), signedIn((u, c) => finance.listContributions(u, { ...period(c), fund: q(c, "fund") as never, method: q(c, "method") as never, memberId: q(c, "memberId") || undefined, status: q(c, "status") as never }))),
  http.post(path("/finance/contributions"), signedIn((u, c) => finance.recordContribution(u, b(c)))),
  http.put(path("/finance/contributions/:id"), signedIn((u, c) => finance.updateContribution(u, c.params.id!, b(c)))),
  http.post(path("/finance/contributions/:id/void"), signedIn((u, c) => finance.voidContribution(u, c.params.id!, b(c)))),
  http.get(path("/finance/givers"), signedIn((u, c) => finance.listGivers(u, period(c)))),
  http.post(path("/finance/statements"), signedIn((u, c) => finance.statements(u, b(c)))),
  http.post(path("/finance/statements/send"), signedIn((u, c) => finance.sendStatements(u, b(c)))),
  http.get(path("/finance/me"), signedIn((u, c) => finance.myGiving(u, { year: Number(q(c, "year")) || undefined }))),
  http.get(path("/finance/me/statement"), signedIn((u, c) => finance.myStatement(u, period(c)))),
  http.post(path("/finance/me/statement/email"), signedIn((u, c) => finance.emailMyStatement(u, b(c)))),
  http.post(path("/finance/give"), signedIn((u, c) => finance.give(u, b(c)))),
  http.post(path("/finance/me/recurring/:id/stop"), signedIn((u, c) => finance.stopRecurring(u, c.params.id!))),
];
