import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, Download, Eye, FileSpreadsheet, FileWarning, Pencil, Rows3, Trash2, Undo2, Upload } from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { download, toCsv } from "@/features/welcome/import-files";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { downloadBytes, writeXlsx } from "@/lib/xlsx-write";
import { CheckRow, errText, Panel } from "./event-parts";
import { importJobKey, importsKey, useEvent, useImportJob, useImports, useMusic } from "./event-queries";
import { zoneDate, zoneRange, zoneWhen } from "./event-time";
import { sampleWorkbookSheets, templateSheets } from "./import-samples";
import {
  LAYOUT_LABEL,
  MARKER_LABEL,
  MODE_HINT,
  MODE_LABEL,
  OUTCOME_LABEL,
  SCHEDULE_FIELD_LABEL,
  SHEET_ROLE_LABEL,
  type ImportIssue,
  type ImportListItem,
  type ImportMode,
  type ImportPatch,
  type ImportSettings,
  type PreviewRow,
  type PreviewShift,
  type ProgrammeImport,
  type RowOutcome,
  type ScheduleField,
  type SheetRole,
} from "./import-types";

/**
 * Programme imports (M10 step 4, PRD EV-23 to EV-29): upload the team's
 * 168HOP workbook or the TKP Hub template, check the sheets and columns,
 * preview what changes with each row's outcome, fix rows in place, and
 * commit as one batch that can be undone for 30 days. Imports never publish
 * and never notify anyone.
 */

const OUTCOME_TONE: Record<RowOutcome, ChipTone> = { added: "ok", changed: "gold", unchanged: "neutral", skipped: "neutral", error: "crit" };
const pct = (n: number) => `${Math.round(n * 100)}%`;
const fileSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const slug = (s: string) => s.replace(/[^\w ]+/g, "").trim();

function useImportCache() {
  const qc = useQueryClient();
  return {
    job: (j: ProgrammeImport) => qc.setQueryData(importJobKey(j.id), j),
    /** A commit or undo changes the programme, the board, the cover, the directory and the history. */
    everything: (eventId: string) => {
      void qc.invalidateQueries({ queryKey: importsKey(eventId) });
      void qc.invalidateQueries({ queryKey: ["events"] });
      void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
    },
  };
}

function IssueLine({ issue }: { issue: ImportIssue }) {
  return (
    <span className="flex items-start gap-1.5">
      <Chip tone={issue.level === "error" ? "crit" : issue.level === "warning" ? "gold" : "neutral"}>{issue.level === "error" ? "Error" : issue.level === "warning" ? "Check" : "Note"}</Chip>
      <span className="text-sm text-ink">{issue.text}</span>
    </span>
  );
}

/* ============================================================ upload and history */

