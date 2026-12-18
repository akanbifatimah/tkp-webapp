import { Navigate } from "react-router";
import { Eye, LogIn, LogOut, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { DataTable, DetailList, DetailSection, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass } from "@/features/admin/parts";
import { fromZoneLocal, toZoneLocal, zoneWhen } from "@/features/events/event-time";
import { api } from "@/lib/api";
import { useHopMe, useHopMutation } from "./hop-queries";
import { HOP_ROLE_LABEL, type MyBlock } from "./hop-types";
import { AnswerChip, errText, hoursText, LogChip, Notice, slotWhen, timeOrDash, useHop } from "./hop-ui";

/** My schedule (brief: "see my slots, confirm or decline, clock in and out"). */
const CLOCKS = new Set(["band", "backup", "duty_manager", "protocol"]);

export function MySchedulePage() {
  const { event, at, has } = useHop();
  const q = useHopMe(at);
  const toast = useToast();
  const [view, setView] = useState<MyBlock | null>(null);
  const [fix, setFix] = useState<MyBlock | null>(null);
  const tz = event.timeZone;
  const now = at ? Date.parse(at) : Date.now();
  const clock = useHopMutation((v: { b: MyBlock; out: boolean }) => {
    const base = { eventId: event.id, clientTime: new Date(now).toISOString(), at };
    return v.out ? api.hop.clockOut({ ...base, timeLogId: v.b.log!.id }) : api.hop.clockIn({ ...base, blockId: v.b.id });
  });
  if (q.isError) return <ErrorBanner>{errText(q.error)}</ErrorBanner>;
  if (!q.data) return <Skeleton className="h-100 w-full rounded-3xl" />;
  const me = q.data;
  // An admin who isn't on the roster has no schedule of their own: open the year's schedule.
  if ((!me.member || me.event?.id !== event.id) && has("hop.admin")) return <Navigate to="/hop/schedule" replace />;
  if (!me.member || me.event?.id !== event.id)
    return (
      <EmptyState title="You're not on this year's roster">
        {has("hop.admin") ? "You can set the year up and add its Choir Director in Members." : "Ask the Choir Director to add you."}
      </EmptyState>
    );
  if (event.status === "draft") return <EmptyState title="Nothing published yet">The Choir Director hasn&apos;t published the schedule. You&apos;ll be told when it&apos;s ready.</EmptyState>;
  const doClock = (b: MyBlock, out: boolean) =>
    clock.mutate({ b, out }, { onSuccess: () => toast.show(out ? "Clocked out. Your hours are waiting for approval." : "Clocked in."), onError: (e) => toast.show(errText(e), { tone: "crit" }) });
  const canClock = (b: MyBlock) => has("hop.clock") && CLOCKS.has(b.role);
  const columns: Column<MyBlock>[] = [
    { id: "when", header: "When", value: (b) => b.startsAt, exportValue: (b) => slotWhen(b, tz), searchable: false, cell: (b) => <span className="font-bold text-ink">{slotWhen(b, tz)}</span> },
    { id: "role", header: "Role", value: (b) => HOP_ROLE_LABEL[b.role], cell: (b) => [HOP_ROLE_LABEL[b.role], b.slots[0]?.positionLabel].filter(Boolean).join(" · ") },
    {
      id: "answer",
      header: "Your answer",
      value: (b) => (b.slots.some((s) => s.answer === "declined") ? "Declined" : b.slots.every((s) => s.answer === "confirmed") ? "Confirmed" : "Waiting"),
      cell: (b) => <AnswerChip a={b.slots.some((s) => s.answer === "declined") ? "declined" : b.slots.every((s) => s.answer === "confirmed") ? "confirmed" : "pending"} />,
    },
    { id: "hours", header: "Hours", hideBelow: "md", value: (b) => b.log?.status ?? "", cell: (b) => (b.log ? <span className="flex items-center gap-2"><LogChip s={b.log.status} /> {hoursText(b.log.minutes)}</span> : "—") },
  ];
  return (
    <div className="space-y-4">
      <Notice>
        {me.nextDuty ? `Your next duty: ${zoneWhen(me.nextDuty.startsAt, tz)}.` : "You have no more duties this year."} Roles: {me.roles.map((r) => HOP_ROLE_LABEL[r]).join(", ")}.
      </Notice>
      {has("hop.clock") ? <MyHours blocks={me.blocks} /> : null}
      <DataTable
        title="My duties"
        rows={me.blocks}
        columns={columns}
        rowKey={(b) => b.id}
        numbered
        itemLabel={["duty", "duties"]}
        exportName={`${event.name} - my schedule`}
        empty={<EmptyState title="No duties">You aren&apos;t in any slot yet.</EmptyState>}
        rowActions={(b) => {
          const open = now >= Date.parse(b.clockInFrom) && now < Date.parse(b.endsAt) + 6 * 3_600_000;
          return (
            <>
              <RowAction label="View and answer" icon={<Eye />} onClick={() => setView(b)} />
              {canClock(b) && !b.log ? <RowAction label="Clock in" icon={<LogIn />} tone="primary" onClick={() => doClock(b, false)} disabled={!open} disabledReason={`Clock-in opens ${zoneWhen(b.clockInFrom, tz)}`} /> : null}
              {canClock(b) && b.log?.status === "clocked_in" ? <RowAction label="Clock out" icon={<LogOut />} onClick={() => doClock(b, true)} /> : null}
              {b.log?.status === "rejected" ? <RowAction label="Correct and resubmit" icon={<RotateCcw />} onClick={() => setFix(b)} /> : null}
            </>
          );
        }}
      />
      {view ? <BlockDialog b={view} onClose={() => setView(null)} /> : null}
      {fix ? <ResubmitDialog b={fix} onClose={() => setFix(null)} /> : null}
    </div>
  );
}

/**
 * My hours: the running total for people who clock in (band, backup, Duty
 * Managers, Protocol), so they can follow their hours through approval.
 */
function MyHours({ blocks }: { blocks: MyBlock[] }) {
  const logs = blocks.flatMap((b) => (b.log ? [b.log] : []));
  const sum = (s: string) => logs.filter((l) => l.status === s).reduce((n, l) => n + (l.minutes ?? 0), 0);
  const scheduled = blocks.filter((b) => CLOCKS.has(b.role)).reduce((n, b) => n + (Date.parse(b.endsAt) - Date.parse(b.startsAt)) / 60_000, 0);
  const rejected = logs.filter((l) => l.status === "rejected").length;
  const tiles: [string, string, string][] = [
    ["Approved", hoursText(sum("approved")), "A Duty Manager has approved these."],
    ["Waiting for approval", hoursText(sum("pending")), "A Duty Manager approves them."],
    ["To correct", rejected ? `${rejected} ${rejected === 1 ? "duty" : "duties"}` : "None", rejected ? "Use Correct and resubmit on the duty." : "Nothing was rejected."],
    ["Scheduled this year", hoursText(scheduled), "Your duties that need clocking in."],
  ];
  return (
    <section aria-labelledby="my-hours" className="rounded-3xl bg-white p-5 ring-1 ring-line">
      <h2 id="my-hours" className="font-display text-xl font-semibold text-maroon-900">My hours</h2>
      <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map(([label, value, hint]) => (
          <div key={label} className="rounded-2xl bg-cream-50 p-4 ring-1 ring-line">
            <dt className="text-xs font-extrabold tracking-wider text-muted uppercase">{label}</dt>
            <dd className="mt-1 font-display text-2xl font-semibold text-ink">{value}</dd>
            <dd className="mt-1 text-xs text-muted">{hint}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * One answer for the whole duty, as on the phone (tkp-hub-mobile DutyCard): a
 * 12-hour duty is one Confirm, not twelve. It answers every slot still waiting
 * that hasn't started; each slot keeps its own answer underneath.
 */
function BlockDialog({ b, onClose }: { b: MyBlock; onClose: () => void }) {
  const { event, at } = useHop();
  const tz = event.timeZone;
  const toast = useToast();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const now = at ? Date.parse(at) : Date.now();
  const open = b.slots.filter((s) => s.answer === "pending" && Date.parse(s.startsAt) > now);
  const m = useHopMutation(async (answer: "confirm" | "decline") => {
    for (const s of open) await api.hop.answer(s.assignmentId, { answer, reason, at });
  });
  const send = (answer: "confirm" | "decline") =>
    m.mutate(answer, { onSuccess: () => { toast.show(answer === "confirm" ? "Confirmed. Thank you." : "Declined. The Choir Director has been told."); onClose(); } });
  const span = open.length === b.slots.length ? "this duty" : `the ${open.length} ${open.length === 1 ? "slot" : "slots"} still waiting`;
  return (
    <Dialog open onClose={onClose} title={`${HOP_ROLE_LABEL[b.role]} · ${slotWhen(b, tz)}`}>
      <div className="space-y-4">
        {open.length ? (
          <section className="rounded-2xl bg-cream-50 p-4 ring-1 ring-line">
            {declining ? (
              <div className="space-y-3">
                <Field label="Why can't you make it?" htmlFor="why">
                  <input id="why" value={reason} onChange={(x) => setReason(x.target.value)} className={inputClass()} maxLength={300} />
                </Field>
                <p className="text-sm text-muted">This declines {span}. You can&apos;t change a decline here; the Choir Director will find someone else.</p>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => setDeclining(false)} data-autofocus>Cancel</Button>
                  <Button variant="danger" disabled={!reason.trim()} loading={m.isPending} onClick={() => send("decline")}>Decline {span}</Button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-sm font-bold text-ink">Can you make {span}?</p>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" loading={m.isPending} onClick={() => send("confirm")}>Confirm</Button>
                  <Button size="sm" variant="ghost" onClick={() => setDeclining(true)}>Can&apos;t make it</Button>
                </div>
              </>
            )}
          </section>
        ) : null}
        {b.slots.map((s) => (
          <DetailSection key={s.slotId} title={slotWhen(s, tz)}>
            <DetailList items={[["Position", s.positionLabel], ["Minister", s.minister], ["Your answer", <AnswerChip key="a" a={s.answer} />]]} />
          </DetailSection>
        ))}
        {b.log ? (
          <DetailSection title="Hours">
            <DetailList items={[["Status", <LogChip key="s" s={b.log.status} />], ["In", timeOrDash(b.log.clockIn, tz)], ["Out", timeOrDash(b.log.clockOut, tz)], ["Total", hoursText(b.log.minutes)], ["Rejected because", b.log.rejectReason]]} />
          </DetailSection>
        ) : null}
        {m.error ? <Notice tone="crit">{errText(m.error)}</Notice> : null}
      </div>
    </Dialog>
  );
}

function ResubmitDialog({ b, onClose }: { b: MyBlock; onClose: () => void }) {
  const { event, at } = useHop();
  const tz = event.timeZone;
  const log = b.log!;
  const [f, setF] = useState({ in: toZoneLocal(log.clockIn ?? b.startsAt, tz), out: toZoneLocal(log.clockOut ?? b.endsAt, tz), note: "" });
  const m = useHopMutation(() => api.hop.resubmit(log.id, { eventId: event.id, clockIn: fromZoneLocal(f.in, tz), clockOut: fromZoneLocal(f.out, tz), note: f.note, at }));
  return (
    <Dialog
      open
      onClose={onClose}
      title="Correct your hours"
      subtitle={`Rejected: ${log.rejectReason ?? ""}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: onClose })}>Resubmit</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Clock in" htmlFor="rs-in"><input id="rs-in" type="datetime-local" value={f.in} onChange={(x) => setF({ ...f, in: x.target.value })} className={inputClass()} /></Field>
        <Field label="Clock out" htmlFor="rs-out"><input id="rs-out" type="datetime-local" value={f.out} onChange={(x) => setF({ ...f, out: x.target.value })} className={inputClass()} /></Field>
        <Field label="Note for the approver" htmlFor="rs-note" className="sm:col-span-2"><input id="rs-note" value={f.note} onChange={(x) => setF({ ...f, note: x.target.value })} className={inputClass()} /></Field>
      </div>
      {m.error ? <div className="mt-3"><Notice tone="crit">{errText(m.error)}</Notice></div> : null}
    </Dialog>
  );
}
