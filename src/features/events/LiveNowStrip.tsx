import { Radio } from "lucide-react";
import { Link } from "react-router";
import { useNow } from "./event-queries";
import { zoneSlot } from "./event-time";

/**
 * The Live Now strip (M10 step 6, PRD EV-17): what's on and what's next,
 * worked out on the server. Shown only while the event is live; totals-only
 * viewers see no names.
 */
export function LiveNowStrip({ eventId, name, timeZone, canLive, showName }: { eventId: string; name?: string; timeZone: string; canLive: boolean; showName?: boolean }) {
  const q = useNow(eventId);
  const n = q.data;
  if (!n?.live || !n.now) return null;
  const state = n.now.state === "late" ? `running ${n.now.lateMinutes} minutes late` : n.now.state === "started" ? "started" : n.now.state === "finished" ? "finished" : null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-maroon-800 px-4 py-3 text-sm text-cream-50">
      <span className="inline-flex items-center gap-1.5 rounded-full bg-crit px-2.5 py-0.5 text-xs font-extrabold">
        <Radio className="size-3.5" aria-hidden /> Live now
      </span>
      {showName && name ? <span className="font-bold">{name}</span> : null}
      {n.position ? <span className="text-cream-200">Hour {n.position.index} of {n.position.total}</span> : null}
      <span>
        <span className="font-bold">{zoneSlot(n.now.startsAt, n.now.endsAt, timeZone)}</span>
        {n.now.who ? ` · ${n.now.who}` : n.now.title ? ` · ${n.now.title}` : ""}
        {state ? ` · ${state}` : ""}
      </span>
      {n.next ? (
        <span className="text-cream-200">
          Next {zoneSlot(n.next.startsAt, n.next.endsAt, timeZone)}
          {n.next.who ? ` · ${n.next.who}` : ""}
        </span>
      ) : null}
      {canLive ? (
        <Link to={`/events/${eventId}/live`} className="ml-auto rounded-xl bg-cream-50 px-3 py-1.5 text-xs font-extrabold text-maroon-800 hover:bg-white">
          Open the live view
        </Link>
      ) : null}
    </div>
  );
}
