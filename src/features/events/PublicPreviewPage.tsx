import { ArrowLeft, Globe } from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { Chip } from "@/components/ui/Chip";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { selectClass } from "@/features/admin/parts";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { usePublicPreview } from "./event-queries";
import { civilDay, zoneDay, zoneSlot } from "./event-time";
import { SLOT_TYPE_LABEL, zoneLabel } from "./event-types";
import { DayTabs } from "./music-parts";
import type { PublicSlot } from "./publish-types";

/**
 * The public programme, as the app and website will show it (M10 step 5,
 * PRD EV-16): only the allow-listed fields, names as the sharing settings
 * allow, never contacts or internal notes. Viewers can switch to their own
 * time zone (EV-37).
 */
export function PublicPreviewPage() {
  const { id } = useParams();
  const q = usePublicPreview(id);
  const mine = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [zone, setZone] = useState<"event" | "mine">("event");
  const [day, setDay] = useState("");
  const p = q.data;
  const tz = zone === "mine" ? mine : (p?.event.timeZone ?? "America/Chicago");
  const rows = useMemo(() => (p ? p.days.filter((d) => !day || d.date === day).flatMap((d) => d.slots) : []), [p, day]);
  if (q.isError) return <ErrorBanner>{q.error.message}</ErrorBanner>;
  if (!p) return <Skeleton className="mt-6 h-125 w-full rounded-3xl" />;
  const columns: Column<PublicSlot>[] = [
    { id: "when", header: "Time", value: (s) => s.startsAt, exportValue: (s) => `${zoneDay(s.startsAt, tz)} ${zoneSlot(s.startsAt, s.endsAt, tz)}`, searchable: false, className: "whitespace-nowrap", cell: (s) => <span className="leading-tight">{!day ? <span className="block text-xs font-bold text-muted">{zoneDay(s.startsAt, tz)}</span> : null}<span className="font-bold text-ink">{zoneSlot(s.startsAt, s.endsAt, tz)}</span></span> },
    {
      id: "what",
      header: "Programme",
      value: (s) => `${s.title} ${s.who ?? ""}`,
      cell: (s) => (
        <span className="block leading-snug">
          <span className="block font-bold text-ink">{s.who ?? (s.open ? (s.type === "prayer" ? "Open prayer" : "To be announced") : "To be announced")}</span>
          <span className="block text-sm text-muted">{s.title || SLOT_TYPE_LABEL[s.type]}</span>
        </span>
      ),
    },
    { id: "note", header: "Note", hideBelow: "md", sortable: false, value: (s) => s.note ?? "", className: "text-sm text-muted", cell: (s) => s.note ?? "—" },
    ...(rows.some((s) => s.band !== null) ? [{ id: "band", header: "Band", hideBelow: "lg" as const, value: (s: PublicSlot) => s.band ?? "", cell: (s: PublicSlot) => s.band ?? "—" }] : []),
  ];
  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={fadeUp}>
        <Link to={`/events/${id}`} className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> {p.event.name}
        </Link>
      </motion.div>
      <PageHeader title="Public Programme" meta={`What the app and website show. Address: /public/events/${p.event.slug}/programme`} />
      <motion.div variants={fadeUp} className="flex flex-wrap items-center gap-3 rounded-2xl bg-cream-200 px-4 py-3 text-sm text-ink">
        <Globe className="size-4 text-maroon-700" aria-hidden />
        <span className="flex-1">Never shown: phone numbers, emails, internal notes and honorarium. Names follow the event's sharing settings; youth choirs show the group's name only.</span>
        {p.event.live ? <Chip tone="crit">Live now</Chip> : null}
      </motion.div>
      <div className="space-y-3">
        <DayTabs days={p.days.map((d) => ({ date: d.date, label: civilDay(d.date), n: d.slots.length }))} value={day} onChange={setDay} all={p.days.reduce((n, d) => n + d.slots.length, 0)} />
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(s) => s.id}
          itemLabel={["slot", "slots"]}
          searchPlaceholder="Search by name or title"
          exportName={`${p.event.name} - public programme`}
          defaultPageSize={50}
          toolbar={
            <label className="block">
              <span className="sr-only">Time zone</span>
              <select value={zone} onChange={(e) => setZone(e.target.value as "event" | "mine")} className={cn(selectClass(zone === "mine"), "h-10 w-auto")}>
                <option value="event">{zoneLabel(p.event.timeZone)}</option>
                <option value="mine">My time zone ({mine})</option>
              </select>
            </label>
          }
          empty={<EmptyState title="Nothing public yet">Slots marked public show here.</EmptyState>}
        />
      </div>
    </motion.div>
  );
}
