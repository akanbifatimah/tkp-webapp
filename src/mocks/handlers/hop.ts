import { http, HttpResponse } from "msw";
import type { HopRole, ImportKind, InviteStatus, MinisterStatus, TimeLogFlag, TimeLogStatus } from "@/features/hop/hop-types";
import { authenticate, fail, latency, path } from "../http";
import { listDeliveries, approveLogs, adjustLog, exportHours, listLogs, rejectLog, timeReport } from "../hop-hours";
import { commitImport, discardImport, startImport, templates } from "../hop-import";
import { ackPrompt, addHandover, clockOnBehalf, getLive, getRoster, rosterOffline, setActual, setMinisterStatus } from "../hop-live";
import { answerAssignment, answerConfirm, clockIn, clockOut, getMe, readConfirm, resubmit } from "../hop-me";
import { addMember, listMembers, resolveMember, revealMember, sendInvites, setActive, updateMember } from "../hop-members";
import {
  createEvent,
  createSlot,
  deleteBand,
  deleteSlot,
  duplicateEvent,
  getChecks,
  getEvent,
  listEvents,
  listSlots,
  publish,
  replaceAssignment,
  saveBand,
  savePositions,
  updateEvent,
  updateSlot,
} from "../hop-schedule";
import type { StaffRecord } from "../seed/staff";
import { send } from "./connect";

/** HTTP wrappers around the mock 168HOP server (docs/API.md §26). */
type P = { params: Record<string, string | readonly string[] | undefined> };
type Ctx = { r: Request; p: (k: string) => string; q: URLSearchParams; b: <T>() => Promise<T> };
const json = async <T,>(r: Request) => ((await r.json().catch(() => ({}))) ?? {}) as T;

const route =
  <A,>(fn: (u: StaffRecord, c: Ctx) => A | Promise<A>) =>
  async ({ request, params }: { request: Request } & P) => {
    await latency();
    const auth = authenticate(request);
    if (auth instanceof Response) return auth;
    const c: Ctx = { r: request, p: (k) => String(params[k]), q: new URL(request.url).searchParams, b: () => json(request) };
    const out = await fn(auth.user, c);
    return out instanceof Response ? out : send(out as never);
  };

const E = "/hop/events/:id";
const s = (q: URLSearchParams, k: string) => q.get(k) ?? undefined;
const at = (q: URLSearchParams) => ({ at: s(q, "at") });

