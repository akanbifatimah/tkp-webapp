import { DOC_KIND_LABEL, type DocForm, type DocItem, type DocKind, type DocSection, type DocsResponse } from "@/features/documents/doc-types";
import { attachmentsProblem } from "@/lib/attachments";
import { visibleNav } from "@/lib/nav";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { allowed, nameOf, no, notify, ok } from "./people-api";
import type { DocRecord } from "./seed/documents";
import type { StaffRecord } from "./seed/staff";

/**
 * Documents and SOPs (review, 18 Dec 2026): one library, split by admin menu
 * section. Anyone who can open a section and has docs.upload may add to it.
 * Nothing can be previewed or downloaded until the Super Admin (docs.approve)
 * approves it; until then only the approver sees the file.
 */
const FORBIDDEN = "You don't have access to this.";
const NOT_FOUND = "That document doesn't exist or was deleted.";
/** Not sections: the personal pages, and modules that aren't built yet. */
const NOT_SECTIONS = new Set(["dashboard", "home", "documents"]);

/** The admin menu sections this person can open, in menu order. */
export function sectionsFor(u: StaffRecord): DocSection[] {
  return visibleNav((p) => allowed(u, p))
    .filter((g) => !NOT_SECTIONS.has(g.id) && !g.planned)
    .map((g) => ({ id: g.id, label: g.label }));
}
const allSections = (): DocSection[] => visibleNav(() => true).filter((g) => !NOT_SECTIONS.has(g.id) && !g.planned).map((g) => ({ id: g.id, label: g.label }));

const canApprove = (u: StaffRecord) => allowed(u, "docs.approve");

function toDoc(d: DocRecord, u: StaffRecord): DocItem {
  const approver = canApprove(u);
  const mine = d.uploadedById === u.id;
  const canOpen = d.status === "approved" || approver;
  return {
    id: d.id,
    section: d.section,
    sectionLabel: allSections().find((s) => s.id === d.section)?.label ?? d.section,
    title: d.title,
    kind: d.kind,
    description: d.description,
    version: d.version,
    file: { name: d.file.name, size: d.file.size, type: d.file.type, url: canOpen ? d.file.url : null },
    status: d.status,
    uploadedById: d.uploadedById,
    uploadedBy: nameOf(d.uploadedById) ?? "Someone who has left",
    uploadedAt: d.uploadedAt,
    updatedAt: d.updatedAt,
    reviewedBy: d.reviewedById ? (nameOf(d.reviewedById) ?? null) : null,
    reviewedAt: d.reviewedAt,
    reviewNote: d.reviewNote,
    canOpen,
    canEdit: approver || (mine && allowed(u, "docs.upload")),
    canDelete: approver || (mine && d.status !== "approved"),
  };
}

/** Approved documents in the sections they can open, plus their own; the approver sees everything. */
function visible(u: StaffRecord): DocRecord[] {
  const approver = canApprove(u);
  const sections = new Set(sectionsFor(u).map((s) => s.id));
  return db.documents.filter((d) => approver || (sections.has(d.section) && (d.status === "approved" || d.uploadedById === u.id)));
}

export function listDocuments(u: StaffRecord, section?: string): Result<DocsResponse> {
  if (!allowed(u, "docs.view")) return no(403, "FORBIDDEN", FORBIDDEN);
  const list = visible(u)
    .filter((d) => !section || d.section === section)
    .sort((a, b) => a.title.localeCompare(b.title));
  return ok({
    items: list.map((d) => toDoc(d, u)),
    sections: canApprove(u) ? allSections() : sectionsFor(u),
    canUpload: allowed(u, "docs.upload"),
    canApprove: canApprove(u),
    pending: canApprove(u) ? db.documents.filter((d) => d.status === "pending").length : 0,
  });
}

function validate(u: StaffRecord, f: Partial<DocForm>, existing?: DocRecord): Result<Omit<DocRecord, "id" | "status" | "uploadedById" | "uploadedAt" | "updatedAt" | "reviewedById" | "reviewedAt" | "reviewNote">> {
  const fields: Record<string, string[]> = {};
  const section = typeof f.section === "string" ? f.section : "";
  const sections = canApprove(u) ? allSections() : sectionsFor(u);
  if (!sections.some((s) => s.id === section)) fields.section = ["Choose a section you can open"];
  const title = typeof f.title === "string" ? f.title.trim() : "";
  if (title.length < 3) fields.title = ["Give the document a title"];
  else if (title.length > 120) fields.title = ["Keep the title under 120 characters"];
  else if (db.documents.some((d) => d.id !== existing?.id && d.section === section && d.title.toLowerCase() === title.toLowerCase())) fields.title = ["This section already has a document with that title"];
  const kind = f.kind as DocKind;
  if (!(kind in DOC_KIND_LABEL)) fields.kind = ["Choose a type"];
  const description = typeof f.description === "string" ? f.description.trim() : "";
  if (description.length > 500) fields.description = ["Keep the description under 500 characters"];
  const version = typeof f.version === "string" ? f.version.trim() : "";
  if (version.length > 20) fields.version = ["Keep the version short, like 1.2"];
  // Editing without choosing a new file keeps the one there.
  const file = f.file ?? existing?.file ?? null;
  if (!file) fields.file = ["Choose the file"];
  else {
    const p = attachmentsProblem([file], 1);
    if (p) fields.file = [p];
  }
  if (Object.keys(fields).length) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", fields);
  return ok({ section, title, kind, description, version: version || "1.0", file: { name: file!.name, size: file!.size, type: file!.type || "application/octet-stream", url: file!.url } });
}

