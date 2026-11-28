import { ChevronDown, Eye, Route, Send } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Link } from "react-router";
import { Chip } from "@/components/ui/Chip";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { ConfidentialChip, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { serviceDateLong, serviceDateShort, serviceWeekday } from "@/lib/time";
import { DraftNotice } from "./DraftNotice";
import { GUEST_TRACK_SCRIPTS, STAGES } from "./guest-track-scripts";
import { ScriptBody, ScriptButtons } from "./parts";
import { useGuestTrack } from "./queries";
import type { GuestTrackResponse, GuestTrackRow, GuestTrackStage } from "./types";

/**
 * TKP Connect UI-C4 (PLANNED) · Guest Track: guests before or between visits,
 * with the Guest Track text that is due for each (48-hour text, invitations to
 * visits 2 and 3). Draft built from the three scripts' timing notes.
 */
export function GuestTrackPage() {
  const q = useGuestTrack();
  const [stage, setStage] = useState<GuestTrackStage>("48h");
  const d = q.data;
  const rows = d?.rows.filter((r) => r.stage === stage) ?? [];
  const meta = STAGES.find((s) => s.id === stage)!;

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <PageHeader title="Guest Track" actions={<ConfidentialChip />} />
      <DraftNotice questions="Q13">
        The stages follow the “when” notes on the three Guest Track scripts in the SOP library. Who sends each text, and whether “sent” should be recorded, are still to be agreed.
      </DraftNotice>

      {q.isError ? (
        <ErrorBanner>{q.error.message}</ErrorBanner>
      ) : !d ? (
        <Skeleton className="h-96 rounded-3xl" />
      ) : (
        <>
          <motion.div variants={fadeUp} role="tablist" aria-label="Guest Track stage" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {STAGES.map((s) => {
              const on = s.id === stage;
              const n = d.rows.filter((r) => r.stage === s.id).length;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setStage(s.id)}
                  className={cn(
                    "relative rounded-2xl border p-4 text-left transition-[border-color,box-shadow,translate] duration-200",
                    on ? "border-maroon-700 bg-white shadow-lift" : "border-white bg-white shadow-card hover:-translate-y-0.5",
                  )}
                >
                  {on ? <motion.span layoutId="gt-stage" className="absolute inset-x-4 -bottom-px h-1 rounded-full bg-maroon-700" /> : null}
                  <span className="block font-display text-[30px] leading-none font-semibold text-maroon-900 tabular">{n}</span>
                  <span className="mt-2 block text-sm font-bold text-ink">{s.label}</span>
                  <span className="text-xs text-muted">{s.hint}</span>
                </button>
              );
            })}
          </motion.div>

          {stage !== "awaiting" ? <ScriptCard stage={stage} /> : null}

          <StageTable key={stage} rows={rows} data={d} stage={stage} label={meta.label} />
        </>
      )}
    </motion.div>
  );
}