const csv = (text: string, name: string) => new HttpResponse(text, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` } });

export const hopHandlers = [
  /* ------------------------------------------------------------ setup */
  http.get(path("/hop/events"), route((u) => listEvents(u))),
  http.post(path("/hop/events"), route(async (u, c) => createEvent(u, await c.b()))),
  http.get(path(E), route((u, c) => getEvent(u, c.p("id")))),
  http.put(path(E), route(async (u, c) => updateEvent(u, c.p("id"), await c.b()))),
  http.put(path(`${E}/positions`), route(async (u, c) => savePositions(u, c.p("id"), (await c.b<{ items: never[] }>()).items ?? []))),
  http.post(path(`${E}/bands`), route(async (u, c) => saveBand(u, c.p("id"), await c.b()))),
  http.put(path(`${E}/bands/:bandId`), route(async (u, c) => saveBand(u, c.p("id"), { ...(await c.b<object>()), id: c.p("bandId") } as never))),
  http.delete(path(`${E}/bands/:bandId`), route((u, c) => deleteBand(u, c.p("id"), c.p("bandId")))),
  http.post(path(`${E}/duplicate`), route(async (u, c) => duplicateEvent(u, c.p("id"), await c.b()))),

  /* ---------------------------------------------------------- members */
  http.get(
    path(`${E}/members`),
    route((u, c) => {
      const active = c.q.get("active");
      return listMembers(u, c.p("id"), { q: s(c.q, "q"), role: (s(c.q, "role") ?? "") as HopRole | "", invite: (s(c.q, "invite") ?? "") as InviteStatus | "", active: active === null || active === "" ? undefined : active === "true" });
    }),
  ),
  http.post(path(`${E}/members`), route(async (u, c) => addMember(u, c.p("id"), await c.b()))),
  http.put(path(`${E}/members/:mid`), route(async (u, c) => updateMember(u, c.p("id"), c.p("mid"), await c.b()))),
  http.post(path(`${E}/members/:mid/deactivate`), route((u, c) => setActive(u, c.p("id"), c.p("mid"), false))),
  http.post(path(`${E}/members/:mid/reactivate`), route((u, c) => setActive(u, c.p("id"), c.p("mid"), true))),
  http.post(path(`${E}/members/:mid/reveal`), route(async (u, c) => revealMember(u, c.p("id"), c.p("mid"), (await c.b<{ via?: string } | null>())?.via))),
  http.post(path(`${E}/members/:mid/resolve`), route(async (u, c) => resolveMember(u, c.p("id"), c.p("mid"), await c.b()))),
  http.post(path(`${E}/invites`), route(async (u, c) => sendInvites(u, c.p("id"), await c.b()))),
  http.get(path(`${E}/deliveries`), route((u, c) => listDeliveries(u, c.p("id"), { status: (s(c.q, "status") ?? "") as never }))),

  /* ------------------------------------------------------------ imports */
  http.get(
    path(`${E}/templates/:file`),
    route((u, c) => {
      const r = templates(u, c.p("id"));
      if (!r.ok) return r;
      const kind = c.p("file").replace(/\.csv$/, "");
      return kind === "people" || kind === "schedule" ? csv(r.body[kind], `168hop_${kind}_template.csv`) : fail(404, "NOT_FOUND", "No such template.");
    }),
  ),
  http.post(
    path(`${E}/imports`),
    route(async (u, c) => {
      const form = await c.r.formData().catch(() => null);
      const file = form?.get("file");
      if (!form || !(file instanceof File)) return fail(422, "VALIDATION_FAILED", "Choose a CSV file.");
      if (!/\.csv$/i.test(file.name)) return fail(422, "FILE_TYPE", "Use the CSV template (a .csv file).");
      return startImport(u, c.p("id"), { kind: String(form.get("kind")) as ImportKind, text: await file.text() });
    }),
  ),
  http.post(path(`${E}/imports/:importId/commit`), route((u, c) => commitImport(u, c.p("id"), c.p("importId")))),
  http.delete(path(`${E}/imports/:importId`), route((u, c) => discardImport(u, c.p("id"), c.p("importId")))),

  /* ----------------------------------------------------------- schedule */
  http.get(path(`${E}/slots`), route((u, c) => listSlots(u, c.p("id"), { day: s(c.q, "day") }))),
  http.post(path(`${E}/slots`), route(async (u, c) => createSlot(u, c.p("id"), await c.b()))),
  http.put(path(`${E}/slots/:sid`), route(async (u, c) => updateSlot(u, c.p("id"), c.p("sid"), await c.b()))),
  http.delete(path(`${E}/slots/:sid`), route((u, c) => deleteSlot(u, c.p("id"), c.p("sid"), Number(c.q.get("rowVer"))))),
  http.post(path(`${E}/slots/:sid/replace`), route(async (u, c) => replaceAssignment(u, c.p("id"), c.p("sid"), await c.b()))),
  http.get(path(`${E}/checks`), route((u, c) => getChecks(u, c.p("id")))),
  http.post(path(`${E}/publish`), route((u, c) => publish(u, c.p("id")))),

  /* ------------------------------------------------------ roster and live */
  http.get(
    path(`${E}/roster`),
    route((u, c) => getRoster(u, c.p("id"), { day: s(c.q, "day"), memberId: s(c.q, "memberId"), role: (s(c.q, "role") ?? "") as HopRole | "", bandId: s(c.q, "bandId"), ...at(c.q) })),
  ),
  http.get(path(`${E}/roster/offline`), route((u, c) => rosterOffline(u, c.p("id")))),
  http.get(path(`${E}/live`), route((u, c) => getLive(u, c.p("id"), at(c.q)))),
  http.post(path(`${E}/slots/:sid/minister-status`), route(async (u, c) => setMinisterStatus(u, c.p("id"), c.p("sid"), await c.b<{ status: MinisterStatus; version: number; at?: string }>()))),
  http.put(path(`${E}/slots/:sid/actual`), route(async (u, c) => setActual(u, c.p("id"), c.p("sid"), await c.b()))),
  http.post(path(`${E}/prompts/:pid/ack`), route(async (u, c) => ackPrompt(u, c.p("id"), c.p("pid"), await c.b()))),
  http.post(path(`${E}/clock-on-behalf`), route(async (u, c) => clockOnBehalf(u, c.p("id"), await c.b()))),
  http.post(path(`${E}/handover`), route(async (u, c) => addHandover(u, c.p("id"), await c.b()))),

  /* -------------------------------------------------------------- hours */
  http.get(
    path(`${E}/time-logs`),
    route((u, c) => listLogs(u, c.p("id"), { status: (s(c.q, "status") ?? "") as TimeLogStatus | "", memberId: s(c.q, "memberId"), day: s(c.q, "day"), flag: (s(c.q, "flag") ?? "") as TimeLogFlag | "", ...at(c.q) })),
  ),
  http.post(path(`${E}/time-logs/approve`), route(async (u, c) => approveLogs(u, c.p("id"), await c.b()))),
  http.post(path(`${E}/time-logs/:lid/adjust`), route(async (u, c) => adjustLog(u, c.p("id"), c.p("lid"), await c.b()))),
  http.post(path(`${E}/time-logs/:lid/reject`), route(async (u, c) => rejectLog(u, c.p("id"), c.p("lid"), await c.b()))),
  http.get(path(`${E}/time-report`), route((u, c) => timeReport(u, c.p("id"), { from: s(c.q, "from"), to: s(c.q, "to"), memberId: s(c.q, "memberId") }))),
  http.post(path(`${E}/time-report/export`), route((u, c) => exportHours(u, c.p("id")))),

  /* ---------------------------------------------------------------- me */
  http.get(path("/hop/me"), route((u, c) => getMe(u, at(c.q)))),
  http.post(path("/hop/me/assignments/:aid/answer"), route(async (u, c) => answerAssignment(u, c.p("aid"), await c.b()))),
  http.post(
    path("/hop/me/clock-in"),
    route(async (u, c) => {
      const b = await c.b<{ eventId: string; blockId: string; clientTime?: string; offline?: boolean; at?: string }>();
      return clockIn(u, b.eventId, { ...b, idempotencyKey: c.r.headers.get("Idempotency-Key") ?? undefined });
    }),
  ),
  http.post(
    path("/hop/me/clock-out"),
    route(async (u, c) => {
      const b = await c.b<{ eventId: string; timeLogId: string; clientTime?: string; offline?: boolean; at?: string }>();
      return clockOut(u, b.eventId, b);
    }),
  ),
  http.post(
    path("/hop/me/time-logs/:lid/resubmit"),
    route(async (u, c) => {
      const b = await c.b<{ eventId: string; clockIn: string; clockOut: string; note?: string; at?: string }>();
      return resubmit(u, b.eventId, c.p("lid"), b);
    }),
  ),
];

/** The minister's single-use link: no sign-in. */
export const publicHopHandlers = [
  http.get(path("/public/hop/confirm/:token"), async ({ params }) => {
    await latency();
    return send(readConfirm(String(params.token)));
  }),
  http.post(path("/public/hop/confirm/:token"), async ({ params, request }) => {
    await latency();
    return send(answerConfirm(String(params.token), await json(request)));
  }),
];