export function ImportsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const cache = useImportCache();
  const q = useImports(id);
  const ev = useEvent(id);
  const music = useMusic(id);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (q.isError) return <ErrorBanner>{q.error.message}</ErrorBanner>;
  if (!q.data) return <Skeleton className="mt-6 h-150 w-full rounded-3xl" />;
  const d = q.data;

  const upload = async (file: File | undefined) => {
    if (!file || !id) return;
    setBusy(true);
    setError(null);
    try {
      const j = await api.events.uploadImport(id, file);
      cache.job(j);
      void navigate(`/events/${id}/import/${j.id}`);
    } catch (e) {
      setError(errText(e));
    }
    setBusy(false);
    if (input.current) input.current.value = "";
  };

  const template = () => {
    const e = ev.data;
    if (!e) return;
    const bytes = writeXlsx(
      templateSheets({
        eventName: e.name,
        firstDate: e.startsAt ? zoneDate(e.startsAt, e.timeZone) : "2026-12-24",
        positions: e.positions.filter((p) => !p.hidden).map((p) => p.label),
        bands: music.data?.bands.map((b) => b.name) ?? [],
        roles: e.coverRoles.map((r) => r.label),
      }),
    );
    downloadBytes(`${slug(e.name)} - import template.xlsx`, bytes);
  };

  const undo = async (it: ImportListItem) => {
    if (!(await confirm({ title: `Undo the import of ${it.fileName}?`, body: "The slots, line-ups and cover shifts it changed go back to how they were before it. Slots it added are removed, and so are people it added who aren't used anywhere else.", confirmLabel: "Undo import" }))) return;
    try {
      cache.job(await api.events.undoImport(it.id, false));
      toast.show(`${it.fileName} undone`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "CHANGED_SINCE") {
        const list = e.fields?.changed ?? [];
        if (await confirm({ title: "Some of it was changed since", body: `${e.message}\n\n${list.slice(0, 6).join("\n")}${list.length > 6 ? `\nand ${list.length - 6} more` : ""}`, confirmLabel: "Undo anyway" })) {
          cache.job(await api.events.undoImport(it.id, true));
          toast.show(`${it.fileName} undone`);
        }
      } else toast.show(errText(e), { tone: "crit" });
    }
    cache.everything(d.event.id);
  };

  const columns: Column<ImportListItem>[] = [
    { id: "file", header: "File", value: (x) => x.fileName, cell: (x) => <span className="font-bold text-ink">{x.fileName}</span> },
    { id: "when", header: "Uploaded", value: (x) => x.createdAt, exportValue: (x) => zoneWhen(x.createdAt, d.event.timeZone), searchable: false, className: "text-sm", cell: (x) => `${zoneWhen(x.createdAt, d.event.timeZone)} · ${x.by}` },
    {
      id: "status",
      header: "Status",
      value: (x) => x.status,
      cell: (x) => <Chip tone={x.status === "committed" ? "ok" : x.status === "undone" ? "neutral" : "gold"}>{x.status === "committed" ? "Imported" : x.status === "undone" ? "Undone" : "Draft"}</Chip>,
    },
    {
      id: "result",
      header: "Result",
      hideBelow: "md",
      sortable: false,
      value: (x) => (x.result ? `${x.result.added} added, ${x.result.changed} changed, ${x.result.removed} removed` : ""),
      className: "text-sm text-muted",
      cell: (x) => (x.result ? `${x.result.added} added · ${x.result.changed} changed${x.result.removed ? ` · ${x.result.removed} removed` : ""}${x.mode ? ` · ${MODE_LABEL[x.mode].toLowerCase()}` : ""}` : "—"),
    },
  ];

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={fadeUp}>
        <Link to={`/events/${d.event.id}`} className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> {d.event.name}
        </Link>
      </motion.div>
      <PageHeader
        title="Import a Programme"
        actions={
          <Button variant="ghost" icon={<Rows3 className="size-4" />} onClick={() => void navigate(`/events/${d.event.id}/programme`)}>
            Programme
          </Button>
        }
      />
      {d.can.import ? (
        <Panel title="Upload a file" hint="The team's 168HOP workbook or the TKP Hub template. Nothing changes until you confirm on the last step.">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <label className={cn("flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line bg-cream-100 p-8 text-center hover:border-maroon-300", busy && "cursor-wait opacity-70")}>
              <Upload className="size-7 text-maroon-700" aria-hidden />
              <span className="font-bold text-ink">{busy ? "Reading the file…" : "Choose an .xlsx or .csv file"}</span>
              <span className="text-xs text-muted">10 MB and 5,000 rows at most. Files with macros are refused; formulas are never run.</span>
              <input ref={input} type="file" accept=".xlsx,.csv" className="sr-only" disabled={busy} onChange={(e) => void upload(e.target.files?.[0])} />
            </label>
            <div className="space-y-3 text-sm">
              <Button variant="ghost" icon={<FileSpreadsheet className="size-4" />} onClick={template} disabled={!ev.data} disabledReason="Loading the event…">
                Download the template (.xlsx)
              </Button>
              <p className="text-muted">Schedule, Band formation, Cover shifts and Directory sheets, with drop-downs, example rows and the date and time formats. It uses this event's positions, bands and cover roles.</p>
              <Button variant="ghost" icon={<Download className="size-4" />} onClick={() => downloadBytes("Sample - 168HOP workbook layout.xlsx", writeXlsx(sampleWorkbookSheets()))}>
                Download a sample in the workbook layout
              </Button>
              <p className="text-muted">Made-up names, laid out like the team's 2025 workbook, to try the importer.</p>
            </div>
          </div>
          {error ? (
            <p className="mt-4 rounded-xl bg-crit-soft px-3 py-2 text-sm font-bold text-crit" role="alert">
              {error}
            </p>
          ) : null}
          <p className="mt-4 text-xs text-muted">Uploaded files are scanned, kept in private storage and deleted after 30 days. Imports never publish the programme and never message anyone.</p>
        </Panel>
      ) : (
        <Card className="p-5 text-sm text-muted">Only the event's owner or programme coordinator can import a programme.</Card>
      )}
      <DataTable
        title="Imports"
        rows={d.items}
        columns={columns}
        rowKey={(x) => x.id}
        itemLabel={["import", "imports"]}
        exportName={`Imports - ${d.event.name}`}
        empty={<EmptyState title="No imports yet">Files you upload show here, with their results. A committed import can be undone for 30 days.</EmptyState>}
        rowActions={(x) => (
          <>
            <RowAction label={`Open ${x.fileName}`} icon={x.status === "draft" ? <Pencil /> : <Eye />} to={`/events/${d.event.id}/import/${x.id}`} />
            {d.can.import && x.status === "committed" && x.undoUntil && Date.parse(x.undoUntil) > Date.now() ? <RowAction label={`Undo the import of ${x.fileName}`} icon={<Undo2 />} tone="danger" onClick={() => void undo(x)} /> : null}
          </>
        )}
      />
    </motion.div>
  );
}

/* ============================================================ the wizard */

type Step = "sheets" | "columns" | "preview" | "confirm";
const STEPS: { id: Step; label: string }[] = [
  { id: "sheets", label: "Sheets" },
  { id: "columns", label: "Columns and settings" },
  { id: "preview", label: "Preview and fix" },
  { id: "confirm", label: "Confirm" },
];

