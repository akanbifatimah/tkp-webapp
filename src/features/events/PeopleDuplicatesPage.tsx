import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, GitMerge, RotateCcw, TriangleAlert, UserX } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { errText } from "./event-parts";
import { useDuplicates } from "./event-queries";
import { zoneWhen } from "./event-time";
import { PERSON_MERGE_FIELDS, PERSON_MERGE_LABEL, type DupGroup, type DupResponse, type PersonMergeField, type PersonMergeRecord } from "./import-types";

/**
 * Directory duplicates (M10 step 4, PRD EV-40), the Welcome review-and-merge
 * pattern (W-14): entries that share an email or phone, never matched by name
 * alone. Keep one, choose the values to keep, and every slot, line-up and
 * cover shift moves to it. Merges can be undone.
 */

const TZ = "America/Chicago";
type Tab = "review" | "merged" | "dismissed";

export function PeopleDuplicatesPage() {
  const q = useDuplicates();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>("review");
  const [open, setOpen] = useState<DupGroup | null>(null);
  if (q.isError) return <ErrorBanner>{q.error.message}</ErrorBanner>;
  if (!q.data) return <Skeleton className="mt-6 h-125 w-full rounded-3xl" />;
  const d = q.data;
  const set = (r: DupResponse) => {
    qc.setQueryData(["events", "people", "duplicates"], r);
    void qc.invalidateQueries({ queryKey: ["events"] });
    void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
  };

  const notSame = async (g: DupGroup) => {
    const [a, b] = g.people;
    if (!(await confirm({ title: `${a!.name} and ${b!.name} aren't the same person?`, body: "They stop showing here. Both entries stay in the directory as they are. You can bring the pair back from the Not duplicates tab.", confirmLabel: "Not the same person", destructive: false }))) return;
    try {
      set(await api.events.notDuplicates([a!.id, b!.id]));
      toast.show("Marked as different people");
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
  };
  const unmerge = async (m: PersonMergeRecord) => {
    if (!(await confirm({ title: `Undo the merge into ${m.keptName}?`, body: `${m.mergedNames.join(", ")} come back as separate entries, and the ${m.moved} slots and shifts that moved go back to them.`, confirmLabel: "Undo merge" }))) return;
    try {
      set(await api.events.unmergePeople(m.id, false));
      toast.show("Merge undone");
    } catch (e) {
      if (e instanceof ApiError && e.code === "CHANGED_SINCE" && (await confirm({ title: "Some of it was changed since", body: `${e.message} ${(e.fields?.changed ?? []).slice(0, 4).join(" ")}`, confirmLabel: "Undo anyway" }))) {
        set(await api.events.unmergePeople(m.id, true));
        toast.show("Merge undone");
      } else if (!(e instanceof ApiError && e.code === "CHANGED_SINCE")) toast.show(errText(e), { tone: "crit" });
    }
  };

  const groupCols: Column<DupGroup>[] = [
    {
      id: "people",
      header: "Entries",
      value: (g) => g.people.map((p) => p.name).join(" / "),
      cell: (g) => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-ink">{g.people.map((p) => p.name).join(" / ")}</span>
          {g.namesDiffer ? (
            <Chip tone="gold" icon={<TriangleAlert className="size-3" aria-hidden />}>
              Names differ: check first
            </Chip>
          ) : null}
        </span>
      ),
    },
    { id: "why", header: "Same", sortable: false, value: (g) => g.reasons.map((r) => `${r.kind} ${r.value}`).join(", "), cell: (g) => <span className="flex flex-wrap gap-1">{g.reasons.map((r) => <Chip key={r.kind + r.value}>{r.kind === "email" ? "Email" : "Phone"}: {r.value}</Chip>)}</span> },
    { id: "uses", header: "Slots and shifts", align: "right", hideBelow: "md", value: (g) => g.people.reduce((n, p) => n + p.slots, 0), searchable: false, className: "tabular-nums", cell: (g) => g.people.map((p) => p.slots).join(" + ") },
  ];
  const mergedCols: Column<PersonMergeRecord>[] = [
    { id: "kept", header: "Kept", value: (m) => m.keptName, cell: (m) => <span className="font-bold">{m.keptName}</span> },
    { id: "merged", header: "Merged into it", value: (m) => m.mergedNames.join(", "), cell: (m) => m.mergedNames.join(", ") },
    { id: "moved", header: "Moved", align: "right", value: (m) => m.moved, searchable: false, className: "tabular-nums", cell: (m) => m.moved },
    { id: "when", header: "When", hideBelow: "md", value: (m) => m.at, searchable: false, className: "text-sm", cell: (m) => `${zoneWhen(m.at, TZ)} · ${m.by}` },
    { id: "state", header: "State", value: (m) => (m.undone ? "Undone" : "Merged"), cell: (m) => <Chip tone={m.undone ? "neutral" : "ok"}>{m.undone ? "Undone" : "Merged"}</Chip> },
  ];
  type Dis = DupResponse["dismissed"][number];
  const disCols: Column<Dis>[] = [
    { id: "names", header: "Entries", value: (x) => x.names.join(" / "), cell: (x) => <span className="font-bold">{x.names.join(" / ")}</span> },
    { id: "when", header: "Marked", value: (x) => x.at, searchable: false, className: "text-sm", cell: (x) => `${zoneWhen(x.at, TZ)} · ${x.by}` },
  ];

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={fadeUp}>
        <Link to="/events/people" className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> People Directory
        </Link>
      </motion.div>
      <PageHeader title="Directory Duplicates" meta="Entries that share an email or a phone number. Names alone never count as a match." />
      <div className="inline-flex rounded-xl border border-line bg-white p-1" role="group" aria-label="Show">
        {(
          [
            ["review", `To review (${d.groups.length})`],
            ["merged", `Merged (${d.merged.length})`],
            ["dismissed", `Not duplicates (${d.dismissed.length})`],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={cn("h-8 rounded-lg px-3 text-sm font-bold", tab === k ? "bg-maroon-700 text-cream-50" : "text-muted hover:text-ink")}>
            {l}
          </button>
        ))}
      </div>
      {tab === "review" ? (
        <DataTable
          rows={d.groups}
          columns={groupCols}
          rowKey={(g) => g.id}
          itemLabel={["group", "groups"]}
          empty={<EmptyState title="No duplicates to review">Every entry has its own email and phone.</EmptyState>}
          rowActions={(g) =>
            d.can.merge ? (
              <>
                <RowAction label={`Review and merge ${g.people.map((p) => p.name).join(" / ")}`} icon={<GitMerge />} onClick={() => setOpen(g)} tone="primary" />
                {g.people.length === 2 ? <RowAction label="Not the same person" icon={<UserX />} onClick={() => void notSame(g)} /> : null}
              </>
            ) : null
          }
        />
      ) : tab === "merged" ? (
        <DataTable
          rows={d.merged}
          columns={mergedCols}
          rowKey={(m) => m.id}
          itemLabel={["merge", "merges"]}
          empty={<EmptyState title="No merges yet">Merged entries show here and can be undone.</EmptyState>}
          rowActions={(m) => (d.can.merge && !m.undone ? <RowAction label={`Undo the merge into ${m.keptName}`} icon={<RotateCcw />} tone="danger" onClick={() => void unmerge(m)} /> : null)}
        />
      ) : (
        <DataTable
          rows={d.dismissed}
          columns={disCols}
          rowKey={(x) => x.key}
          itemLabel={["pair", "pairs"]}
          empty={<EmptyState title="Nothing here">Pairs marked "not the same person" show here.</EmptyState>}
          rowActions={(x) =>
            d.can.merge ? (
              <RowAction
                label="Show this pair again"
                icon={<RotateCcw />}
                onClick={async () => {
                  try {
                    set(await api.events.restorePair(x.key));
                  } catch (e) {
                    toast.show(errText(e), { tone: "crit" });
                  }
                }}
              />
            ) : null
          }
        />
      )}
      {open ? <MergeDialog g={open} onClose={() => setOpen(null)} onDone={set} /> : null}
    </motion.div>
  );
}

