import { Building2, ClipboardCheck, Eye, Gauge, ListChecks, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column, type DetailItem } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { fieldError, useDepartments } from "@/features/people/people-queries";
import { PillTabs } from "@/features/people/parts";
import { useAuth } from "@/features/auth/auth";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useChecks, useFacilities, useKpis, useMgtMutation, useProcesses } from "./mgt-queries";
import { textareaClass } from "./parts";
import {
  FACILITY_TYPES,
  KPI_RULE_HINT,
  quarterSummary,
  SCORECARD_LABEL,
  SCORECARDS,
  TRACK_STATUS_LABEL,
  TRACK_STATUSES,
  type ActionForm,
  type ActionItem,
  type Facility,
  type Kpi,
  type MonitoringItem,
  type OpCheck,
  type ProcessForm,
  type ProcessItem,
  type Scorecard,
  type TrackStatus,
} from "./tracker-types";

/**
 * The 2027 management tracker in TKP Hub (review, 18 Dec 2026): Facilities,
 * KPIs, Checks and Monitoring, and the Process Register. Each list can be
 * filled from the tracker workbook on Import.
 */

const TRACK_TONE: Record<TrackStatus, ChipTone> = {
  not_started: "neutral",
  in_progress: "gold",
  complete: "ok",
  blocked: "crit",
  na: "neutral",
};
export const TrackChip = ({ s }: { s: TrackStatus }) => <Chip tone={TRACK_TONE[s]}>{TRACK_STATUS_LABEL[s]}</Chip>;
const fmtDay = (d: string | null) =>
  d
    ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      })
    : "";
const ImportLink = () => {
  const { has } = useAuth();
  if (!has("mgt.import")) return null;
  return (
    <Link to="/mgt/import" className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-bold text-ink hover:border-maroon-200">
      <Upload className="size-4" aria-hidden />
      Import from the tracker
    </Link>
  );
};

function StatusSelect({ id, value, onChange }: { id: string; value: TrackStatus; onChange: (s: TrackStatus) => void }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value as TrackStatus)} className={selectClass()}>
      {TRACK_STATUSES.map((s) => (
        <option key={s} value={s}>
          {TRACK_STATUS_LABEL[s]}
        </option>
      ))}
    </select>
  );
}

function ViewDialog({ title, items, onClose }: { title: string; items: DetailItem[] | null; onClose: () => void }) {
  return (
    <Dialog open={!!items} onClose={onClose} title={title} className="max-w-2xl">
      {items ? (
        <div className="p-5 sm:p-6">
          <DetailList items={items} />
        </div>
      ) : null}
    </Dialog>
  );
}

/* ======================================================================== Facilities */

