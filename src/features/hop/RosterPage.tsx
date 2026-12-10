import { Eye } from "lucide-react";
import { useMemo, useState } from "react";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { EmptyState, ErrorBanner, Skeleton } from "@/components/ui/misc";
import { civilDay, zoneDate, zoneSlot } from "@/features/events/event-time";
import { DayTabs } from "@/features/events/music-parts";
import { useHopRoster } from "./hop-queries";
import { HOP_ROLE_LABEL, HOP_ROLES, type SlotView } from "./hop-types";
import { answerSummary, errText, FilterSelect, MinisterChip, namesIn, useHop } from "./hop-ui";
import { SlotDetails } from "./SlotDetails";

/**
 * The full roster (brief: Choir Director and Duty Managers see everything;
 * Protocol sees upcoming ministers only). By day, with role and band filters.
 */
export function RosterPage() {
  const { event } = useHop();
  const tz = event.timeZone;
  const [day, setDay] = useState("");
  const [role, setRole] = useState("");
  const [bandId, setBandId] = useState("");
  const all = useHopRoster(event.id, { role, bandId });
  const [viewId, setViewId] = useState<string | null>(null);
  const items = useMemo(() => all.data?.items ?? [], [all.data]);
  const days = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of items) m.set(zoneDate(s.startsAt, tz), (m.get(zoneDate(s.startsAt, tz)) ?? 0) + 1);
    return [...m].map(([date, n]) => ({ date, label: civilDay(date), n }));
  }, [items, tz]);
  if (all.isError) return <ErrorBanner>{errText(all.error)}</ErrorBanner>;
  if (!all.data) return <Skeleton className="h-100 w-full rounded-3xl" />;
  const rows = day ? items.filter((s) => zoneDate(s.startsAt, tz) === day) : items;
  const view = items.find((s) => s.id === viewId);
  const bandName = (s: SlotView) => event.bands.find((b) => b.id === s.bandId)?.code ?? "";
  const columns: Column<SlotView>[] = [
    { id: "when", header: "Time", value: (s) => s.startsAt, exportValue: (s) => `${s.startsAt.slice(0, 10)} ${zoneSlot(s.startsAt, s.endsAt, tz)}`, searchable: false, className: "whitespace-nowrap", cell: (s) => <span className="font-bold text-ink">{!day ? <span className="block text-xs text-muted">{civilDay(zoneDate(s.startsAt, tz))}</span> : null}{zoneSlot(s.startsAt, s.endsAt, tz)}</span> },
    { id: "minister", header: "Minister", value: (s) => namesIn(s, "minister"), cell: (s) => <span className="flex flex-wrap items-center gap-2">{namesIn(s, "minister") || <span className="font-bold text-warn">Open</span>}<MinisterChip s={s.ministerStatus} /></span> },
    { id: "band", header: "Band", hideBelow: "md", value: bandName, cell: (s) => bandName(s) || "—" },
    { id: "dm", header: "Duty Manager", hideBelow: "lg", value: (s) => namesIn(s, "duty_manager"), cell: (s) => namesIn(s, "duty_manager") || <span className="font-bold text-crit">None</span> },
    { id: "protocol", header: "Protocol", hideBelow: "xl", value: (s) => namesIn(s, "protocol"), cell: (s) => namesIn(s, "protocol") || "—" },
    { id: "answers", header: "Answers", hideBelow: "lg", value: (s) => answerSummary(s), cell: (s) => answerSummary(s) },
  ];
  return (
    <div className="space-y-3">
      <DayTabs days={days} value={day} onChange={setDay} all={items.length} />
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(s) => s.id}
        numbered
        defaultPageSize={50}
        itemLabel={["slot", "slots"]}
        searchPlaceholder="Search by name"
        exportName={`${event.name} - roster`}
        toolbar={
          <>
            <FilterSelect label="Role" value={role} onChange={setRole} options={[["", "Every role"], ...HOP_ROLES.map((r) => [r, HOP_ROLE_LABEL[r]] as [string, string])]} />
            <FilterSelect label="Band" value={bandId} onChange={setBandId} options={[["", "Every band"], ...event.bands.map((b) => [b.id, b.name] as [string, string])]} />
          </>
        }
        rowActions={(s) => <RowAction label="View everyone in this slot" icon={<Eye />} onClick={() => setViewId(s.id)} />}
        empty={<EmptyState title="No slots">{event.status === "draft" ? "The schedule isn't published yet." : "Nothing matches."}</EmptyState>}
      />
      {view ? <SlotDetails slot={view} onClose={() => setViewId(null)} /> : null}
    </div>
  );
}
