import { Eye, NotebookPen, SquarePen } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { DataTable, DetailList, DetailSection, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, Skeleton } from "@/components/ui/misc";
import type { Team } from "@/lib/permissions";
import { formatStamp, serviceDateLong } from "@/lib/time";
import { GOOD_OUTCOMES, SOP_STEP, TEAM_SHORT, stepLabel } from "./model";
import { PhaseChip } from "./parts";
import { useLogs } from "./queries";
import { logHref } from "./QueuePage";
import type { LogRow } from "./types";

/**
 * Logs table below the form (FI-67): your own logs, or the whole team's for
 * admins, with a name filter for team admins. Every field is in the View modal.
 */
export function LogsTable({ team }: { team?: Team }) {
  const logs = useLogs(team);
  const [who, setWho] = useState("all");
  const [viewing, setViewing] = useState<number | null>(null);
  const d = logs.data;

  const authors = useMemo(() => {
    const m = new Map<string, string>();
    d?.logs.forEach((l) => m.set(l.authorId, l.author));
    return [...m.entries()];
  }, [d]);

  if (logs.isPending) {
    return (
      <section className="space-y-3 rounded-3xl bg-white p-5 shadow-card" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-10 w-full rounded-xl" />
        ))}
      </section>
    );
  }
  if (logs.isError) return <ErrorBanner>{logs.error.message}</ErrorBanner>;
  if (!d) return null;

  const co = d.team === "church_office";
  const rows = d.logs.filter((l) => who === "all" || l.authorId === who);
  const current = viewing === null ? null : (d.logs.find((l) => l.logId === viewing) ?? null);

  const columns: Column<LogRow>[] = [
    { id: "saved", header: "Saved", value: (l) => l.savedAt, exportValue: (l) => formatStamp(l.savedAt), searchable: false, className: "whitespace-nowrap text-muted", cell: (l) => formatStamp(l.savedAt) },
    { id: "guest", header: "Guest", value: (l) => l.guest, className: "whitespace-nowrap", cell: (l) => <GuestLink log={l} /> },
    ...(d.all ? [{ id: "author", header: "Author", value: (l: LogRow) => l.author, className: "whitespace-nowrap", cell: (l: LogRow) => l.author }] : []),
    { id: "how", header: "How", value: (l) => l.method, className: "whitespace-nowrap", cell: (l) => (l.callMinutes ? `${l.method} · ${l.callMinutes} min` : l.method) },
    {
      id: "conversation",
      header: "Conversation",
      hideBelow: "md",
      value: (l) => l.note ?? "",
      className: "max-w-80",
      cell: (l) => (l.note ? <span className="line-clamp-2 text-sm text-ink">{l.note}</span> : <span className="text-muted">—</span>),
    },
    co
      ? { id: "outcome", header: "Outcome", value: (l) => l.callOutcome ?? "", cell: (l) => outcomeChip(l.callOutcome) }
      : { id: "phase", header: "Phase", value: (l) => l.phase ?? "", searchable: false, cell: (l) => (l.phase ? <PhaseChip phase={l.phase} /> : "—") },
    co
      ? { id: "member", header: "Would like to be a member", hideBelow: "lg", value: (l) => l.wantsMembership ?? "", cell: (l) => l.wantsMembership ?? "—" }
      : { id: "membership", header: "Membership", hideBelow: "lg", value: (l) => l.membership ?? "", cell: (l) => answerChip(l.membership) },
  ];

  return (
    <>
      <DataTable
        title={d.all ? `${TEAM_SHORT[d.team]} logs · all members` : `My logs · ${d.logs.length}`}
        rows={rows}
        columns={columns}
        rowKey={(l) => l.logId}
        itemLabel={["log", "logs"]}
        searchPlaceholder="Search guest, author or outcome"
        toolbar={
          d.all && authors.length ? (
            <label className="flex items-center gap-2">
              <span className="text-xs font-extrabold tracking-wide whitespace-nowrap text-muted uppercase">Logs by</span>
              <select value={who} onChange={(e) => setWho(e.target.value)} className="h-10 rounded-xl border border-line bg-white px-3 text-sm font-bold text-ink">
                <option value="all">Everyone ({d.logs.length})</option>
                {authors.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name} ({d.logs.filter((l) => l.authorId === id).length})
                  </option>
                ))}
              </select>
            </label>
          ) : undefined
        }
        empty={
          <EmptyState icon={<NotebookPen />} title="No logs yet">
            Saved calls and messages appear here.
          </EmptyState>
        }
        rowActions={(l) => (
          <>
            <RowAction label="View log" icon={<Eye />} onClick={() => setViewing(l.logId)} />
            <RowAction label="Open the guest's log page" icon={<SquarePen />} to={logHref(l.connectId, l.team)} />
          </>
        )}
      />
      <LogDialog log={current} co={co} onClose={() => setViewing(null)} />
    </>
  );
}

