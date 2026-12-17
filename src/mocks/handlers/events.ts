import { http } from "msw";
import type { BandInput, LineupInput, NameRef, ParticipantInput, PersonInput, ShiftInput, SlotPatch } from "@/features/events/event-types";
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
  copyEdition,
  listEditions,
} from "../event-api";
import { authenticate, latency, path } from "../http";
import { copyLineup, createBand, createShift, deleteBand, deleteShift, getCover, getMusic, linkName, revealShift, setBandBulk, setLineup, updateBand, updateShift } from "../music-api";
import { bulkSlots, createPerson, getProgramme, listPeople, mergeSlot, patchSlot, revealPerson, setParticipants, splitSlot, updatePerson, addTag, addTitle, deleteTag, deleteTitle, directoryLists, renameTag } from "../programme-api";
import { extensionOf, readUpload, type RawSheet } from "../import-parse";
import { dismissPair, listDuplicates, mergePeople, restorePair, unmergePeople } from "../people-dupes";
import { analyseImport, commitImport, discardImport, getImport, listImports, patchImport, undoImport } from "../programme-import";
import type { ImportPatch } from "@/features/events/import-types";
import { answerLink, askConfirmations, getConfirmations, readLink, recordReply, sendReminders } from "../confirm-api";
import { createFeed, eventIcs, feedIcs, getExports, publicIcs, revokeFeed, runExport } from "../export-api";
import { cancelSchedule, decideApproval, getPublicProgramme, previewPublic, publishEvent, unpublishEvent } from "../publish-api";
import { fail } from "../http";
import { HttpResponse } from "msw";
import { addHandover, addSlotNote, coverOptions, coverSlot, getLive, getNow, getPublicNow, getSummary, liveContact, setLiveStatus } from "../live-api";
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
  // The directory's managed tags and titles
  http.get(path(`${R}/people/lists`), route((u) => directoryLists(u))),
  http.post(path(`${R}/people/tags`), route(async (u, r) => addTag(u, await body(r)))),
  http.put(path(`${R}/people/tags/:key`), route(async (u, r, c) => renameTag(u, id(c, "key"), await body(r)))),
  http.delete(path(`${R}/people/tags/:key`), route((u, _r, c) => deleteTag(u, id(c, "key")))),
  http.post(path(`${R}/people/titles`), route(async (u, r) => addTitle(u, await body(r)))),
  http.delete(path(`${R}/people/titles/:label`), route((u, _r, c) => deleteTitle(u, decodeURIComponent(id(c, "label"))))),
  // Directory duplicates (EV-40)
  http.get(path(`${R}/people/duplicates`), route((u) => listDuplicates(u))),
  http.post(path(`${R}/people/merge`), route(async (u, r) => mergePeople(u, await body(r)))),
  http.post(path(`${R}/people/merges/:mid/undo`), route(async (u, r, c) => unmergePeople(u, id(c, "mid"), await body(r)))),
  http.post(path(`${R}/people/not-duplicates`), route(async (u, r) => dismissPair(u, await body(r)))),
  http.delete(path(`${R}/people/not-duplicates/:key`), route((u, _r, c) => restorePair(u, decodeURIComponent(id(c, "key"))))),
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
  // Bands, line-ups, backup singers and cover shifts (M10 step 3)
  http.get(path(`${R}/:id/music`), route((u, _r, c) => getMusic(u, id(c)))),
  http.post(path(`${R}/:id/bands`), route(async (u, r, c) => createBand(u, id(c), await body<Partial<BandInput>>(r)))),
  http.put(path(`${R}/:id/bands/:bandId`), route(async (u, r, c) => updateBand(u, id(c), id(c, "bandId"), await body<Partial<BandInput> & { version?: number }>(r)))),
  http.delete(path(`${R}/:id/bands/:bandId`), route(async (u, r, c) => deleteBand(u, id(c), id(c, "bandId"), await body<{ version?: number }>(r)))),
  http.put(
    path(`${R}/:id/slots/:slotId/music`),
    route(async (u, r, c) => setLineup(u, id(c), id(c, "slotId"), await body<{ bandId?: string | null; lineup?: LineupInput[]; backup?: NameRef[]; version?: number }>(r))),
  ),
  http.post(path(`${R}/:id/music/copy`), route(async (u, r, c) => copyLineup(u, id(c), await body(r)))),
  http.post(path(`${R}/:id/music/band`), route(async (u, r, c) => setBandBulk(u, id(c), await body(r)))),
  http.post(path(`${R}/:id/music/link`), route(async (u, r, c) => linkName(u, id(c), await body(r)))),
  http.get(path(`${R}/:id/cover`), route((u, _r, c) => getCover(u, id(c)))),
  http.post(path(`${R}/:id/cover-shifts`), route(async (u, r, c) => createShift(u, id(c), await body<Partial<ShiftInput>>(r)))),
  http.patch(path(`${R}/:id/cover-shifts/:shiftId`), route(async (u, r, c) => updateShift(u, id(c), id(c, "shiftId"), await body<Partial<ShiftInput> & { version?: number; keepPhone?: boolean }>(r)))),
  http.delete(path(`${R}/:id/cover-shifts/:shiftId`), route(async (u, r, c) => deleteShift(u, id(c), id(c, "shiftId"), await body<{ version?: number }>(r)))),
  http.post(path(`${R}/:id/cover-shifts/:shiftId/reveal`), route((u, _r, c) => revealShift(u, id(c), id(c, "shiftId")))),
  // Programme imports (M10 step 4). The file goes as multipart; the real backend scans and parses it in a background job.
  http.get(path(`${R}/:id/imports`), route((u, _r, c) => listImports(u, id(c)))),
  http.post(
    path(`${R}/:id/imports`),
    route(async (u, r, c) => {
      const form = await r.formData().catch(() => null);
      const file = form?.get("file");
      if (!(file instanceof File)) return analyseImport(u, id(c), { fileName: "", fileSize: 0, sheets: null, parseError: "No file" });
      let sheets: RawSheet[] | null = null;
      let parseError: string | undefined;
      const ext = extensionOf(file.name);
      if ((ext === "csv" || ext === "xlsx") && file.size <= 10 * 1024 * 1024) {
        try {
          sheets = await readUpload(file.name, await file.arrayBuffer());
        } catch (e) {
          parseError = e instanceof Error ? e.message : "Unreadable";
        }
      }
      return analyseImport(u, id(c), { fileName: file.name, fileSize: file.size, sheets, parseError });
    }),
  ),
  http.get(path("/programme-imports/:jid"), route((u, _r, c) => getImport(u, id(c, "jid")))),
  http.patch(path("/programme-imports/:jid"), route(async (u, r, c) => patchImport(u, id(c, "jid"), await body<ImportPatch>(r)))),
  http.delete(path("/programme-imports/:jid"), route((u, _r, c) => discardImport(u, id(c, "jid")))),
  http.post(path("/programme-imports/:jid/commit"), route(async (u, r, c) => commitImport(u, id(c, "jid"), await body(r)))),
  http.post(path("/programme-imports/:jid/undo"), route(async (u, r, c) => undoImport(u, id(c, "jid"), await body(r)))),
  // Copy from a previous edition (EV-30)
  http.get(path(`${R}/:id/editions`), route((u, _r, c) => listEditions(u, id(c)))),
  http.post(path(`${R}/:id/copy`), route(async (u, r, c) => copyEdition(u, id(c), await body(r)))),
  // Publishing, confirmations, change control and exports (M10 step 5)
  http.post(path(`${R}/:id/publish`), route(async (u, r, c) => publishEvent(u, id(c), await body(r)))),
  http.post(path(`${R}/:id/approval`), route(async (u, r, c) => decideApproval(u, id(c), await body(r)))),
  http.post(path(`${R}/:id/unpublish`), route(async (u, r, c) => unpublishEvent(u, id(c), await body(r)))),
  http.delete(path(`${R}/:id/schedule`), route(async (u, r, c) => cancelSchedule(u, id(c), await body(r)))),
  http.get(path(`${R}/:id/public-preview`), route((u, _r, c) => previewPublic(u, id(c)))),
  http.get(path(`${R}/:id/confirmations`), route((u, _r, c) => getConfirmations(u, id(c)))),
  http.post(path(`${R}/:id/confirmations`), route(async (u, r, c) => askConfirmations(u, id(c), await body(r)))),
  http.post(path(`${R}/:id/confirmations/reminders`), route(async (u, r, c) => sendReminders(u, id(c), await body(r)))),
  http.post(path(`${R}/:id/confirmations/record`), route(async (u, r, c) => recordReply(u, id(c), await body(r)))),
  http.get(path(`${R}/:id/exports`), route((u, _r, c) => getExports(u, id(c)))),
  http.post(path(`${R}/:id/exports`), route(async (u, r, c) => runExport(u, id(c), await body(r)))),
  http.get(
    path(`${R}/:id/calendar`),
    route((u, r, c) => {
      const q = new URL(r.url).searchParams;
      return eventIcs(u, id(c), { scope: q.get("scope") ?? "event", day: q.get("day") ?? undefined, slotId: q.get("slotId") ?? undefined, personId: q.get("personId") ?? undefined });
    }),
  ),
  http.post(path(`${R}/:id/feeds`), route((u, _r, c) => createFeed(u, id(c)))),
  http.delete(path(`${R}/:id/feeds/:fid`), route((u, _r, c) => revokeFeed(u, id(c), id(c, "fid")))),
  // The live view, now and next, and the leadership summary (M10 step 6). `at` rehearses another time in the mock.
  http.get(path(`${R}/:id/live`), route((u, r, c) => getLive(u, id(c), { at: new URL(r.url).searchParams.get("at") ?? undefined }))),
  http.post(path(`${R}/:id/live/handover`), route(async (u, r, c) => addHandover(u, id(c), await body(r)))),
  http.post(path(`${R}/:id/live/contact`), route(async (u, r, c) => liveContact(u, id(c), await body(r)))),
  http.get(path(`${R}/:id/live/cover`), route((u, r, c) => coverOptions(u, id(c), { slotId: new URL(r.url).searchParams.get("slotId") ?? undefined }))),
  http.post(path(`${R}/:id/live/:slotId/status`), route(async (u, r, c) => setLiveStatus(u, id(c), id(c, "slotId"), await body(r)))),
  http.post(path(`${R}/:id/live/:slotId/notes`), route(async (u, r, c) => addSlotNote(u, id(c), id(c, "slotId"), await body(r)))),
  http.post(path(`${R}/:id/live/:slotId/cover`), route(async (u, r, c) => coverSlot(u, id(c), id(c, "slotId"), await body(r)))),
  http.get(path(`${R}/:id/now`), route((u, r, c) => getNow(u, id(c), { at: new URL(r.url).searchParams.get("at") ?? undefined }))),
  http.get(path(`${R}/:id/summary`), route((u, r, c) => getSummary(u, id(c), { at: new URL(r.url).searchParams.get("at") ?? undefined }))),
  http.post(path(`${R}/:id/template`), route(async (u, r, c) => saveTemplate(u, id(c), await body<{ name?: string }>(r)))),
];

