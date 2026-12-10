import { Download, Eye } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, Skeleton } from "@/components/ui/misc";
import { Tile } from "@/components/ui/Tile";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { useHopReport } from "./hop-queries";
import { HOP_ROLE_LABEL, type TimeLogRow, type TimeReport } from "./hop-types";
import { downloadText, errText, hoursText, LogChip, slotWhen, timeOrDash, useHop } from "./hop-ui";

type Total = TimeReport["totals"][number];

/** The time report (brief: totals per person; the director exports approved hours as CSV). */
export function HoursPage() {
  const { event, has } = useHop();
  const tz = event.timeZone;
  const q = useHopReport(event.id);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState<Total | null>(null);
  if (q.isError) return <ErrorBanner>{errText(q.error)}</ErrorBanner>;
  if (!q.data) return <Skeleton className="h-100 w-full rounded-3xl" />;
  const { totals, logs } = q.data;
  const sum = (k: "approvedMinutes" | "pendingMinutes") => totals.reduce((n, t) => n + t[k], 0);
  const exportCsv = async () => {
    setBusy(true);
    try {
      const r = await api.hop.exportHours(event.id);
      downloadText(r.fileName, r.csv);
      toast.show(`Exported ${r.rows} approved logs.`);
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
    setBusy(false);
  };
  const columns: Column<Total>[] = [
    { id: "name", header: "Name", value: (t) => t.name, cell: (t) => <span className="font-bold text-ink">{t.name}</span> },
    { id: "approved", header: "Approved", align: "right", value: (t) => t.approvedMinutes, exportValue: (t) => hoursText(t.approvedMinutes), cell: (t) => hoursText(t.approvedMinutes) },
    { id: "pending", header: "Waiting", align: "right", value: (t) => t.pendingMinutes, exportValue: (t) => hoursText(t.pendingMinutes), cell: (t) => (t.pendingMinutes ? <span className="font-bold text-warn">{hoursText(t.pendingMinutes)}</span> : "—") },
  ];
  const mine = who ? logs.filter((l) => l.memberId === who.memberId) : [];
  const logCols: Column<TimeLogRow>[] = [
    { id: "duty", header: "Duty", value: (l) => l.scheduledStart, searchable: false, cell: (l) => <span className="block leading-tight"><span className="block font-bold">{slotWhen({ startsAt: l.scheduledStart, endsAt: l.scheduledEnd }, tz)}</span><span className="text-xs text-muted">{[HOP_ROLE_LABEL[l.role], l.positionLabel].filter(Boolean).join(" · ")}</span></span> },
    { id: "in", header: "In – out", value: (l) => l.clockIn ?? "", cell: (l) => `${timeOrDash(l.clockIn, tz)} – ${timeOrDash(l.clockOut, tz)}` },
    { id: "total", header: "Total", value: (l) => l.minutes ?? 0, cell: (l) => hoursText(l.minutes) },
    { id: "status", header: "Status", value: (l) => l.status, cell: (l) => <LogChip s={l.status} /> },
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Tile label="Approved hours" value={Math.round(sum("approvedMinutes") / 6) / 10} />
        <Tile label="Waiting for approval" value={Math.round(sum("pendingMinutes") / 6) / 10} />
        <Tile label="People with hours" value={totals.length} />
      </div>
      <DataTable
        title="Hours per person"
        rows={totals}
        columns={columns}
        rowKey={(t) => t.memberId}
        numbered
        itemLabel={["person", "people"]}
        exportName={`${event.name} - hours per person`}
        actions={has("hop.export") ? <Button size="sm" icon={<Download />} loading={busy} onClick={() => void exportCsv()}>Export approved hours</Button> : null}
        rowActions={(t) => <RowAction label={`View ${t.name}'s logs`} icon={<Eye />} onClick={() => setWho(t)} />}
        empty={<EmptyState title="No hours yet">Hours appear once people clock in.</EmptyState>}
      />
      {who ? (
        <Dialog open onClose={() => setWho(null)} title={`${who.name}'s hours`} subtitle={`${hoursText(who.approvedMinutes)} approved · ${hoursText(who.pendingMinutes)} waiting`} className="max-w-3xl">
          <DataTable bare rows={mine} columns={logCols} rowKey={(l) => l.id} search={false} itemLabel={["log", "logs"]} exportName={`${who.name} - hours`} />
        </Dialog>
      ) : null}
    </div>
  );
}
