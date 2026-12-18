import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Download, Eye, FileText, Lock, Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { AttachmentsInput } from "@/components/ui/Attachments";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { textareaClass } from "@/features/mgt/parts";
import { errMessage, fieldError } from "@/features/people/people-queries";
import { dateOnly } from "@/features/people/parts";
import { api, ApiError } from "@/lib/api";
import { extOf, fileSizeLabel } from "@/lib/attachments";
import { cn } from "@/lib/cn";
import { formatStamp } from "@/lib/time";
import { DOC_KIND_LABEL, DOC_KINDS, DOC_STATUS_LABEL, type DocForm, type DocItem, type DocStatus } from "./doc-types";

/**
 * Documents and SOPs (review, 18 Dec 2026). One library split by admin menu
 * section; each person sees the sections they can open. A new or changed
 * document waits for the Super Admin, and can't be previewed or downloaded until
 * it is approved.
 */
const KEY = ["documents"] as const;
const STATUS_TONE: Record<DocStatus, "ok" | "warn" | "crit"> = { approved: "ok", pending: "warn", rejected: "crit" };
const LOCKED = "Opens once the Super Admin approves it";

function useDocMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
    onError: (e) => {
      if (!(e instanceof ApiError && e.fields)) toast.show(errMessage(e), { tone: "crit", ms: 6000 });
    },
  });
}

/** A data URL as a blob URL: browsers won't show a data: PDF in a frame or save it reliably. */
function useBlobUrl(url: string | null | undefined, type: string) {
  const [blob, setBlob] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return setBlob(null);
    if (!url.startsWith("data:")) return setBlob(url);
    let made: string | null = null;
    let live = true;
    void fetch(url)
      .then((r) => r.blob())
      .then((b) => {
        if (!live) return;
        made = URL.createObjectURL(new Blob([b], { type }));
        setBlob(made);
      });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [url, type]);
  return blob;
}

