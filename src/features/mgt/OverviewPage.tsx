import { AlertTriangle, CalendarDays, Gift, HandHeart, ListTodo, Megaphone, Package, ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Card, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useAuth } from "@/features/auth/auth";
import { dateOnly } from "@/features/people/parts";
import { formatDayTime } from "@/lib/time";
import { Board } from "./AnnouncementsPage";
import { useAnnouncements, useOverview } from "./mgt-queries";
import { DESTINATION_LABEL, type Destination } from "./mgt-types";
import { TaskChip } from "./parts";

/** Management 360 home: what's waiting for this person, in the areas they hold. */
const AREA_LINK: Record<Destination, string> = { burden: "/mgt/burden", pastoral: "/mgt/pastoral", assets: "/mgt/assets/intake" };
const AREA_ICON: Record<Destination, ReactNode> = { burden: <HandHeart className="size-5" />, pastoral: <Gift className="size-5" />, assets: <Package className="size-5" /> };

function Tile({ to, icon, label, value }: { to: string; icon: ReactNode; label: string; value: number }) {
  return (
    <Link to={to} className="flex h-full items-center gap-4 rounded-2xl border border-line bg-white p-5 shadow-card hover:border-maroon-200">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-maroon-100 text-maroon-700">{icon}</span>
      <span>
        <span className="block font-display text-2xl font-bold text-ink tabular">{value}</span>
        <span className="block text-sm font-semibold text-muted">{label}</span>
      </span>
    </Link>
  );
}

export function MgtOverviewPage() {
  const o = useOverview();
  const news = useAnnouncements();
  const { has } = useAuth();
  if (o.isError) return <ErrorBanner>{o.error.message}</ErrorBanner>;
  if (!o.data) return <Skeleton className="h-96 w-full" />;
  const d = o.data;
  const canIncidents = has("mgt.incidents") || has("mgt.incidents.report") || has("mgt.all");

  return (
    <div className="space-y-6">
      <PageHeader title="Management 360" />
      <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {d.areas.map((a) => (
          <Tile key={a} to={AREA_LINK[a]} icon={AREA_ICON[a]} label={`${DESTINATION_LABEL[a]}: gifts to review`} value={d.waiting[a]} />
        ))}
        {canIncidents ? <Tile to="/mgt/incidents" icon={<ShieldAlert className="size-5" />} label="Open incidents" value={d.openIncidents} /> : null}
        <Tile to="/mgt/tasks" icon={<ListTodo className="size-5" />} label="My open tasks" value={d.myTasks.length} />
      </div>

      {d.expiring.length ? (
        <Card className="flex items-start gap-3 border-warn/40 bg-warn-soft">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warn" />
          <div className="text-sm text-ink">
            <p className="font-bold">Food to give out soon</p>
            <p>
              {d.expiring.map((l) => `${l.item} (${l.balance} ${l.unit}, best before ${dateOnly(l.expiresOn)})`).join(" · ")}.{" "}
              <Link to="/mgt/burden/stock" className="font-bold text-maroon-700 underline">
                Open stock
              </Link>
            </p>
          </div>
        </Card>
      ) : null}

      {news.data?.feed.length ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
              <Megaphone className="size-5 text-maroon-700" /> Announcements
            </h2>
            <Link to="/mgt/announcements" className="text-sm font-bold text-maroon-700 hover:underline">
              All announcements
            </Link>
          </div>
          <Board items={news.data.feed} limit={2} />
        </section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="h-full">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
              <ListTodo className="size-5 text-maroon-700" /> My tasks
            </h2>
            <Link to="/mgt/tasks" className="text-sm font-bold text-maroon-700 hover:underline">
              All tasks
            </Link>
          </div>
          {d.myTasks.length ? (
            <ul className="divide-y divide-line">
              {d.myTasks.slice(0, 6).map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-ink">{t.title}</span>
                    <span className="block text-xs text-muted">{formatDayTime(t.startsAt)}</span>
                  </span>
                  <TaskChip s={t.status} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Nothing to do right now.</p>
          )}
        </Card>
        {has("mgt.calendar") ? (
          <Card className="h-full">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
                <CalendarDays className="size-5 text-maroon-700" /> Coming up
              </h2>
              <Link to="/mgt/calendar" className="text-sm font-bold text-maroon-700 hover:underline">
                Calendar
              </Link>
            </div>
            {d.upcoming.length ? (
              <ul className="divide-y divide-line">
                {d.upcoming.map((e) => (
                  <li key={e.id} className="py-2.5">
                    <span className="block truncate text-sm font-bold text-ink">{e.title}</span>
                    <span className="block text-xs text-muted">
                      {formatDayTime(e.startsAt)}
                      {e.assigneeName ? ` · ${e.assigneeName}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Nothing in the next two weeks.</p>
            )}
          </Card>
        ) : null}
      </div>
    </div>
  );
}
