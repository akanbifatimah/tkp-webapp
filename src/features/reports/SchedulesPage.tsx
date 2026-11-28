import { CalendarClock, Pause, Pencil, Play, Send, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { IconAction } from "@/features/admin/parts";
import { ApiError } from "@/lib/api";
import { stagger } from "@/lib/motion";
import { formatWhen } from "@/lib/time";
import { useDeleteSchedule, useRunSchedule, useSchedules, useSetScheduleActive } from "./report-queries";
import { PERIOD_LABEL, type ReportRun, type Schedule } from "./report-types";
import { ScheduleDialog, WEEKDAYS, type ScheduleDialogMode } from "./ShareDialogs";

/**
 * Reports › Schedules (PRD W-9, PL-4): reports sent to staff on a schedule,
 * replacing the manual PDF forwarding, and the history of every share.
 */

const FORMAT: Record<string, string> = { link: "Link", pdf: "PDF", csv: "CSV" };
const when = (s: Schedule) => (s.frequency === "monthly" ? `Monthly on day ${s.day} at ${s.time}` : `Every ${WEEKDAYS[s.day]} at ${s.time}`);

export function SchedulesPage() {
  const q = useSchedules();
  const [dialog, setDialog] = useState<ScheduleDialogMode | null>(null);
  const d = q.data;
  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <PageHeader
        title="Scheduled Sharing"
        actions={
          d?.can.share ? (
            <Button icon={<CalendarClock className="size-4" />} onClick={() => setDialog({ kind: "new" })}>
              New schedule
            </Button>
          ) : null
        }
      />
      {q.isError ? <ErrorBanner action={<Button variant="ghost" size="sm" onClick={() => void q.refetch()}>Try again</Button>}>We couldn't load the schedules.</ErrorBanner> : null}
      {d ? (
        <>
          <DataTable
            title="Schedules"
            rows={d.items}
            columns={SCHEDULE_COLUMNS}
            rowKey={(x) => x.id}
            itemLabel={["schedule", "schedules"]}
            searchPlaceholder="Search schedule, report or recipient"
            rowClassName={(x) => !x.active && "bg-cream-50"}
            empty={
              <EmptyState icon={<CalendarClock className="size-6" />} title="No schedules yet">
                Schedule a report and TKP Hub sends it to the people you choose, every week or month.
              </EmptyState>
            }
            rowActions={d.can.share ? (x) => <ScheduleActions s={x} onEdit={() => setDialog({ kind: "edit", schedule: x })} /> : undefined}
          />
          <DataTable
            title="Sent"
            rows={d.runs}
            columns={RUN_COLUMNS}
            rowKey={(r) => r.id}
            itemLabel={["share", "shares"]}
            searchPlaceholder="Search report, person or schedule"
            exportName="Reports shared"
            empty={<p className="px-5 py-8 text-center text-sm text-muted">Nothing shared yet.</p>}
          />
        </>
      ) : q.isPending ? (
        <Skeleton className="h-64" />
      ) : null}
      <ScheduleDialog mode={dialog} onClose={() => setDialog(null)} />
    </motion.div>
  );
}

const recipients = (x: Schedule) => {
  const names = x.recipients.map((r) => r.name);
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
};

const SCHEDULE_COLUMNS: Column<Schedule>[] = [
  {
    id: "name",
    header: "Schedule",
    value: (x) => `${x.name} ${x.reportTitle}`,
    exportValue: (x) => x.name,
    cell: (x) => (
      <>
        <span className="flex flex-wrap items-center gap-2">
          <b className="text-ink">{x.name}</b>
          <Chip tone={x.active ? "ok" : "neutral"}>{x.active ? "On" : "Paused"}</Chip>
          <Chip tone="neutral">{FORMAT[x.format]}</Chip>
        </span>
        <span className="mt-0.5 block text-sm text-muted">
          {x.reportTitle} · {PERIOD_LABEL[x.period]}
          {x.serviceType ? ` · ${x.serviceType}` : ""}
        </span>
      </>
    ),
  },
  { id: "when", header: "When", hideBelow: "md", value: (x) => when(x), className: "text-sm", cell: (x) => when(x) },
  { id: "to", header: "To", hideBelow: "lg", value: (x) => x.recipients.map((r) => r.name).join(", "), className: "max-w-60 text-sm text-muted", cell: recipients },
  {
    id: "next",
    header: "Next · last",
    hideBelow: "xl",
    value: (x) => x.nextRunAt ?? "",
    searchable: false,
    className: "text-xs text-muted",
    cell: (x) => (
      <>
        <span className="block">{x.nextRunAt ? `Next: ${formatWhen(x.nextRunAt)}` : "Paused: nothing is sent"}</span>
        {x.lastRun ? <span className="block">Last: {formatWhen(x.lastRun.at)} ({x.lastRun.period})</span> : null}
      </>
    ),
  },
];

const RUN_COLUMNS: Column<ReportRun>[] = [
  { id: "at", header: "Sent", value: (r) => r.at, searchable: false, exportValue: (r) => formatWhen(r.at), className: "text-xs font-semibold whitespace-nowrap text-muted", cell: (r) => formatWhen(r.at) },
  {
    id: "report",
    header: "Report",
    value: (r) => `${r.reportTitle} · ${r.period} · ${FORMAT[r.format]}`,
    cell: (r) => (
      <>
        <b className="text-ink">{r.reportTitle}</b> <span className="text-muted">· {r.period} · {FORMAT[r.format]}</span>
        {r.note ? <span className="block text-xs text-muted">{r.note}</span> : null}
      </>
    ),
  },
  { id: "to", header: "To", hideBelow: "md", value: (r) => (r.status === "sent" ? r.sentTo.join(", ") : "Not sent"), className: "max-w-60 text-sm text-muted", cell: (r) => (r.status === "sent" ? r.sentTo.join(", ") : "Not sent") },
  { id: "how", header: "How", hideBelow: "lg", value: (r) => (r.scheduleName ? `Schedule “${r.scheduleName}”` : `Shared by ${r.by}`), className: "text-sm text-muted", cell: (r) => (r.scheduleName ? `Schedule “${r.scheduleName}”` : `Shared by ${r.by}`) },
  { id: "status", header: "Status", value: (r) => (r.status === "skipped" ? "Skipped" : "Sent"), cell: (r) => (r.status === "skipped" ? <Chip tone="warn">Skipped</Chip> : <Chip tone="ok">Sent</Chip>) },
];

function ScheduleActions({ s, onEdit }: { s: Schedule; onEdit: () => void }) {
  const run = useRunSchedule();
  const setActive = useSetScheduleActive();
  const remove = useDeleteSchedule();
  const confirm = useConfirm();
  const toast = useToast();
  const fail = (e: Error) => toast.show(e instanceof ApiError ? e.message : "That didn't work. Try again.", { tone: "crit" });
  const names = s.recipients.map((r) => r.name);
  return (
    <>
      <IconAction
        label={`Send ${s.name} now`}
        icon={<Send className="size-4" />}
        disabled={run.isPending}
        onClick={() =>
          run.mutate(s.id, {
            onSuccess: (r) => toast.show(r.status === "sent" ? `${s.name} sent to ${r.sentTo.length} ${r.sentTo.length === 1 ? "person" : "people"}` : "Not sent: no one on the list can open it now", { tone: r.status === "sent" ? "ok" : "crit" }),
            onError: fail,
          })
        }
      />
      <IconAction label={s.active ? `Pause ${s.name}` : `Turn on ${s.name}`} icon={s.active ? <Pause className="size-4" /> : <Play className="size-4" />} onClick={() => setActive.mutate({ id: s.id, active: !s.active, rowVer: s.rowVer }, { onError: fail })} />
      <IconAction label={`Change ${s.name}`} icon={<Pencil className="size-4" />} onClick={onEdit} />
      <IconAction
        label={`Delete ${s.name}`}
        icon={<Trash2 className="size-4" />}
        tone="crit"
        onClick={async () => {
          const ok = await confirm({
            title: `Delete the schedule “${s.name}”?`,
            body: `${names.join(", ")} will stop getting ${s.reportTitle}. Reports already sent are not affected. To stop it for a while instead, pause it.`,
            confirmLabel: "Delete schedule",
          });
          if (ok) remove.mutate(s.id, { onSuccess: () => toast.show(`${s.name} deleted`), onError: fail });
        }}
      />
    </>
  );
}
