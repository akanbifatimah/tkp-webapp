import { BarChart3, Eye, Mail, Pause, Pencil, Play, Plus, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { fieldError } from "@/features/people/people-queries";
import { PillTabs, dateOnly } from "@/features/people/parts";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatStamp } from "@/lib/time";
import { useMgtMutation, useSchedules } from "./mgt-queries";
import { ProcessesTab } from "./TrackerPages";
import { FREQUENCY_LABEL, REPORT_ABOUT, REPORT_LABEL, WEEKDAY_LABEL, type Frequency, type ReportKind, type ReportResult, type ReportSchedule, type ScheduleForm, type SendLog, type TaskCounts } from "./mgt-types";

/**
 * Management 360 reports (PRD §8.6): run any report for a period, print it,
 * export it, email it, or schedule it to go out every week or month. In
 * production the emails go through Brevo.
 */
const KINDS = Object.keys(REPORT_LABEL) as ReportKind[];
const NO_PERIOD: ReportKind[] = ["stock", "assets", "audit"];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const hourLabel = (h: number) => new Intl.DateTimeFormat("en-US", { hour: "numeric" }).format(new Date(2026, 0, 1, h)).toLowerCase().replace(/\s/g, " ");

export function MgtReportsPage({ tab }: { tab: "run" | "schedules" | "processes" }) {
  return (
    <div className="space-y-5">
      <PageHeader title="Operations Reports" />
      <PillTabs
        label="Operations Reports"
        tabs={[
          { to: "/mgt/reports", label: "Run a report", end: true },
          { to: "/mgt/reports/schedules", label: "Schedules" },
          { to: "/mgt/reports/processes", label: "Process Register" },
        ]}
      />
      {tab === "run" ? <RunTab /> : tab === "processes" ? <ProcessesTab /> : <SchedulesTab />}
    </div>
  );
}

/* --------------------------------------------------------------------- run */

function RunTab() {
  const [kind, setKind] = useState<ReportKind>("donations");
  const [from, setFrom] = useState(iso(new Date(Date.now() - 30 * 86400000)));
  const [to, setTo] = useState(iso(new Date()));
  const [result, setResult] = useState<ReportResult | null>(null);
  const [emailing, setEmailing] = useState(false);
  const run = useMgtMutation(() => api.mgt.runReport({ kind, from, to }));
  const go = (k = kind) => {
    setKind(k);
    run.mutate(undefined, { onSuccess: setResult });
  };

  const columns: Column<string[]>[] = (result?.columns ?? []).map((c, i) => ({ id: `c${i}`, header: c, value: (r) => r[i] ?? "", cell: (r) => (i === 1 && result?.kind !== "assets" ? <span className="font-bold text-ink">{r[i]}</span> : r[i]), hideBelow: i > 4 ? "xl" : i > 2 ? "lg" : undefined }));

  return (
    <div className="space-y-5">
      <div className="grid auto-rows-fr gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => (setKind(k), setResult(null))}
            className={cn("flex h-full flex-col gap-1 rounded-2xl border bg-white p-4 text-left hover:border-maroon-200", kind === k ? "border-maroon-600 ring-4 ring-maroon-600/10" : "border-line")}
          >
            <span className="flex items-center gap-2 font-display text-base font-bold text-ink">
              <BarChart3 className="size-4 text-maroon-700" /> {REPORT_LABEL[k]}
            </span>
            <span className="text-xs text-muted">{REPORT_ABOUT[k]}</span>
          </button>
        ))}
      </div>
      <Card className="flex flex-wrap items-end gap-3">
        {NO_PERIOD.includes(kind) ? (
          <p className="text-sm text-muted">This report shows things as they are today.</p>
        ) : (
          <>
            <Field label="From" htmlFor="rp-from">
              <input id="rp-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass()} />
            </Field>
            <Field label="To" htmlFor="rp-to">
              <input id="rp-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputClass()} />
            </Field>
          </>
        )}
        <Button loading={run.isPending} onClick={() => go()} className="ml-auto">
          Run report
        </Button>
      </Card>
      {result ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {result.summary.map(([k, v]) => (
              <Chip key={k} tone="maroon">
                {k}: {v}
              </Chip>
            ))}
          </div>
          {result.charts ? <TaskCharts charts={result.charts} /> : null}
          <DataTable
            title={`${result.title}${NO_PERIOD.includes(result.kind) ? "" : ` · ${dateOnly(result.from)} to ${dateOnly(result.to)}`}`}
            rows={result.rows}
            columns={columns}
            rowKey={(r) => r.join("|")}
            itemLabel={["row", "rows"]}
            exportName={`tkp-360-${result.kind}-${result.to}`}
            printTitle={`${result.title} (${dateOnly(result.from)} to ${dateOnly(result.to)})`}
            numbered
            actions={
              <Button variant="ghost" icon={<Mail className="size-4" />} onClick={() => setEmailing(true)}>
                Email it
              </Button>
            }
            empty={<EmptyState icon={<BarChart3 />} title="Nothing in this period">Try a longer period.</EmptyState>}
          />
        </div>
      ) : null}
      {emailing && result ? <EmailDialog kind={result.kind} onClose={() => setEmailing(false)} /> : null}
    </div>
  );
}