export function ImportWizardPage() {
  const { id, jid } = useParams();
  const q = useImportJob(jid);
  const [step, setStep] = useState<Step>("sheets");
  if (q.isPending) return <Skeleton className="mt-6 h-150 w-full rounded-3xl" />;
  if (!q.data)
    return (
      <EmptyState icon={<FileWarning className="size-6" />} title="This import isn't here">
        It may have been discarded.{" "}
        <Link to={`/events/${id}/import`} className="font-semibold text-maroon-700 underline">
          Back to imports
        </Link>
      </EmptyState>
    );
  const j = q.data;
  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={fadeUp}>
        <Link to={`/events/${j.event.id}/import`} className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> Imports for {j.event.name}
        </Link>
      </motion.div>
      <PageHeader title={j.fileName} meta={`${fileSize(j.fileSize)} · scanned, no threats · ${LAYOUT_LABEL[j.layout]} (${pct(j.layoutConfidence)} sure) · uploaded by ${j.by}`} actions={j.status === "draft" && j.can.edit ? <Discard j={j} /> : null} />
      {j.status !== "draft" ? (
        <Result j={j} />
      ) : (
        <>
          <Stepper step={step} onStep={setStep} />
          {j.notes.length ? (
            <ul className="space-y-1 rounded-2xl bg-cream-200 px-4 py-3 text-sm text-ink">
              {j.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          ) : null}
          {step === "sheets" ? <SheetsStep j={j} next={() => setStep("columns")} /> : null}
          {step === "columns" ? <ColumnsStep j={j} back={() => setStep("sheets")} next={() => setStep("preview")} /> : null}
          {step === "preview" ? <PreviewStep j={j} back={() => setStep("columns")} next={() => setStep("confirm")} /> : null}
          {step === "confirm" ? <ConfirmStep j={j} back={() => setStep("preview")} /> : null}
        </>
      )}
    </motion.div>
  );
}

function Stepper({ step, onStep }: { step: Step; onStep: (s: Step) => void }) {
  const at = STEPS.findIndex((s) => s.id === step);
  return (
    <ol className="flex flex-wrap gap-x-2 gap-y-2" aria-label="Import steps">
      {STEPS.map((s, i) => (
        <li key={s.id} aria-current={i === at ? "step" : undefined} className="flex items-center gap-2">
          <button type="button" onClick={() => i < at && onStep(s.id)} disabled={i >= at} className="flex items-center gap-2 disabled:cursor-default">
            <span className={cn("grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold", i < at ? "bg-ok text-white" : i === at ? "bg-maroon-700 text-cream-50" : "bg-cream-200 text-muted")}>
              {i < at ? <Check className="size-3.5" aria-hidden /> : i + 1}
            </span>
            <span className={cn("text-sm font-bold", i === at ? "text-maroon-900" : "text-muted")}>{s.label}</span>
          </button>
          {i < STEPS.length - 1 ? <span className="mx-1 hidden h-px w-8 bg-line sm:block" aria-hidden /> : null}
        </li>
      ))}
    </ol>
  );
}

function usePatch(j: ProgrammeImport) {
  const cache = useImportCache();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return {
    busy,
    send: async (body: ImportPatch) => {
      setBusy(true);
      try {
        cache.job(await api.events.patchImport(j.id, body));
        setBusy(false);
        return true;
      } catch (e) {
        toast.show(errText(e), { tone: "crit" });
        setBusy(false);
        return false;
      }
    },
  };
}

function Discard({ j }: { j: ProgrammeImport }) {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const toast = useToast();
  const cache = useImportCache();
  return (
    <Button
      variant="ghost"
      icon={<Trash2 className="size-4" />}
      onClick={async () => {
        if (!(await confirm({ title: `Discard the import of ${j.fileName}?`, body: "The uploaded file and any fixes you made here are deleted. Nothing was imported, so the programme doesn't change.", confirmLabel: "Discard import" }))) return;
        try {
          await api.events.discardImport(j.id);
          cache.everything(j.event.id);
          toast.show(`${j.fileName} discarded`);
          void navigate(`/events/${j.event.id}/import`);
        } catch (e) {
          toast.show(errText(e), { tone: "crit" });
        }
      }}
    >
      Discard
    </Button>
  );
}

function StepNav({ back, next, nextLabel, disabled, reason, busy }: { back?: () => void; next?: () => void; nextLabel?: string; disabled?: boolean; reason?: string; busy?: boolean }) {
  return (
    <div className="flex flex-wrap justify-between gap-2">
      {back ? (
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={back}>
          Back
        </Button>
      ) : (
        <span />
      )}
      {next ? (
        <Button onClick={next} disabled={disabled} disabledReason={reason} loading={busy}>
          {nextLabel ?? "Next"} <ArrowRight className="size-4" aria-hidden />
        </Button>
      ) : null}
    </div>
  );
}

/* ---------------- 1. sheets */

