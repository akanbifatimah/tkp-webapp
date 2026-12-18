import type { Attachment } from "@/lib/attachments";

/**
 * Documents and SOPs (review, 18 Dec 2026): each admin menu section keeps its
 * own documents. Anyone who can open the section may add one; it can't be
 * previewed or downloaded until the Super Admin approves it.
 */
export type DocKind = "sop" | "policy" | "form" | "guide" | "other";
export const DOC_KIND_LABEL: Record<DocKind, string> = { sop: "SOP", policy: "Policy", form: "Form or template", guide: "Guide", other: "Other" };
export const DOC_KINDS = Object.keys(DOC_KIND_LABEL) as DocKind[];

export type DocStatus = "pending" | "approved" | "rejected";
export const DOC_STATUS_LABEL: Record<DocStatus, string> = { pending: "Waiting for approval", approved: "Approved", rejected: "Not approved" };

/** One file a document; the same limits as announcement attachments. */
export type DocFile = Omit<Attachment, "url"> & {
  /** Only sent once the document is approved, or to the Super Admin reviewing it. */
  url: string | null;
};

export type DocItem = {
  id: string;
  /** The admin menu section it belongs to (the sidebar group id). */
  section: string;
  sectionLabel: string;
  title: string;
  kind: DocKind;
  description: string;
  /** e.g. "1.2"; free text. */
  version: string;
  file: DocFile;
  status: DocStatus;
  uploadedById: string;
  uploadedBy: string;
  uploadedAt: string;
  updatedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  /** Why it wasn't approved. */
  reviewNote: string | null;
  /** Can this person preview and download it now. */
  canOpen: boolean;
  canEdit: boolean;
  canDelete: boolean;
};

export type DocSection = { id: string; label: string };

export type DocsResponse = {
  items: DocItem[];
  /** The sections this person can see, in menu order. */
  sections: DocSection[];
  canUpload: boolean;
  canApprove: boolean;
  /** Waiting for the Super Admin. */
  pending: number;
};

export type DocForm = { section: string; title: string; kind: DocKind; description: string; version: string; file: Attachment | null };
