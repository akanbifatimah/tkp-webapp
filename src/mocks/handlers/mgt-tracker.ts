import { http, type HttpResponseResolver } from "msw";
import type { MgtImportPatch } from "@/features/mgt/tracker-types";
import type { Result } from "../connect-api";
import { authenticate, latency, path } from "../http";
import { extensionOf, readUpload, type RawSheet } from "../import-parse";
import * as imp from "../mgt-import";
import * as tr from "../mgt-tracker-api";
import type { StaffRecord } from "../seed/staff";
import { send } from "./connect";

/** HTTP wrappers for the 2027 management tracker pages and its import (review, 18 Dec 2026). */
type Ctx = { params: Record<string, string>; body: Record<string, unknown> };
const signedIn =
  (fn: (u: StaffRecord, c: Ctx) => Result<unknown>): HttpResponseResolver =>
  async ({ request, params }) => {
    await latency();
    const auth = authenticate(request);
    if (auth instanceof Response) return auth;
    const body = request.method === "GET" || request.method === "DELETE" ? {} : (((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>);
    return send(fn(auth.user, { params: params as Record<string, string>, body }));
  };
// The bodies are checked field by field inside each mock function.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const b = (c: Ctx) => c.body as any;

export const mgtTrackerHandlers = [
  // Facilities
  http.get(path("/mgt/facilities"), signedIn((u) => tr.listFacilities(u))),
  http.post(path("/mgt/facilities"), signedIn((u, c) => tr.createFacility(u, b(c)))),
  http.put(path("/mgt/facilities/:id"), signedIn((u, c) => tr.updateFacility(u, c.params.id!, b(c)))),
  http.delete(path("/mgt/facilities/:id"), signedIn((u, c) => tr.deleteFacility(u, c.params.id!))),
  // KPIs
  http.get(path("/mgt/kpis"), signedIn((u) => tr.listKpis(u))),
  http.put(path("/mgt/kpis/:id"), signedIn((u, c) => tr.updateKpi(u, c.params.id!, b(c)))),
  // Process Register
  http.get(path("/mgt/processes"), signedIn((u) => tr.listProcesses(u))),
  http.post(path("/mgt/processes"), signedIn((u, c) => tr.createProcess(u, b(c)))),
  http.put(path("/mgt/processes/:id"), signedIn((u, c) => tr.updateProcess(u, c.params.id!, b(c)))),
  http.delete(path("/mgt/processes/:id"), signedIn((u, c) => tr.deleteProcess(u, c.params.id!))),
  // Checks, monitoring and the action log
  http.get(path("/mgt/checks"), signedIn((u) => tr.getChecks(u))),
  http.put(path("/mgt/checks/:id"), signedIn((u, c) => tr.updateOpCheck(u, c.params.id!, b(c)))),
  http.put(path("/mgt/monitoring/:id"), signedIn((u, c) => tr.updateMonitoring(u, c.params.id!, b(c)))),
  http.post(path("/mgt/actions"), signedIn((u, c) => tr.createAction(u, b(c)))),
  http.put(path("/mgt/actions/:id"), signedIn((u, c) => tr.updateAction(u, c.params.id!, b(c)))),
  http.delete(path("/mgt/actions/:id"), signedIn((u, c) => tr.deleteAction(u, c.params.id!))),
  http.get(path("/mgt/scheduled-checks"), signedIn((u) => tr.listScheduledChecks(u))),
  // The import
  http.get(path("/mgt/imports"), signedIn((u) => imp.listMgtImports(u))),
  // Upload (multipart: file). The real backend parses in a background job; here it is immediate.
  http.post(path("/mgt/imports"), async ({ request }) => {
    await latency();
    const auth = authenticate(request);
    if (auth instanceof Response) return auth;
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return send(imp.analyseMgtImport(auth.user, { fileName: "", fileSize: 0, sheets: null }));
    let sheets: RawSheet[] | null = null;
    let parseError: string | undefined;
    const ext = extensionOf(file.name);
    if ((ext === "csv" || ext === "xlsx") && file.size <= imp.MGT_IMPORT_MAX_BYTES) {
      try {
        sheets = await readUpload(file.name, await file.arrayBuffer());
        // A CSV is one sheet: its file name says which ("Weekly tracker.csv").
        if (ext === "csv") sheets = sheets.map((s) => ({ ...s, name: file.name.replace(/\.csv$/i, "").replace(/^.*[\\/]/, "").replace(/[_-]+/g, " ").replace(/^tkp 2027 /i, "") }));
      } catch (e) {
        parseError = e instanceof Error ? e.message : "Unreadable";
      }
    }
    return send(imp.analyseMgtImport(auth.user, { fileName: file.name, fileSize: file.size, sheets, parseError }));
  }),
  http.get(path("/mgt/imports/:id"), signedIn((u, c) => imp.getMgtImport(u, c.params.id!))),
  http.patch(path("/mgt/imports/:id"), signedIn((u, c) => imp.patchMgtImport(u, c.params.id!, b(c) as MgtImportPatch))),
  http.post(path("/mgt/imports/:id/commit"), signedIn((u, c) => imp.commitMgtImport(u, c.params.id!))),
  http.post(path("/mgt/imports/:id/undo"), signedIn((u, c) => imp.undoMgtImport(u, c.params.id!))),
  http.delete(path("/mgt/imports/:id"), signedIn((u, c) => imp.discardMgtImport(u, c.params.id!))),
];