export function FacilitiesPage() {
  const list = useFacilities();
  const confirm = useConfirm();
  const toast = useToast();
  const [editing, setEditing] = useState<Facility | "new" | null>(null);
  const [viewing, setViewing] = useState<Facility | null>(null);
  const del = useMgtMutation((f: Facility) => api.mgt.deleteFacility(f.id));
  if (list.isError) return <ErrorBanner>{list.error.message}</ErrorBanner>;
  if (!list.data) return <Skeleton className="h-96 w-full" />;
  const canEdit = list.data.canEdit;

  const remove = async (f: Facility) => {
    const ok = await confirm({
      title: `Delete ${f.name}?`,
      body: f.assets
        ? `${f.assets} ${f.assets === 1 ? "asset is" : "assets are"} recorded here. Move ${f.assets === 1 ? "it" : "them"} to another facility first.`
        : `${f.name} comes off the Facilities list and the “To where” list for moving assets.`,
      confirmLabel: "Delete facility",
    });
    if (ok) del.mutate(f, { onSuccess: () => toast.show(`${f.name} deleted`) });
  };

  const columns: Column<Facility>[] = [
    {
      id: "name",
      header: "Facility",
      value: (f) => f.name,
      cell: (f) => <span className="font-bold text-ink">{f.name}</span>,
    },
    {
      id: "type",
      header: "Type",
      value: (f) => f.type,
      cell: (f) => f.type,
      hideBelow: "md",
    },
    {
      id: "dept",
      header: "Department",
      value: (f) => f.departmentName ?? "",
      cell: (f) => f.departmentName ?? <span className="text-muted">—</span>,
      hideBelow: "lg",
    },
    {
      id: "assets",
      header: "Assets",
      value: (f) => f.assets,
      cell: (f) => f.assets,
      align: "right",
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Facilities" actions={<ImportLink />} />
      <DataTable
        rows={list.data.items}
        columns={columns}
        rowKey={(f) => f.id}
        itemLabel={["facility", "facilities"]}
        exportName="tkp-facilities"
        printTitle="Facilities"
        numbered
        actions={
          canEdit ? (
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
              Add facility
            </Button>
          ) : null
        }
        empty={
          <EmptyState icon={<Building2 />} title="No facilities yet">
            Add the church's rooms and grounds, or import them from the tracker.
          </EmptyState>
        }
        rowActions={(f) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(f)} />
            {canEdit ? <RowAction label="Edit" icon={<Pencil />} onClick={() => setEditing(f)} /> : null}
            {canEdit ? <RowAction label="Delete" icon={<Trash2 />} tone="danger" onClick={() => void remove(f)} /> : null}
          </>
        )}
      />
      <ViewDialog
        title={viewing?.name ?? ""}
        onClose={() => setViewing(null)}
        items={
          viewing
            ? [
                ["Type", viewing.type],
                ["Department", viewing.departmentName],
                ["Assets here", String(viewing.assets)],
                ["Added", fmtDay(viewing.createdAt.slice(0, 10))],
              ]
            : null
        }
      />
      {editing ? <FacilityDialog f={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function FacilityDialog({ f, onClose }: { f: Facility | null; onClose: () => void }) {
  const toast = useToast();
  const depts = useDepartments();
  const [form, setForm] = useState({
    name: f?.name ?? "",
    type: f?.type ?? "Other",
    departmentId: f?.departmentId ?? "",
  });
  const body = () => ({ ...form, departmentId: form.departmentId || null });
  const save = useMgtMutation(() => (f ? api.mgt.updateFacility(f.id, body()) : api.mgt.createFacility(body())));
  const err = (k: string) => fieldError(save.error, k);
  return (
    <Dialog
      open
      onClose={onClose}
      title={f ? `Edit ${f.name}` : "Add facility"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: () => (toast.show(f ? "Facility saved" : "Facility added"), onClose()),
              })
            }
          >
            {f ? "Save facility" : "Add facility"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Facility name" htmlFor="fa-name" error={err("name")} className="sm:col-span-2" hint={f?.assets ? "Renaming moves its assets and incidents to the new name." : undefined}>
          <input id="fa-name" data-autofocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass(!!err("name"))} />
        </Field>
        <Field label="Type" htmlFor="fa-type">
          <select id="fa-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={selectClass()}>
            {[...new Set([...FACILITY_TYPES, form.type])].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Department" htmlFor="fa-dept" error={err("departmentId")}>
          <select id="fa-dept" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className={selectClass()}>
            <option value="">No department</option>
            {(depts.data?.items ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </Dialog>
  );
}

/* ======================================================================== KPIs */

export function KpisPage() {
  const list = useKpis();
  const [card, setCard] = useState<Scorecard>("coo");
  const [quarter, setQuarter] = useState<number | "all">("all");
  const [editing, setEditing] = useState<Kpi | null>(null);
  const [viewing, setViewing] = useState<Kpi | null>(null);
  const items = useMemo(() => (list.data?.items ?? []).filter((k) => k.scorecard === card), [list.data, card]);
  if (list.isError) return <ErrorBanner>{list.error.message}</ErrorBanner>;
  if (!list.data) return <Skeleton className="h-96 w-full" />;
  const rows = quarter === "all" ? items : items.filter((k) => k.quarter === quarter);

  const columns: Column<Kpi>[] = [
    {
      id: "kra",
      header: "KRA",
      value: (k) => k.kra,
      cell: (k) => <span className="font-bold text-ink">{k.kra}</span>,
      className: "whitespace-nowrap",
    },
    {
      id: "indicator",
      header: "Indicator",
      value: (k) => k.indicator,
      cell: (k) => <span className="line-clamp-2">{k.indicator}</span>,
    },
    {
      id: "q",
      header: "Quarter",
      value: (k) => k.quarter,
      cell: (k) => `Q${k.quarter}`,
      hideBelow: "md",
    },
    {
      id: "target",
      header: "Target",
      value: (k) => k.target,
      cell: (k) => k.target,
      hideBelow: "lg",
    },
    {
      id: "actual",
      header: "Actual",
      value: (k) => k.actual,
      cell: (k) => (k.actual === null ? <span className="text-muted">—</span> : k.actual),
      hideBelow: "md",
      align: "right",
    },
    {
      id: "score",
      header: "Score %",
      value: (k) => k.score,
      cell: (k) => (k.score === null ? <span className="text-xs text-muted">{k.scoreNote}</span> : <Chip tone={k.score >= 80 ? "ok" : k.score >= 50 ? "gold" : "crit"}>{k.score}</Chip>),
      align: "right",
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="KPIs" actions={<ImportLink />} />
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Scorecard">
        {SCORECARDS.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={card === s}
            onClick={() => setCard(s)}
            className={cn(
              "h-9 cursor-pointer rounded-full border px-4 text-sm font-bold",
              card === s ? "border-maroon-700 bg-maroon-700 text-cream-50" : "border-line bg-white text-ink hover:border-maroon-200",
            )}
          >
            {SCORECARD_LABEL[s]}
          </button>
        ))}
      </div>
      <div className="grid auto-rows-fr gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((q) => {
          const s = quarterSummary(items, q);
          return (
            <button
              key={q}
              type="button"
              aria-pressed={quarter === q}
              onClick={() => setQuarter(quarter === q ? "all" : q)}
              className={cn(
                "flex h-full cursor-pointer flex-col gap-1 rounded-2xl border bg-white p-4 text-left hover:border-maroon-200",
                quarter === q ? "border-maroon-600 ring-4 ring-maroon-600/10" : "border-line",
              )}
            >
              <span className="text-sm font-bold text-muted">Quarter {q}</span>
              <span className="font-display text-3xl font-bold text-maroon-900">{s.weighted === null ? "—" : `${s.weighted}%`}</span>
              <span className="text-xs text-muted">
                {s.total ? `${s.scored} of ${s.total} indicators scored` : "No indicators"}
                {s.weighted === null && s.total ? "; the score shows once all are in" : ""}
              </span>
            </button>
          );
        })}
      </div>
      <DataTable
        title={`${SCORECARD_LABEL[card]} scorecard${quarter === "all" ? "" : `, Q${quarter}`}`}
        rows={rows}
        columns={columns}
        rowKey={(k) => k.id}
        itemLabel={["indicator", "indicators"]}
        exportName={`tkp-kpis-${card}`}
        printTitle={`${SCORECARD_LABEL[card]} KPIs`}
        numbered
        empty={
          <EmptyState icon={<Gauge />} title="No indicators yet">
            Import the KPI sheets from the 2027 tracker.
          </EmptyState>
        }
        rowActions={(k) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(k)} />
            {list.data.canEdit ? <RowAction label="Enter actual" icon={<Pencil />} onClick={() => setEditing(k)} /> : null}
          </>
        )}
      />
      <ViewDialog
        title={viewing ? `${viewing.kra}: ${viewing.indicator}` : ""}
        onClose={() => setViewing(null)}
        items={
          viewing
            ? [
                ["Scorecard", SCORECARD_LABEL[viewing.scorecard]],
                ["Result area", viewing.resultArea],
                ["Weight %", viewing.weight === null ? "" : String(viewing.weight)],
                ["Quarter", `Q${viewing.quarter}`],
                ["Official target", viewing.target],
                ["Rule", KPI_RULE_HINT[viewing.rule]],
                ["Numeric target", viewing.numericTarget === null ? "" : String(viewing.numericTarget)],
                ["Actual", viewing.actual === null ? "" : String(viewing.actual)],
                ["Evidence", viewing.evidence],
                ["Approved override", viewing.override === null ? "" : String(viewing.override)],
                ["Score %", viewing.score === null ? viewing.scoreNote : `${viewing.score} (${viewing.scoreNote})`],
                ["Corrective action", viewing.corrective],
                ["Source", viewing.source],
              ]
            : null
        }
      />
      {editing ? <KpiDialog k={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function KpiDialog({ k, onClose }: { k: Kpi; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    actual: k.actual === null ? "" : String(k.actual),
    evidence: k.evidence,
    override: k.override === null ? "" : String(k.override),
    corrective: k.corrective,
  });
  const save = useMgtMutation(() =>
    api.mgt.updateKpi(k.id, {
      actual: f.actual.trim() === "" ? null : Number(f.actual),
      evidence: f.evidence,
      override: f.override.trim() === "" ? null : Number(f.override),
      corrective: f.corrective,
    }),
  );
  const err = (x: string) => fieldError(save.error, x);
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${k.kra}: ${k.indicator}`}
      subtitle={`Q${k.quarter} · target ${k.target || "—"} · ${KPI_RULE_HINT[k.rule]}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: (r) => (toast.show(r.score === null ? "Saved" : `Saved: score ${r.score}%`), onClose()),
              })
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Actual" htmlFor="kp-actual" error={err("actual")} hint={k.rule === "Milestone" ? "The acceptance score, 0 to 100." : "A number; 85 for 85%."}>
          <input id="kp-actual" data-autofocus inputMode="decimal" value={f.actual} onChange={(e) => setF({ ...f, actual: e.target.value })} className={inputClass(!!err("actual"))} />
        </Field>
        <Field label="Approved override" htmlFor="kp-ovr" error={err("override")} hint="Only with approval. A score from 0 to 100.">
          <input id="kp-ovr" inputMode="decimal" value={f.override} onChange={(e) => setF({ ...f, override: e.target.value })} className={inputClass(!!err("override"))} />
        </Field>
        <Field label="Evidence reference" htmlFor="kp-ev" error={err("evidence")} className="sm:col-span-2">
          <input id="kp-ev" value={f.evidence} onChange={(e) => setF({ ...f, evidence: e.target.value })} className={inputClass(!!err("evidence"))} />
        </Field>
        <Field label="Corrective action" htmlFor="kp-ca" className="sm:col-span-2">
          <textarea id="kp-ca" rows={3} value={f.corrective} onChange={(e) => setF({ ...f, corrective: e.target.value })} className={textareaClass} />
        </Field>
      </div>
    </Dialog>
  );
}

