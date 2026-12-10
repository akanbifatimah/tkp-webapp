import { Check, Eye, Pencil, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { formatStamp } from "@/lib/time";
import { api } from "@/lib/api";
import { AdjustDialog, RejectDialog } from "./LogDialogs";
import { useHopLogs, useHopMutation } from "./hop-queries";
import { HOP_ROLE_LABEL, TIME_LOG_LABEL, type TimeLogRow, type TimeLogStatus } from "./hop-types";
import { errText, FilterSelect, hoursText, LogChip, slotWhen, timeOrDash, useHop } from "./hop-ui";

const FLAG = { missing_clock_out: "No clock-out", offline_review: "Clocked offline" } as const;
const SOURCE = { self: "Themselves", on_behalf: "Duty Manager, for them", minister_actual: "Duty Manager's actual times" } as const;

/**
 * Hours to approve (brief: Duty Managers approve; the Choir Director approves
 * as backup; nobody approves their own). Approved hours are locked.
 */
export function ApprovalsPage() {
  const { event, at } = useHop();
  const tz = event.timeZone;
  const confirm = useConfirm();
  const toast = useToast();
  const [status, setStatus] = useState<TimeLogStatus | "">("pending");
  const [flag, setFlag] = useState("");
  const q = useHopLogs(event.id, { status, flag, at });
  const [view, setView] = useState<TimeLogRow | null>(null);
  const [adjust, setAdjust] = useState<TimeLogRow | null>(null);
  const [reject, setReject] = useState<TimeLogRow | null>(null);
  const approve = useHopMutation((ids: string[]) => api.hop.approve(event.id, ids, at));
  if (q.isError) return <ErrorBanner>{errText(q.error)}</ErrorBanner>;
  if (!q.data) return <Skeleton className="h-100 w-full rounded-3xl" />;
  const rows = q.data.items;
  const mine = (l: TimeLogRow) => l.memberId === event.my.memberId;
  const ready = rows.filter((l) => l.status === "pending" && !mine(l));
  const doApprove = async (ls: TimeLogRow[]) => {
    const ok = await confirm({
      title: ls.length === 1 ? `Approve ${ls[0]!.name}'s hours?` : `Approve ${ls.length} sets of hours?`,
      body: "Approved hours are locked and go in the export. To change them later, ask the Tech Admin.",
      confirmLabel: ls.length === 1 ? "Approve hours" : `Approve ${ls.length}`,
      destructive: false,
    });
    if (!ok) return;
    approve.mutate(
      ls.map((l) => l.id),
      { onSuccess: (r) => toast.show(`${r.approved.length} approved.${r.skipped.length ? ` ${r.skipped.length} skipped: ${r.skipped[0]!.reason}` : ""}`, { ms: 6000 }), onError: (e) => toast.show(errText(e), { tone: "crit" }) },
    );
  };
  const columns: Column<TimeLogRow>[] = [
    { id: "name", header: "Name", value: (l) => l.name, cell: (l) => <span className="block leading-tight"><span className="block font-bold text-ink">{l.name}</span><span className="text-xs text-muted">{[HOP_ROLE_LABEL[l.role], l.positionLabel].filter(Boolean).join(" · ")}</span></span> },
    { id: "duty", header: "Duty", hideBelow: "lg", value: (l) => l.scheduledStart, searchable: false, exportValue: (l) => slotWhen({ startsAt: l.scheduledStart, endsAt: l.scheduledEnd }, tz), cell: (l) => slotWhen({ startsAt: l.scheduledStart, endsAt: l.scheduledEnd }, tz) },
    { id: "in", header: "In", value: (l) => l.clockIn ?? "", exportValue: (l) => timeOrDash(l.clockIn, tz), cell: (l) => timeOrDash(l.clockIn, tz) },
    { id: "out", header: "Out", value: (l) => l.clockOut ?? "", exportValue: (l) => timeOrDash(l.clockOut, tz), cell: (l) => timeOrDash(l.clockOut, tz) },
    { id: "total", header: "Total", value: (l) => l.minutes ?? 0, exportValue: (l) => hoursText(l.minutes), cell: (l) => hoursText(l.minutes) },
    { id: "status", header: "Status", value: (l) => TIME_LOG_LABEL[l.status], cell: (l) => <span className="flex flex-wrap gap-1"><LogChip s={l.status} />{l.flags.map((f) => <Chip key={f} tone="warn">{FLAG[f]}</Chip>)}{l.adjustment && l.source !== "on_behalf" ? <Chip tone="gold">Adjusted</Chip> : null}</span> },
  ];
  return (
    <div className="space-y-4">
      <DataTable
        title="Hours"
        rows={rows}
        columns={columns}
        rowKey={(l) => l.id}
        numbered
        itemLabel={["log", "logs"]}
        exportName={`${event.name} - time logs`}
        actions={<Button size="sm" icon={<Check />} disabled={!ready.length} disabledReason="Nothing waiting that you may approve" loading={approve.isPending} onClick={() => void doApprove(ready)}>Approve all waiting ({ready.length})</Button>}
        toolbar={
          <>
            <FilterSelect label="Status" value={status} onChange={(v) => setStatus(v as TimeLogStatus | "")} options={[["pending", "Waiting for approval"], ["clocked_in", "Clocked in now"], ["rejected", "Rejected"], ["approved", "Approved"], ["", "Everything"]]} />
            <FilterSelect label="Flag" value={flag} onChange={setFlag} options={[["", "Any flag"], ["missing_clock_out", "No clock-out"], ["offline_review", "Clocked offline"]]} />
          </>
        }
        rowActions={(l) => {
          const own = mine(l) ? "Nobody approves their own hours" : undefined;
          const locked = l.status === "approved" ? "Approved hours are locked" : undefined;
          return (
            <>
              <RowAction label="View" icon={<Eye />} onClick={() => setView(l)} />
              <RowAction label="Approve" icon={<Check />} tone="primary" disabled={l.status !== "pending" || !!own} disabledReason={own ?? locked ?? "Not waiting for approval"} onClick={() => void doApprove([l])} />
              <RowAction label="Adjust and approve" icon={<Pencil />} disabled={!!own || !!locked || l.status === "rejected"} disabledReason={own ?? locked ?? "Waiting for them to resubmit"} onClick={() => setAdjust(l)} />
              <RowAction label="Reject" icon={<X />} tone="danger" disabled={l.status !== "pending" || !!own} disabledReason={own ?? locked ?? "Not waiting for approval"} onClick={() => setReject(l)} />
            </>
          );
        }}
        empty={<EmptyState title="Nothing here">{status === "pending" ? "No hours are waiting for approval." : "No time logs match."}</EmptyState>}
      />
      {view ? (
        <Dialog open onClose={() => setView(null)} title={`${view.name}'s hours`} subtitle={slotWhen({ startsAt: view.scheduledStart, endsAt: view.scheduledEnd }, tz)}>
          <DetailList
            items={[
              ["Role", [HOP_ROLE_LABEL[view.role], view.positionLabel].filter(Boolean).join(" · ")],
              ["Status", <LogChip key="s" s={view.status} />],
              ["Clock in", timeOrDash(view.clockIn, tz)],
              ["Clock out", timeOrDash(view.clockOut, tz)],
              ["Total", hoursText(view.minutes)],
              ["Recorded by", SOURCE[view.source]],
              ["Original times", view.original ? `${timeOrDash(view.original.clockIn, tz)} – ${timeOrDash(view.original.clockOut, tz)}` : null],
              ["Adjusted", view.adjustment ? `${view.names.adjustedBy}, ${formatStamp(view.adjustment.at)}: ${view.adjustment.reason}` : null],
              ["Approved by", view.approvedBy ? `${view.names.approvedBy}${view.backupApproval ? " (as backup)" : ""}, ${formatStamp(view.approvedAt!)}` : null],
              ["Rejected because", view.rejectReason],
              ["Flags", view.flags.map((f) => FLAG[f]).join(", ")],
            ]}
          />
        </Dialog>
      ) : null}
      {adjust ? <AdjustDialog log={adjust} onClose={() => setAdjust(null)} /> : null}
      {reject ? <RejectDialog log={reject} onClose={() => setReject(null)} /> : null}
    </div>
  );
}
