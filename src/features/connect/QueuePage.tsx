import { AlarmClock, CalendarDays, CheckCircle2, CircleDashed, Eye, SquarePen, UserPlus, UserX, Users } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { Chip } from "@/components/ui/Chip";
import { DataTable, DetailList, DetailSection, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { ConfidentialChip, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { Tile } from "@/components/ui/Tile";
import { useToast } from "@/components/ui/Toast";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { TEAM_LABEL, type Team } from "@/lib/permissions";
import { serviceDateLong, serviceDateShort } from "@/lib/time";
import { TEAM_SHORT } from "./model";
import { CellDot, ContactActions, PhaseChip, PreferredContact, ProgressDots, TeamSwitch } from "./parts";
import { connectKeys, useAssign, useQueue } from "./queries";
import { ATTENTION, attentionOf, nextStepLabel, type AttentionKey } from "./rules";
import type { ConnectMember, QueueResponse, QueueRow } from "./types";

/** TKP Connect UI-C1 · Work Queue: "Who do I need to reach today?" */

export const logHref = (connectId: number, team: Team) => `/connect/log/${connectId}?team=${team}`;

export function QueuePage() {
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  const team = (params.get("team") as Team | null) ?? undefined;
  const date = params.get("date") ?? undefined;
  const type = params.get("type") ?? undefined;
  const queue = useQueue(team, date, type);
  const d = queue.data;
  const [who, setWho] = useState<string>("all");

  // Keep the address in step with what the server chose (latest date, default team).
  // Not while the previous team's or date's answer is still on screen: syncing then
  // would write the old team back into the address and undo the click.
  useEffect(() => {
    if (!d || queue.isPlaceholderData || pathname !== "/connect/queue") return;
    const wantType = d.serviceType === "all" ? null : d.serviceType;
    if (params.get("team") !== d.team || params.get("date") !== d.date || params.get("type") !== wantType) {
      setParams({ team: d.team, date: d.date, ...(wantType ? { type: wantType } : {}) }, { replace: true });
    }
  }, [d, queue.isPlaceholderData, params, setParams, pathname]);

  useEffect(() => setWho("all"), [team, date, type]);

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <PageHeader title="Work Queue" actions={<ConfidentialChip />} />

      {queue.isError && !d ? (
        <QueueError error={queue.error} />
      ) : !d ? (
        <QueueSkeleton />
      ) : (
        <QueueBody
          data={d}
          who={who}
          setWho={setWho}
          fetching={queue.isFetching}
          onTeam={(t) => setParams({ team: t })}
          onDate={(v) => setParams({ team: d.team, date: v, ...(type ? { type } : {}) })}
          onType={(v) => setParams({ team: d.team, date: d.date, ...(v === "all" ? {} : { type: v }) })}
        />
      )}
    </motion.div>
  );
}

function QueueError({ error }: { error: Error }) {
  // AC-04: a team role without a follow-up team gets the exact message, calmly.
  if (error instanceof ApiError && error.code === "NO_FOLLOW_UP_TEAM") {
    return (
      <motion.div variants={fadeUp} className="rounded-3xl bg-white shadow-card">
        <EmptyState icon={<UserX />} title="Not on a follow-up team">
          {error.message}
        </EmptyState>
      </motion.div>
    );
  }
  return <ErrorBanner>{error.message}</ErrorBanner>;
}

const selectClass = "h-11 min-w-52 rounded-xl border border-line bg-white px-3 text-sm font-bold text-ink shadow-card";

function QueueBody({
  data: d,
  who,
  setWho,
  fetching,
  onTeam,
  onDate,
  onType,
}: {
  data: QueueResponse;
  who: string;
  setWho: (w: string) => void;
  fetching: boolean;
  onTeam: (t: Team) => void;
  onDate: (d: string) => void;
  onType: (t: string) => void;
}) {
  const co = d.team === "church_office";
  const admin = d.seesWholeTeam;
  const col = co ? "coMemberId" : "itMemberId";
  const all = d.rows;
  const rows = all.filter((r) => (who === "all" ? true : who === "un" ? !r[col] : r[col] === who));
  // "Needs attention" tiles (PRD C-2): a click narrows the table to that group.
  const [focus, setFocus] = useState<AttentionKey | null>(null);
  useEffect(() => setFocus(null), [d.team, d.date, d.serviceType]);
  const marks = useMemo(() => {
    const now = new Date();
    return new Map(all.map((r) => [r.connectId, attentionOf({ ...r, team: d.team }, now)]));
  }, [all, d.team]);
  const tableRows = focus ? rows.filter((r) => marks.get(r.connectId)?.has(focus)) : rows;
  const dateLbl = `${d.date === "all" ? "all service dates" : `${serviceDateLong(d.date)} service`}${d.serviceType === "all" ? "" : ` · ${d.serviceType}`}`;

  return (
    <div className={cn("space-y-6 transition-opacity", fetching && "opacity-70")}>
      <motion.div variants={fadeUp} className="flex flex-wrap items-end gap-3">
        <TeamSwitch id="queue" teams={d.teams} value={d.team} onChange={onTeam} />
        <label className="grid gap-1">
          <span className="flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-muted uppercase">
            <CalendarDays className="size-3.5" aria-hidden />
            Service date
          </span>
          <select value={d.date} onChange={(e) => onDate(e.target.value)} className={selectClass}>
            <option value="all">All service dates (backlog)</option>
            {d.dates.map((x) => (
              <option key={x} value={x}>
                {serviceDateLong(x)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span className="text-xs font-extrabold tracking-wide text-muted uppercase">Service type</span>
          <select value={d.serviceType} onChange={(e) => onType(e.target.value)} className={selectClass}>
            <option value="all">All services</option>
            {d.serviceTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        {!admin ? <Chip tone="maroon">Assigned to you · {all.length}</Chip> : null}
      </motion.div>

      <Tiles data={d} rows={rows} who={who} dateLbl={dateLbl} />

      <section aria-labelledby="attention-h" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="attention-h" className="font-display text-lg font-bold text-ink">
            Needs attention
          </h2>
          {focus ? (
            <button type="button" onClick={() => setFocus(null)} className="text-sm font-bold text-maroon-800 hover:text-maroon-600">
              Show all guests
            </button>
          ) : (
            <span className="text-xs font-semibold text-muted">Click a tile to list those guests</span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
          {ATTENTION.map((a) => {
            const n = rows.filter((r) => marks.get(r.connectId)?.has(a.key)).length;
            return (
              <Tile
                key={a.key}
                label={a.label}
                value={n}
                hint={a.hint}
                critical={a.critical && n > 0}
                accent="blue"
                selected={focus === a.key}
                onClick={() => setFocus(focus === a.key ? null : a.key)}
              />
            );
          })}
        </div>
      </section>

      {d.truncated ? <p className="text-sm font-semibold text-warn">Showing the first {all.length} guests. Pick one service date to see the rest.</p> : null}

      {!all.length ? (
        <motion.div variants={fadeUp} className="rounded-3xl bg-white shadow-card">
          <EmptyState icon={<Users />} title={admin ? "No open guests" : "No guests assigned to you"}>
            {`Nothing open for ${dateLbl}. When new guests arrive from the welcome form, they appear here within five minutes.`}
          </EmptyState>
        </motion.div>
      ) : (
        <GuestTable data={d} rows={tableRows} all={all} dateLbl={dateLbl} who={who} setWho={setWho} />
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- tiles (FI-52) */

function Tiles({ data: d, rows, who, dateLbl }: { data: QueueResponse; rows: QueueRow[]; who: string; dateLbl: string }) {
  const co = d.team === "church_office";
  const admin = d.seesWholeTeam;
  const all = d.rows;
  const count = (f: (r: QueueRow) => boolean) => rows.filter(f).length;
  const pct = (n: number, of: number) => (of ? Math.round((100 * n) / of) : 0);
  const key = `${d.team}-${d.date}-${d.serviceType}-${who}`;

  let tiles: React.ReactNode;
  if (co) {
    const assigned = rows.filter((r) => r.coMemberId);
    const contacted = assigned.filter((r) => r.coContacted).length;
    if (admin) {
      const person = who !== "all" && who !== "un";
      const personName = d.members.find((m) => m.id === who)?.fullName;
      tiles = (
        <>
          <Tile label="Total guests" value={all.length} hint={dateLbl} icon={<Users />} accent="teal" />
          <Tile
            label="Assigned"
            value={assigned.length}
            hint={person ? `to ${personName}` : `${pct(assigned.length, all.length)}% of total`}
            icon={<UserPlus />}
            accent="blue"
          />
          {person ? null : (
            <Tile label="Not assigned" value={all.filter((r) => !r.coMemberId).length} hint="to a church office person" critical icon={<UserX />} />
          )}
          <Tile label="Contacted" value={contacted} hint="of assigned" icon={<CheckCircle2 />} accent="teal" />
          <Tile label="Not contacted" value={assigned.length - contacted} hint="of assigned" critical icon={<CircleDashed />} />
        </>
      );
    } else {
      const c = rows.filter((r) => r.coContacted).length;
      tiles = (
        <>
          <Tile label="Total guests" value={d.totalGuests} hint={dateLbl} icon={<Users />} accent="teal" />
          <Tile label="Assigned" value={all.length} hint="to you" icon={<UserPlus />} accent="blue" />
          <Tile label="Contacted" value={c} hint="of your guests" icon={<CheckCircle2 />} accent="teal" />
          <Tile label="Not contacted" value={all.length - c} hint="of your guests" critical icon={<CircleDashed />} />
        </>
      );
    }
  } else {
    tiles = (
      <>
        <Tile label="Total guests" value={admin ? rows.length : d.totalGuests} hint={dateLbl} icon={<Users />} accent="teal" />
        <Tile label="48 hrs overdue" value={count((r) => r.overdue48)} hint="Not contacted within 48 hours." critical icon={<AlarmClock />} />
        <Tile label="Phase 1" value={count((r) => r.phase === 1)} hint="weeks 1–2" accent="phase" />
        <Tile label="Phase 2" value={count((r) => r.phase === 2)} hint="weeks 3–4" accent="phase" />
        <Tile label="Phase 3" value={count((r) => r.phase === 3)} hint="weeks 5–12" accent="phase" />
      </>
    );
  }

  return (
    <motion.div
      key={key}
      variants={stagger(0.04)}
      initial="hidden"
      animate="show"
      className={cn("grid grid-cols-2 gap-3 sm:gap-4", co && admin && who !== "all" && who !== "un" ? "lg:grid-cols-4" : co && !admin ? "lg:grid-cols-4" : "lg:grid-cols-5")}
    >
      {tiles}
    </motion.div>
  );
}

/* ----------------------------------------------------------------- person filter (FI-53) */

/** "Show numbers for": one person, everyone, or the guests nobody has yet. Drives the tiles and the table. */
function PersonFilter({
  members,
  rows,
  col,
  who,
  setWho,
}: {
  members: ConnectMember[];
  rows: QueueRow[];
  col: "coMemberId" | "itMemberId";
  who: string;
  setWho: (w: string) => void;
}) {
  return (
    <label className="flex items-center gap-2">
      <span className="text-xs font-extrabold tracking-wide whitespace-nowrap text-muted uppercase">Show numbers for</span>
      <select
        value={who}
        onChange={(e) => setWho(e.target.value)}
        className={cn("h-10 rounded-xl border bg-white px-3 text-sm font-bold", who === "un" ? "border-crit/40 text-crit" : "border-line text-ink")}
      >
        <option value="all">Everyone ({rows.length})</option>
        {members.map((m) => (
          <option key={m.id} value={m.id}>
            {m.fullName} ({rows.filter((r) => r[col] === m.id).length})
          </option>
        ))}
        <option value="un">Not assigned ({rows.filter((r) => !r[col]).length})</option>
      </select>
    </label>
  );
}

/* ----------------------------------------------------------------- the table */

function GuestTable({
  data: d,
  rows,
  all,
  dateLbl,
  who,
  setWho,
}: {
  data: QueueResponse;
  rows: QueueRow[];
  all: QueueRow[];
  dateLbl: string;
  who: string;
  setWho: (w: string) => void;
}) {
  const co = d.team === "church_office";
  const admin = d.seesWholeTeam;
  const col = co ? "coMemberId" : "itMemberId";
  const [viewing, setViewing] = useState<number | null>(null);
  const current = viewing === null ? null : (all.find((r) => r.connectId === viewing) ?? null);

  // Members: Church Office not contacted first, Integration 48h overdue first (UI-C1). Admins: API order.
  const ordered = useMemo(
    () => (admin ? rows : [...rows].sort((a, b) => (co ? Number(a.coContacted) - Number(b.coContacted) : Number(b.overdue48) - Number(a.overdue48)))),
    [rows, admin, co],
  );

  const columns: Column<QueueRow>[] = [
    {
      id: "guest",
      header: "Guest",
      value: (r) => `${r.firstName} ${r.lastName}`,
      cell: (r) => (
        <button type="button" onClick={() => setViewing(r.connectId)} className="text-left">
          <span className="block font-bold whitespace-nowrap text-maroon-800 hover:underline">
            {r.firstName} {r.lastName}
          </span>
          <CellDot cell={r.cellGroup} />
        </button>
      ),
    },
    {
      id: "service",
      header: "Service",
      value: (r) => `${r.serviceDate} ${r.serviceType}`,
      exportValue: (r) => `${r.serviceDate} · ${r.serviceType}`,
      cell: (r) => (
        <span className="block leading-tight whitespace-nowrap">
          <span className="font-semibold text-ink">{serviceDateShort(r.serviceDate)}</span>
          <span className="block text-xs text-muted">{r.serviceType}</span>
        </span>
      ),
    },
    {
      id: "person",
      header: `${TEAM_SHORT[d.team]} person`,
      value: (r) => (co ? r.coName : r.itName) ?? "",
      cell: (r) => <AssignCell data={d} row={r} />,
    },
    ...(co
      ? [
          {
            id: "status",
            header: "Status",
            value: (r: QueueRow) => (!r.coMemberId ? "" : r.coContacted ? "Contacted" : "Not contacted"),
            cell: (r: QueueRow) => <CoStatus row={r} />,
          },
        ]
      : [
          {
            id: "stage",
            header: "Stage",
            value: (r: QueueRow) => r.phase * 100 + r.weekNo,
            searchable: false,
            exportValue: (r: QueueRow) => `Phase ${r.phase} · week ${r.weekNo || 1}`,
            cell: (r: QueueRow) => <PhaseChip phase={r.phase} week={r.weekNo} />,
          },
          {
            id: "clock",
            header: "Clock",
            value: (r: QueueRow) => (r.overdue48 ? 0 : r.weekNo || 1),
            searchable: false,
            exportValue: (r: QueueRow) => (r.overdue48 ? "48h overdue" : `Week ${r.weekNo || 1} of 12`),
            cell: (r: QueueRow) => <Clock row={r} />,
          },
          {
            id: "next",
            header: "Next step",
            hideBelow: "xl" as const,
            value: (r: QueueRow) => nextStepLabel(r.phase, r.done[`p${r.phase}` as const]),
            cell: (r: QueueRow) => <NextStep row={r} />,
          },
        ]),
    {
      id: "way",
      header: "Way to contact",
      hideBelow: "lg",
      value: (r) => r.preferredContact ?? "",
      cell: (r) => <PreferredContact value={r.preferredContact} />,
    },
  ];

  return (
    <>
      <DataTable
        title={admin ? `${d.canAssign ? "Assign guests" : "Guests"} · ${dateLbl}` : `My guests · ${rows.length}`}
        rows={ordered}
        columns={columns}
        rowKey={(r) => r.connectId}
        itemLabel={["guest", "guests"]}
        searchPlaceholder="Search name, cell or person"
        toolbar={admin ? <PersonFilter members={d.members} rows={all} col={col} who={who} setWho={setWho} /> : undefined}
        rowClassName={(r) => !r[col] && "bg-crit-soft/40"}
        rowActions={(r) => {
          const mine = r[col] === d.me.id;
          return (
            <>
              <RowAction label="View details" icon={<Eye />} onClick={() => setViewing(r.connectId)} />
              {mine ? (
                <RowAction label="Log follow-up" icon={<SquarePen />} to={logHref(r.connectId, d.team)} tone="primary" />
              ) : r[col] ? (
                <RowAction label="Open the log (view only)" icon={<Eye />} to={logHref(r.connectId, d.team)} />
              ) : (
                <RowAction label="Log follow-up" icon={<SquarePen />} disabled disabledReason="Not assigned to you" />
              )}
            </>
          );
        }}
      />
      <GuestDialog data={d} row={current} onClose={() => setViewing(null)} />
    </>
  );
}

/** "View": everything about the guest in the queue, and the ways to reach them. */
function GuestDialog({ data: d, row: r, onClose }: { data: QueueResponse; row: QueueRow | null; onClose: () => void }) {
  const co = d.team === "church_office";
  const col = co ? "coMemberId" : "itMemberId";
  const mine = !!r && r[col] === d.me.id;
  return (
    <Dialog
      open={!!r}
      onClose={onClose}
      title={r ? `${r.firstName} ${r.lastName}` : ""}
      meta={
        r ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {co ? <CoStatus row={r} /> : <PhaseChip phase={r.phase} week={r.weekNo} />}
            {r.overdue48 ? <Chip tone="crit">48h overdue</Chip> : null}
            <CellDot cell={r.cellGroup} />
          </div>
        ) : null
      }
      footer={
        r ? (
          <ContactActions
            phone={r.phone}
            email={r.email}
            preferred={r.preferredContact}
            mine={mine}
            logHref={logHref(r.connectId, d.team)}
            viewOnlyLog={!!r[col]}
          />
        ) : null
      }
    >
      {r ? (
        <div className="space-y-4 p-5 sm:p-6">
          <DetailSection title="Contact">
            <DetailList
              items={[
                ["Phone", r.phone],
                ["Email", r.email],
                ["Way to contact", <PreferredContact key="w" value={r.preferredContact} />],
                ["Cell group", r.cellGroup === "N/A" ? "No cell" : r.cellGroup],
              ]}
            />
          </DetailSection>
          <DetailSection title="Visit">
            <DetailList
              items={[
                ["Service date", serviceDateLong(r.serviceDate)],
                ["Service type", r.serviceType],
                ["Returned for a 2nd visit", r.returned2ndVisit ? "Yes" : "Not yet"],
                ["Journey", r.status],
              ]}
            />
          </DetailSection>
          <DetailSection title="Follow-up">
            <DetailList
              items={[
                ["Church office person", r.coName ?? "Not assigned"],
                ["Integration Team person", r.itName ?? "Not assigned"],
                ["Church office call", r.coContacted ? "Contacted" : r.coMemberId ? "Not contacted yet" : null],
                ["Call attempts", r.coAttempts],
                ["Last call outcome", r.coLastCallOutcome],
                ["Church office next action", r.coNextAction],
                ["Phase", `Phase ${r.phase} · week ${r.weekNo || 1} of 12`],
                ["Next step", <NextStep key="n" row={r} />],
              ]}
            />
          </DetailSection>
        </div>
      ) : null}
    </Dialog>
  );
}

/** The assign dropdown (FI-54): saves straight away; on error it reverts with a toast. */
function AssignCell({ data: d, row: r }: { data: QueueResponse; row: QueueRow }) {
  const toast = useToast();
  const queueKey = useMemo(() => connectKeys.queue(d.team, d.date, d.serviceType === "all" ? undefined : d.serviceType), [d.team, d.date, d.serviceType]);
  const mutation = useAssign(queueKey);
  const co = d.team === "church_office";
  const current = co ? r.coMemberId : r.itMemberId;
  const currentName = co ? r.coName : r.itName;
  const [flash, setFlash] = useState(false);

  if (!d.canAssign) {
    return <span className={cn("text-sm font-semibold whitespace-nowrap", current ? "text-ink" : "text-crit")}>{currentName ?? "— Not assigned —"}</span>;
  }
  return (
    <span className="relative inline-flex items-center">
      <select
        aria-label={`${TEAM_LABEL[d.team]} person for ${r.firstName} ${r.lastName}`}
        value={current ?? ""}
        disabled={mutation.isPending}
        onChange={(e) => {
          const memberId = e.target.value || null;
          mutation.mutate(
            { connectId: r.connectId, team: d.team, memberId },
            {
              onSuccess: () => {
                toast.show(memberId ? "Assigned" : "Unassigned");
                setFlash(true);
                window.setTimeout(() => setFlash(false), 900);
              },
              onError: (err) => toast.show(err.message, { tone: "crit" }),
            },
          );
        }}
        className={cn(
          "h-9 w-full max-w-56 min-w-40 rounded-xl border px-2.5 text-[13px] font-bold transition-[border-color,box-shadow] disabled:cursor-wait",
          current ? "border-line bg-white text-ink" : "border-crit/40 bg-crit-soft text-crit",
          flash && "border-ok ring-4 ring-ok/15",
        )}
      >
        <option value="">— Not assigned —</option>
        <optgroup label={TEAM_SHORT[d.team]}>
          {d.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.fullName}
            </option>
          ))}
        </optgroup>
      </select>
      <AnimatePresence>
        {flash ? (
          <motion.span initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} className="absolute -top-2 -right-2 grid size-5 place-items-center rounded-full bg-ok text-white shadow-card">
            <CheckCircle2 className="size-3.5" aria-hidden />
          </motion.span>
        ) : null}
      </AnimatePresence>
    </span>
  );
}

function CoStatus({ row: r }: { row: QueueRow }) {
  if (!r.coMemberId) return <span className="text-sm text-muted">—</span>;
  return r.coContacted ? <Chip tone="ok">✓ Contacted</Chip> : <Chip tone="crit">Not contacted</Chip>;
}

function Clock({ row: r }: { row: QueueRow }) {
  return (
    <span className={cn("inline-flex flex-col leading-tight", r.overdue48 ? "text-crit" : "text-ink")}>
      <b className="text-sm whitespace-nowrap">{r.overdue48 ? "48h overdue" : `Wk ${r.weekNo || 1}`}</b>
      <span className="text-xs text-muted">of 12</span>
    </span>
  );
}

function NextStep({ row: r }: { row: QueueRow }) {
  const done = r.done[`p${r.phase}` as const];
  return (
    <span className="inline-flex flex-col gap-1">
      <span className="text-[13px] font-semibold text-ink">{nextStepLabel(r.phase, done)}</span>
      <ProgressDots phase={r.phase} done={done} />
    </span>
  );
}

function QueueSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading the work queue">
      <Skeleton className="h-11 w-80 rounded-xl" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-36 rounded-2xl" />
        ))}
      </div>
      <div className="space-y-3 rounded-3xl bg-white p-5 shadow-card">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-4">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-8 w-40 rounded-xl" />
            <Skeleton className="ml-auto h-8 w-64 rounded-xl" />
          </div>
        ))}
      </div>
    </div>
  );
}