/* ======================================================================== Checks and Monitoring */

export function ChecksPage({ tab }: { tab: "operational" | "monitoring" | "actions" }) {
  const list = useChecks();
  return (
    <div className="space-y-5">
      <PageHeader title="Checks and Monitoring" actions={<ImportLink />} />
      <PillTabs
        label="Checks and Monitoring"
        tabs={[
          {
            to: "/mgt/checks",
            label: "Operational checks",
            end: true,
            count: list.data?.opChecks.length,
          },
          {
            to: "/mgt/checks/monitoring",
            label: "Monitoring",
            count: list.data?.monitoring.length,
          },
          {
            to: "/mgt/checks/actions",
            label: "Action log",
            count: list.data?.actions.length,
          },
        ]}
      />
      {list.isError ? (
        <ErrorBanner>{list.error.message}</ErrorBanner>
      ) : !list.data ? (
        <Skeleton className="h-96 w-full" />
      ) : tab === "operational" ? (
        <OpChecksTab rows={list.data.opChecks} canEdit={list.data.canEdit} />
      ) : tab === "monitoring" ? (
        <MonitoringTab rows={list.data.monitoring} canEdit={list.data.canEdit} />
      ) : (
        <ActionsTab rows={list.data.actions} canEdit={list.data.canEdit} people={list.data.people} />
      )}
    </div>
  );
}