export function DocumentsPage() {
  const list = useQuery({ queryKey: KEY, queryFn: ({ signal }) => api.documents.list(signal) });
  const [params, setParams] = useSearchParams();
  const section = params.get("section") ?? "";
  const status = (params.get("status") ?? "") as DocStatus | "";
  const confirm = useConfirm();
  const toast = useToast();
  const [editing, setEditing] = useState<DocItem | "new" | null>(null);
  const [viewing, setViewing] = useState<DocItem | null>(null);
  const [previewing, setPreviewing] = useState<DocItem | null>(null);
  const [rejecting, setRejecting] = useState<DocItem | null>(null);
  const del = useDocMutation((d: DocItem) => api.documents.remove(d.id));
  const approve = useDocMutation((d: DocItem) => api.documents.approve(d.id));
  if (list.isError) return <ErrorBanner>{list.error.message}</ErrorBanner>;
  if (!list.data) return <Skeleton className="h-96 w-full" />;
  const data = list.data;
  // Keep the open dialogs on the latest copy after a save.
  const fresh = (d: DocItem | null) => (d ? (data.items.find((x) => x.id === d.id) ?? null) : null);
  const setFilter = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const rows = data.items.filter((d) => (!section || d.section === section) && (!status || d.status === status));

  const remove = async (d: DocItem) => {
    const ok = await confirm({
      title: `Delete ${d.title}?`,
      body: d.status === "approved" ? `It comes out of ${d.sectionLabel} for everyone, and the file is gone for good.` : `It comes out of ${d.sectionLabel} and the file is gone for good.`,
      confirmLabel: "Delete document",
    });
    if (ok) del.mutate(d, { onSuccess: () => (toast.show(`${d.title} deleted`), setViewing(null)) });
  };
  const approveIt = (d: DocItem) => approve.mutate(d, { onSuccess: () => toast.show(`${d.title} approved. Everyone in ${d.sectionLabel} can open it now.`) });

  const columns: Column<DocItem>[] = [
    { id: "title", header: "Document", value: (d) => d.title, cell: (d) => <span className="font-bold text-ink">{d.title}</span> },
    { id: "section", header: "Section", value: (d) => d.sectionLabel, cell: (d) => d.sectionLabel, hideBelow: "md" },
    { id: "kind", header: "Type", value: (d) => DOC_KIND_LABEL[d.kind], cell: (d) => DOC_KIND_LABEL[d.kind], hideBelow: "lg" },
    { id: "version", header: "Version", value: (d) => d.version, cell: (d) => d.version, hideBelow: "xl" },
    {
      id: "status",
      header: "Status",
      value: (d) => DOC_STATUS_LABEL[d.status],
      cell: (d) => <Chip tone={STATUS_TONE[d.status]}>{DOC_STATUS_LABEL[d.status]}</Chip>,
    },
    { id: "updated", header: "Updated", value: (d) => d.updatedAt, cell: (d) => dateOnly(d.updatedAt.slice(0, 10)), hideBelow: "lg" },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Documents"
        actions={
          data.canUpload ? (
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
              Add document
            </Button>
          ) : null
        }
      />
      {data.canApprove && data.pending ? (
        <button
          type="button"
          onClick={() => setFilter("status", "pending")}
          className="flex w-full cursor-pointer items-center gap-2 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-left text-sm font-semibold text-ink hover:bg-warn/15"
        >
          <Lock className="size-4 shrink-0" aria-hidden />
          {data.pending} {data.pending === 1 ? "document is" : "documents are"} waiting for your approval. Show them.
        </button>
      ) : null}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(d) => d.id}
        itemLabel={["document", "documents"]}
        exportName="tkp-documents"
        printTitle="Documents"
        numbered
        initialSort={{ id: "title", dir: "asc" }}
        toolbar={
          <>
            <label className="block">
              <span className="sr-only">Section</span>
              <select value={section} onChange={(e) => setFilter("section", e.target.value)} className={cn(selectClass(!!section), "h-10 min-w-44")}>
                <option value="">Every section</option>
                {data.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="sr-only">Status</span>
              <select value={status} onChange={(e) => setFilter("status", e.target.value)} className={cn(selectClass(!!status), "h-10 min-w-48")}>
                <option value="">Any status</option>
                {(Object.keys(DOC_STATUS_LABEL) as DocStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {DOC_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
          </>
        }
        empty={
          <EmptyState icon={<FileText />} title={section || status ? "No documents match" : "No documents yet"}>
            {data.canUpload ? "Add the first SOP or policy for your section." : "Documents appear here once they're approved."}
          </EmptyState>
        }
        rowActions={(d) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(d)} />
            <RowAction label="Preview" icon={<FileText />} onClick={() => setPreviewing(d)} disabled={!d.canOpen} disabledReason={LOCKED} />
            <RowAction label="Download" icon={<Download />} onClick={() => void saveFile(d)} disabled={!d.canOpen || !d.file.url} disabledReason={LOCKED} />
            {data.canApprove && d.status !== "approved" ? <RowAction label="Approve" icon={<Check />} onClick={() => approveIt(d)} /> : null}
            {d.canEdit ? <RowAction label="Edit" icon={<Pencil />} onClick={() => setEditing(d)} /> : null}
            {d.canDelete ? <RowAction label="Delete" icon={<Trash2 />} tone="danger" onClick={() => void remove(d)} /> : null}
          </>
        )}
      />
      <ViewDialog
        d={fresh(viewing)}
        canApprove={data.canApprove}
        onClose={() => setViewing(null)}
        onPreview={(d) => setPreviewing(d)}
        onApprove={approveIt}
        onReject={(d) => setRejecting(d)}
        approving={approve.isPending}
      />
      <PreviewDialog d={fresh(previewing)} onClose={() => setPreviewing(null)} />
      {rejecting ? <RejectDialog d={rejecting} onClose={() => setRejecting(null)} /> : null}
      {editing ? <DocDialog d={editing === "new" ? null : editing} sections={data.sections} defaultSection={section} canApprove={data.canApprove} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

/** Saves the file under its own name. Browsers won't open a data: link in a new tab, so it goes through a blob. */
async function saveFile(d: DocItem) {
  if (!d.file.url) return;
  const blob = await (await fetch(d.file.url)).blob();
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = d.file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function ViewDialog({
  d,
  canApprove,
  onClose,
  onPreview,
  onApprove,
  onReject,
  approving,
}: {
  d: DocItem | null;
  canApprove: boolean;
  onClose: () => void;
  onPreview: (d: DocItem) => void;
  onApprove: (d: DocItem) => void;
  onReject: (d: DocItem) => void;
  approving: boolean;
}) {
  return (
    <Dialog
      open={!!d}
      onClose={onClose}
      title={d?.title ?? ""}
      className="max-w-2xl"
      footer={
        d ? (
          <>
            {canApprove && d.status !== "rejected" && d.status !== "approved" ? (
              <Button variant="ghost" icon={<X className="size-4" />} onClick={() => onReject(d)}>
                Don't approve
              </Button>
            ) : null}
            {canApprove && d.status !== "approved" ? (
              <Button variant="ghost" icon={<Check className="size-4" />} loading={approving} onClick={() => onApprove(d)}>
                Approve
              </Button>
            ) : null}
            {d.canOpen ? (
              <>
                <Button variant="ghost" icon={<Eye className="size-4" />} onClick={() => onPreview(d)}>
                  Preview
                </Button>
                <Button icon={<Download className="size-4" />} onClick={() => void saveFile(d)}>
                  Download
                </Button>
              </>
            ) : (
              <span className="flex items-center gap-1.5 text-sm font-semibold text-muted">
                <Lock className="size-4" aria-hidden /> {LOCKED}
              </span>
            )}
          </>
        ) : null
      }
    >
      {d ? (
        <div className="space-y-4 p-5 sm:p-6">
          {d.status === "rejected" && d.reviewNote ? (
            <p className="rounded-xl border border-crit/30 bg-crit/5 px-4 py-3 text-sm text-ink">
              <b>Not approved:</b> {d.reviewNote}
            </p>
          ) : null}
          <DetailList
            items={[
              ["Section", d.sectionLabel],
              ["Type", DOC_KIND_LABEL[d.kind]],
              ["Version", d.version],
              ["Status", <Chip tone={STATUS_TONE[d.status]}>{DOC_STATUS_LABEL[d.status]}</Chip>],
              ["File", `${d.file.name} (${fileSizeLabel(d.file.size)})`],
              ["Added by", `${d.uploadedBy}, ${formatStamp(d.uploadedAt)}`],
              ["Last changed", formatStamp(d.updatedAt)],
              [d.status === "rejected" ? "Not approved by" : "Approved by", d.reviewedBy ? `${d.reviewedBy}, ${formatStamp(d.reviewedAt!)}` : null],
              ["Description", d.description],
            ]}
          />
        </div>
      ) : null}
    </Dialog>
  );
}

function PreviewDialog({ d, onClose }: { d: DocItem | null; onClose: () => void }) {
  const ext = d ? extOf(d.file.name) : "";
  const href = useBlobUrl(d?.file.url, d?.file.type || (ext === "pdf" ? "application/pdf" : ""));
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    setText(null);
    if (!href || !["txt", "csv"].includes(ext)) return;
    let live = true;
    void fetch(href)
      .then((r) => r.text())
      .then((t) => live && setText(t));
    return () => {
      live = false;
    };
  }, [href, ext]);
  const body = () => {
    if (!d || !href) return <Skeleton className="h-[70vh] w-full" />;
    if (ext === "pdf") return <iframe src={href} title={d.title} className="h-[70vh] w-full rounded-xl border border-line" />;
    if (["png", "jpg", "jpeg"].includes(ext)) return <img src={href} alt={d.title} className="mx-auto max-h-[70vh] rounded-xl" />;
    if (["txt", "csv"].includes(ext)) return <pre className="max-h-[70vh] overflow-auto rounded-xl border border-line bg-white p-4 text-xs whitespace-pre-wrap text-ink">{text ?? ""}</pre>;
    return (
      <EmptyState icon={<FileText />} title="No preview for this type">
        Word, Excel and PowerPoint files open after you download them.
      </EmptyState>
    );
  };
  return (
    <Dialog
      open={!!d}
      onClose={onClose}
      title={d?.title ?? ""}
      className="max-w-4xl"
      footer={
        d?.canOpen ? (
          <Button icon={<Download className="size-4" />} onClick={() => void saveFile(d)}>
            Download
          </Button>
        ) : null
      }
    >
      <div className="p-4 sm:p-5">{d?.canOpen ? body() : null}</div>
    </Dialog>
  );
}

function RejectDialog({ d, onClose }: { d: DocItem; onClose: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const reject = useDocMutation(() => api.documents.reject(d.id, note));
  const err = fieldError(reject.error, "note");
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Don't approve ${d.title}?`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={reject.isPending} onClick={() => reject.mutate(undefined, { onSuccess: () => (toast.show(`${d.uploadedBy} has been told what to change`), onClose()) })}>
            Don't approve
          </Button>
        </>
      }
    >
      <div className="space-y-3 p-5 sm:p-6">
        <p className="text-sm text-ink">It stays locked, and {d.uploadedBy} is told why so they can change it and send it again.</p>
        <Field label="What needs to change" htmlFor="doc-note" error={err}>
          <textarea id="doc-note" data-autofocus rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={cn(textareaClass, err && "border-crit")} />
        </Field>
      </div>
    </Dialog>
  );
}

function DocDialog({ d, sections, defaultSection, canApprove, onClose }: { d: DocItem | null; sections: { id: string; label: string }[]; defaultSection: string; canApprove: boolean; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<DocForm>({
    section: d?.section ?? (defaultSection || (sections.length === 1 ? sections[0]!.id : "")),
    title: d?.title ?? "",
    kind: d?.kind ?? "sop",
    description: d?.description ?? "",
    version: d?.version ?? "1.0",
    // An existing file is kept unless they choose another. The approver gets its URL; others send the name back and the server keeps it.
    file: d ? { name: d.file.name, size: d.file.size, type: d.file.type, url: d.file.url ?? "keep:" } : null,
  });
  const keeping = f.file?.url === "keep:";
  const save = useDocMutation(() => {
    const body = keeping ? { ...f, file: null } : f;
    return d ? api.documents.update(d.id, body) : api.documents.create(body);
  });
  const err = (k: string) => fieldError(save.error, k);
  return (
    <Dialog
      open
      onClose={onClose}
      title={d ? `Edit ${d.title}` : "Add document"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: (r) => (toast.show(r.status === "approved" ? (d ? "Document saved" : "Document added") : "Sent to the Super Admin for approval"), onClose()),
              })
            }
          >
            {d ? "Save document" : canApprove ? "Add document" : "Send for approval"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Title" htmlFor="doc-title" error={err("title")} className="sm:col-span-2">
          <input id="doc-title" data-autofocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className={inputClass(!!err("title"))} />
        </Field>
        <Field label="Section" htmlFor="doc-section" error={err("section")}>
          <select id="doc-section" value={f.section} onChange={(e) => setF({ ...f, section: e.target.value })} className={selectClass(!!err("section"))}>
            <option value="">Choose a section</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Type" htmlFor="doc-kind" error={err("kind")}>
          <select id="doc-kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as DocForm["kind"] })} className={selectClass(!!err("kind"))}>
            {DOC_KINDS.map((k) => (
              <option key={k} value={k}>
                {DOC_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Version" htmlFor="doc-version" error={err("version")}>
          <input id="doc-version" value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} className={inputClass(!!err("version"))} />
        </Field>
        <Field label="Description (optional)" htmlFor="doc-desc" error={err("description")} className="sm:col-span-2">
          <textarea id="doc-desc" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={cn(textareaClass, err("description") && "border-crit")} />
        </Field>
        <Field label="File" error={err("file")} className="sm:col-span-2">
          <AttachmentsInput value={f.file ? [f.file] : []} onChange={(v) => setF({ ...f, file: v[0] ?? null })} max={1} />
        </Field>
      </div>
    </Dialog>
  );
}
