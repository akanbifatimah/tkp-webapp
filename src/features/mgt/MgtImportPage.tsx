import { ArrowLeft, Download, Eye, FileSpreadsheet, FileUp, RotateCcw, Trash2, Upload } from "lucide-react";
import { useMemo, useRef, useState, type DragEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { inputClass, selectClass } from "@/features/admin/parts";
import { errMessage } from "@/features/people/people-queries";
import { download, fileSize, toCsv } from "@/features/welcome/import-files";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatWhen } from "@/lib/time";
import { useMgtImport, useMgtImports, useMgtMutation } from "./mgt-queries";
import { IMPORT_ORDER, IMPORT_TARGETS, STEP_LABEL, type ImportTarget, type MgtImportJob, type MgtImportListItem, type NameMatch, type PreviewRow, type RowStatus } from "./tracker-types";

/**
 * Import the management tracker (review, 18 Dec 2026): the 2027 workbook, or
 * one of its sheets as CSV. Upload, check where each sheet goes, match the
 * names, look over every row, then import. An import can be undone for 30 days.
 */

const STATUS_LABEL: Record<RowStatus, string> = {
  new: "New",
  update: "Update",
  same: "No change",
  error: "Problem",
};
const COUNT_LABEL: Record<RowStatus, string> = {
  new: "new",
  update: "to update",
  same: "no change",
  error: "with a problem",
};
const STATUS_TONE: Record<RowStatus, ChipTone> = {
  new: "ok",
  update: "gold",
  same: "neutral",
  error: "crit",
};
const JOB_LABEL: Record<MgtImportJob["status"], string> = {
  review: "Waiting for you",
  imported: "Imported",
  undone: "Undone",
  discarded: "Discarded",
};
const JOB_TONE: Record<MgtImportJob["status"], ChipTone> = {
  review: "gold",
  imported: "ok",
  undone: "neutral",
  discarded: "neutral",
};
const LANDS_LINK: Partial<Record<ImportTarget, string>> = {
  users: "/people/users",
  facilities: "/mgt/facilities",
  assets: "/mgt/assets",
  kpis: "/mgt/kpis",
  processes: "/mgt/reports/processes",
  weekly: "/mgt/tasks",
  monthly: "/mgt/tasks",
  readiness: "/mgt/tasks",
  keyDates: "/mgt/calendar",
  opChecks: "/mgt/checks",
  actions: "/mgt/checks/actions",
  monitoring: "/mgt/checks/monitoring",
  assetChecks: "/mgt/assets/audit",
};

/** A CSV with the target's columns and one example row; the file name says which sheet it is. */
function templateCsv(t: ImportTarget) {
  const fields = IMPORT_TARGETS[t].fields.filter((f) => !f.key.startsWith("ignored"));
  const all = IMPORT_TARGETS[t].fields;
  return toCsv([fields.map((f) => f.label), fields.map((f) => IMPORT_TARGETS[t].example[all.indexOf(f)] ?? "")]);
}

/* ======================================================================== the start page */

export function MgtImportsPage() {
  const q = useMgtImports();
  return (
    <div className="space-y-6">
      <PageHeader title="Import the Management Tracker" />
      <StartPanel />
      <Templates />
      {q.isError ? <ErrorBanner>{q.error.message}</ErrorBanner> : q.data ? <History items={q.data.items} /> : <Skeleton className="h-24" />}
    </div>
  );
}

