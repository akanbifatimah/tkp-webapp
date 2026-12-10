import { BellRing, Eye } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { Card, ErrorBanner, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { inputClass } from "@/features/admin/parts";
import { zoneTime, zoneWhen } from "@/features/events/event-time";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useHopLive, useHopMutation } from "./hop-queries";
import type { SlotView } from "./hop-types";
import { answerSummary, errText, MinisterChip, namesIn, Notice, slotWhen, useHop } from "./hop-ui";
import { NowCard } from "./NowCard";
import { SlotDetails } from "./SlotDetails";

/**
 * Now and next (brief: the Duty Manager's live view). The minister's status,
 * call prompts, the handover notes, open items and hours waiting for approval.
 * Refreshes every 30 seconds.
 */
export function LiveBoardPage() {
  const { event, at, has } = useHop();
  const tz = event.timeZone;
  const q = useHopLive(event.id, at);
  const toast = useToast();
  const [viewId, setViewId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const duty = has("hop.live") && has("hop.approve");
  const ack = useHopMutation((pid: string) => api.hop.ackPrompt(event.id, pid, at));
  const hand = useHopMutation(() => api.hop.handover(event.id, note, at));
  if (q.isError) return <ErrorBanner>{errText(q.error)}</ErrorBanner>;
  if (!q.data) return <Skeleton className="h-100 w-full rounded-3xl" />;
  const d = q.data;
  const slots = [d.now, ...d.next].filter((s): s is SlotView => !!s);
  const view = slots.find((s) => s.id === viewId);
  const columns: Column<SlotView>[] = [
    { id: "when", header: "Time", value: (s) => s.startsAt, searchable: false, cell: (s) => <span className="font-bold whitespace-nowrap text-ink">{slotWhen(s, tz)}</span> },
    { id: "minister", header: "Minister", value: (s) => namesIn(s, "minister"), cell: (s) => <span className="flex flex-wrap items-center gap-2">{namesIn(s, "minister") || "Open"}<MinisterChip s={s.ministerStatus} /></span> },
    { id: "dm", header: "Duty Manager", hideBelow: "md", value: (s) => namesIn(s, "duty_manager"), cell: (s) => namesIn(s, "duty_manager") || <span className="font-bold text-crit">None</span> },
    { id: "answers", header: "Answers", hideBelow: "lg", value: answerSummary, cell: answerSummary },
  ];
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_22rem]">
      <div className="min-w-0 space-y-5">
        {d.phase === "before" ? <Notice>It starts {zoneWhen(event.startsAt, tz)}. Here is what comes first.</Notice> : d.phase === "after" ? <Notice tone="ok">168 Hours of Praise has ended. Thank you.</Notice> : null}
        {d.prompts.map((p) => {
          const s = slots.find((x) => x.id === p.slotId);
          return (
            <div key={p.id} className={cn("flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3", p.ackAt ? "bg-cream-200" : "bg-gold-100 ring-1 ring-gold-300")}>
              <BellRing className="size-5 text-maroon-700" aria-hidden />
              <span className="flex-1 text-sm font-semibold text-ink">
                Call the next minister{s ? `, ${namesIn(s, "minister") || "not named yet"}, due ${zoneTime(s.startsAt, tz)}` : ""}.
                {p.ackAt ? ` Done by ${p.ackBy} at ${zoneTime(p.ackAt, tz)}.` : ""}
              </span>
              {!p.ackAt ? (
                <Button size="sm" loading={ack.isPending} onClick={() => ack.mutate(p.id, { onError: (e) => toast.show(errText(e), { tone: "crit" }) })}>
                  I&apos;ve called them
                </Button>
              ) : null}
            </div>
          );
        })}
        {d.now ? <NowCard slot={d.now} duty={duty} onView={() => setViewId(d.now!.id)} /> : <Card className="p-5 text-sm text-muted">No slot is running now.</Card>}
        <DataTable title="Next" rows={d.next} columns={columns} rowKey={(s) => s.id} search={false} print={false} rowActions={(s) => <RowAction label="View everyone in this slot" icon={<Eye />} onClick={() => setViewId(s.id)} />} />
      </div>
      <aside className="space-y-4">
        {d.myShift ? <Notice tone="ok">Your shift: {slotWhen(d.myShift, tz)}</Notice> : null}
        {has("hop.approve") ? (
          <Card className="p-4">
            <p className="text-sm font-bold text-ink">{d.pendingApprovals} hours waiting for approval</p>
            <Link to="/hop/approvals" className="text-sm font-bold text-maroon-700 hover:underline">Open approvals</Link>
          </Card>
        ) : null}
        {d.openItems.length ? (
          <Card className="p-4">
            <h3 className="font-display text-base font-semibold text-maroon-900">Open items</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink">{d.openItems.map((o, i) => <li key={i}>{o.text}</li>)}</ul>
          </Card>
        ) : null}
        <Card className="p-4">
          <h3 className="font-display text-base font-semibold text-maroon-900">Handover notes</h3>
          {d.handovers.length ? (
            <ul className="mt-2 space-y-2">{d.handovers.map((h) => <li key={h.id} className="rounded-xl bg-cream-100 p-2.5 text-sm"><span className="block text-xs font-bold text-muted">{h.by} · {zoneWhen(h.at, tz)}</span>{h.text}</li>)}</ul>
          ) : <p className="mt-1 text-sm text-muted">None yet.</p>}
          {duty ? (
            <div className="mt-3 space-y-2">
              <label htmlFor="ho" className="sr-only">Handover note</label>
              <textarea id="ho" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For the next Duty Manager" className={cn(inputClass(), "h-auto py-2")} />
              <Button size="sm" disabled={!note.trim()} loading={hand.isPending} onClick={() => hand.mutate(undefined, { onSuccess: () => { setNote(""); toast.show("Handover note saved."); } })}>Save note</Button>
            </div>
          ) : null}
        </Card>
      </aside>
      {view ? <SlotDetails slot={view} onClose={() => setViewId(null)} /> : null}
    </div>
  );
}
