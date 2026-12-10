import { Eye, Pencil, Plus, Send, Trash2, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { EmptyState, ErrorBanner, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { civilDay, zoneDate, zoneSlot } from "@/features/events/event-time";
import { DayTabs } from "@/features/events/music-parts";
import { api } from "@/lib/api";
import { useHopChecks, useHopMutation, useHopSlots } from "./hop-queries";
import { CHECK_LABEL, type Check, type CheckKind, type SlotView } from "./hop-types";
import { errText, namesIn, slotWhen, useHop } from "./hop-ui";
import { SlotDetails } from "./SlotDetails";
import { SlotEditor } from "./SlotEditor";

/**
 * The schedule builder (brief: "build the schedule by import or by hand, see
 * the warnings, publish"). Warnings never block publishing. Nothing is visible
 * to members until the first publish; later publishes tell only the people affected.
 */
export function SchedulePage() {
  const { event } = useHop();
  const tz = event.timeZone;
  const slots = useHopSlots(event.id);
  const checks = useHopChecks(event.id);
  const confirm = useConfirm();
  const toast = useToast();
  const [day, setDay] = useState("");
  const [kind, setKind] = useState<CheckKind | "">("");
  const [viewId, setViewId] = useState<string | null>(null);
  const [edit, setEdit] = useState<SlotView | "new" | null>(null);
  const pub = useHopMutation(() => api.hop.publish(event.id));
  const del = useHopMutation((s: SlotView) => api.hop.deleteSlot(event.id, s.id, s.rowVer));
  const items = useMemo(() => slots.data?.items ?? [], [slots.data]);
  const warn = useMemo(() => {
    const m = new Map<string, Check[]>();
    for (const c of checks.data?.items ?? []) for (const id of c.slotIds) m.set(id, [...(m.get(id) ?? []), c]);
    return m;
  }, [checks.data]);
  const days = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of items) m.set(zoneDate(s.startsAt, tz), (m.get(zoneDate(s.startsAt, tz)) ?? 0) + 1);
    return [...m].map(([date, n]) => ({ date, label: civilDay(date), n }));
  }, [items, tz]);
  if (slots.isError) return <ErrorBanner>{errText(slots.error)}</ErrorBanner>;
  if (!slots.data) return <Skeleton className="h-100 w-full rounded-3xl" />;
  const byKind = new Map<CheckKind, number>();
  for (const c of checks.data?.items ?? []) byKind.set(c.kind, (byKind.get(c.kind) ?? 0) + 1);
  const rows = items.filter((s) => (!day || zoneDate(s.startsAt, tz) === day) && (!kind || (warn.get(s.id) ?? []).some((c) => c.kind === kind)));
  const view = items.find((s) => s.id === viewId);
  const first = event.status === "draft";
  const onPublish = async () => {
    const ok = await confirm({
      title: first ? "Publish the schedule?" : `Publish ${event.unpublishedChanges === 1 ? "1 change" : `${event.unpublishedChanges} changes`}?`,
      body: first
        ? "Everyone on the roster is told their times by email and push, and ministers get their confirmation link. Members can see the schedule from now on."
        : "Only the people in the changed slots, and their Duty Managers, are told what changed.",
      confirmLabel: first ? "Publish and notify everyone" : "Publish and notify",
      destructive: false,
    });
    if (ok) pub.mutate(undefined, { onSuccess: (r) => toast.show(`Published. ${r.notified === 1 ? "1 person" : `${r.notified} people`} told.`), onError: (e) => toast.show(errText(e), { tone: "crit" }) });
  };
  const onDelete = async (s: SlotView) => {
    const ok = await confirm({ title: `Delete the slot ${slotWhen(s, tz)}?`, body: `${s.people.length} people are taken off it and their answers are lost. Members aren't told until you publish.`, confirmLabel: "Delete slot" });
    if (ok) del.mutate(s, { onSuccess: () => toast.show("Slot deleted."), onError: (e) => toast.show(errText(e), { tone: "crit" }) });
  };
  const columns: Column<SlotView>[] = [
    { id: "when", header: "Time", value: (s) => s.startsAt, searchable: false, exportValue: (s) => `${zoneDate(s.startsAt, tz)} ${zoneSlot(s.startsAt, s.endsAt, tz)}`, className: "whitespace-nowrap", cell: (s) => <span className="font-bold text-ink">{!day ? <span className="block text-xs text-muted">{civilDay(zoneDate(s.startsAt, tz))}</span> : null}{zoneSlot(s.startsAt, s.endsAt, tz)}</span> },
    { id: "minister", header: "Minister", value: (s) => namesIn(s, "minister"), cell: (s) => namesIn(s, "minister") || <span className="font-bold text-warn">Open</span> },
    { id: "band", header: "Band", hideBelow: "md", value: (s) => event.bands.find((b) => b.id === s.bandId)?.code ?? "", cell: (s) => event.bands.find((b) => b.id === s.bandId)?.code ?? "—" },
    { id: "dm", header: "Duty Manager", hideBelow: "lg", value: (s) => namesIn(s, "duty_manager"), cell: (s) => namesIn(s, "duty_manager") || "—" },
    { id: "warn", header: "Warnings", value: (s) => (warn.get(s.id) ?? []).map((c) => CHECK_LABEL[c.kind]).join("; "), cell: (s) => <span className="flex flex-wrap gap-1">{(warn.get(s.id) ?? []).map((c, i) => <Chip key={i} tone="warn">{CHECK_LABEL[c.kind]}</Chip>)}</span> },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-4 ring-1 ring-line">
        <TriangleAlert className="size-5 text-warn" aria-hidden />
        <span className="mr-auto text-sm font-bold text-ink">{checks.data?.items.length ? `${checks.data.items.length} warnings. They never block publishing.` : "No warnings."}</span>
        {[...byKind].map(([k, n]) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(kind === k ? "" : k)} className={kind === k ? "rounded-full bg-warn px-3 py-1.5 text-xs font-bold text-white" : "rounded-full bg-warn-soft px-3 py-1.5 text-xs font-bold text-warn hover:brightness-95"}>
            {CHECK_LABEL[k]} · {n}
          </button>
        ))}
        <Button icon={<Send />} onClick={() => void onPublish()} loading={pub.isPending} disabled={!items.length || (!first && !event.unpublishedChanges)} disabledReason={!items.length ? "Add slots first" : "Nothing has changed since the last publish"}>
          {first ? "Publish" : `Publish changes (${event.unpublishedChanges})`}
        </Button>
      </div>
      {kind ? <p className="text-sm text-muted">{(checks.data?.items ?? []).filter((c) => c.kind === kind).slice(0, 5).map((c) => c.message).join(" ")}</p> : null}
      <DayTabs days={days} value={day} onChange={setDay} all={items.length} />
      <DataTable
        title="Slots"
        rows={rows}
        columns={columns}
        rowKey={(s) => s.id}
        numbered
        defaultPageSize={50}
        itemLabel={["slot", "slots"]}
        exportName={`${event.name} - schedule`}
        actions={<Button size="sm" icon={<Plus />} onClick={() => setEdit("new")}>Add slot</Button>}
        rowActions={(s) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewId(s.id)} />
            <RowAction label="Edit" icon={<Pencil />} onClick={() => setEdit(s)} />
            <RowAction label="Delete" icon={<Trash2 />} tone="danger" onClick={() => void onDelete(s)} />
          </>
        )}
        empty={<EmptyState title="No slots yet">Import the Schedule CSV in Members, or add slots here.</EmptyState>}
      />
      {view ? <SlotDetails slot={view} onClose={() => setViewId(null)} /> : null}
      {edit ? <SlotEditor slot={edit === "new" ? null : edit} after={items.at(-1)?.endsAt ?? event.startsAt} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}