function StartPanel() {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const toast = useToast();
  const upload = useMgtMutation((file: File) => api.mgt.uploadImport(file));
  const send = (file: File | undefined) => {
    if (!file) return;
    upload.mutate(file, {
      onSuccess: (job) => navigate(`/mgt/import/${job.id}`),
      onError: (e) => toast.show(errMessage(e), { tone: "crit" }),
    });
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    send(e.dataTransfer.files[0]);
  };
  return (
    <Card>
      <h2 className="font-display text-xl font-semibold text-maroon-900">New import</h2>
      <p className="mt-1 text-sm text-muted">Upload the whole tracker workbook, or one sheet saved as CSV. Nothing changes until you check the rows and choose Import.</p>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn("mt-4 grid place-items-center gap-3 rounded-2xl border-2 border-dashed px-4 py-8 text-center", over ? "border-maroon-600 bg-maroon-100/40" : "border-line bg-cream-50")}
      >
        <FileUp className="size-8 text-maroon-700" aria-hidden />
        <p className="text-sm text-ink">Drop TKP_2027_Management_Tracker_Master.xlsx here, or</p>
        <Button icon={<FileSpreadsheet className="size-4" />} loading={upload.isPending} onClick={() => input.current?.click()}>
          Choose a file
        </Button>
        <input
          ref={input}
          type="file"
          accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          className="sr-only"
          aria-label="Tracker file"
          onChange={(e) => {
            send(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <p className="text-xs text-muted">.xlsx or .csv, up to 10 MB. A CSV's file name says which sheet it is, such as “Weekly tracker.csv”.</p>
      </div>
    </Card>
  );
}

function Templates() {
  return (
    <Card>
      <h2 className="font-display text-xl font-semibold text-maroon-900">Templates and import order</h2>
      <p className="mt-1 text-sm text-muted">
        The tracker workbook already has these columns. For Users, Facilities, Assets and asset check results, add a sheet with these names, or download a template.
      </p>
      <div className="mt-4 space-y-5">
        {([1, 2, 3] as const).map((step) => (
          <section key={step}>
            <h3 className="text-sm font-bold text-ink">
              {step}. {STEP_LABEL[step]}
            </h3>
            <ul className="mt-2 divide-y divide-line rounded-2xl border border-line bg-white">
              {IMPORT_ORDER.filter((t) => IMPORT_TARGETS[t].step === step).map((t) => (
                <li key={t} className="flex flex-wrap items-start gap-x-4 gap-y-2 p-3 sm:p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-ink">{IMPORT_TARGETS[t].label}</p>
                    <p className="text-xs text-muted">{IMPORT_TARGETS[t].lands}</p>
                    <p className="mt-1 text-xs text-ink">
                      {IMPORT_TARGETS[t].fields
                        .filter((f) => !f.key.startsWith("ignored"))
                        .map((f) => (f.required ? `${f.label}*` : f.label))
                        .join(" · ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-maroon-700 hover:underline"
                    onClick={() => download(`${IMPORT_TARGETS[t].label}.csv`, templateCsv(t))}
                  >
                    <Download className="size-4" aria-hidden />
                    Template
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="text-xs text-muted">* Needed on every row. KPI scores are worked out by TKP Hub, so the Score % column is not imported.</p>
      </div>
    </Card>
  );
}

function UndoButton({ id, fileName, until, icon }: { id: string; fileName: string; until: string | null; icon?: boolean }) {
  const confirm = useConfirm();
  const toast = useToast();
  const undo = useMgtMutation(() => api.mgt.undoImport(id));
  const run = async () => {
    const ok = await confirm({
      title: `Undo the import of ${fileName}?`,
      body: "Everything it added is removed and everything it changed goes back to how it was, including tasks, checks and KPIs people have updated since. People it invited who haven't signed in yet are removed.",
      confirmLabel: "Undo import",
    });
    if (ok)
      undo.mutate(undefined, {
        onSuccess: () => toast.show(`${fileName}: import undone`),
      });
  };
  if (icon) return <RowAction label="Undo import" icon={<RotateCcw />} tone="danger" onClick={() => void run()} />;
  return (
    <Button variant="ghost" icon={<RotateCcw className="size-4" />} loading={undo.isPending} onClick={() => void run()}>
      Undo import{until ? ` (until ${formatWhen(until)})` : ""}
    </Button>
  );
}

function History({ items }: { items: MgtImportListItem[] }) {
  const columns: Column<MgtImportListItem>[] = [
    {
      id: "file",
      header: "File",
      value: (i) => i.fileName,
      cell: (i) => <span className="font-bold text-ink">{i.fileName}</span>,
    },
    {
      id: "when",
      header: "Uploaded",
      value: (i) => i.createdAt,
      cell: (i) => formatWhen(i.createdAt),
      hideBelow: "md",
      className: "whitespace-nowrap",
    },
    {
      id: "by",
      header: "By",
      value: (i) => i.createdBy,
      cell: (i) => i.createdBy,
      hideBelow: "lg",
    },
    {
      id: "rows",
      header: "Rows",
      value: (i) => (i.result ? i.result.created + i.result.updated : i.counts.new + i.counts.update),
      cell: (i) => (i.result ? `${i.result.created} added, ${i.result.updated} updated` : `${i.counts.new + i.counts.update} to import`),
      hideBelow: "md",
    },
    {
      id: "status",
      header: "Status",
      value: (i) => JOB_LABEL[i.status],
      cell: (i) => <Chip tone={JOB_TONE[i.status]}>{JOB_LABEL[i.status]}</Chip>,
    },
  ];
  return (
    <DataTable
      title="Imports"
      rows={items}
      columns={columns}
      rowKey={(i) => i.id}
      itemLabel={["import", "imports"]}
      exportName="tkp-tracker-imports"
      printTitle="Management tracker imports"
      numbered
      initialSort={{ id: "when", dir: "desc" }}
      empty={
        <EmptyState icon={<Upload />} title="No imports yet">
          Upload the tracker to fill TKP Hub with this year's plan.
        </EmptyState>
      }
      rowActions={(i) => (
        <>
          <RowAction label={i.status === "review" ? "Continue" : "View"} icon={<Eye />} to={`/mgt/import/${i.id}`} />
          {i.canUndo ? <UndoButton id={i.id} fileName={i.fileName} until={i.undoUntil} icon /> : null}
        </>
      )}
    />
  );
}

/* ======================================================================== one import */

export function MgtImportJobPage() {
  const { id } = useParams();
  const q = useMgtImport(id);
  const job = q.data;
  if (q.isPending) return <Skeleton className="h-96" />;
  if (!job)
    return (
      <EmptyState icon={<FileSpreadsheet className="size-6" />} title="This import isn't here">
        It may have been discarded.{" "}
        <Link to="/mgt/import" className="font-semibold text-maroon-700 underline">
          Back to imports
        </Link>
      </EmptyState>
    );
  return (
    <div className="space-y-6">
      <PageHeader
        title={job.fileName}
        meta={`${fileSize(job.fileSize)} · uploaded ${formatWhen(job.createdAt)} by ${job.createdBy}`}
        actions={
          <>
            <Link to="/mgt/import" className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-bold text-ink hover:border-maroon-200">
              <ArrowLeft className="size-4" aria-hidden />
              All imports
            </Link>
            {job.status === "review" ? <DiscardButton job={job} /> : null}
            {job.canUndo ? <UndoButton id={job.id} fileName={job.fileName} until={job.undoUntil} /> : null}
          </>
        }
      />
      {job.status === "review" ? <Review job={job} /> : <Result job={job} />}
    </div>
  );
}

function DiscardButton({ job }: { job: MgtImportJob }) {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const toast = useToast();
  const discard = useMgtMutation(() => api.mgt.discardImport(job.id));
  return (
    <Button
      variant="ghost"
      icon={<Trash2 className="size-4" />}
      loading={discard.isPending}
      onClick={async () => {
        const ok = await confirm({
          title: `Discard the import of ${job.fileName}?`,
          body: "The uploaded file and the matches you made here are deleted. Nothing was imported, so nothing in TKP Hub changes.",
          confirmLabel: "Discard import",
        });
        if (ok)
          discard.mutate(undefined, {
            onSuccess: () => (toast.show(`${job.fileName} discarded`), navigate("/mgt/import")),
          });
      }}
    >
      Discard
    </Button>
  );
}

function Result({ job }: { job: MgtImportJob }) {
  if (job.status === "undone")
    return (
      <Card>
        <p className="font-bold text-ink">This import was undone {job.undoneAt ? formatWhen(job.undoneAt) : ""}.</p>
        <p className="mt-1 text-sm text-muted">What it added was removed and what it changed went back. Upload the file again to import it again.</p>
      </Card>
    );
  const r = job.result;
  if (!r) return null;
  return (
    <Card>
      <h2 className="font-display text-xl font-semibold text-maroon-900">
        {r.created.toLocaleString()} added, {r.updated.toLocaleString()} updated
      </h2>
      <p className="mt-1 text-sm text-muted">
        Imported {job.importedAt ? formatWhen(job.importedAt) : ""}. {r.skipped ? `${r.skipped.toLocaleString()} rows were already in TKP Hub. ` : ""}
        {r.problems ? `${r.problems.toLocaleString()} rows with a problem were left out.` : ""}
      </p>
      <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-white">
        {r.byTarget.map((t) => (
          <li key={t.target} className="flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4">
            <span className="font-bold text-ink">{IMPORT_TARGETS[t.target].label}</span>
            <span className="text-sm text-muted">
              {t.created} added, {t.updated} updated
            </span>
            {LANDS_LINK[t.target] ? (
              <Link to={LANDS_LINK[t.target]!} className="text-sm font-semibold text-maroon-700 hover:underline">
                Open
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Review({ job }: { job: MgtImportJob }) {
  const confirm = useConfirm();
  const toast = useToast();
  const patch = useMgtMutation((body: Parameters<typeof api.mgt.patchImport>[1]) => api.mgt.patchImport(job.id, body));
  const commit = useMgtMutation(() => api.mgt.commitImport(job.id));
  const [year, setYear] = useState(String(job.year));
  const going = job.counts.new + job.counts.update;

  const run = async () => {
    const ok = await confirm({
      title: `Import ${going.toLocaleString()} rows?`,
      body: (
        <span className="block space-y-2">
          <span className="block">
            {job.counts.new.toLocaleString()} new and {job.counts.update.toLocaleString()} updated, in this order: Users, Facilities, Assets, KPIs and the Process Register; then tasks and the
            calendar; then checks.
          </span>
          {job.counts.error ? (
            <span className="block font-semibold text-crit">{job.counts.error.toLocaleString()} rows with a problem are left out. Fix them in the file and import it again to add them.</span>
          ) : null}
          <span className="block">You can undo this import for 30 days.</span>
        </span>
      ),
      confirmLabel: `Import ${going.toLocaleString()} rows`,
      destructive: false,
    });
    if (ok)
      commit.mutate(undefined, {
        onSuccess: (j) => toast.show(`${(j.result?.created ?? 0).toLocaleString()} added, ${(j.result?.updated ?? 0).toLocaleString()} updated`),
      });
  };

  return (
    <>
      <Card className="flex flex-wrap items-end gap-4">
        <label className="block">
          <span className="mb-1.5 block text-sm font-bold text-ink">The tracker's year</span>
          <input
            inputMode="numeric"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            onBlur={() => Number(year) !== job.year && patch.mutate({ year: Number(year) })}
            className={cn(inputClass(), "w-28")}
          />
        </label>
        <p className="max-w-xl flex-1 text-sm text-muted">Months with no year (Monthly tracker) and repeats (Key dates) fall in this year.</p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(STATUS_LABEL) as RowStatus[])
            .filter((s) => job.counts[s] > 0)
            .map((s) => (
              <Chip key={s} tone={STATUS_TONE[s]}>
                {job.counts[s].toLocaleString()} {COUNT_LABEL[s]}
              </Chip>
            ))}
        </div>
        <Button icon={<Upload className="size-4" />} loading={commit.isPending} disabled={!going} onClick={() => void run()}>
          Import {going.toLocaleString()} rows
        </Button>
      </Card>
      <SheetsTable job={job} onChange={(sheet, target) => patch.mutate({ sheets: [{ sheet, target }] })} busy={patch.isPending} />
      <NamesTable job={job} onChange={(n, match) => patch.mutate({ names: [{ kind: n.kind, text: n.text, match }] })} />
      <RowsTable job={job} />
    </>
  );
}

function SheetsTable({ job, onChange, busy }: { job: MgtImportJob; onChange: (sheet: string, target: ImportTarget | null) => void; busy: boolean }) {
  const columns: Column<MgtImportJob["sheets"][number]>[] = [
    {
      id: "sheet",
      header: "Sheet",
      value: (s) => s.sheet,
      cell: (s) => <span className="font-bold text-ink">{s.sheet}</span>,
    },
    {
      id: "rows",
      header: "Rows",
      value: (s) => s.rows,
      cell: (s) => s.rows,
      align: "right",
      hideBelow: "md",
    },
    {
      id: "target",
      header: "Goes to",
      value: (s) => (s.target ? IMPORT_TARGETS[s.target].label : "Left out"),
      cell: (s) => (
        <select
          aria-label={`Where ${s.sheet} goes`}
          disabled={busy}
          value={s.target ?? ""}
          onChange={(e) => onChange(s.sheet, (e.target.value || null) as ImportTarget | null)}
          className={cn(selectClass(!!s.target), "min-w-52")}
        >
          <option value="">Leave out</option>
          {IMPORT_ORDER.map((t) => (
            <option key={t} value={t}>
              {IMPORT_TARGETS[t].label}
            </option>
          ))}
        </select>
      ),
    },
    {
      id: "note",
      header: "Notes",
      value: (s) => (s.missing.length ? `Missing ${s.missing.join(", ")}` : (s.reason ?? "")),
      cell: (s) =>
        s.missing.length ? (
          <span className="font-semibold text-crit">This sheet has no {s.missing.join(", ")} column, so its rows can't be imported.</span>
        ) : (
          <span className="text-muted">{s.reason ?? (s.target ? IMPORT_TARGETS[s.target].lands : "")}</span>
        ),
      hideBelow: "lg",
    },
  ];
  return (
    <DataTable
      title="Sheets"
      rows={job.sheets}
      columns={columns}
      rowKey={(s) => s.sheet}
      itemLabel={["sheet", "sheets"]}
      exportName="tkp-import-sheets"
      printTitle={`${job.fileName}: sheets`}
      numbered
      defaultPageSize={50}
    />
  );
}

const KIND_LABEL: Record<NameMatch["kind"], string> = {
  person: "Person",
  department: "Department",
  facility: "Facility",
};

function NamesTable({ job, onChange }: { job: MgtImportJob; onChange: (n: NameMatch, match: string | null) => void }) {
  if (!job.names.length) return null;
  const o = job.options;
  const columns: Column<NameMatch>[] = [
    {
      id: "text",
      header: "In the file",
      value: (n) => n.text,
      cell: (n) => <span className="font-bold text-ink">{n.text}</span>,
    },
    {
      id: "kind",
      header: "Is a",
      value: (n) => KIND_LABEL[n.kind],
      cell: (n) => KIND_LABEL[n.kind],
      hideBelow: "md",
    },
    {
      id: "uses",
      header: "Rows",
      value: (n) => n.uses,
      cell: (n) => n.uses,
      align: "right",
      hideBelow: "md",
    },
    {
      id: "match",
      header: "In TKP Hub",
      value: (n) => n.match ?? "",
      sortable: false,
      cell: (n) => (
        <select aria-label={`What ${n.text} is in TKP Hub`} value={n.match ?? ""} onChange={(e) => onChange(n, e.target.value || null)} className={cn(selectClass(!!n.match), "min-w-64")}>
          {n.kind === "person" ? (
            <>
              <option value="">Keep as written (no one assigned)</option>
              {o.newUsers.length ? (
                <optgroup label="New users in this file">
                  {o.newUsers.map((u) => (
                    <option key={u.value} value={u.value}>
                      {u.label}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              <optgroup label="People on TKP Hub">
                {o.people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            </>
          ) : n.kind === "department" ? (
            <>
              <option value="">No department</option>
              {o.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </>
          ) : (
            <>
              <option value="new">Add {n.text} as a new facility</option>
              {o.facilities.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </>
          )}
        </select>
      ),
    },
  ];
  return (
    <DataTable
      title="Names to match"
      note="Owners, departments and places as the file writes them. Match each to someone or something on TKP Hub; a person kept as written shows on the task with no one assigned."
      rows={job.names}
      columns={columns}
      rowKey={(n) => `${n.kind}:${n.text}`}
      itemLabel={["name", "names"]}
      exportName="tkp-import-names"
      printTitle={`${job.fileName}: names`}
      numbered
    />
  );
}

function RowsTable({ job }: { job: MgtImportJob }) {
  const [status, setStatus] = useState<RowStatus | "">(job.counts.error ? "error" : "");
  const [target, setTarget] = useState<ImportTarget | "">("");
  const [viewing, setViewing] = useState<PreviewRow | null>(null);
  const rows = useMemo(() => job.rows.filter((r) => (!status || r.status === status) && (!target || r.target === target)), [job.rows, status, target]);
  const columns: Column<PreviewRow>[] = [
    {
      id: "where",
      header: "Row",
      value: (r) => `${r.sheet} ${r.rowNo}`,
      cell: (r) => (
        <span className="whitespace-nowrap text-muted">
          {r.sheet}, row {r.rowNo}
        </span>
      ),
      hideBelow: "lg",
    },
    {
      id: "target",
      header: "Goes to",
      value: (r) => IMPORT_TARGETS[r.target].label,
      cell: (r) => IMPORT_TARGETS[r.target].label,
      hideBelow: "md",
    },
    {
      id: "label",
      header: "Item",
      value: (r) => r.label,
      cell: (r) => <span className="line-clamp-2 font-semibold text-ink">{r.label}</span>,
    },
    {
      id: "status",
      header: "Status",
      value: (r) => STATUS_LABEL[r.status],
      cell: (r) => <Chip tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Chip>,
    },
    {
      id: "message",
      header: "Note",
      value: (r) => r.message,
      cell: (r) => <span className={cn(r.status === "error" ? "font-semibold text-crit" : "text-muted")}>{r.message}</span>,
      hideBelow: "xl",
    },
  ];
  return (
    <>
      <div className="grid auto-rows-fr gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {job.byTarget.map((t) => (
          <button
            key={t.target}
            type="button"
            aria-pressed={target === t.target}
            onClick={() => setTarget(target === t.target ? "" : t.target)}
            className={cn(
              "flex h-full cursor-pointer flex-col gap-1 rounded-2xl border bg-white p-4 text-left hover:border-maroon-200",
              target === t.target ? "border-maroon-600 ring-4 ring-maroon-600/10" : "border-line",
            )}
          >
            <span className="font-bold text-ink">{IMPORT_TARGETS[t.target].label}</span>
            <span className="text-xs text-muted">
              {t.counts.new} new · {t.counts.update} to update · {t.counts.same} no change
              {t.counts.error ? ` · ${t.counts.error} problem${t.counts.error === 1 ? "" : "s"}` : ""}
            </span>
          </button>
        ))}
      </div>
      <DataTable
        title="Rows"
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        itemLabel={["row", "rows"]}
        exportName="tkp-import-rows"
        printTitle={`${job.fileName}: rows`}
        numbered
        toolbar={
          <>
            <label className="block">
              <span className="sr-only">Status</span>
              <select value={status} onChange={(e) => setStatus(e.target.value as RowStatus | "")} className={cn(selectClass(!!status), "h-10")}>
                <option value="">Every status</option>
                {(Object.keys(STATUS_LABEL) as RowStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]} ({job.counts[s].toLocaleString()})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="sr-only">Goes to</span>
              <select value={target} onChange={(e) => setTarget(e.target.value as ImportTarget | "")} className={cn(selectClass(!!target), "h-10")}>
                <option value="">Everything</option>
                {job.byTarget.map((t) => (
                  <option key={t.target} value={t.target}>
                    {IMPORT_TARGETS[t.target].label}
                  </option>
                ))}
              </select>
            </label>
          </>
        }
        empty={<EmptyState title="No rows here">Change the filters to see more.</EmptyState>}
        rowActions={(r) => <RowAction label="View" icon={<Eye />} onClick={() => setViewing(r)} />}
      />
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.label ?? ""} className="max-w-2xl">
        {viewing ? (
          <div className="space-y-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <Chip tone={STATUS_TONE[viewing.status]}>{STATUS_LABEL[viewing.status]}</Chip>
              <span className={cn("text-sm", viewing.status === "error" ? "font-semibold text-crit" : "text-muted")}>{viewing.message}</span>
            </div>
            <DetailList items={[["Sheet", `${viewing.sheet}, row ${viewing.rowNo}`], ["Goes to", IMPORT_TARGETS[viewing.target].lands], ...viewing.detail]} />
          </div>
        ) : null}
      </Dialog>
    </>
  );
}