/** Every field of one saved log. */
function LogDialog({ log: l, co, onClose }: { log: LogRow | null; co: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={!!l}
      onClose={onClose}
      title={l ? l.guest : ""}
      meta={l ? <p className="mt-1 text-sm font-semibold text-muted">{`${l.method} · ${formatStamp(l.savedAt)} · ${l.author}`}</p> : null}
      footer={
        l ? (
          <Link to={logHref(l.connectId, l.team)} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-ink bg-ink px-3 text-[13px] font-bold text-cream-50 hover:bg-maroon-900">
            <SquarePen className="size-3.5" aria-hidden /> Open the guest's log page
          </Link>
        ) : null
      }
    >
      {l ? (
        <div className="space-y-4 p-5 sm:p-6">
          <DetailSection title="Call">
            <DetailList
              items={[
                ["Saved", formatStamp(l.savedAt)],
                ["Author", l.author],
                ["How", l.method],
                ["Call length", l.callMinutes ? `${l.callMinutes} min` : null],
                ["Guest's service", serviceDateLong(l.serviceDate)],
                ...(co
                  ? ([
                      ["Outcome", outcomeChip(l.callOutcome)],
                      ["Would like to be a member", (l.wantsMembership ?? "") + (l.noReason ? ` · ${l.noReason}` : "")],
                      ["SOP step", l.sopStep ?? (l.stepsTicked.includes("CoWelcomeCall") ? SOP_STEP : null)],
                      ["Next action", l.nextAction],
                    ] as [string, React.ReactNode][])
                  : ([
                      ["Phase", l.phase ? <PhaseChip key="p" phase={l.phase} /> : null],
                      ["Membership", answerChip(l.membership)],
                      ["Workforce / volunteer", (l.workforce ?? "") + (l.department ? ` · ${l.department}` : "")],
                      ["Life group", l.lifeGroup],
                      ["Spiritual", l.spiritual.join(" · ")],
                      ["Other", l.other.join(" · ")],
                    ] as [string, React.ReactNode][])),
                ["Returned for a 2nd visit", l.returned2ndVisit === null ? null : l.returned2ndVisit ? `Yes${l.returnVisitDate ? ` · ${serviceDateLong(l.returnVisitDate)}` : ""}` : "No"],
                ["Steps ticked", l.stepsTicked.map(stepLabel).join(" · ")],
                ["Steps unticked", l.stepsUnticked.map(stepLabel).join(" · ")],
              ]}
            />
          </DetailSection>
          <DetailSection title="Conversation Summary">
            <p className="text-sm whitespace-pre-wrap text-ink">{l.note || <span className="text-muted">No summary.</span>}</p>
          </DetailSection>
        </div>
      ) : null}
    </Dialog>
  );
}

function GuestLink({ log }: { log: LogRow }) {
  return (
    <Link to={logHref(log.connectId, log.team)} className="font-bold text-maroon-800 hover:underline">
      {log.guest}
    </Link>
  );
}

const outcomeChip = (v: string | null) => (v ? <Chip tone={GOOD_OUTCOMES.includes(v) ? "ok" : "crit"}>{v}</Chip> : "—");

function answerChip(v: string | null) {
  if (!v) return "—";
  const tone: ChipTone = /Not /.test(v) || v === "No" ? "crit" : /Interested$|^Yes$|Joined/.test(v) ? "ok" : "neutral";
  return <Chip tone={tone}>{v}</Chip>;
}
