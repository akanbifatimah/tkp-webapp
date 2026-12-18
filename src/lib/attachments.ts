/**
 * Files attached to announcements and documents (review, 18 Dec 2026). In
 * production they go to the file store and the URL is a signed link; in the
 * mock they are kept as data URLs.
 */

export type Attachment = { name: string; size: number; type: string; url: string };

export const ATTACHMENT_LIMITS = {
  maxFiles: 5,
  maxBytes: 10 * 1024 * 1024,
  /** Documents, spreadsheets, slides, PDFs and pictures. No programs, archives or macro files. */
  extensions: ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "jpg", "jpeg", "png"],
};
export const ATTACHMENT_ACCEPT = ATTACHMENT_LIMITS.extensions.map((e) => `.${e}`).join(",");
export const ATTACHMENT_HINT = `PDF, Word, Excel, PowerPoint, text or pictures; up to ${ATTACHMENT_LIMITS.maxBytes / 1024 / 1024} MB each.`;

export const extOf = (name: string) => (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase();
export const fileSizeLabel = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** The problem with one file, in plain words, or null. Used by the page and the server alike. */
export function attachmentProblem(a: Pick<Attachment, "name" | "size">, maxBytes = ATTACHMENT_LIMITS.maxBytes, extensions = ATTACHMENT_LIMITS.extensions): string | null {
  if (!extensions.includes(extOf(a.name))) return `${a.name} isn't a file type TKP Hub accepts (${extensions.map((e) => e.toUpperCase()).join(", ")}).`;
  if (a.size > maxBytes) return `${a.name} is ${fileSizeLabel(a.size)}; the limit is ${fileSizeLabel(maxBytes)}.`;
  if (a.size <= 0) return `${a.name} is empty.`;
  return null;
}

/** Checks a list sent to the server: names, sizes, types and that each is a file the app uploaded. */
export function attachmentsProblem(list: unknown, max = ATTACHMENT_LIMITS.maxFiles, maxBytes = ATTACHMENT_LIMITS.maxBytes, extensions = ATTACHMENT_LIMITS.extensions): string | null {
  if (list === undefined || list === null) return null;
  if (!Array.isArray(list)) return "Attach files the usual way.";
  if (list.length > max) return `Up to ${max} files.`;
  for (const a of list as Partial<Attachment>[]) {
    if (typeof a?.name !== "string" || typeof a.size !== "number" || typeof a.url !== "string" || !/^(data:|blob:|https:)/.test(a.url)) return "Attach files the usual way.";
    const p = attachmentProblem({ name: a.name, size: a.size }, maxBytes, extensions);
    if (p) return p;
  }
  return null;
}

export const readAttachment = (file: File): Promise<Attachment> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({ name: file.name, size: file.size, type: file.type || "application/octet-stream", url: String(r.result) });
    r.onerror = () => reject(new Error(`Couldn't read ${file.name}`));
    r.readAsDataURL(file);
  });