function SheetsStep({ j, next }: { j: ProgrammeImport; next: () => void }) {
  const p = usePatch(j);
  type S = ProgrammeImport["sheets"][number];
  const columns: Column<S>[] = [
    { id: "name", header: "Sheet", value: (s) => s.name, cell: (s) => <span className="font-bold text-ink">{s.name}</span> },
    { id: "rows", header: "Rows", align: "right", value: (s) => s.rows, searchable: false, className: "tabular-nums", cell: (s) => s.rows },
    { id: "headers", header: "Header row", hideBelow: "lg", sortable: false, value: (s) => s.headers.join(", "), className: "max-w-80 truncate text-xs text-muted", cell: (s) => s.headers.join(" · ") || "—" },
    {
      id: "suggested",
      header: "We think it's",
      value: (s) => SHEET_ROLE_LABEL[s.suggested],
      cell: (s) => (
        <span className="text-sm">
          {SHEET_ROLE_LABEL[s.suggested]} <span className="text-xs text-muted">({pct(s.confidence)} sure)</span>
          {s.note ? <span className="block text-xs text-gold-800">{s.note}</span> : null}
        </span>
      ),
    },
    {
      id: "role",
      header: "Read as",
      sortable: false,
      exportValue: (s) => SHEET_ROLE_LABEL[s.role],
      cell: (s) => (
        <label>
          <span className="sr-only">Read {s.name} as</span>
          <select value={s.role} disabled={!j.can.edit || p.busy} onChange={(e) => void p.send({ sheets: { [s.name]: e.target.value as SheetRole } })} className={cn(selectClass(s.role !== "skip"), "h-9 w-48")}>
            {(Object.keys(SHEET_ROLE_LABEL) as SheetRole[]).map((r) => (
              <option key={r} value={r}>
                {SHEET_ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
      ),
    },
  ];
  const hasSchedule = j.sheets.some((s) => s.role === "schedule");
  return (
    <div className="space-y-4">
      <DataTable title="Sheets in the file" rows={j.sheets} columns={columns} rowKey={(s) => s.name} itemLabel={["sheet", "sheets"]} search={false} print={false} note="Confirm what each sheet holds. Sheets set to Skip aren't read." />
      <StepNav next={next} disabled={!hasSchedule} reason="Choose the sheet that holds the schedule." />
    </div>
  );
}

/* ---------------- 2. columns and settings */

function ColumnsStep({ j, back, next }: { j: ProgrammeImport; back: () => void; next: () => void }) {
  const p = usePatch(j);
  const s = j.settings;
  const set = (x: Partial<ImportSettings>) => void p.send({ settings: x });
  type C = ProgrammeImport["columns"][number];
  const columns: Column<C>[] = [
    { id: "header", header: "Column in the file", value: (c) => c.header, cell: (c) => <span className="font-bold text-ink">{c.header || <span className="text-muted">(no header)</span>}</span> },
    { id: "sample", header: "First value", hideBelow: "md", sortable: false, value: (c) => c.sample, className: "max-w-64 truncate text-sm text-muted", cell: (c) => c.sample || "—" },
    {
      id: "field",
      header: "Reads as",
      sortable: false,
      exportValue: (c) => SCHEDULE_FIELD_LABEL[c.field],
      cell: (c) => (
        <span className="flex flex-wrap items-center gap-2">
          <label>
            <span className="sr-only">{c.header} reads as</span>
            <select value={c.field} disabled={!j.can.edit || p.busy} onChange={(e) => void p.send({ columns: [{ index: c.index, field: e.target.value as ScheduleField }] })} className={cn(selectClass(c.field !== "other" && c.field !== "ignore"), "h-9 w-56")}>
              {(Object.keys(SCHEDULE_FIELD_LABEL) as ScheduleField[]).map((f) => (
                <option key={f} value={f}>
                  {SCHEDULE_FIELD_LABEL[f]}
                </option>
              ))}
            </select>
          </label>
          {c.field === "honorarium" ? <Chip tone="gold">Skipped</Chip> : c.field !== "ignore" ? <span className="text-xs text-muted">{pct(c.confidence)} sure</span> : null}
        </span>
      ),
    },
  ];
  const fields = new Set(j.columns.map((c) => c.field));
  const timeOk = fields.has("time") || (fields.has("date") && fields.has("start"));
  return (
    <div className="space-y-4">
      {j.savedColumns ? (
        <p className="rounded-2xl bg-ok-soft px-4 py-3 text-sm text-ok">
          Columns as saved for {j.savedColumns.department} by {j.savedColumns.by} on {zoneWhen(j.savedColumns.savedAt, j.event.timeZone)}.
        </p>
      ) : null}
      <DataTable title="Schedule columns" rows={j.columns} columns={columns} rowKey={(c) => String(c.index)} itemLabel={["column", "columns"]} search={false} print={false} defaultPageSize={50} />
      <Panel title="Settings">
        <div className="grid gap-5 md:grid-cols-2">
          <Field label="Status for a slot that names someone" htmlFor="is-status" hint="When the file doesn't say. FREE is Open; TBC stays Open with a note.">
            <select id="is-status" value={s.namedStatus} disabled={!j.can.edit} onChange={(e) => set({ namedStatus: e.target.value as ImportSettings["namedStatus"] })} className={selectClass()}>
              <option value="pencilled">Pencilled</option>
              <option value="confirmed">Confirmed</option>
            </select>
          </Field>
          <Field label="A trailing * on a minister means" htmlFor="is-marker" hint="To confirm with the team (PRD 8.4).">
            <select id="is-marker" value={s.marker} disabled={!j.can.edit} onChange={(e) => set({ marker: e.target.value as ImportSettings["marker"] })} className={selectClass()}>
              {(Object.keys(MARKER_LABEL) as ImportSettings["marker"][]).map((k) => (
                <option key={k} value={k}>
                  {MARKER_LABEL[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Columns we don't recognise" htmlFor="is-unknown">
            <select id="is-unknown" value={s.unknownColumns} disabled={!j.can.edit} onChange={(e) => set({ unknownColumns: e.target.value as ImportSettings["unknownColumns"] })} className={selectClass()}>
              <option value="notes">Keep them as internal notes</option>
              <option value="ignore">Ignore them</option>
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Open position" htmlFor="is-open" hint="Comma-separated. Blank is always Open.">
              <input id="is-open" defaultValue={s.openTokens} disabled={!j.can.edit} onBlur={(e) => e.target.value !== s.openTokens && set({ openTokens: e.target.value })} className={inputClass()} />
            </Field>
            <Field label="Not needed" htmlFor="is-na">
              <input id="is-na" defaultValue={s.naTokens} disabled={!j.can.edit} onBlur={(e) => e.target.value !== s.naTokens && set({ naTokens: e.target.value })} className={inputClass()} />
            </Field>
          </div>
        </div>
        <div className="mt-5 space-y-3">
          {j.yearInFile ? <CheckRow checked={s.shiftYear} onChange={(shiftYear) => set({ shiftYear })} disabled={!j.can.edit} label={`Move the file's ${j.yearInFile} dates to ${j.event.year}`} hint="Keeps the same calendar dates. Untick it to import the dates as written (they'll be outside the event)." /> : null}
          <CheckRow checked={s.rememberColumns} onChange={(rememberColumns) => set({ rememberColumns })} disabled={!j.can.edit} label={`Remember these columns for ${j.event.department}`} hint="The next file with the same header row is mapped the same way." />
        </div>
      </Panel>
      <StepNav back={back} next={next} disabled={!timeOk || !fields.has("minister")} reason="Map a Time column (or Date and Start) and a Minister column." busy={p.busy} />
    </div>
  );
}

/* ---------------- 3. preview and fix */

function PreviewStep({ j, back, next }: { j: ProgrammeImport; back: () => void; next: () => void }) {
  const tz = j.event.timeZone;
  const [show, setShow] = useState<"" | RowOutcome | "warnings">("");
  const [view, setView] = useState<PreviewRow | null>(null);
  const [fix, setFix] = useState<PreviewRow | null>(null);
  const c = j.counts;
  const rows = useMemo(() => j.rows.filter((r) => !show || (show === "warnings" ? r.issues.some((i) => i.level === "warning") : r.outcome === show)), [j.rows, show]);
  const errorFile = () =>
    download(
      `${slug(j.fileName)} - rows not imported.csv`,
      toCsv([["Sheet", "Row", "Date", "Time", "Minister", "Problem"], ...j.rows.filter((r) => r.outcome === "error").map((r) => [r.sheet, String(r.rowNo), r.dateText, r.timeText, r.ministerText, r.issues.filter((i) => i.level === "error").map((i) => i.text).join(" ")])]),
    );
  const tiles: [string, number, "" | RowOutcome | "warnings", ChipTone][] = [
    ["Added", c.added, "added", "ok"],
    ["Changed", c.changed, "changed", "gold"],
    ["Unchanged", c.unchanged, "unchanged", "neutral"],
    ["Skipped", c.skipped, "skipped", "neutral"],
    ["Errors", c.errors, "error", "crit"],
    ["To check", c.warnings, "warnings", "gold"],
  ];
  const columns: Column<PreviewRow>[] = [
    { id: "row", header: "Row", align: "right", value: (r) => r.rowNo, searchable: false, className: "tabular-nums text-muted", cell: (r) => r.rowNo },
    { id: "when", header: "Slot", value: (r) => r.startsAt ?? "", exportValue: (r) => (r.startsAt && r.endsAt ? zoneRange(r.startsAt, r.endsAt, tz) : `${r.dateText} ${r.timeText}`), searchable: false, className: "text-sm whitespace-nowrap", cell: (r) => (r.startsAt && r.endsAt ? zoneRange(r.startsAt, r.endsAt, tz) : <span className="text-crit">{r.timeText || "No time"}</span>) },
    { id: "who", header: "Minister", value: (r) => r.display || r.ministerText, className: "max-w-64 text-sm", cell: (r) => r.display || <span className="text-muted">{r.ministerText || "—"}</span> },
    {
      id: "outcome",
      header: "Outcome",
      value: (r) => OUTCOME_LABEL[r.outcome],
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1">
          <Chip tone={OUTCOME_TONE[r.outcome]}>{OUTCOME_LABEL[r.outcome]}</Chip>
          {r.fixed ? <Chip tone="maroon">Fixed here</Chip> : null}
          {r.changes.length ? <span className="text-xs text-muted">{r.changes.join(", ")}</span> : null}
        </span>
      ),
    },
    {
      id: "issues",
      header: "Checks",
      hideBelow: "lg",
      sortable: false,
      value: (r) => r.issues.map((i) => i.text).join(" "),
      className: "max-w-96",
      cell: (r) => (r.issues.length ? <span className="space-y-1">{r.issues.slice(0, 2).map((i, k) => <IssueLine key={k} issue={i} />)}{r.issues.length > 2 ? <span className="text-xs text-muted">and {r.issues.length - 2} more</span> : null}</span> : <span className="text-muted">—</span>),
    },
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {tiles.map(([label, n, key, tone]) => (
          <button key={label} type="button" aria-pressed={show === key} onClick={() => setShow(show === key ? "" : key)} className={cn("rounded-2xl border bg-white p-4 text-left shadow-card", show === key ? "border-maroon-700 ring-2 ring-maroon-700/20" : "border-white")}>
            <Chip tone={tone}>{label}</Chip>
            <span className="mt-2 block font-display text-3xl font-semibold text-maroon-900 tabular-nums">{n}</span>
          </button>
        ))}
      </div>
      {c.removed ? <p className="rounded-2xl bg-crit-soft px-4 py-3 text-sm font-bold text-crit">Replace mode: {c.removed} slots not in the file will be removed. They're listed on the next step.</p> : null}
      <DataTable
        title="Rows"
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        itemLabel={["row", "rows"]}
        exportName={`${slug(j.fileName)} - preview`}
        defaultPageSize={50}
        actions={
          c.errors ? (
            <Button size="sm" variant="ghost" icon={<Download className="size-4" />} onClick={errorFile}>
              Error file
            </Button>
          ) : null
        }
        note={c.errors ? "Rows with errors are left out unless you fix them here. The error file lists them." : "Every row can go in."}
        empty={<EmptyState title="No rows match">Choose another tile above.</EmptyState>}
        rowActions={(r) => (
          <>
            <RowAction label={`View row ${r.rowNo}`} icon={<Eye />} onClick={() => setView(r)} />
            {j.can.edit ? <RowAction label={`Fix row ${r.rowNo}`} icon={<Pencil />} onClick={() => setFix(r)} tone={r.outcome === "error" ? "primary" : "neutral"} /> : null}
          </>
        )}
      />
      {j.shifts.length ? <ShiftsTable j={j} /> : null}
      {j.directory.length ? (
        <DataTable
          title="Directory sheet"
          rows={j.directory}
          columns={[
            { id: "name", header: "Name", value: (x) => x.name, cell: (x) => <span className="font-bold">{x.name}</span> },
            { id: "contact", header: "Contact", sortable: false, value: (x) => [x.email, x.phone].filter(Boolean).join(" · "), className: "text-sm text-muted", cell: (x) => [x.email, x.phone].filter(Boolean).join(" · ") || "—" },
            { id: "outcome", header: "Outcome", value: (x) => x.outcome, cell: (x) => <Chip tone={x.outcome === "new" ? "ok" : x.outcome === "error" ? "crit" : "neutral"}>{x.outcome === "new" ? "Added" : x.outcome === "error" ? "Error" : "Already in the directory"}</Chip> },
          ]}
          rowKey={(x) => x.name}
          itemLabel={["person", "people"]}
        />
      ) : null}
      <StepNav back={back} next={next} disabled={!c.added && !c.changed && !c.removed && !c.shifts && !c.people} reason="Nothing in the file would change the programme." />
      <RowDialog j={j} row={view} onClose={() => setView(null)} />
      {fix ? <FixDialog j={j} row={fix} onClose={() => setFix(null)} /> : null}
    </div>
  );
}

function ShiftsTable({ j }: { j: ProgrammeImport }) {
  const tz = j.event.timeZone;
  const columns: Column<PreviewShift>[] = [
    { id: "role", header: "Role", value: (s) => s.role, cell: (s) => s.role },
    { id: "who", header: "Who", value: (s) => s.name, cell: (s) => <span className="font-bold">{s.name}</span> },
    { id: "when", header: "Shift", value: (s) => s.startsAt, exportValue: (s) => (s.startsAt && s.endsAt ? zoneRange(s.startsAt, s.endsAt, tz) : ""), searchable: false, className: "text-sm", cell: (s) => (s.startsAt && s.endsAt ? zoneRange(s.startsAt, s.endsAt, tz) : "—") },
    { id: "phone", header: "Phone", hideBelow: "md", sortable: false, exportValue: false, value: (s) => s.phone ?? "", className: "text-sm", cell: (s) => s.phone ?? "—" },
    { id: "check", header: "Checks", sortable: false, value: (s) => s.issues.map((i) => i.text).join(" "), cell: (s) => (s.issues.length ? <IssueLine issue={s.issues[0]!} /> : <Chip tone="ok">Ready</Chip>) },
  ];
  return <DataTable title="Cover shifts" rows={j.shifts} columns={columns} rowKey={(s) => `${s.role}-${s.startsAt}-${s.name}`} itemLabel={["shift", "shifts"]} note="Shifts in the file replace any shift they overlap in the same role (except when adding new only)." />;
}

function RowDialog({ j, row, onClose }: { j: ProgrammeImport; row: PreviewRow | null; onClose: () => void }) {
  const tz = j.event.timeZone;
  return (
    <Dialog open={!!row} onClose={onClose} subtitle={row ? `${row.sheet}, row ${row.rowNo}` : ""} title={row?.startsAt && row.endsAt ? zoneRange(row.startsAt, row.endsAt, tz) : (row?.timeText ?? "Row")} className="max-w-2xl">
      {row ? (
        <div className="space-y-4">
          {row.issues.length ? (
            <ul className="space-y-1.5">
              {row.issues.map((i, k) => (
                <li key={k}>
                  <IssueLine issue={i} />
                </li>
              ))}
            </ul>
          ) : null}
          <DetailList
            items={[
              ["Outcome", `${OUTCOME_LABEL[row.outcome]}${row.changes.length ? `: ${row.changes.join(", ")}` : ""}`],
              ["As written", `${row.dateText} ${row.timeText}`.trim()],
              ["Minister cell", row.ministerText],
              ["Shown as", row.display],
              ["Title", row.title],
              ["Type", row.type],
              ["Status", row.status],
              ["People", row.people.map((p) => `${[p.title, p.name].filter(Boolean).join(" ")}${p.match === "new" ? " (new to the directory)" : ""}${p.email ? ` · ${p.email}` : ""}${p.phone ? ` · ${p.phone}` : ""}`).join("; ")],
              ["Band", row.band ?? ""],
              ["Backup", row.backup.join(", ")],
              ...row.lineup.map((x): [string, string] => [x.position, x.text]),
            ]}
          />
        </div>
      ) : null}
    </Dialog>
  );
}

function FixDialog({ j, row, onClose }: { j: ProgrammeImport; row: PreviewRow; onClose: () => void }) {
  const p = usePatch(j);
  const [v, setV] = useState({ date: row.dateText, time: row.timeText, minister: row.ministerText });
  const save = async (clear = false) => {
    if (await p.send({ fixes: { [row.id]: clear ? null : { date: v.date, time: v.time, minister: v.minister } } })) onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      subtitle={`${row.sheet}, row ${row.rowNo}`}
      title="Fix this row"
      className="max-w-lg"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          {row.fixed ? (
            <Button variant="ghost" onClick={() => void save(true)} loading={p.busy}>
              Use the file's values
            </Button>
          ) : null}
          <Button onClick={() => void save()} loading={p.busy}>
            Save fix
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {row.issues.filter((i) => i.level === "error").map((i, k) => (
          <IssueLine key={k} issue={i} />
        ))}
        <Field label="Date" htmlFor="fx-date" hint="Like 2026-12-24.">
          <input id="fx-date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} className={inputClass()} />
        </Field>
        <Field label="Time" htmlFor="fx-time" hint="Like 7pm-8pm, 11pm-12midnight or 19:00-20:00.">
          <input id="fx-time" value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} className={inputClass()} />
        </Field>
        <Field label="Minister" htmlFor="fx-min" hint="Several people with / or &. FREE for open, TBC for not decided.">
          <input id="fx-min" value={v.minister} onChange={(e) => setV({ ...v, minister: e.target.value })} className={inputClass()} />
        </Field>
        <p className="text-xs text-muted">The fix is kept with this import only; the file isn't changed.</p>
      </div>
    </Dialog>
  );
}

/* ---------------- 4. confirm */

function ConfirmStep({ j, back }: { j: ProgrammeImport; back: () => void }) {
  const p = usePatch(j);
  const cache = useImportCache();
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [nameErr, setNameErr] = useState<string | null>(null);
  const key = useRef(crypto.randomUUID());
  const mode = j.settings.mode;
  const c = j.counts;
  const tz = j.event.timeZone;
  const commit = async () => {
    setNameErr(null);
    if (mode === "replace" && name.trim().toLowerCase() !== j.event.name.toLowerCase()) {
      setNameErr(`Type ${j.event.name} to confirm.`);
      return;
    }
    if (mode === "replace" && !(await confirm({ title: `Replace the whole schedule of ${j.event.name}?`, body: `${c.removed} slots not in the file are removed, with their people, line-ups and notes. A snapshot is kept, so you can undo it for 30 days.`, confirmLabel: "Replace schedule" }))) return;
    setBusy(true);
    try {
      cache.job(await api.events.commitImport(j.id, { mode, confirmName: name, idempotencyKey: key.current }));
      cache.everything(j.event.id);
      toast.show("Imported. Nothing was published and nobody was messaged.");
    } catch (e) {
      if (e instanceof ApiError && e.fields?.confirmName) setNameErr(e.fields.confirmName[0]!);
      else toast.show(errText(e), { tone: "crit" });
    }
    setBusy(false);
  };
  return (
    <div className="space-y-4">
      <Panel title="How should it go in?">
        <fieldset className="space-y-3">
          <legend className="sr-only">Import mode</legend>
          {(Object.keys(MODE_LABEL) as ImportMode[]).map((m) => (
            <label key={m} className={cn("flex cursor-pointer items-start gap-3 rounded-2xl border p-4", mode === m ? "border-maroon-700 bg-cream-100" : "border-line bg-white")}>
              <input type="radio" name="mode" checked={mode === m} disabled={p.busy} onChange={() => void p.send({ settings: { mode: m } })} className="mt-1 size-4 accent-maroon-700" />
              <span>
                <span className={cn("block font-bold", m === "replace" ? "text-crit" : "text-ink")}>{MODE_LABEL[m]}</span>
                <span className="block text-sm text-muted">{MODE_HINT[m]}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </Panel>
      <Card className="space-y-3 p-5">
        <h2 className="font-display text-lg font-semibold text-maroon-800">What will happen</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
          <li>
            {c.added} {c.added === 1 ? "slot" : "slots"} added, {c.changed} changed{c.unchanged ? `, ${c.unchanged} already the same` : ""}
            {c.skipped ? `, ${c.skipped} left alone` : ""}.
          </li>
          {c.removed ? <li className="font-bold text-crit">{c.removed} slots removed.</li> : null}
          {c.shifts ? <li>{c.shifts} cover shifts.</li> : null}
          {c.errors ? <li>{c.errors} rows with errors are left out. Download them from the preview to fix and import later.</li> : null}
          <li>New ministers are added to the People Directory; musicians and singers are kept as typed names to link later.</li>
          <li>Nothing is published and nobody is messaged. The import can be undone for 30 days.</li>
        </ul>
        {c.removed ? (
          <details className="text-sm">
            <summary className="cursor-pointer font-bold text-maroon-700">The slots that will be removed</summary>
            <ul className="mt-2 max-h-48 space-y-0.5 overflow-auto text-muted">
              {j.removed.map((r) => (
                <li key={r.id}>
                  {zoneRange(r.startsAt, r.endsAt, tz)}
                  {r.display ? ` · ${r.display}` : ""}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {mode === "replace" ? (
          <Field label={`Type ${j.event.name} to replace the whole schedule`} htmlFor="im-name" error={nameErr ?? undefined}>
            <input id="im-name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass(!!nameErr)} autoComplete="off" />
          </Field>
        ) : null}
      </Card>
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={back}>
          Back
        </Button>
        <Button variant={mode === "replace" ? "danger" : "primary"} onClick={() => void commit()} loading={busy || p.busy} disabled={!j.can.edit} disabledReason="Only the event's owner or programme coordinator can import.">
          {mode === "replace" ? "Replace the schedule" : "Import"}
        </Button>
      </div>
    </div>
  );
}

/* ---------------- after commit */

function Result({ j }: { j: ProgrammeImport }) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const toast = useToast();
  const cache = useImportCache();
  const r = j.result;
  const undo = async () => {
    if (!(await confirm({ title: `Undo the import of ${j.fileName}?`, body: "The slots, line-ups and cover shifts it changed go back to how they were before it. Slots it added are removed, and so are people it added who aren't used anywhere else.", confirmLabel: "Undo import" }))) return;
    try {
      cache.job(await api.events.undoImport(j.id, false));
      toast.show("Import undone");
    } catch (e) {
      if (e instanceof ApiError && e.code === "CHANGED_SINCE") {
        const list = e.fields?.changed ?? [];
        if (await confirm({ title: "Some of it was changed since", body: `${e.message}\n\n${list.slice(0, 6).join("\n")}${list.length > 6 ? `\nand ${list.length - 6} more` : ""}`, confirmLabel: "Undo anyway" })) {
          cache.job(await api.events.undoImport(j.id, true));
          toast.show("Import undone");
        }
      } else toast.show(errText(e), { tone: "crit" });
    }
    cache.everything(j.event.id);
  };
  const canUndo = j.status === "committed" && j.can.edit && !!j.undoUntil && Date.parse(j.undoUntil) > Date.now();
  return (
    <Panel
      title={j.status === "undone" ? "Undone" : "Imported"}
      hint={j.status === "undone" ? `Undone ${zoneWhen(j.undoneAt!, j.event.timeZone)}.` : `${zoneWhen(j.committedAt!, j.event.timeZone)} · ${MODE_LABEL[j.committedMode!]}. Nothing was published and nobody was messaged.`}
      actions={
        <>
          <Button size="sm" icon={<Rows3 className="size-4" />} onClick={() => void navigate(`/events/${j.event.id}/programme`)}>
            Open the programme
          </Button>
          {canUndo ? (
            <Button size="sm" variant="danger" icon={<Undo2 className="size-4" />} onClick={() => void undo()}>
              Undo import
            </Button>
          ) : null}
        </>
      }
    >
      {r ? (
        <DetailList
          columns={3}
          items={[
            ["Added", r.added],
            ["Changed", r.changed],
            ["Removed", r.removed],
            ["Cover shifts", r.shifts],
            ["New directory people", r.people],
            ["Rows left out", r.errors],
          ]}
        />
      ) : null}
      {canUndo ? <p className="mt-4 text-xs text-muted">Can be undone until {zoneWhen(j.undoUntil!, j.event.timeZone)}.</p> : null}
    </Panel>
  );
}