function ScriptCard({ stage }: { stage: Exclude<GuestTrackStage, "awaiting"> }) {
  const s = GUEST_TRACK_SCRIPTS[stage];
  const [open, setOpen] = useState(false);
  return (
    <motion.section variants={fadeUp} className="rounded-3xl border border-white bg-white shadow-card">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left">
        <span>
          <span className="block text-xs font-extrabold tracking-[0.14em] text-gold-600 uppercase">Script · {s.when}</span>
          <span className="block font-display text-lg font-semibold text-maroon-900">{s.title}</span>
        </span>
        <ChevronDown className={cn("size-5 text-muted transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="border-t border-line px-5 py-4">
              <ScriptBody body={s.body} />
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.section>
  );
}

const hoursLeft = (r: GuestTrackRow) => Math.max(0, Math.round(48 - (Date.now() - new Date(r.clockStartAt).getTime()) / 3_600_000));
const sinceLabel = (n: number) => (n === 0 ? "today" : `${n} day${n === 1 ? "" : "s"} ago`);

/** The guests at one stage, as a table; "View" opens the guest and the text that is due. */
function StageTable({ rows, data: d, stage, label }: { rows: GuestTrackRow[]; data: GuestTrackResponse; stage: GuestTrackStage; label: string }) {
  const [viewing, setViewing] = useState<number | null>(null);
  const current = viewing === null ? null : (rows.find((r) => r.connectId === viewing) ?? null);
  const columns: Column<GuestTrackRow>[] = [
    {
      id: "guest",
      header: "Guest",
      value: (r) => `${r.firstName} ${r.lastName}`,
      className: "whitespace-nowrap",
      cell: (r) => (
        <Link to={`/connect/journey/${r.connectId}`} className="font-bold text-maroon-800 hover:underline">
          {r.firstName} {r.lastName}
        </Link>
      ),
    },
    {
      id: "visit1",
      header: "Visit 1",
      value: (r) => r.serviceDate,
      searchable: false,
      className: "whitespace-nowrap",
      cell: (r) => (
        <span className="leading-tight">
          <span className="font-semibold text-ink">{serviceDateShort(r.serviceDate)}</span>
          <span className="block text-xs text-muted">{sinceLabel(r.daysSince)}</span>
        </span>
      ),
    },
    ...(stage === "48h"
      ? [{ id: "left", header: "Time left", value: (r: GuestTrackRow) => hoursLeft(r), searchable: false, cell: (r: GuestTrackRow) => <Chip tone="warn">{hoursLeft(r)} h left</Chip> }]
      : [{ id: "returned", header: "Returned", value: (r: GuestTrackRow) => r.returnVisitDate ?? "", searchable: false, cell: (r: GuestTrackRow) => (r.returnVisitDate ? <Chip tone="ok">{serviceDateShort(r.returnVisitDate)}</Chip> : "—") }]),
    { id: "co", header: "Church office", hideBelow: "md", value: (r) => r.coName ?? "", className: "whitespace-nowrap", cell: (r) => r.coName ?? "—" },
    { id: "it", header: "Integration", hideBelow: "md", value: (r) => r.itName ?? "", className: "whitespace-nowrap", cell: (r) => r.itName ?? "—" },
  ];
  return (
    <>
      <DataTable
        title={label}
        rows={rows}
        columns={columns}
        rowKey={(r) => r.connectId}
        itemLabel={["guest", "guests"]}
        searchPlaceholder="Search name or person"
        empty={
          <EmptyState icon={<Route />} title={`Nobody in “${label}” right now`}>
            {d.seesAll ? "Guests move here as their visits and texts come due." : "None of your guests are at this stage."}
          </EmptyState>
        }
        rowActions={(r) => (
          <RowAction label={r.stage === "awaiting" ? "View" : "View and send the text"} icon={r.stage === "awaiting" ? <Eye /> : <Send />} onClick={() => setViewing(r.connectId)} />
        )}
      />
      <TrackDialog row={current} data={d} onClose={() => setViewing(null)} />
    </>
  );
}

function TrackDialog({ row: r, data: d, onClose }: { row: GuestTrackRow | null; data: GuestTrackResponse; onClose: () => void }) {
  const mine = !!r && (r.coMemberId === d.me.id || r.itMemberId === d.me.id);
  const script = r && r.stage !== "awaiting" ? GUEST_TRACK_SCRIPTS[r.stage] : null;
  const tokens = r ? { Name: r.firstName, "Your Name": d.me.fullName, Day: serviceWeekday(r.serviceDate) } : {};
  return (
    <Dialog
      open={!!r}
      onClose={onClose}
      title={r ? `${r.firstName} ${r.lastName}` : ""}
      footer={
        r ? (
          <Link to={`/connect/journey/${r.connectId}`} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-white px-3 text-[13px] font-bold text-ink hover:bg-cream-50">
            <Route className="size-3.5" aria-hidden /> Open the Guest Journey
          </Link>
        ) : null
      }
    >
      {r ? (
        <div className="space-y-4 p-5 sm:p-6">
          <DetailList
            items={[
              ["Visit 1", `${serviceDateLong(r.serviceDate)} · ${r.serviceType} · ${sinceLabel(r.daysSince)}`],
              ["Returned", r.returnVisitDate ? serviceDateLong(r.returnVisitDate) : "Not yet"],
              ["Church office", r.coName],
              ["Integration", r.itName],
              ["Phone", r.phone],
              ...(r.stage === "48h" ? ([["Time left", `${hoursLeft(r)} hours`]] as [string, string][]) : []),
            ]}
          />
          {script ? (
            <div className="rounded-2xl border border-line bg-white p-4">
              <p className="mb-2 text-xs font-extrabold tracking-[0.14em] text-gold-600 uppercase">Script · {script.when}</p>
              <ScriptBody body={script.body} tokens={tokens} />
              <ScriptButtons body={script.body} tokens={tokens} phone={r.phone} enabled={mine} />
              {!mine ? <p className="mt-2 text-xs text-muted">Only the people assigned to this guest can send from here.</p> : null}
            </div>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted">
              <Route className="size-4 text-muted" aria-hidden /> No second visit confirmed yet. Log it on Log Follow-Up when the guest confirms by phone.
            </p>
          )}
        </div>
      ) : null}
    </Dialog>
  );
}
