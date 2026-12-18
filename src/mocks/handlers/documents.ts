import { http, type HttpResponseResolver } from "msw";
import type { Result } from "../connect-api";
import * as docs from "../documents-api";
import { authenticate, latency, path } from "../http";
import type { StaffRecord } from "../seed/staff";
import { send } from "./connect";

/** Documents and SOPs (review, 18 Dec 2026). */
type Ctx = { params: Record<string, string>; query: URLSearchParams; body: Record<string, unknown> };
const signedIn =
  (fn: (u: StaffRecord, c: Ctx) => Result<unknown>): HttpResponseResolver =>
  async ({ request, params }) => {
    await latency();
    const auth = authenticate(request);
    if (auth instanceof Response) return auth;
    const body = request.method === "GET" || request.method === "DELETE" ? {} : (((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>);
    return send(fn(auth.user, { params: params as Record<string, string>, query: new URL(request.url).searchParams, body }));
  };
// The bodies are checked field by field inside each mock function.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const b = (c: Ctx) => c.body as any;

export const documentHandlers = [
  http.get(path("/documents"), signedIn((u, c) => docs.listDocuments(u, c.query.get("section") || undefined))),
  http.post(path("/documents"), signedIn((u, c) => docs.createDocument(u, b(c)))),
  http.put(path("/documents/:id"), signedIn((u, c) => docs.updateDocument(u, c.params.id!, b(c)))),
  http.delete(path("/documents/:id"), signedIn((u, c) => docs.deleteDocument(u, c.params.id!))),
  http.post(path("/documents/:id/approve"), signedIn((u, c) => docs.approveDocument(u, c.params.id!))),
  http.post(path("/documents/:id/reject"), signedIn((u, c) => docs.rejectDocument(u, c.params.id!, b(c)))),
];