const today = () => new Date().toISOString().slice(0, 10);

function OpChecksTab({ rows, canEdit }: { rows: OpCheck[]; canEdit: boolean }) {
  const [category, setCategory] = useState("");
  const [editing, setEditing] = useState<OpCheck | null>(null);
  const [viewing, setViewing] = useState<OpCheck | null>(null);
  const categories = [...new Set(rows.map((r) => r.category))].sort();
  const shown = category ? rows.filter((r) => r.category === category) : rows;
  const overdue = (c: OpCheck) => c.status !== "complete" && c.status !== "na" && c.dueDate < today();
  const columns: Column<OpCheck>[] = [
    {
      id: "due",
      header: "Due",
      value: (c) => c.dueDate,
      cell: (c) => <span className={cn("whitespace-nowrap", overdue(c) && "font-bold text-crit")}>{fmtDay(c.dueDate)}</span>,
    },
    {
      id: "category",
      header: "Category",
      value: (c) => c.category,
      cell: (c) => <span className="font-bold text-ink">{c.category}</span>,
      hideBelow: "md",
    },
    {
      id: "check",
      header: "Required check",
      value: (c) => c.check,
      cell: (c) => <span className="line-clamp-2">{c.check}</span>,
    },
    {
      id: "team",
      header: "Responsible team",
      value: (c) => c.team,
      cell: (c) => c.team,
      hideBelow: "xl",
    },
    {
      id: "status",
      header: "Status",
      value: (c) => TRACK_STATUS_LABEL[c.status],
      cell: (c) => <TrackChip s={c.status} />,
    },
  ];
  return (
    <>
      <DataTable
        rows={shown}
        columns={columns}
        rowKey={(c) => c.id}
        itemLabel={["check", "checks"]}
        exportName="tkp-operational-checks"
        printTitle={category ? `Operational checks: ${category}` : "Operational checks"}
        numbered
        initialSort={{ id: "due", dir: "asc" }}
        toolbar={
          <label className="block">
            <span className="sr-only">Category</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={cn(selectClass(!!category), "h-10")}>
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        }
        empty={
          <EmptyState icon={<ClipboardCheck />} title="No operational checks yet">
            Import the Operational checks sheet from the 2027 tracker.
          </EmptyState>
        }
        rowActions={(c) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(c)} />
            {canEdit ? <RowAction label="Update" icon={<Pencil />} onClick={() => setEditing(c)} /> : null}
          </>
        )}
      />
      <ViewDialog
        title={viewing ? `${viewing.category}, ${fmtDay(viewing.dueDate)}` : ""}
        onClose={() => setViewing(null)}
        items={
          viewing
            ? [
                ["Required check", viewing.check],
                ["Deadline", viewing.deadline],
                ["Responsible team", viewing.team],
                ["Status", <TrackChip key="s" s={viewing.status} />],
                ["Actual completion", fmtDay(viewing.completedOn)],
                ["Evidence / exceptions", viewing.evidence],
                ["Verified by", viewing.verifiedBy],
              ]
            : null
        }
      />
      {editing ? <OpCheckDialog c={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function OpCheckDialog({ c, onClose }: { c: OpCheck; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    status: c.status,
    completedOn: c.completedOn ?? "",
    evidence: c.evidence,
    verifiedBy: c.verifiedBy,
  });
  const save = useMgtMutation(() => api.mgt.updateOpCheck(c.id, { ...f, completedOn: f.completedOn || null }));
  const err = (x: string) => fieldError(save.error, x);
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${c.category}, ${fmtDay(c.dueDate)}`}
      subtitle={c.check}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: () => (toast.show("Check updated"), onClose()),
              })
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Status" htmlFor="oc-status" error={err("status")}>
          <StatusSelect
            id="oc-status"
            value={f.status}
            onChange={(status) =>
              setF({
                ...f,
                status,
                completedOn: status === "complete" && !f.completedOn ? today() : f.completedOn,
              })
            }
          />
        </Field>
        <Field label="Actual completion" htmlFor="oc-done" error={err("completedOn")}>
          <input id="oc-done" type="date" value={f.completedOn} onChange={(e) => setF({ ...f, completedOn: e.target.value })} className={inputClass(!!err("completedOn"))} />
        </Field>
        <Field label="Verified by" htmlFor="oc-ver" error={err("verifiedBy")} className="sm:col-span-2">
          <input id="oc-ver" value={f.verifiedBy} onChange={(e) => setF({ ...f, verifiedBy: e.target.value })} className={inputClass(!!err("verifiedBy"))} />
        </Field>
        <Field label="Evidence / exceptions" htmlFor="oc-ev" className="sm:col-span-2">
          <textarea id="oc-ev" rows={3} value={f.evidence} onChange={(e) => setF({ ...f, evidence: e.target.value })} className={textareaClass} />
        </Field>
      </div>
    </Dialog>
  );
}

function MonitoringTab({ rows, canEdit }: { rows: MonitoringItem[]; canEdit: boolean }) {
  const [cadence, setCadence] = useState("");
  const [editing, setEditing] = useState<MonitoringItem | null>(null);
  const [viewing, setViewing] = useState<MonitoringItem | null>(null);
  const cadences = [...new Set(rows.map((r) => r.cadence))];
  const shown = cadence ? rows.filter((r) => r.cadence === cadence) : rows;
  const columns: Column<MonitoringItem>[] = [
    {
      id: "ref",
      header: "ID",
      value: (m) => m.ref,
      cell: (m) => <span className="font-bold whitespace-nowrap text-ink">{m.ref}</span>,
    },
    {
      id: "cadence",
      header: "Cadence",
      value: (m) => m.cadence,
      cell: (m) => m.cadence,
      hideBelow: "md",
    },
    {
      id: "trackable",
      header: "Trackable",
      value: (m) => m.trackable,
      cell: (m) => <span className="line-clamp-2">{m.trackable}</span>,
    },
    {
      id: "owner",
      header: "Owner",
      value: (m) => m.owner,
      cell: (m) => m.owner,
      hideBelow: "lg",
    },
    {
      id: "status",
      header: "Status",
      value: (m) => TRACK_STATUS_LABEL[m.status],
      cell: (m) => <TrackChip s={m.status} />,
    },
  ];
  return (
    <>
      <DataTable
        rows={shown}
        columns={columns}
        rowKey={(m) => m.id}
        itemLabel={["item", "items"]}
        exportName="tkp-monitoring"
        printTitle={cadence ? `${cadence} monitoring` : "Monitoring"}
        numbered
        toolbar={
          <label className="block">
            <span className="sr-only">Cadence</span>
            <select value={cadence} onChange={(e) => setCadence(e.target.value)} className={cn(selectClass(!!cadence), "h-10")}>
              <option value="">Every cadence</option>
              {cadences.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        }
        empty={
          <EmptyState icon={<ListChecks />} title="No monitoring items yet">
            Import the monitoring sheets from the 2027 tracker.
          </EmptyState>
        }
        rowActions={(m) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(m)} />
            {canEdit ? <RowAction label="Update" icon={<Pencil />} onClick={() => setEditing(m)} /> : null}
          </>
        )}
      />
      <ViewDialog
        title={viewing ? `${viewing.ref}: ${viewing.trackable}` : ""}
        onClose={() => setViewing(null)}
        items={
          viewing
            ? [
                ["Cadence", viewing.cadence],
                ["Owner", viewing.owner],
                ["Standard / deadline", viewing.standard],
                ["Source", viewing.source],
                ["Status", <TrackChip key="s" s={viewing.status} />],
                ["Actual / date", viewing.actual],
                ["Evidence / notes", viewing.evidence],
                ["Corrective action / due", viewing.corrective],
              ]
            : null
        }
      />
      {editing ? <MonitoringDialog m={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function MonitoringDialog({ m, onClose }: { m: MonitoringItem; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    status: m.status,
    actual: m.actual,
    evidence: m.evidence,
    corrective: m.corrective,
  });
  const save = useMgtMutation(() => api.mgt.updateMonitoring(m.id, f));
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${m.ref}: ${m.trackable}`}
      subtitle={m.standard ? `Standard: ${m.standard}` : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: () => (toast.show("Item updated"), onClose()),
              })
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Status" htmlFor="mo-status">
          <StatusSelect id="mo-status" value={f.status} onChange={(status) => setF({ ...f, status })} />
        </Field>
        <Field label="Actual / date" htmlFor="mo-actual">
          <input id="mo-actual" value={f.actual} onChange={(e) => setF({ ...f, actual: e.target.value })} className={inputClass()} />
        </Field>
        <Field label="Evidence / notes" htmlFor="mo-ev" className="sm:col-span-2">
          <textarea id="mo-ev" rows={3} value={f.evidence} onChange={(e) => setF({ ...f, evidence: e.target.value })} className={textareaClass} />
        </Field>
        <Field label="Corrective action / due" htmlFor="mo-ca" className="sm:col-span-2">
          <textarea id="mo-ca" rows={2} value={f.corrective} onChange={(e) => setF({ ...f, corrective: e.target.value })} className={textareaClass} />
        </Field>
      </div>
    </Dialog>
  );
}

