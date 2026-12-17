import { Download, Upload } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useHopMutation } from "./hop-queries";
import type { ImportKind, ImportPreview, ImportRow } from "./hop-types";
import { downloadText, errText, Notice, useHop } from "./hop-ui";

const KIND_TEXT: Record<ImportKind, string> = {
  people: "People: names, contacts, roles and positions. Someone already on the roster (same email) is updated.",
  schedule: "Schedule: one row per slot. It replaces the whole schedule; people whose place didn't change keep their answer.",
};

/**
 * The CSV import (brief: "preview before saving; errors block, warnings don't").
 * Two steps: upload for a preview, then save. Imports never send invites.
 */
export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { event } = useHop();
  const confirm = useConfirm();
  const toast = useToast();
  const [kind, setKind] = useState<ImportKind>("people");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const commit = useHopMutation((id: string) => api.hop.commitImport(event.id, id));
  const template = async () => {
    try {
      downloadText(`168hop_${kind}_template.csv`, await api.hop.template(event.id, kind));
    } catch (e) {
      setError(errText(e));
    }
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await api.hop.startImport(event.id, kind, file));
    } catch (e) {
      setError(errText(e));
    }
    setBusy(false);
  };
  const close = () => {
    if (preview) void api.hop.discardImport(event.id, preview.importId).catch(() => undefined);
    onClose();
  };
  const save = async () => {
    if (!preview) return;
    if (preview.kind === "schedule") {
      const ok = await confirm({
        title: "Replace the whole schedule?",
        body: "The file becomes the schedule: any slot not in it is deleted. People whose place changed must answer again. Members aren't told until you publish.",
        confirmLabel: "Replace the schedule",
      });
      if (!ok) return;
    }
    commit.mutate(preview.importId, {
      onSuccess: (r) => {
        toast.show(`Saved: ${r.created} added, ${r.updated} updated${r.removed ? `, ${r.removed} removed` : ""}.${preview.kind === "people" ? " No invites were sent." : ""}`, { ms: 6000 });
        onClose();
      },
    });
  };
  const cols = preview ? Object.keys(preview.rows[0]?.values ?? {}).slice(0, 5) : [];
  const columns: Column<ImportRow>[] = [
    { id: "row", header: "Row", value: (r) => r.row, cell: (r) => r.row, className: "w-14" },
    ...cols.map((k) => ({ id: k, header: k.replace(/_/g, " "), value: (r: ImportRow) => r.values[k] ?? "", cell: (r: ImportRow) => r.values[k] || "—" })),
    {
      id: "check",
      header: "Check",
      value: (r) => [...r.errors, ...r.warnings].join("; "),
      cell: (r) => (
        <span className="block space-y-0.5 text-sm">
          {r.errors.map((x, i) => <span key={`e${i}`} className="block font-bold text-crit">{x}</span>)}
          {r.warnings.map((x, i) => <span key={`w${i}`} className="block text-warn">{x}</span>)}
          {r.match === "phone_conflict" ? <Chip tone="crit">Phone matches another account</Chip> : r.match === "existing_user" ? <Chip tone="phase">Has an account</Chip> : null}
          {!r.errors.length && !r.warnings.length && r.match !== "phone_conflict" ? <span className="text-ok">{r.match === "new" ? "OK, new account" : "OK"}</span> : null}
        </span>
      ),
    },
  ];
  return (
    <Dialog
      open
      onClose={close}
      title="Import from CSV"
      subtitle="Use the template. ; separates several values. OPEN means needs filling, NA means not used, blank means unassigned."
      className={cn(preview && "max-w-5xl")}
      footer={
        preview ? (
          <>
            <Button variant="ghost" onClick={() => { void api.hop.discardImport(event.id, preview.importId).catch(() => undefined); setPreview(null); }}>Upload another file</Button>
            <Button onClick={() => void save()} loading={commit.isPending} disabled={preview.counts.errors > 0} disabledReason="Fix the rows with errors and upload again">
              Save {preview.rows.length} rows
            </Button>
          </>
        ) : (
          <Button variant="ghost" onClick={close}>Cancel</Button>
        )
      }
    >
      {!preview ? (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="What to import">
            {(["people", "schedule"] as const).map((k) => (
              <label key={k} className={cn("cursor-pointer rounded-2xl p-4 ring-1", kind === k ? "bg-maroon-100 ring-maroon-600" : "bg-white ring-line")}>
                <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
                <span className="block font-bold text-ink capitalize">{k}</span>
                <span className="mt-1 block text-sm text-muted">{KIND_TEXT[k]}</span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" icon={<Download />} onClick={() => void template()}>Download the {kind} template</Button>
            <label className={cn("inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl bg-maroon-700 px-4 text-sm font-bold text-cream-50 hover:bg-maroon-600", busy && "cursor-wait opacity-70")}>
              <Upload className="size-4" aria-hidden /> {busy ? "Reading…" : "Choose a CSV file"}
              <input type="file" accept=".csv,text/csv" className="sr-only" disabled={busy} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          </div>
          {kind === "schedule" ? <p className="text-sm text-muted">Import the People file first: the schedule names people by their short name.</p> : null}
          {error ? <Notice tone="crit">{error}</Notice> : null}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="flex flex-wrap gap-2">
            <Chip tone="ok">{preview.counts.ok} ready</Chip>
            <Chip tone={preview.counts.errors ? "crit" : "neutral"}>{preview.counts.errors} with errors</Chip>
            <Chip tone={preview.counts.warnings ? "warn" : "neutral"}>{preview.counts.warnings} with warnings</Chip>
          </p>
          {preview.counts.errors ? <Notice tone="crit">Nothing is saved while any row has an error. Fix the file and upload it again.</Notice> : null}
          <DataTable bare rows={preview.rows} columns={columns} rowKey={(r) => r.row} itemLabel={["row", "rows"]} exportName="168hop import check" initialSort={{ id: "row", dir: "asc" }} />
          {commit.error ? <Notice tone="crit">{errText(commit.error)}</Notice> : null}
        </div>
      )}
    </Dialog>
  );
}
