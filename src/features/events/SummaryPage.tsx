import { ArrowLeft, CalendarCheck2, CircleCheck, Clock, Hourglass, Inbox, UserRoundX } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Chip } from "@/components/ui/Chip";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { Tile } from "@/components/ui/Tile";
import { Columns } from "@/features/welcome/lcm-parts";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { Panel } from "./event-parts";
import { useSummary } from "./event-queries";
import { civilDay, zoneWhen } from "./event-time";
import { zoneLabel } from "./event-types";
import { SUMMARY_GROUP_COLOR, SUMMARY_GROUP_LABEL, type SummaryGroup, type SummaryResponse } from "./live-types";

/**
 * The leadership summary (M10 step 6; PRD 7.2 "Leadership views: totals and
 * trends only; no names or phone numbers"). For the Lead Pastor and anyone
 * who sees the event. Refreshed every minute while the event is live.
 */

const GROUPS: SummaryGroup[] = ["confirmed", "waiting", "open", "declined"];
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

export function SummaryPage() {
  const { id } = useParams();
  const q = useSummary(id, "");
  if (q.isError) return <ErrorBanner>{q.error.message}</ErrorBanner>;
  if (!q.data) return <Skeleton className="mt-6 h-150 w-full rounded-3xl" />;
  return <View s={q.data} />;
}