function ActionsTab({ rows, canEdit, people }: { rows: ActionItem[]; canEdit: boolean; people: { id: string; name: string }[] }) {
  const confirm = useConfirm();
  const toast = useToast();
  const [editing, setEditing] = useState<ActionItem | "new" | null>(null);
  const [viewing, setViewing] = useState<ActionItem | null>(null);
  const del = useMgtMutation((a: ActionItem) => api.mgt.deleteAction(a.id));
  const remove = async (a: ActionItem) => {
    const ok = await confirm({
      title: `Delete action #${a.ref}?`,
      body: `“${a.issue}” comes off the action log for good.`,
      confirmLabel: "Delete action",
    });
    if (ok)
      del.mutate(a, {
        onSuccess: () => toast.show(`Action #${a.ref} deleted`),
      });
  };
  const late = (a: ActionItem) => !!a.due && a.due < today() && a.status !== "complete" && a.status !== "na";
  const columns: Column<ActionItem>[] = [
    {
      id: "ref",
      header: "ID",
      value: (a) => Number(a.ref) || a.ref,
      cell: (a) => <span className="font-bold text-ink">{a.ref}</span>,
    },
    {
      id: "issue",
      header: "Issue / risk",
      value: (a) => a.issue,
      cell: (a) => <span className="line-clamp-2">{a.issue}</span>,
    },
    {
      id: "owner",
      header: "Owner",
      value: (a) => a.owner,
      cell: (a) => a.owner,
      hideBelow: "md",
    },
    {
      id: "due",
      header: "Due",
      value: (a) => a.due ?? "",
      cell: (a) => <span className={cn("whitespace-nowrap", late(a) && "font-bold text-crit")}>{fmtDay(a.due)}</span>,
      hideBelow: "lg",
    },
    {
      id: "status",
      header: "Status",
      value: (a) => TRACK_STATUS_LABEL[a.status],
      cell: (a) => <TrackChip s={a.status} />,
    },
  ];
  return (
    <>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(a) => a.id}
        itemLabel={["action", "actions"]}
        exportName="tkp-action-log"
        printTitle="Action log"
        numbered
        actions={
          canEdit ? (
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
              Add action
            </Button>
          ) : null
        }
        empty={
          <EmptyState icon={<ListChecks />} title="The action log is empty">
            Log an issue or risk, its root cause and the corrective action.
          </EmptyState>
        }
        rowActions={(a) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(a)} />
            {canEdit ? <RowAction label="Edit" icon={<Pencil />} onClick={() => setEditing(a)} /> : null}
            {canEdit ? <RowAction label="Delete" icon={<Trash2 />} tone="danger" onClick={() => void remove(a)} /> : null}
          </>
        )}
      />
      <ViewDialog
        title={viewing ? `Action #${viewing.ref}` : ""}
        onClose={() => setViewing(null)}
        items={
          viewing
            ? [
                ["Issue / risk", viewing.issue],
                ["Owner", viewing.owner],
                ["Root cause", viewing.rootCause],
                ["Corrective action", viewing.corrective],
                ["Due", fmtDay(viewing.due)],
                ["Status", <TrackChip key="s" s={viewing.status} />],
                ["Evidence", viewing.evidence],
              ]
            : null
        }
      />
      {editing ? <ActionDialog a={editing === "new" ? null : editing} people={people} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function ActionDialog({ a, people, onClose }: { a: ActionItem | null; people: { id: string; name: string }[]; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<ActionForm>({
    ownerId: a?.ownerId ?? null,
    issue: a?.issue ?? "",
    rootCause: a?.rootCause ?? "",
    corrective: a?.corrective ?? "",
    due: a?.due ?? null,
    status: a?.status ?? "not_started",
    evidence: a?.evidence ?? "",
  });
  const save = useMgtMutation(() => (a ? api.mgt.updateAction(a.id, f) : api.mgt.createAction(f)));
  const err = (x: string) => fieldError(save.error, x);
  return (
    <Dialog
      open
      onClose={onClose}
      title={a ? `Edit action #${a.ref}` : "Add action"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: () => (toast.show(a ? "Action saved" : "Action added"), onClose()),
              })
            }
          >
            {a ? "Save action" : "Add action"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Issue / risk" htmlFor="ac-issue" error={err("issue")} className="sm:col-span-2">
          <textarea id="ac-issue" data-autofocus rows={2} value={f.issue} onChange={(e) => setF({ ...f, issue: e.target.value })} className={textareaClass} />
        </Field>
        <Field label="Owner" htmlFor="ac-owner" error={err("ownerId")}>
          <select id="ac-owner" value={f.ownerId ?? ""} onChange={(e) => setF({ ...f, ownerId: e.target.value || null })} className={selectClass()}>
            <option value="">{a && !a.ownerId && a.owner ? `${a.owner} (as written)` : "No owner yet"}</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Due" htmlFor="ac-due" error={err("due")}>
          <input id="ac-due" type="date" value={f.due ?? ""} onChange={(e) => setF({ ...f, due: e.target.value || null })} className={inputClass(!!err("due"))} />
        </Field>
        <Field label="Root cause" htmlFor="ac-root" className="sm:col-span-2">
          <textarea id="ac-root" rows={2} value={f.rootCause} onChange={(e) => setF({ ...f, rootCause: e.target.value })} className={textareaClass} />
        </Field>
        <Field label="Corrective action" htmlFor="ac-ca" className="sm:col-span-2">
          <textarea id="ac-ca" rows={2} value={f.corrective} onChange={(e) => setF({ ...f, corrective: e.target.value })} className={textareaClass} />
        </Field>
        <Field label="Status" htmlFor="ac-status" error={err("status")}>
          <StatusSelect id="ac-status" value={f.status} onChange={(status) => setF({ ...f, status })} />
        </Field>
        <Field label="Evidence" htmlFor="ac-ev">
          <input id="ac-ev" value={f.evidence} onChange={(e) => setF({ ...f, evidence: e.target.value })} className={inputClass()} />
        </Field>
      </div>
    </Dialog>
  );
}

/* ======================================================================== Process Register (Operations Reports tab) */

export function ProcessesTab() {
  const list = useProcesses();
  const confirm = useConfirm();
  const toast = useToast();
  const [editing, setEditing] = useState<ProcessItem | "new" | null>(null);
  const [viewing, setViewing] = useState<ProcessItem | null>(null);
  const del = useMgtMutation((p: ProcessItem) => api.mgt.deleteProcess(p.id));
  if (list.isError) return <ErrorBanner>{list.error.message}</ErrorBanner>;
  if (!list.data) return <Skeleton className="h-64 w-full" />;
  const { canEdit, people } = list.data;
  const remove = async (p: ProcessItem) => {
    const ok = await confirm({
      title: `Delete ${p.process}?`,
      body: "It comes off the Process Register for good.",
      confirmLabel: "Delete process",
    });
    if (ok) del.mutate(p, { onSuccess: () => toast.show("Process deleted") });
  };
  const done = list.data.items.filter((p) => p.implementationStatus === "complete").length;
  const columns: Column<ProcessItem>[] = [
    {
      id: "process",
      header: "Process",
      value: (p) => p.process,
      cell: (p) => <span className="font-bold text-ink">{p.process}</span>,
    },
    {
      id: "who",
      header: "Accountable",
      value: (p) => p.accountable,
      cell: (p) => p.accountable,
      hideBelow: "lg",
    },
    {
      id: "approval",
      header: "Approval",
      value: (p) => `${p.approvalMonth} ${TRACK_STATUS_LABEL[p.approvalStatus]}`,
      cell: (p) => (
        <span className="flex items-center gap-2 whitespace-nowrap">
          <span className="text-muted">{p.approvalMonth}</span>
          <TrackChip s={p.approvalStatus} />
        </span>
      ),
      hideBelow: "md",
    },
    {
      id: "impl",
      header: "Implementation",
      value: (p) => `${p.implementationMonth} ${TRACK_STATUS_LABEL[p.implementationStatus]}`,
      cell: (p) => (
        <span className="flex items-center gap-2 whitespace-nowrap">
          <span className="text-muted">{p.implementationMonth}</span>
          <TrackChip s={p.implementationStatus} />
        </span>
      ),
    },
  ];
  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <span className="font-display text-3xl font-bold text-maroon-900">
          {done} of {list.data.items.length}
        </span>
        <span className="text-sm text-muted">processes implemented</span>
      </Card>
      <DataTable
        title="Process Register"
        rows={list.data.items}
        columns={columns}
        rowKey={(p) => p.id}
        itemLabel={["process", "processes"]}
        exportName="tkp-process-register"
        printTitle="Process Register"
        numbered
        actions={
          <>
            <ImportLink />
            {canEdit ? (
              <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
                Add process
              </Button>
            ) : null}
          </>
        }
        empty={
          <EmptyState icon={<ListChecks />} title="No processes yet">
            Add the processes to approve and put in place this year.
          </EmptyState>
        }
        rowActions={(p) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(p)} />
            {canEdit ? <RowAction label="Edit" icon={<Pencil />} onClick={() => setEditing(p)} /> : null}
            {canEdit ? <RowAction label="Delete" icon={<Trash2 />} tone="danger" onClick={() => void remove(p)} /> : null}
          </>
        )}
      />
      <ViewDialog
        title={viewing?.process ?? ""}
        onClose={() => setViewing(null)}
        items={
          viewing
            ? [
                ["Accountable", viewing.accountable],
                ["Approval month", viewing.approvalMonth],
                ["Approval status", <TrackChip key="a" s={viewing.approvalStatus} />],
                ["Implementation month", viewing.implementationMonth],
                ["Implementation status", <TrackChip key="i" s={viewing.implementationStatus} />],
                ["Evidence", viewing.evidence],
              ]
            : null
        }
      />
      {editing ? <ProcessDialog p={editing === "new" ? null : editing} people={people} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function ProcessDialog({ p, people, onClose }: { p: ProcessItem | null; people: { id: string; name: string }[]; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<ProcessForm>({
    process: p?.process ?? "",
    accountableId: p?.accountableId ?? null,
    approvalMonth: p?.approvalMonth ?? "January",
    implementationMonth: p?.implementationMonth ?? "February",
    approvalStatus: p?.approvalStatus ?? "not_started",
    implementationStatus: p?.implementationStatus ?? "not_started",
    evidence: p?.evidence ?? "",
  });
  const save = useMgtMutation(() => (p ? api.mgt.updateProcess(p.id, f) : api.mgt.createProcess(f)));
  const err = (x: string) => fieldError(save.error, x);
  const month = (id: string, key: "approvalMonth" | "implementationMonth") => (
    <select id={id} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} className={selectClass()}>
      {[...new Set([...MONTH_NAMES, f[key]])].filter(Boolean).map((m) => (
        <option key={m} value={m}>
          {m}
        </option>
      ))}
    </select>
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title={p ? `Edit ${p.process}` : "Add process"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: () => (toast.show(p ? "Process saved" : "Process added"), onClose()),
              })
            }
          >
            {p ? "Save process" : "Add process"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Process" htmlFor="pr-name" error={err("process")} className="sm:col-span-2">
          <input id="pr-name" data-autofocus value={f.process} onChange={(e) => setF({ ...f, process: e.target.value })} className={inputClass(!!err("process"))} />
        </Field>
        <Field label="Accountable" htmlFor="pr-who" error={err("accountableId")} className="sm:col-span-2">
          <select id="pr-who" value={f.accountableId ?? ""} onChange={(e) => setF({ ...f, accountableId: e.target.value || null })} className={selectClass()}>
            <option value="">{p && !p.accountableId && p.accountable ? `${p.accountable} (as written)` : "Not set"}</option>
            {people.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Approval month" htmlFor="pr-am">
          {month("pr-am", "approvalMonth")}
        </Field>
        <Field label="Approval status" htmlFor="pr-as">
          <StatusSelect id="pr-as" value={f.approvalStatus} onChange={(approvalStatus) => setF({ ...f, approvalStatus })} />
        </Field>
        <Field label="Implementation month" htmlFor="pr-im">
          {month("pr-im", "implementationMonth")}
        </Field>
        <Field label="Implementation status" htmlFor="pr-is">
          <StatusSelect id="pr-is" value={f.implementationStatus} onChange={(implementationStatus) => setF({ ...f, implementationStatus })} />
        </Field>
        <Field label="Evidence" htmlFor="pr-ev" className="sm:col-span-2">
          <input id="pr-ev" value={f.evidence} onChange={(e) => setF({ ...f, evidence: e.target.value })} className={inputClass()} />
        </Field>
      </div>
    </Dialog>
  );
}