const tellApprovers = (d: DocRecord, by: StaffRecord) => {
  for (const s of db.staff) if (s.isActive && s.id !== by.id && allowed(s, "docs.approve")) notify(s.id, "system", "A document is waiting for approval", `${by.fullName} added "${d.title}".`, "/documents?status=pending");
};

export function createDocument(u: StaffRecord, f: Partial<DocForm>): Result<DocItem> {
  if (!allowed(u, "docs.view") || !allowed(u, "docs.upload")) return no(403, "FORBIDDEN", FORBIDDEN);
  const v = validate(u, f);
  if (!v.ok) return v;
  const now = new Date().toISOString();
  // The approver's own uploads need no second look.
  const approver = canApprove(u);
  const d: DocRecord = { id: crypto.randomUUID(), ...v.body, status: approver ? "approved" : "pending", uploadedById: u.id, uploadedAt: now, updatedAt: now, reviewedById: approver ? u.id : null, reviewedAt: approver ? now : null, reviewNote: null };
  db.documents.unshift(d);
  audit(u.id, "docs.upload", d.id, { after: { title: d.title, section: d.section, file: d.file.name } });
  if (!approver) tellApprovers(d, u);
  return ok(toDoc(d, u), 201);
}

export function updateDocument(u: StaffRecord, id: string, f: Partial<DocForm>): Result<DocItem> {
  const d = db.documents.find((x) => x.id === id);
  if (!d || !visible(u).includes(d)) return no(404, "NOT_FOUND", NOT_FOUND);
  if (!toDoc(d, u).canEdit) return no(403, "FORBIDDEN", FORBIDDEN);
  const v = validate(u, f, d);
  if (!v.ok) return v;
  const before = { title: d.title, section: d.section, file: d.file.name, status: d.status };
  Object.assign(d, v.body, { updatedAt: new Date().toISOString() });
  // A change by anyone but the approver goes back for approval.
  if (!canApprove(u)) Object.assign(d, { status: "pending", reviewedById: null, reviewedAt: null, reviewNote: null });
  audit(u.id, "docs.update", d.id, { before, after: { title: d.title, section: d.section, file: d.file.name, status: d.status } });
  if (!canApprove(u)) tellApprovers(d, u);
  return ok(toDoc(d, u));
}

export function approveDocument(u: StaffRecord, id: string): Result<DocItem> {
  if (!canApprove(u)) return no(403, "FORBIDDEN", "Only the Super Admin approves documents.");
  const d = db.documents.find((x) => x.id === id);
  if (!d) return no(404, "NOT_FOUND", NOT_FOUND);
  if (d.status === "approved") return no(409, "ALREADY_APPROVED", "This document is already approved.");
  Object.assign(d, { status: "approved", reviewedById: u.id, reviewedAt: new Date().toISOString(), reviewNote: null });
  audit(u.id, "docs.approve", d.id, { after: { title: d.title } });
  if (d.uploadedById !== u.id) notify(d.uploadedById, "system", "Your document was approved", `"${d.title}" can now be previewed and downloaded.`, "/documents");
  return ok(toDoc(d, u));
}

export function rejectDocument(u: StaffRecord, id: string, b: { note?: unknown }): Result<DocItem> {
  if (!canApprove(u)) return no(403, "FORBIDDEN", "Only the Super Admin approves documents.");
  const d = db.documents.find((x) => x.id === id);
  if (!d) return no(404, "NOT_FOUND", NOT_FOUND);
  const note = typeof b.note === "string" ? b.note.trim() : "";
  if (note.length < 5) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", { note: ["Say what needs to change"] });
  if (note.length > 500) return no(422, "VALIDATION_FAILED", "Check the highlighted fields.", { note: ["Keep it under 500 characters"] });
  Object.assign(d, { status: "rejected", reviewedById: u.id, reviewedAt: new Date().toISOString(), reviewNote: note });
  audit(u.id, "docs.reject", d.id, { after: { title: d.title, note } });
  if (d.uploadedById !== u.id) notify(d.uploadedById, "system", "Your document wasn't approved", `"${d.title}": ${note}`, "/documents");
  return ok(toDoc(d, u));
}

export function deleteDocument(u: StaffRecord, id: string): Result<{ deleted: true }> {
  const d = db.documents.find((x) => x.id === id);
  if (!d || !visible(u).includes(d)) return no(404, "NOT_FOUND", NOT_FOUND);
  if (!toDoc(d, u).canDelete) return no(403, "FORBIDDEN", "Only the Super Admin can delete an approved document.");
  db.documents.splice(db.documents.indexOf(d), 1);
  audit(u.id, "docs.delete", d.id, { before: { title: d.title, section: d.section } });
  return ok({ deleted: true });
}