const splitEmails = (s: string) => s.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

function EmailDialog({ kind, onClose }: { kind: ReportKind; onClose: () => void }) {
  const toast = useToast();
  const [to, setTo] = useState("");
  const send = useMgtMutation(() => api.mgt.sendReport({ kind, recipients: splitEmails(to) }));
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Email the ${REPORT_LABEL[kind]} report`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button icon={<Send className="size-4" />} disabled={!splitEmails(to).length} loading={send.isPending} onClick={() => send.mutate(undefined, { onSuccess: (r) => (toast.show(`Sent to ${r.sentTo.length} ${r.sentTo.length === 1 ? "person" : "people"}`), onClose()) })}>
            Send report
          </Button>
        </>
      }
    >
      <div className="p-5 sm:p-6">
        <Field label="Email addresses" htmlFor="em-to" error={fieldError(send.error, "recipients")} hint="Separate them with commas. The report goes as a PDF and a CSV.">
          <textarea id="em-to" data-autofocus rows={3} value={to} onChange={(e) => setTo(e.target.value)} className="w-full rounded-xl border border-line bg-white p-3 text-sm" placeholder="name@example.com, other@example.com" />
        </Field>
      </div>
    </Dialog>
  );
}

/* --------------------------------------------------------------- schedules */

const when = (s: Pick<ReportSchedule, "frequency" | "day" | "hour">) => `${s.frequency === "weekly" ? `Every ${WEEKDAY_LABEL[s.day]}` : `Every month on the ${s.day}${[1, 21].includes(s.day) ? "st" : [2, 22].includes(s.day) ? "nd" : [3, 23].includes(s.day) ? "rd" : "th"}`} at ${hourLabel(s.hour)}`;

function SchedulesTab() {
  const list = useSchedules();
  const confirm = useConfirm();
  const toast = useToast();
  const [editing, setEditing] = useState<ReportSchedule | "new" | null>(null);
  const [viewing, setViewing] = useState<ReportSchedule | null>(null);
  const toggle = useMgtMutation((s: ReportSchedule) => api.mgt.updateSchedule(s.id, { active: !s.active }));
  const sendNow = useMgtMutation((s: ReportSchedule) => api.mgt.sendReport({ scheduleId: s.id }));
  const del = useMgtMutation((s: ReportSchedule) => api.mgt.deleteSchedule(s.id));
  if (list.isError) return <ErrorBanner>{list.error.message}</ErrorBanner>;
  if (!list.data) return <Skeleton className="h-64 w-full" />;

  const remove = async (s: ReportSchedule) => {
    const ok = await confirm({ title: `Delete the ${REPORT_LABEL[s.kind]} schedule?`, body: `It stops going to ${s.recipients.length} ${s.recipients.length === 1 ? "person" : "people"}. Reports already sent stay sent.`, confirmLabel: "Delete schedule" });
    if (ok) del.mutate(s, { onSuccess: () => toast.show("Schedule deleted") });
  };

  const columns: Column<ReportSchedule>[] = [
    { id: "kind", header: "Report", value: (s) => REPORT_LABEL[s.kind], cell: (s) => <span className="font-bold text-ink">{REPORT_LABEL[s.kind]}</span> },
    { id: "when", header: "When", value: (s) => when(s), cell: (s) => when(s), hideBelow: "md" },
    { id: "to", header: "To", value: (s) => s.recipients.join(", "), cell: (s) => `${s.recipients.length} ${s.recipients.length === 1 ? "person" : "people"}`, hideBelow: "lg" },
    { id: "next", header: "Next", value: (s) => (s.active ? s.nextRun : ""), cell: (s) => (s.active ? formatStamp(s.nextRun) : <span className="text-muted">Paused</span>), hideBelow: "lg", className: "whitespace-nowrap" },
    { id: "status", header: "Status", value: (s) => (s.active ? "On" : "Paused"), cell: (s) => <Chip tone={s.active ? "ok" : "neutral"}>{s.active ? "On" : "Paused"}</Chip> },
  ];
  const logColumns: Column<SendLog>[] = [
    { id: "at", header: "Sent", value: (l) => l.at, cell: (l) => formatStamp(l.at), className: "whitespace-nowrap" },
    { id: "kind", header: "Report", value: (l) => REPORT_LABEL[l.kind], cell: (l) => <span className="font-bold text-ink">{REPORT_LABEL[l.kind]}</span> },
    { id: "to", header: "To", value: (l) => l.to.join(", "), cell: (l) => l.to.join(", "), hideBelow: "md" },
    { id: "via", header: "How", value: (l) => (l.via === "schedule" ? "Schedule" : `By ${l.by}`), cell: (l) => (l.via === "schedule" ? "Schedule" : `By ${l.by}`), hideBelow: "lg" },
  ];

  return (
    <div className="space-y-6">
      <DataTable
        title="Scheduled reports"
        rows={list.data.items}
        columns={columns}
        rowKey={(s) => s.id}
        itemLabel={["schedule", "schedules"]}
        exportName="tkp-360-report-schedules"
        printTitle="Scheduled reports"
        numbered
        rowClassName={(s) => !s.active && "text-muted"}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>New schedule</Button>}
        empty={<EmptyState icon={<Mail />} title="No schedules yet">Send a report every week or month, by email.</EmptyState>}
        rowActions={(s) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(s)} />
            <RowAction label="Send now" icon={<Send />} onClick={() => sendNow.mutate(s, { onSuccess: (r) => toast.show(`Sent to ${r.sentTo.join(", ")}`) })} />
            <RowAction label={s.active ? "Pause" : "Turn back on"} icon={s.active ? <Pause /> : <Play />} onClick={() => toggle.mutate(s, { onSuccess: () => toast.show(s.active ? "Paused" : "Back on") })} />
            <RowAction label="Edit" icon={<Pencil />} onClick={() => setEditing(s)} />
            <RowAction label="Delete" icon={<Trash2 />} tone="danger" onClick={() => void remove(s)} />
          </>
        )}
      />
      <DataTable title="Sent" rows={list.data.log} columns={logColumns} rowKey={(l) => l.id} itemLabel={["email", "emails"]} exportName="tkp-360-reports-sent" printTitle="Reports sent" numbered initialSort={{ id: "at", dir: "desc" }} />
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing ? REPORT_LABEL[viewing.kind] : ""}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["When", when(viewing)],
                ["To", viewing.recipients.join(", ")],
                ["Next", viewing.active ? formatStamp(viewing.nextRun) : "Paused"],
                ["Last sent", viewing.lastSent ? formatStamp(viewing.lastSent) : "Not yet"],
                ["Set up by", viewing.createdBy],
              ]}
            />
          </div>
        ) : null}
      </Dialog>
      {editing ? <ScheduleDialog s={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function ScheduleDialog({ s, onClose }: { s: ReportSchedule | null; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ kind: s?.kind ?? ("stock" as ReportKind), frequency: s?.frequency ?? ("weekly" as Frequency), day: s?.day ?? 1, hour: s?.hour ?? 8, recipients: s?.recipients.join(", ") ?? "" });
  const body = (): ScheduleForm => ({ ...f, recipients: splitEmails(f.recipients) });
  const save = useMgtMutation(() => (s ? api.mgt.updateSchedule(s.id, body()) : api.mgt.createSchedule(body())));
  const err = (k: string) => fieldError(save.error, k);
  return (
    <Dialog
      open
      onClose={onClose}
      title={s ? "Edit schedule" : "New schedule"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast.show(s ? "Schedule saved" : "Schedule added"), onClose()) })}>
            {s ? "Save schedule" : "Add schedule"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Report" htmlFor="sc-kind" className="sm:col-span-2">
          <select id="sc-kind" data-autofocus value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as ReportKind })} className={selectClass()}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {REPORT_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="How often" htmlFor="sc-freq">
          <select id="sc-freq" value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value as Frequency, day: 1 })} className={selectClass()}>
            {(Object.keys(FREQUENCY_LABEL) as Frequency[]).map((k) => (
              <option key={k} value={k}>
                {FREQUENCY_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={f.frequency === "weekly" ? "On" : "Day of the month"} htmlFor="sc-day" error={err("day")}>
          <select id="sc-day" value={f.day} onChange={(e) => setF({ ...f, day: Number(e.target.value) })} className={selectClass()}>
            {f.frequency === "weekly"
              ? WEEKDAY_LABEL.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))
              : Array.from({ length: 28 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
          </select>
        </Field>
        <Field label="At" htmlFor="sc-hour">
          <select id="sc-hour" value={f.hour} onChange={(e) => setF({ ...f, hour: Number(e.target.value) })} className={selectClass()}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {hourLabel(h)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Email to" htmlFor="sc-to" error={err("recipients")} hint="Separate addresses with commas." className="sm:col-span-2">
          <textarea id="sc-to" rows={2} value={f.recipients} onChange={(e) => setF({ ...f, recipients: e.target.value })} className="w-full rounded-xl border border-line bg-white p-3 text-sm" />
        </Field>
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------ Tasks and Completion charts */

const TASK_PARTS: { key: keyof TaskCounts; label: string; color: string }[] = [
  { key: "approved", label: "Approved", color: "#2f6b3a" },
  { key: "waiting", label: "Waiting for approval", color: "#b7862b" },
  { key: "open", label: "To do", color: "#8a7f76" },
  { key: "overdue", label: "Overdue", color: "#b4232a" },
];

function TaskCharts({ charts }: { charts: NonNullable<ReportResult["charts"]> }) {
  const pie = TASK_PARTS.map((p) => ({ name: p.label, value: charts.status[p.key], color: p.color })).filter((p) => p.value > 0);
  const total = pie.reduce((n, p) => n + p.value, 0);
  if (!total) return null;
  const tip = { contentStyle: { borderRadius: 12, border: "none", background: "#2a1f1a", color: "#fbf7f0", fontSize: 12 }, itemStyle: { color: "#fbf7f0" }, labelStyle: { fontWeight: 700 } };
  return (
    <div className="grid gap-3 lg:grid-cols-5">
      <Card className="p-4 lg:col-span-2">
        <h3 className="font-bold text-ink">Where the tasks stand</h3>
        <div className="mt-2 h-64" role="img" aria-label={`${total} tasks: ${pie.map((p) => `${p.value} ${p.name.toLowerCase()}`).join(", ")}.`}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={pie} dataKey="value" nameKey="name" innerRadius="52%" outerRadius="80%" paddingAngle={2} isAnimationActive={false} label={({ value }) => value}>
                {pie.map((p) => (
                  <Cell key={p.name} fill={p.color} />
                ))}
              </Pie>
              <Tooltip {...tip} />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <Card className="p-4 lg:col-span-3">
        <h3 className="font-bold text-ink">By department</h3>
        <div className="mt-2 h-64" role="img" aria-label={charts.departments.map((d) => `${d.department}: ${d.approved} approved, ${d.waiting} waiting, ${d.open} to do, ${d.overdue} overdue`).join("; ")}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={charts.departments} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke="#ebe3d6" strokeDasharray="3 3" />
              <XAxis dataKey="department" tickLine={false} axisLine={{ stroke: "#ebe3d6" }} tick={{ fontSize: 11, fill: "#6b5f57", fontWeight: 600 }} interval={0} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} tick={{ fontSize: 11, fill: "#6b5f57" }} />
              <Tooltip cursor={{ fill: "#f4e3e1", opacity: 0.6 }} {...tip} />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
              {TASK_PARTS.map((p, i) => (
                <Bar key={p.key} dataKey={p.key} name={p.label} stackId="t" fill={p.color} maxBarSize={44} isAnimationActive={false} radius={i === TASK_PARTS.length - 1 ? [4, 4, 0, 0] : undefined} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