function MergeDialog({ g, onClose, onDone }: { g: DupGroup; onClose: () => void; onDone: (r: DupResponse) => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  // Keep the entry used most, by default.
  const [keep, setKeep] = useState(() => [...g.people].sort((a, b) => b.slots - a.slots)[0]!.id);
  const [pick, setPick] = useState<Partial<Record<PersonMergeField, string>>>({});
  const [busy, setBusy] = useState(false);
  const kept = g.people.find((p) => p.id === keep)!;
  const others = g.people.filter((p) => p.id !== keep);
  const differs = (f: PersonMergeField) => new Set(g.people.map((p) => (p.fields[f] ?? "").toLowerCase())).size > 1;
  const source = (f: PersonMergeField) => pick[f] ?? (kept.fields[f] ? keep : (g.people.find((p) => p.fields[f])?.id ?? keep));
  const moving = others.reduce((n, p) => n + p.slots, 0);
  const merge = async () => {
    if (!(await confirm({ title: `Merge into ${kept.name}?`, body: `${others.map((p) => p.name).join(", ")} ${others.length === 1 ? "is" : "are"} merged into ${kept.name}. ${moving} slots and shifts move to ${kept.name}. You can undo this from the Merged tab.`, confirmLabel: "Merge entries" }))) return;
    setBusy(true);
    try {
      onDone(await api.events.mergePeople({ keepId: keep, ids: g.people.map((p) => p.id), fields: Object.fromEntries(PERSON_MERGE_FIELDS.map((f) => [f, source(f)])), rowVers: Object.fromEntries(g.people.map((p) => [p.id, p.rowVer])) }));
      toast.show(`Merged into ${kept.name}`);
      onClose();
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
    setBusy(false);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      subtitle="Review and merge"
      title={g.people.map((p) => p.name).join(" / ")}
      meta={<div className="mt-2 flex flex-wrap gap-1.5">{g.reasons.map((r) => <Chip key={r.kind + r.value}>Same {r.kind}: {r.value}</Chip>)}</div>}
      className="max-w-4xl"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button variant="danger" icon={<GitMerge className="size-4" />} onClick={() => void merge()} loading={busy}>
            Merge into {kept.name}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {g.namesDiffer ? <p className="rounded-xl bg-gold-100 px-3 py-2 text-sm font-bold text-gold-800">The names differ. Make sure these are the same person before merging.</p> : null}
        <div className="overflow-x-auto">
          <table className="w-full min-w-150 text-sm">
            <thead>
              <tr className="text-left text-xs font-extrabold tracking-wider text-muted uppercase">
                <th scope="col" className="py-2 pr-3">
                  Field
                </th>
                {g.people.map((p) => (
                  <th key={p.id} scope="col" className="py-2 pr-3">
                    <label className="flex cursor-pointer items-center gap-2 normal-case">
                      <input type="radio" name="keep" checked={keep === p.id} onChange={() => setKeep(p.id)} className="size-4 accent-maroon-700" />
                      <span className="tracking-normal text-ink">Keep this entry</span>
                    </label>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERSON_MERGE_FIELDS.map((f) => (
                <tr key={f} className="border-t border-line">
                  <th scope="row" className="py-2 pr-3 text-left font-bold text-ink">
                    {PERSON_MERGE_LABEL[f]}
                  </th>
                  {g.people.map((p) => (
                    <td key={p.id} className="py-2 pr-3">
                      {differs(f) ? (
                        <label className="flex cursor-pointer items-center gap-2">
                          <input type="radio" name={`f-${f}`} checked={source(f) === p.id} onChange={() => setPick({ ...pick, [f]: p.id })} disabled={!p.fields[f]} className="size-4 accent-maroon-700" />
                          <span className={cn(!p.fields[f] && "text-muted")}>{p.fields[f] ?? "—"}</span>
                        </label>
                      ) : (
                        <span>{p.fields[f] ?? "—"}</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
              {(
                [
                  ["Tags", (p: DupGroup["people"][number]) => p.tags.join(", ")],
                  ["Slots and shifts", (p: DupGroup["people"][number]) => String(p.slots)],
                  ["Added", (p: DupGroup["people"][number]) => `${zoneWhen(p.createdAt, TZ)} · ${p.source}`],
                ] as const
              ).map(([label, fn]) => (
                <tr key={label} className="border-t border-line">
                  <th scope="row" className="py-2 pr-3 text-left font-bold text-ink">
                    {label}
                  </th>
                  {g.people.map((p) => (
                    <td key={p.id} className="py-2 pr-3 text-muted">
                      {fn(p)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-muted">Tags and contact consent are combined. The other entries become inactive, so the merge can be undone.</p>
      </div>
    </Dialog>
  );
}
