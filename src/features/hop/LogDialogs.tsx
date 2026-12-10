import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass } from "@/features/admin/parts";
import { fromZoneLocal, toZoneLocal } from "@/features/events/event-time";
import { api } from "@/lib/api";
import { useHopMutation } from "./hop-queries";
import type { TimeLogRow } from "./hop-types";
import { errText, Notice, slotWhen, useHop } from "./hop-ui";

/** Correct the times, with a reason, then approve. The original times are kept. */
export function AdjustDialog({ log, onClose }: { log: TimeLogRow; onClose: () => void }) {
  const { event, at } = useHop();
  const tz = event.timeZone;
  const toast = useToast();
  const [f, setF] = useState({ in: toZoneLocal(log.clockIn ?? log.scheduledStart, tz), out: toZoneLocal(log.clockOut ?? log.scheduledEnd, tz), reason: "" });
  const m = useHopMutation(() => api.hop.adjust(event.id, log.id, { clockIn: fromZoneLocal(f.in, tz), clockOut: fromZoneLocal(f.out, tz), reason: f.reason, rowVer: log.rowVer, at }));
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Adjust ${log.name}'s hours`}
      subtitle={`Scheduled ${slotWhen({ startsAt: log.scheduledStart, endsAt: log.scheduledEnd }, tz)}. Saving approves them and locks them.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!f.reason.trim()} loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: () => { toast.show("Adjusted and approved."); onClose(); } })}>Adjust and approve</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Clock in" htmlFor="aj-in"><input id="aj-in" type="datetime-local" value={f.in} onChange={(e) => setF({ ...f, in: e.target.value })} className={inputClass()} /></Field>
        <Field label="Clock out" htmlFor="aj-out"><input id="aj-out" type="datetime-local" value={f.out} onChange={(e) => setF({ ...f, out: e.target.value })} className={inputClass()} /></Field>
        <Field label="Reason (they see it)" htmlFor="aj-why" className="sm:col-span-2"><input id="aj-why" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} className={inputClass()} maxLength={300} /></Field>
      </div>
      {m.error ? <div className="mt-3"><Notice tone="crit">{errText(m.error)}</Notice></div> : null}
    </Dialog>
  );
}

/** Send the hours back with a reason; the member corrects and resubmits. */
export function RejectDialog({ log, onClose }: { log: TimeLogRow; onClose: () => void }) {
  const { event, at } = useHop();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const m = useHopMutation(() => api.hop.reject(event.id, log.id, { reason, at }));
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Reject ${log.name}'s hours?`}
      subtitle="They're told why and asked to correct and resubmit them."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} data-autofocus>Cancel</Button>
          <Button variant="danger" disabled={!reason.trim()} loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: () => { toast.show("Rejected. They've been told."); onClose(); } })}>Reject hours</Button>
        </>
      }
    >
      <Field label="Why?" htmlFor="rj-why"><input id="rj-why" value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass()} maxLength={300} /></Field>
      {m.error ? <div className="mt-3"><Notice tone="crit">{errText(m.error)}</Notice></div> : null}
    </Dialog>
  );
}
