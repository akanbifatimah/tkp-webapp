import { Eye } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { fromZoneLocal, toZoneLocal } from "@/features/events/event-time";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useHopMutation } from "./hop-queries";
import { HOP_ROLE_LABEL, MINISTER_STATUS_LABEL, type MinisterStatus, type SlotView } from "./hop-types";
import { answerSummary, errText, MinisterChip, namesIn, Notice, slotWhen, timeOrDash, useHop } from "./hop-ui";

const STEPS: MinisterStatus[] = ["contacted", "en_route", "arrived", "ministering"];
const CLOCK_ROLES = new Set(["band", "backup", "protocol", "duty_manager"]);

/** The slot running now. Duty Managers record the actual times (they become the minister's hours). */
export function NowCard({ slot, duty, onView }: { slot: SlotView; duty: boolean; onView: () => void }) {
  const { event, at, has } = useHop();
  const tz = event.timeZone;
  const toast = useToast();
  const now = () => (at ? at : new Date().toISOString());
  const status = useHopMutation((s: MinisterStatus) => api.hop.ministerStatus(event.id, slot.id, { status: s, version: slot.statusVersion, at }));
  const actual = useHopMutation((b: { actualStart: string | null; actualEnd: string | null; note?: string }) => api.hop.actual(event.id, slot.id, b));
  const [noteDraft, setNoteDraft] = useState(slot.liveNote);
  const [behalf, setBehalf] = useState(false);
  const fail = (e: unknown) => toast.show(errText(e), { tone: "crit" });
  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-extrabold tracking-[0.18em] text-crit uppercase">Now</p>
          <h2 className="font-display text-2xl font-semibold text-maroon-950">{namesIn(slot, "minister") || "No minister"}</h2>
          <p className="text-sm font-semibold text-muted">{slotWhen(slot, tz)} · {answerSummary(slot)}</p>
        </div>
        <div className="flex items-center gap-2">
          <MinisterChip s={slot.ministerStatus} />
          <Button size="sm" variant="ghost" icon={<Eye />} onClick={onView}>Everyone</Button>
        </div>
      </div>
      {has("hop.live") ? <div className="flex flex-wrap gap-2" role="group" aria-label="Minister's status">
        {STEPS.filter((s) => duty || s !== "ministering").map((s) => (
          <Button key={s} size="sm" variant={slot.ministerStatus === s ? "primary" : "ghost"} aria-pressed={slot.ministerStatus === s} loading={status.isPending && status.variables === s} onClick={() => status.mutate(s, { onError: fail })}>
            {MINISTER_STATUS_LABEL[s]}
          </Button>
        ))}
      </div> : null}
      <p className="text-sm text-ink">
        <span className="font-bold">Duty Manager:</span> {namesIn(slot, "duty_manager") || "none"} · <span className="font-bold">Protocol:</span> {namesIn(slot, "protocol") || "none"}
      </p>
      {duty ? (
        <div className="space-y-3 rounded-2xl bg-cream-100 p-4">
          <p className="text-sm font-bold text-ink">
            Actual times: {timeOrDash(slot.actualStart, tz)} – {timeOrDash(slot.actualEnd, tz)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" disabled={!!slot.actualStart} onClick={() => actual.mutate({ actualStart: now(), actualEnd: slot.actualEnd, note: noteDraft }, { onError: fail })}>Started now</Button>
            <Button size="sm" variant="ghost" disabled={!slot.actualStart || !!slot.actualEnd} onClick={() => actual.mutate({ actualStart: slot.actualStart, actualEnd: now(), note: noteDraft }, { onSuccess: () => toast.show("Saved. The minister's hours are waiting for approval."), onError: fail })}>Ended now</Button>
            <Button size="sm" variant="ghost" onClick={() => setBehalf((v) => !v)}>Clock someone in</Button>
          </div>
          <div className="flex gap-2">
            <label htmlFor="ln" className="sr-only">Note on this slot</label>
            <input id="ln" value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} placeholder="Note on this slot (not a schedule change)" className={inputClass()} />
            <Button size="sm" variant="ghost" disabled={noteDraft === slot.liveNote} onClick={() => actual.mutate({ actualStart: slot.actualStart, actualEnd: slot.actualEnd, note: noteDraft }, { onSuccess: () => toast.show("Note saved."), onError: fail })}>Save</Button>
          </div>
          {behalf ? <OnBehalf slot={slot} onDone={() => setBehalf(false)} /> : null}
        </div>
      ) : null}
    </Card>
  );
}

function OnBehalf({ slot, onDone }: { slot: SlotView; onDone: () => void }) {
  const { event, at, has } = useHop();
  const tz = event.timeZone;
  const toast = useToast();
  const people = slot.people.filter((p) => CLOCK_ROLES.has(p.role) && p.memberId !== event.my.memberId);
  const [f, setF] = useState({ memberId: people[0]?.memberId ?? "", in: toZoneLocal(at ?? new Date().toISOString(), tz), out: "" });
  const m = useHopMutation(() => api.hop.clockOnBehalf(event.id, { memberId: f.memberId, slotId: slot.id, clockIn: fromZoneLocal(f.in, tz), clockOut: f.out ? fromZoneLocal(f.out, tz) : null }));
  if (!has("hop.live")) return null;
  return (
    <div className="grid gap-3 border-t border-line pt-3 sm:grid-cols-3">
      <Field label="Who" htmlFor="ob-who">
        <select id="ob-who" value={f.memberId} onChange={(e) => setF({ ...f, memberId: e.target.value })} className={selectClass()}>
          {people.map((p) => <option key={p.assignmentId} value={p.memberId}>{p.name} ({HOP_ROLE_LABEL[p.role]})</option>)}
        </select>
      </Field>
      <Field label="Clock in" htmlFor="ob-in"><input id="ob-in" type="datetime-local" value={f.in} onChange={(e) => setF({ ...f, in: e.target.value })} className={inputClass()} /></Field>
      <Field label="Clock out (optional)" htmlFor="ob-out"><input id="ob-out" type="datetime-local" value={f.out} onChange={(e) => setF({ ...f, out: e.target.value })} className={inputClass()} /></Field>
      <div className={cn("flex items-center gap-2 sm:col-span-3")}>
        <Button size="sm" disabled={!f.memberId} loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: () => { toast.show("Clocked in for them."); onDone(); } })}>Clock them in</Button>
        {m.error ? <Notice tone="crit">{errText(m.error)}</Notice> : null}
      </div>
    </div>
  );
}