function View({ s }: { s: SummaryResponse }) {
  const [table, setTable] = useState(false);
  const t = s.totals;
  const tz = s.event.timeZone;
  const data = s.byDay.map((d) => ({ label: civilDay(d.date).replace(/^\w+, /, ""), key: d.date, ...d }));
  type Day = SummaryResponse["byDay"][number];
  const dayCols: Column<Day>[] = [
    { id: "day", header: "Day", value: (d) => d.date, exportValue: (d) => civilDay(d.date), searchable: false, cell: (d) => <span className="font-bold">{civilDay(d.date)}</span> },
    ...GROUPS.map((g): Column<Day> => ({ id: g, header: SUMMARY_GROUP_LABEL[g], align: "right", value: (d) => d[g], searchable: false, className: "tabular-nums", cell: (d) => d[g] })),
  ];
  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={fadeUp}>
        <Link to={`/events/${s.event.id}`} className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> {s.event.name}
        </Link>
      </motion.div>
      <PageHeader
        title="Leadership Summary"
        meta={`Totals only: no names or phone numbers. ${s.phase === "live" && s.live.position ? `Live: hour ${s.live.position.index} of ${s.live.position.total}.` : s.phase === "after" ? "The event has ended." : s.event.startsAt ? `Starts ${zoneWhen(s.event.startsAt, tz)}.` : ""}`}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Tile label="Slots with someone" value={pct(t.filled, t.slots)} format={(n) => `${n}%`} icon={<CalendarCheck2 />} accent="maroon" hint={`${t.filled} of ${t.slots}, counting open prayer`} />
        <Tile label="Confirmed or done" value={t.confirmed} icon={<CircleCheck />} accent="teal" hint={`${pct(t.confirmed, t.slots)}% of slots`} />
        <Tile label="Waiting" value={t.waiting} icon={<Hourglass />} accent="gold" hint="Pencilled or invited" />
        <Tile label="Open" value={t.open} icon={<Inbox />} accent="blue" hint="Nobody in the slot yet" />
        <Tile label="Can't make it" value={t.declined} icon={<UserRoundX />} accent="maroon" hint="To find someone else" critical={t.declined > 0} />
      </div>

      <Panel
        title="Slots by day"
        hint={`Each day's slots by where they stand, in ${zoneLabel(tz).toLowerCase()}.`}
        actions={
          <button type="button" aria-pressed={table} onClick={() => setTable((x) => !x)} className="text-sm font-bold text-maroon-700 hover:underline">
            {table ? "Show the chart" : "Show as a table"}
          </button>
        }
      >
        <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1.5" aria-label="Key">
          {GROUPS.map((g) => (
            <li key={g} className="inline-flex items-center gap-1.5 text-xs font-bold text-muted">
              <span className="size-3 rounded-sm" style={{ backgroundColor: SUMMARY_GROUP_COLOR[g] }} aria-hidden />
              {SUMMARY_GROUP_LABEL[g]}
            </li>
          ))}
        </ul>
        {table ? (
          <DataTable rows={s.byDay} columns={dayCols} rowKey={(d) => d.date} itemLabel={["day", "days"]} search={false} bare exportName={`${s.event.name} - slots by day`} />
        ) : (
          <div role="img" aria-label={`Slots by day: ${s.byDay.map((d) => `${civilDay(d.date)}, ${GROUPS.map((g) => `${d[g]} ${SUMMARY_GROUP_LABEL[g].toLowerCase()}`).join(", ")}`).join("; ")}`}>
            <Columns data={data} stacked height={260} maxBarSize={24} series={GROUPS.map((g) => ({ key: g, label: SUMMARY_GROUP_LABEL[g], color: SUMMARY_GROUP_COLOR[g] }))} />
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Confirmations" hint="Ministers asked to confirm, and their replies.">
          <Bars
            rows={[
              ["Asked", s.confirmations.asked, s.confirmations.asked],
              ["Replied", s.confirmations.replied, s.confirmations.asked],
              ["Confirmed", s.confirmations.confirmed, s.confirmations.asked],
              ["Can't make it", s.confirmations.declined, s.confirmations.asked],
              ["Waiting", s.confirmations.waiting, s.confirmations.asked],
            ]}
          />
          <p className="mt-3 text-sm text-muted">{s.confirmations.medianReplyHours !== null ? `Half of replies came within ${s.confirmations.medianReplyHours < 48 ? `${s.confirmations.medianReplyHours} hours` : `${Math.round(s.confirmations.medianReplyHours / 24)} days`}.` : "No replies yet."}</p>
        </Panel>
        <Panel title="Cover" hint="Hours with someone on each cover role.">
          <Bars rows={s.cover.map((c) => [`${c.role}${c.gaps ? ` · ${c.gaps} ${c.gaps === 1 ? "gap" : "gaps"}` : ""}`, c.coveredHours, c.totalHours, " h"])} />
          <p className="mt-3 text-sm text-muted">
            Music: {s.music.withBand} of {t.slots} slots have a band; {s.music.openPositions} band positions are still open.
          </p>
        </Panel>
        <Panel title="On the day" hint="What the duty managers have reported.">
          {s.phase === "before" ? (
            <p className="flex items-center gap-2 text-sm text-muted">
              <Clock className="size-4" aria-hidden /> Not started yet.
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 text-sm">
              {(
                [
                  ["Started", s.live.started, "ok"],
                  ["Running late", s.live.late, "gold"],
                  ["Finished", s.live.finished, "neutral"],
                  ["Minister absent", s.live.absent, "crit"],
                ] as const
              ).map(([l, n, tone]) => (
                <li key={l} className="flex items-center justify-between rounded-xl bg-cream-100 px-3 py-2">
                  <Chip tone={tone}>{l}</Chip>
                  <span className="font-display text-xl font-semibold tabular-nums">{n}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Against last year" hint={s.previous ? s.previous.name : "No earlier edition"}>
          {s.previous ? (
            <ComparisonTable
              rows={[
                ["Slots", s.previous.slots, t.slots],
                ["With someone", s.previous.filled, t.filled],
                ["Confirmed or done", s.previous.confirmed, t.confirmed],
              ]}
              prev={s.previous.name.match(/\d{4}/)?.[0] ?? "Last"}
              cur={s.event.name.match(/\d{4}/)?.[0] ?? "This"}
            />
          ) : (
            <p className="text-sm text-muted">There's no earlier edition in this series.</p>
          )}
          <p className="mt-3 text-sm text-muted">
            Readiness: {s.readiness.done} of {s.readiness.total} done{s.event.publishedAt ? ` · published ${zoneWhen(s.event.publishedAt, tz)}` : s.event.visibility === "draft" ? " · not published yet" : ""}.
          </p>
        </Panel>
      </div>
    </motion.div>
  );
}

/** Thin horizontal bars with the value at the tip (a meter per row). */
function Bars({ rows }: { rows: [string, number, number, string?][] }) {
  return (
    <ul className="space-y-3">
      {rows.map(([label, n, of, unit]) => (
        <li key={label}>
          <div className="mb-1 flex justify-between text-sm">
            <span className="text-ink">{label}</span>
            <span className="font-bold text-ink tabular-nums">
              {n}
              {unit ?? ""} <span className="font-normal text-muted">of {of}{unit ?? ""}</span>
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-maroon-100" aria-hidden>
            <div className={cn("h-full rounded-full bg-maroon-700")} style={{ width: `${of ? Math.min(100, (n / of) * 100) : 0}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function ComparisonTable({ rows, prev, cur }: { rows: [string, number, number][]; prev: string; cur: string }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-xs font-extrabold tracking-wide text-muted uppercase">
          <th scope="col" className="py-1.5 text-left">
            <span className="sr-only">Measure</span>
          </th>
          <th scope="col" className="py-1.5 text-right">
            {prev}
          </th>
          <th scope="col" className="py-1.5 text-right">
            {cur} so far
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([l, a, b]) => (
          <tr key={l} className="border-t border-line">
            <th scope="row" className="py-2 text-left font-bold text-ink">
              {l}
            </th>
            <td className="py-2 text-right tabular-nums">{a}</td>
            <td className="py-2 text-right font-bold tabular-nums">{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
