import { Check, Eye, GitMerge, History, RotateCcw, TriangleAlert, Undo2, UserX, Users } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { ConfidentialChip, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { stagger } from "@/lib/motion";
import { serviceDateShort } from "@/lib/time";
import { MergeDialog } from "./DuplicateMerge";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { formatWhen } from "@/lib/time";
import { useDismissDuplicates, useDuplicates, useRestoreDuplicate, useUnmerge } from "./duplicate-queries";
import { JourneyChip, ReasonChips, callers } from "./duplicate-parts";
import type { DismissedPair, DuplicateGroup, MergeHistory } from "./duplicate-types";

/**
 * Welcome › Duplicates (PRD W-14, A-1, WT-7). The same person with two or more
 * records, found by a shared phone or email, never by name. Tech Admin, Church
 * Admin, Integration Admin and the Welcome Lead merge them, mark them "not the
 * same person", or undo a merge; Tech Team sees the list.
 */

export function DuplicatesPage() {
  const q = useDuplicates();
  const d = q.data;
  const [tab, setTab] = useState<"review" | "dismissed" | "merged">("review");
  const [merging, setMerging] = useState<DuplicateGroup | null>(null);
  const [dismissing, setDismissing] = useState<DuplicateGroup | null>(null);
  const [viewing, setViewing] = useState<DuplicateGroup | null>(null);

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <PageHeader
        title="Duplicate Guests"
        actions={<ConfidentialChip />}
      />

      {q.isError ? (
        <ErrorBanner action={<Button variant="ghost" size="sm" onClick={() => void q.refetch()}>Try again</Button>}>We couldn't load the duplicates.</ErrorBanner>
      ) : null}

      {d ? (
        <>
          <div role="tablist" aria-label="Duplicates" className="flex flex-wrap gap-2">
            {(
              [
                ["review", `To review · ${d.groups.length}`],
                ["dismissed", `Not the same person · ${d.dismissed.length}`],
                ["merged", `Merged · ${d.merges.filter((m) => !m.undoneAt).length}`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  "h-9 rounded-full border px-4 text-sm font-bold transition-colors",
                  tab === id ? "border-maroon-700 bg-maroon-700 text-cream-50" : "border-line bg-white text-ink hover:border-maroon-200",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "review" ? (
            <GroupTable groups={d.groups} canMerge={d.can.merge} onView={setViewing} onMerge={setMerging} onDismiss={setDismissing} />
          ) : tab === "merged" ? (
            <MergeTable merges={d.merges} canMerge={d.can.merge} />
          ) : (
            <DismissedTable pairs={d.dismissed} canMerge={d.can.merge} />
          )}
        </>
      ) : q.isPending ? (
        <div className="space-y-4">
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
        </div>
      ) : null}

      <GroupDialog
        group={viewing}
        canMerge={!!d?.can.merge}
        onClose={() => setViewing(null)}
        onMerge={(g) => {
          setViewing(null);
          setMerging(g);
        }}
        onDismiss={(g) => {
          setViewing(null);
          setDismissing(g);
        }}
      />
      <MergeDialog group={merging} onClose={() => setMerging(null)} />
      <DismissDialog group={dismissing} onClose={() => setDismissing(null)} />
    </motion.div>
  );
}

/* ----------------------------------------------------------------- pieces */

const groupNames = (g: DuplicateGroup) => g.people.map((p) => p.name).join(" · ");

function GroupTable({
  groups,
  canMerge,
  onView,
  onMerge,
  onDismiss,
}: {
  groups: DuplicateGroup[];
  canMerge: boolean;
  onView: (g: DuplicateGroup) => void;
  onMerge: (g: DuplicateGroup) => void;
  onDismiss: (g: DuplicateGroup) => void;
}) {
  const columns: Column<DuplicateGroup>[] = [
    {
      id: "records",
      header: "Records",
      value: (g) => `${groupNames(g)} ${g.people.map((p) => `#${p.connectId} ${p.fields.phone ?? ""} ${p.fields.email ?? ""}`).join(" ")}`,
      exportValue: groupNames,
      cell: (g) => (
        <button type="button" onClick={() => onView(g)} className="text-left">
          <span className="block font-bold text-ink hover:underline">{groupNames(g)}</span>
          <span className="text-xs text-muted">{g.people.map((p) => `#${p.connectId}`).join(", ")}</span>
        </button>
      ),
    },
    {
      id: "match",
      header: "Matched on",
      value: (g) => g.reasons.join(", "),
      cell: (g) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <ReasonChips reasons={g.reasons} />
          {g.namesDiffer ? (
            <Chip tone="warn">
              <TriangleAlert className="size-3.5" aria-hidden />
              Names differ
            </Chip>
          ) : null}
        </span>
      ),
    },
    { id: "count", header: "Records", align: "right", hideBelow: "md", value: (g) => g.people.length, searchable: false, className: "tabular", cell: (g) => g.people.length },
    { id: "newest", header: "Newest visit", hideBelow: "lg", value: (g) => g.newest, searchable: false, className: "whitespace-nowrap text-muted", cell: (g) => serviceDateShort(g.newest) },
  ];
  return (
    <DataTable
      rows={groups}
      columns={columns}
      rowKey={(g) => g.id}
      itemLabel={["match", "matches"]}
      searchPlaceholder="Search name, phone, email or #"
      empty={
        <EmptyState icon={<Users className="size-6" />} title="No duplicates to review">
          Every guest has their own phone and email. New matches show here when someone fills in the form again.
        </EmptyState>
      }
      rowActions={(g) => (
        <>
          <RowAction label="View the records side by side" icon={<Eye />} onClick={() => onView(g)} />
          {canMerge ? (
            <>
              <RowAction label="Not the same person" icon={<UserX />} onClick={() => onDismiss(g)} />
              <RowAction label="Review and merge" icon={<GitMerge />} onClick={() => onMerge(g)} tone="primary" />
            </>
          ) : null}
        </>
      )}
    />
  );
}

/** Every record in a match, as the old card showed it. */
function GroupDialog({
  group: g,
  canMerge,
  onClose,
  onMerge,
  onDismiss,
}: {
  group: DuplicateGroup | null;
  canMerge: boolean;
  onClose: () => void;
  onMerge: (g: DuplicateGroup) => void;
  onDismiss: (g: DuplicateGroup) => void;
}) {
  return (
    <Dialog
      open={!!g}
      onClose={onClose}
      className="max-w-3xl"
      title={g ? groupNames(g) : ""}
      meta={
        g ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <ReasonChips reasons={g.reasons} />
            {g.namesDiffer ? (
              <Chip tone="warn">
                <TriangleAlert className="size-3.5" aria-hidden />
                Names differ: check before merging
              </Chip>
            ) : null}
          </div>
        ) : null
      }
      footer={
        g && canMerge ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" size="sm" icon={<UserX className="size-4" />} onClick={() => onDismiss(g)}>
              Not the same person
            </Button>
            <Button size="sm" icon={<GitMerge className="size-4" />} onClick={() => onMerge(g)}>
              Review and merge
            </Button>
          </div>
        ) : null
      }
    >
      {g ? (
        <ul className="divide-y divide-line bg-white">
          {g.people.map((p) => (
            <li key={p.connectId} className="grid gap-x-6 gap-y-1 px-5 py-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.4fr)]">
              <div className="min-w-0">
                <p className="truncate font-bold text-ink">
                  {p.name} <span className="font-semibold text-muted">#{p.connectId}</span>
                </p>
                <p className="truncate text-xs text-muted">{[p.fields.phone, p.fields.email].filter(Boolean).join(" · ") || "No phone or email"}</p>
              </div>
              <p className="text-sm text-ink">
                First came {serviceDateShort(p.firstVisit)}
                <span className="block text-xs text-muted">
                  {p.visits} {p.visits === 1 ? "visit" : "visits"} · {p.serviceTypes.join(", ")}
                </span>
              </p>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <JourneyChip p={p} />
                <span className="text-xs text-muted">
                  {callers(p)} · {p.logs} {p.logs === 1 ? "note" : "notes"}
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </Dialog>
  );
}

function MergeTable({ merges, canMerge }: { merges: MergeHistory[]; canMerge: boolean }) {
  const columns: Column<MergeHistory>[] = [
    {
      id: "merge",
      header: "Merge",
      value: (m) => `${m.merged.map((x) => x.name).join(", ")} into ${m.keptName} #${m.keptId}`,
      cell: (m) => (
        <span className={cn(m.undoneAt && "opacity-70")}>
          <span className="font-bold text-ink">
            {m.merged.map((x) => x.name).join(", ")} <span className="font-semibold text-muted">into</span> {m.keptName}{" "}
            <span className="font-semibold text-muted">#{m.keptId}</span>
          </span>
          {m.blocked ? <span className="mt-0.5 block text-xs font-semibold text-warn">{m.blocked}</span> : null}
        </span>
      ),
    },
    { id: "by", header: "Merged by", hideBelow: "md", value: (m) => m.by ?? "", className: "whitespace-nowrap", cell: (m) => m.by ?? "someone" },
    { id: "at", header: "When", value: (m) => m.at, searchable: false, exportValue: (m) => formatWhen(m.at), className: "whitespace-nowrap text-muted", cell: (m) => formatWhen(m.at) },
    {
      id: "status",
      header: "Status",
      value: (m) => (m.undoneAt ? "Undone" : "Merged"),
      exportValue: (m) => (m.undoneAt ? `Undone by ${m.undoneBy ?? "someone"} · ${formatWhen(m.undoneAt)}` : "Merged"),
      cell: (m) =>
        m.undoneAt ? (
          <span title={`Undone by ${m.undoneBy ?? "someone"} · ${formatWhen(m.undoneAt)}`}>
            <Chip tone="neutral">Undone</Chip>
          </span>
        ) : (
          <Chip tone="ok">Merged</Chip>
        ),
    },
  ];
  return (
    <DataTable
      rows={merges}
      columns={columns}
      rowKey={(m) => m.id}
      itemLabel={["merge", "merges"]}
      searchPlaceholder="Search names or #"
      empty={
        <EmptyState icon={<History className="size-6" />} title="No merges yet">
          Every merge is listed here, and can be undone.
        </EmptyState>
      }
      rowActions={canMerge ? (m) => (m.undoneAt ? null : <UndoMerge m={m} />) : undefined}
    />
  );
}

function UndoMerge({ m }: { m: MergeHistory }) {
  const unmerge = useUnmerge();
  const confirm = useConfirm();
  const toast = useToast();
  const names = m.merged.map((x) => `${x.name} (#${x.connectId})`).join(" and ");
  const undo = async () => {
    const ok = await confirm({
      title: `Undo the merge into ${m.keptName}?`,
      body: (
        <>
          {names} will be separate records again, each with their own visits, follow-up notes and journey. Notes saved on {m.keptName} since the merge stay with {m.keptName}.
        </>
      ),
      confirmLabel: "Undo merge",
      destructive: false,
    });
    if (!ok) return;
    unmerge.mutate(m.id, {
      onSuccess: (r) =>
        toast.show(r.journeyKept ? `Merge undone. ${m.keptName} keeps the follow-up saved since the merge.` : `Merge undone: ${m.merged.length + 1} separate records again`),
      onError: (e) => toast.show(e instanceof ApiError ? e.message : "That didn't work. Try again.", { tone: "crit" }),
    });
  };
  return (
    <RowAction
      label="Undo merge"
      icon={<Undo2 />}
      onClick={() => void undo()}
      disabled={!!m.blocked || unmerge.isPending}
      disabledReason={m.blocked ?? "Working…"}
    />
  );
}

function DismissedTable({ pairs, canMerge }: { pairs: DismissedPair[]; canMerge: boolean }) {
  const columns: Column<DismissedPair>[] = [
    {
      id: "pair",
      header: "Records",
      value: (p) => `${p.names[0]} and ${p.names[1]}`,
      cell: (p) => (
        <span className="font-bold text-ink">
          {p.names[0]} <span className="font-semibold text-muted">and</span> {p.names[1]}
        </span>
      ),
    },
    {
      id: "match",
      header: "Matched on",
      value: (p) => p.reasons.join(", "),
      cell: (p) => (
        <span className="flex flex-wrap gap-1.5">
          <ReasonChips reasons={p.reasons} />
        </span>
      ),
    },
    { id: "by", header: "Marked by", hideBelow: "md", value: (p) => p.by ?? "", className: "whitespace-nowrap", cell: (p) => p.by ?? "someone" },
    { id: "at", header: "On", value: (p) => p.at, searchable: false, exportValue: (p) => p.at.slice(0, 10), className: "whitespace-nowrap text-muted", cell: (p) => serviceDateShort(p.at.slice(0, 10)) },
    { id: "note", header: "Why", hideBelow: "lg", value: (p) => p.note ?? "", className: "max-w-72 text-sm text-muted", cell: (p) => (p.note ? `“${p.note}”` : "—") },
  ];
  return (
    <DataTable
      rows={pairs}
      columns={columns}
      rowKey={(p) => p.key}
      itemLabel={["pair", "pairs"]}
      searchPlaceholder="Search names"
      empty={
        <EmptyState icon={<UserX className="size-6" />} title="Nothing marked yet">
          Pairs you mark “not the same person”, such as a couple sharing a phone, are listed here and never suggested again.
        </EmptyState>
      }
      rowActions={canMerge ? (p) => <PutBack p={p} /> : undefined}
    />
  );
}

function PutBack({ p }: { p: DismissedPair }) {
  const restore = useRestoreDuplicate();
  const toast = useToast();
  return (
    <RowAction
      label="Put back for review"
      icon={<RotateCcw />}
      disabled={restore.isPending}
      onClick={() =>
        restore.mutate(p.key, {
          onSuccess: () => toast.show(`${p.names[0]} and ${p.names[1]} are back in the review list`),
          onError: (e) => toast.show(e instanceof ApiError ? e.message : "That didn't work. Try again.", { tone: "crit" }),
        })
      }
    />
  );
}

/** "Not the same person": not destructive (it can be put back), so no confirmation; Undo in the toast. */
function DismissDialog({ group, onClose }: { group: DuplicateGroup | null; onClose: () => void }) {
  const [note, setNote] = useState("");
  const dismiss = useDismissDuplicates();
  const restore = useRestoreDuplicate();
  const toast = useToast();
  const names = group ? group.people.map((p) => p.name) : [];
  const save = () => {
    if (!group) return;
    dismiss.mutate(
      { ids: group.people.map((p) => p.connectId), note: note.trim() || null },
      {
        onSuccess: (r) => {
          onClose();
          setNote("");
          toast.show(`${names.join(" and ")} won't be suggested again`, {
            undo: () => {
              for (const k of r.dismissed) restore.mutate(k);
            },
          });
        },
        onError: (e) => toast.show(e instanceof ApiError ? e.message : "That didn't work. Try again.", { tone: "crit" }),
      },
    );
  };
  return (
    <Dialog
      open={!!group}
      onClose={onClose}
      subtitle="Not the same person"
      title={names.join(" and ")}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={<Check className="size-4" />} loading={dismiss.isPending} onClick={save}>
            Mark as not the same person
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-ink">
          They keep their own records and journeys, and this match isn't suggested again. You can put it back from “Not the same person”.
        </p>
        <label className="block">
          <span className="text-sm font-bold text-ink">Why? (optional)</span>
          <textarea
            data-autofocus
            id="dup-note"
            value={note}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="For example: husband and wife share the home phone."
            className="mt-1.5 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink outline-none placeholder:text-muted/60 focus:border-maroon-600 focus:ring-4 focus:ring-maroon-600/10"
          />
        </label>
      </div>
    </Dialog>
  );
}