/**
 * Public routes (no sign-in): the programme (EV-16), calendar files (EV-19),
 * private feeds by token, and the single-use confirmation link (EV-14).
 */
const ics = (r: ReturnType<typeof publicIcs>) =>
  r.ok ? new HttpResponse(r.body.text, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="${r.body.fileName}"` } }) : fail(r.status, r.code, r.message);

export const publicEventHandlers = [
  http.get(path("/public/events/:slug/programme"), async ({ request, params }) => {
    await latency();
    const q = new URL(request.url).searchParams;
    const r = getPublicProgramme(String(params.slug), { q: q.get("q") ?? "", day: q.get("day") ?? "" });
    return r.ok ? HttpResponse.json(r.body, { headers: { "Cache-Control": `public, max-age=${r.body.maxAge}` } }) : fail(r.status, r.code, r.message);
  }),
  http.get(path("/public/events/:slug/now"), async ({ request, params }) => {
    await latency();
    const r = getPublicNow(String(params.slug), { at: new URL(request.url).searchParams.get("at") ?? undefined });
    return r.ok ? HttpResponse.json(r.body, { headers: { "Cache-Control": `public, max-age=${r.body.maxAge}` } }) : fail(r.status, r.code, r.message);
  }),
  http.get(path("/public/events/:slug/calendar.ics"), ({ request, params }) => {
    const q = new URL(request.url).searchParams;
    return ics(publicIcs(String(params.slug), { scope: q.get("scope") ?? "event", day: q.get("day") ?? undefined, slotId: q.get("slotId") ?? undefined }));
  }),
  http.get(path("/public/feeds/:token"), ({ params }) => ics(feedIcs(String(params.token).replace(/\.ics$/, "")))),
  http.get(path("/public/confirm/:token"), async ({ params }) => {
    await latency();
    return send(readLink(String(params.token)));
  }),
  http.post(path("/public/confirm/:token"), async ({ request, params }) => {
    await latency();
    return send(answerLink(String(params.token), await body(request)));
  }),
];
