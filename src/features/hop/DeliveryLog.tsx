import { useState } from "react";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Skeleton } from "@/components/ui/misc";
import { formatStamp } from "@/lib/time";
import { useHopDeliveries } from "./hop-queries";
import type { DeliveryKind, DeliveryRow, DeliveryStatus } from "./hop-types";
import { errText, FilterSelect, Notice, useHop } from "./hop-ui";

const KIND: Record<DeliveryKind, string> = {
  invite: "Invite",
  published: "Schedule published",
  changed: "Schedule changed",
  reminder: "Reminder",
  call_prompt: "Call the next minister",
  missed_clock_in: "Missed clock-in",
  approval_waiting: "Hours to approve",
  approval_result: "Hours approved or rejected",
  declined: "Someone declined",
};
const TONE: Record<DeliveryStatus, ChipTone> = { queued: "neutral", sent: "phase", delivered: "ok", failed: "crit" };

/** Every email and push (brief: "log delivery status"), so the director sees who couldn't be reached. */
export function DeliveryLog({ onClose }: { onClose: () => void }) {
  const { event } = useHop();
  const [status, setStatus] = useState("failed");
  const q = useHopDeliveries(event.id, status);
  const columns: Column<DeliveryRow>[] = [
    { id: "at", header: "When", value: (d) => d.at, searchable: false, exportValue: (d) => formatStamp(d.at), cell: (d) => <span className="whitespace-nowrap">{formatStamp(d.at)}</span> },
    { id: "name", header: "To", value: (d) => d.name, cell: (d) => <span className="font-bold text-ink">{d.name}</span> },
    { id: "kind", header: "What", value: (d) => KIND[d.kind], cell: (d) => KIND[d.kind] },
    { id: "channel", header: "By", value: (d) => d.channel, cell: (d) => (d.channel === "push" ? "Push" : "Email") },
    { id: "status", header: "Status", value: (d) => d.status, cell: (d) => <span className="block"><Chip tone={TONE[d.status]}>{d.status}</Chip>{d.error ? <span className="mt-0.5 block text-xs text-crit">{d.error}</span> : null}</span> },
  ];
  return (
    <Dialog open onClose={onClose} title="Delivery log" subtitle="Every invite, reminder and alert, by email and push." className="max-w-4xl">
      {q.isError ? (
        <Notice tone="crit">{errText(q.error)}</Notice>
      ) : !q.data ? (
        <Skeleton className="h-60 w-full rounded-2xl" />
      ) : (
        <DataTable
          bare
          rows={q.data.items}
          columns={columns}
          rowKey={(d) => d.id}
          itemLabel={["message", "messages"]}
          exportName={`${event.name} - deliveries`}
          toolbar={<FilterSelect label="Status" value={status} onChange={setStatus} options={[["failed", "Failed only"], ["", "Everything"], ["sent", "Sent"], ["delivered", "Delivered"]]} />}
          empty={<p className="p-6 text-center text-sm text-muted">{status === "failed" ? "Nothing failed. Everyone was reached." : "Nothing sent yet."}</p>}
        />
      )}
    </Dialog>
  );
}
