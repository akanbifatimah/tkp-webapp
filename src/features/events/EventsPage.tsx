import { CalendarClock, CalendarRange, Eye, FilePen, Inbox, ListOrdered, Plus, Users } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "@/components/ui/Button";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { Tile } from "@/components/ui/Tile";
import { selectClass } from "@/features/admin/parts";
import { cn } from "@/lib/cn";
import { stagger } from "@/lib/motion";
import { LiveNowStrip } from "./LiveNowStrip";
import { ReadyMeter, TypeChip, VisibilityChip, WhenRange } from "./event-parts";
import { useEvents } from "./event-queries";
import { zoneWhen } from "./event-time";
import type { EventsQuery, EventType } from "./event-types";

/**
 * Events (M10 step 1, PRD 5.9): programmed events like 168 Hours of Praise,
 * built slot by slot, and standard ones. A programmed event is still one
 * entry on the calendar (EV-1).
 */

const TABS: { id: EventsQuery["when"]; label: string }[] = [
  { id: "upcoming", label: "Upcoming" },
  { id: "drafts", label: "Drafts" },
  { id: "past", label: "Past" },
  { id: "all", label: "All" },
];

const daysUntil = (iso: string) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000));

type EventRow = NonNullable<ReturnType<typeof useEvents>["data"]>["items"][number];

const columns: Column<EventRow>[] = [
  {
    id: "event",
    header: "Event",
    value: (e) => `${e.name} ${e.department} ${e.series ?? ""} ${e.edition ?? ""}`,
    exportValue: (e) => e.name,
    label: "Event",
    cell: (e) => (
      <Link to={`/events/${e.id}`} className="block">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-maroon-950 hover:underline">{e.name}</span>
          {e.when === "live" ? <span className="rounded-full bg-crit px-2 py-0.5 text-xs font-extrabold text-white">Live now</span> : null}
        </span>
        <span className="mt-1 flex flex-wrap gap-1.5">
          <VisibilityChip v={e.visibility} />
          <TypeChip t={e.type} />
        </span>
      </Link>
    ),
  },
  { id: "when", header: "When", value: (e) => e.startsAt, searchable: false, className: "text-sm text-ink", cell: (e) => <WhenRange from={e.startsAt} to={e.endsAt} tz={e.timeZone} /> },
  {
    id: "dept",
    header: "Department · series",
    hideBelow: "lg",
    value: (e) => `${e.department}${e.series ? ` · ${e.series}${e.edition ? ` (${e.edition} edition)` : ""}` : ""}`,
    className: "text-sm text-muted",
    cell: (e) => `${e.department}${e.series ? ` · ${e.series}${e.edition ? ` (${e.edition} edition)` : ""}` : ""}`,
  },
  { id: "slots", header: "Slots", align: "right", hideBelow: "xl", value: (e) => (e.type === "programmed" ? e.slots : null), searchable: false, className: "tabular", cell: (e) => (e.type === "programmed" ? e.slots : "—") },
  {
    id: "ready",
    header: "Readiness",
    hideBelow: "md",
    value: (e) => (e.when === "past" ? "Ended" : e.setupDone ? `${e.ready.done} of ${e.ready.total} ready` : `Setup step ${e.setupStep} of 6`),
    searchable: false,
    cell: (e) =>
      e.when === "past" ? (
        <span className="text-xs font-bold text-muted">Ended</span>
      ) : e.setupDone ? (
        <ReadyMeter done={e.ready.done} total={e.ready.total} />
      ) : (
        <span className="text-xs font-bold whitespace-nowrap text-gold-800">Setup · step {e.setupStep} of 6</span>
      ),
  },
];

export function EventsPage() {
  const navigate = useNavigate();
  const [when, setWhen] = useState<EventsQuery["when"]>("upcoming");
  const [type, setType] = useState<"" | EventType>("");
  // The table searches name, department and series itself.
  const r = useEvents({ when, q: "", type });
  const d = r.data;

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <PageHeader
        title="Events"
        actions={
          <>
            {d?.can.directory ? (
              <Button variant="ghost" icon={<Users className="size-4" />} onClick={() => void navigate("/events/people")}>
                People Directory
              </Button>
            ) : null}
            {d?.can.create ? (
              <Button icon={<Plus className="size-4" />} onClick={() => void navigate("/events/new")}>
                New event
              </Button>
            ) : null}
          </>
        }
      />
      {r.isError ? <ErrorBanner>{r.error.message}</ErrorBanner> : null}
      {!d ? (
        <Skeleton className="h-125 w-full rounded-3xl" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Tile label="Upcoming" value={d.counts.upcoming} icon={<CalendarRange />} accent="maroon" hint="Events that haven't ended yet" onClick={() => setWhen("upcoming")} selected={when === "upcoming"} />
            <Tile label="Drafts" value={d.counts.drafts} icon={<FilePen />} accent="gold" hint="Not published yet" onClick={() => setWhen("drafts")} selected={when === "drafts"} />
            <Tile label="Upcoming slots" value={d.stats.upcomingSlots} icon={<ListOrdered />} accent="teal" hint="Across upcoming programmed events" />
            <Tile
              label="Days to the next event"
              value={d.stats.next ? daysUntil(d.stats.next.startsAt) : 0}
              icon={<CalendarClock />}
              accent="blue"
              hint={d.stats.next ? `${d.stats.next.name} · ${zoneWhen(d.stats.next.startsAt, "America/Chicago")}` : "Nothing scheduled"}
            />
          </div>

          {d.items
            .filter((e) => e.when === "live" && e.type === "programmed")
            .map((e) => (
              <LiveNowStrip key={e.id} eventId={e.id} name={e.name} timeZone={e.timeZone} canLive={false} showName />
            ))}
          <DataTable
            rows={d.items}
            columns={columns}
            rowKey={(e) => e.id}
            itemLabel={["event", "events"]}
            searchPlaceholder="Search by name, department or series"
            exportName={`Events - ${TABS.find((t) => t.id === when)?.label ?? ""}`}
            toolbar={
              <>
                <label className="block">
                  <span className="sr-only">Show</span>
                  <select value={when} onChange={(e) => setWhen(e.target.value as EventsQuery["when"])} className={cn(selectClass(when !== "all"), "h-10 w-auto")}>
                    {TABS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label} ({d.counts[t.id]})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="sr-only">Type</span>
                  <select value={type} onChange={(e) => setType(e.target.value as "" | EventType)} className={cn(selectClass(!!type), "h-10 w-auto")}>
                    <option value="">Every kind of event</option>
                    <option value="programmed">Programmed events</option>
                    <option value="standard">Standard events</option>
                  </select>
                </label>
              </>
            }
            empty={
              <EmptyState icon={<Inbox />} title={type ? "No events match" : when === "drafts" ? "No drafts" : when === "past" ? "No past events" : "Nothing coming up"}>
                {type ? "Try another kind of event." : d.can.create ? "Start one with New event. 168 Hours of Praise has its own template." : "Events you're on the team for show here."}
              </EmptyState>
            }
            rowActions={(e) => (
              <>
                <RowAction label={`Open ${e.name}`} icon={<Eye />} to={`/events/${e.id}`} />
                {e.type === "programmed" ? <RowAction label="Open the programme" icon={<ListOrdered />} to={`/events/${e.id}/programme`} /> : null}
                {!e.setupDone && e.when !== "past" ? <RowAction label={`Continue setup (step ${e.setupStep} of 6)`} icon={<FilePen />} to={`/events/${e.id}/setup/${e.setupStep}`} tone="primary" /> : null}
              </>
            )}
          />
        </>
      )}
    </motion.div>
  );
}
