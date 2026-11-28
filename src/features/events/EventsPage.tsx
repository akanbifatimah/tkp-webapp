import { CalendarClock, CalendarRange, FilePen, Inbox, ListOrdered, Plus, Search, Users } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "@/components/ui/Button";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { Tile } from "@/components/ui/Tile";
import { inputClass, selectClass } from "@/features/admin/parts";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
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

export function EventsPage() {
  const navigate = useNavigate();
  const [when, setWhen] = useState<EventsQuery["when"]>("upcoming");
  const [q, setQ] = useState("");
  const [type, setType] = useState<"" | EventType>("");
  const r = useEvents({ when, q, type });
  const d = r.data;

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <PageHeader
        eyebrow="Events"
        title="Events"
        tagline={
          d?.scope === "mine"
            ? "The events you run or serve on."
            : d?.scope === "summary"
              ? "Every event's totals and readiness."
              : "Build programmed events like 168 Hours of Praise slot by slot, or add a standard event."
        }
        actions={
          <>
            {d?.can.directory ? (
              <Button variant="ghost" icon={<Users className="size-4" />} onClick={() => void navigate("/events/people")}>
                People directory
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

          <Card className="space-y-3 p-4 sm:p-5">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={when === t.id}
                  onClick={() => setWhen(t.id)}
                  className={cn(
                    "inline-flex h-9 items-center rounded-full border px-3.5 text-sm font-bold transition-colors",
                    when === t.id ? "border-maroon-700 bg-maroon-700 text-cream-50" : "border-line bg-white text-muted hover:text-ink",
                  )}
                >
                  {t.label} ({d.counts[t.id]})
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <label className="relative block flex-1">
                <span className="sr-only">Search events</span>
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, department or series…" className={cn(inputClass(), "pl-10")} />
              </label>
              <label className="sm:w-52">
                <span className="sr-only">Type</span>
                <select value={type} onChange={(e) => setType(e.target.value as "" | EventType)} className={selectClass(!!type)}>
                  <option value="">Every kind of event</option>
                  <option value="programmed">Programmed events</option>
                  <option value="standard">Standard events</option>
                </select>
              </label>
            </div>
          </Card>

          {d.items.length ? (
            <motion.ul variants={stagger(0.03)} initial="hidden" animate="show" className="space-y-3">
              {d.items.map((e) => (
                <motion.li key={e.id} variants={fadeUp}>
                  <Link
                    to={`/events/${e.id}`}
                    className="flex flex-col gap-3 rounded-3xl border border-white bg-white p-4 shadow-card transition-shadow hover:shadow-lift sm:p-5 lg:flex-row lg:items-center"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-lg leading-snug font-semibold text-maroon-950">{e.name}</span>
                        <VisibilityChip v={e.visibility} />
                        <TypeChip t={e.type} />
                        {e.when === "live" ? <span className="rounded-full bg-crit px-2 py-0.5 text-xs font-extrabold text-white">Live now</span> : null}
                      </p>
                      <p className="text-sm text-ink">
                        <WhenRange from={e.startsAt} to={e.endsAt} tz={e.timeZone} />
                      </p>
                      <p className="text-sm text-muted">
                        {e.department}
                        {e.series ? ` · ${e.series}${e.edition ? ` (${e.edition} edition)` : ""}` : ""}
                        {e.type === "programmed" ? ` · ${e.slots} ${e.slots === 1 ? "slot" : "slots"}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-3 lg:flex-col lg:items-end">
                      {e.when === "past" ? (
                        <span className="text-xs font-bold text-muted">Ended</span>
                      ) : e.setupDone ? (
                        <ReadyMeter done={e.ready.done} total={e.ready.total} />
                      ) : (
                        <span className="text-xs font-bold text-gold-800">Setup in progress · step {e.setupStep} of 6</span>
                      )}
                    </div>
                  </Link>
                </motion.li>
              ))}
            </motion.ul>
          ) : (
            <Card>
              <EmptyState icon={<Inbox />} title={q || type ? "No events match" : when === "drafts" ? "No drafts" : when === "past" ? "No past events" : "Nothing coming up"}>
                {q || type ? "Try another search." : d.can.create ? "Start one with New event. 168 Hours of Praise has its own template." : "Events you're on the team for show here."}
              </EmptyState>
            </Card>
          )}
        </>
      )}
    </motion.div>
  );
}
