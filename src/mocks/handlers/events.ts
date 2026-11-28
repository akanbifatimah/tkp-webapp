import { http } from "msw";
import type { ParticipantInput, PersonInput, SlotPatch } from "@/features/events/event-types";
import type { AudienceInput, BasicsInput, CreateEventInput, DatesInput, EventsQuery, GrantInput, ProgrammeInput, RolesInput, SlotPlan } from "@/features/events/event-types";
import {
  addGrant,
  createEvent,
  createEventService,
  deleteEvent,
  finishSetup,
  generateSlots,
  getEvent,
  listEvents,
  listTemplates,
  removeGrant,
  saveAudience,
  saveBasics,
  saveDates,
  saveProgramme,
  saveRoles,
  saveTemplate,
} from "../event-api";
import { authenticate, latency, path } from "../http";
import { bulkSlots, createPerson, getProgramme, listPeople, mergeSlot, patchSlot, revealPerson, setParticipants, splitSlot, updatePerson } from "../programme-api";
import { send } from "./connect";

/** HTTP wrappers around the mock Events server (docs/API.md §20). */
const body = async <T,>(request: Request) => ((await request.json().catch(() => ({}))) ?? {}) as T;
const R = "/events";
type P = { params: Record<string, string | readonly string[] | undefined> };
const id = ({ params }: P, k = "id") => String(params[k]);
const route =
  <A,>(fn: (user: Parameters<typeof listEvents>[0], request: Request, ctx: P) => A | Promise<A>) =>
  async ({ request, params }: { request: Request } & P) => {
    await latency();
    const auth = authenticate(request);
    if (auth instanceof Response) return auth;
    return send((await fn(auth.user, request, { params })) as never);
  };
type RowVer = { rowVer?: number };

export const eventHandlers = [
  http.get(
    path(R),
    route((u, r) => {
      const p = new URL(r.url).searchParams;
      return listEvents(u, { when: (p.get("when") || undefined) as EventsQuery["when"] | undefined, q: p.get("q") ?? "", type: (p.get("type") ?? "") as EventsQuery["type"] });
    }),
  ),
  http.get(path(`${R}/templates`), route((u) => listTemplates(u))),
  // The programme directory (EV-7); before /events/:id so "people" isn't read as an id.
  http.get(
    path(`${R}/people`),
    route((u, r) => {
      const p = new URL(r.url).searchParams;
      return listPeople(u, { q: p.get("q") ?? "", tag: p.get("tag") ?? "", inactive: p.get("inactive") === "true" });
    }),
  ),
  http.post(path(`${R}/people`), route(async (u, r) => createPerson(u, await body<Partial<PersonInput>>(r)))),
  http.put(path(`${R}/people/:pid`), route(async (u, r, c) => updatePerson(u, id(c, "pid"), await body<Partial<PersonInput> & RowVer>(r)))),
  http.post(path(`${R}/people/:pid/reveal`), route((u, _r, c) => revealPerson(u, id(c, "pid")))),
  http.post(path(R), route(async (u, r) => createEvent(u, await body<Partial<CreateEventInput>>(r)))),
  http.get(path(`${R}/:id`), route((u, _r, c) => getEvent(u, id(c)))),
  http.delete(path(`${R}/:id`), route(async (u, r, c) => deleteEvent(u, id(c), await body<RowVer>(r)))),
  http.put(path(`${R}/:id/basics`), route(async (u, r, c) => saveBasics(u, id(c), await body<Partial<BasicsInput> & RowVer>(r)))),
  http.put(path(`${R}/:id/dates`), route(async (u, r, c) => saveDates(u, id(c), await body<Partial<DatesInput> & RowVer>(r)))),
  http.post(path(`${R}/:id/slots/generate`), route(async (u, r, c) => generateSlots(u, id(c), await body<Partial<SlotPlan> & RowVer>(r)))),
  http.put(path(`${R}/:id/roles`), route(async (u, r, c) => saveRoles(u, id(c), await body<Partial<RolesInput> & RowVer>(r)))),
  http.post(path(`${R}/:id/grants`), route(async (u, r, c) => addGrant(u, id(c), await body<Partial<GrantInput> & RowVer>(r)))),
  http.delete(path(`${R}/:id/grants/:grantId`), route(async (u, r, c) => removeGrant(u, id(c), id(c, "grantId"), await body<RowVer>(r)))),
  http.put(path(`${R}/:id/audience`), route(async (u, r, c) => saveAudience(u, id(c), await body<Partial<AudienceInput> & RowVer>(r)))),
  http.post(path(`${R}/:id/service`), route(async (u, r, c) => createEventService(u, id(c), await body<RowVer>(r)))),
  http.put(path(`${R}/:id/programme`), route(async (u, r, c) => saveProgramme(u, id(c), await body<Partial<ProgrammeInput> & RowVer>(r)))),
  http.post(path(`${R}/:id/finish`), route(async (u, r, c) => finishSetup(u, id(c), await body<RowVer>(r)))),
  // The programme (M10 step 2)
  http.get(path(`${R}/:id/programme`), route((u, _r, c) => getProgramme(u, id(c)))),
  http.post(path(`${R}/:id/slots/bulk`), route(async (u, r, c) => bulkSlots(u, id(c), await body(r)))),
  http.patch(path(`${R}/:id/slots/:slotId`), route(async (u, r, c) => patchSlot(u, id(c), id(c, "slotId"), await body<SlotPatch & { version?: number }>(r)))),
  http.put(path(`${R}/:id/slots/:slotId/people`), route(async (u, r, c) => setParticipants(u, id(c), id(c, "slotId"), await body<{ participants?: ParticipantInput[]; version?: number }>(r)))),
  http.post(path(`${R}/:id/slots/:slotId/split`), route(async (u, r, c) => splitSlot(u, id(c), id(c, "slotId"), await body<{ version?: number }>(r)))),
  http.post(path(`${R}/:id/slots/:slotId/merge`), route(async (u, r, c) => mergeSlot(u, id(c), id(c, "slotId"), await body<{ version?: number; nextVersion?: number }>(r)))),
  http.post(path(`${R}/:id/template`), route(async (u, r, c) => saveTemplate(u, id(c), await body<{ name?: string }>(r)))),
];
