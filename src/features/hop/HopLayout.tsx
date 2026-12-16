import { Clock, Music } from "lucide-react";
import { Suspense, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { fromZoneLocal, toZoneLocal, zoneDay, zoneTime } from "@/features/events/event-time";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { env } from "@/lib/env";
import { useHopEvent, useHopEvents, useHopMutation } from "./hop-queries";
import type { HopPermission } from "./hop-types";
import { errText, HopContext, type HopCtx } from "./hop-ui";

/**
 * The 168 Hours of Praise module (docs/API.md §26), on its own and not under
 * Events. Which tabs show comes from the caller's roles on this year's roster
 * (`my.permissions`), not from their account role.
 */
const TABS: { to: string; label: string; end?: boolean; any: HopPermission[] }[] = [
  { to: "/hop", label: "My schedule", end: true, any: ["hop.access"] },
  { to: "/hop/live", label: "Now and next", any: ["hop.live", "hop.roster.all"] },
  { to: "/hop/roster", label: "Full roster", any: ["hop.roster.all", "hop.contacts.ministers"] },
  { to: "/hop/schedule", label: "Schedule", any: ["hop.admin"] },
  { to: "/hop/members", label: "Members", any: ["hop.admin"] },
  { to: "/hop/approvals", label: "Approvals", any: ["hop.approve"] },
  { to: "/hop/hours", label: "Hours", any: ["hop.roster.all"] },
  { to: "/hop/setup", label: "Setup", any: ["hop.admin"] },
];
export const tabAllowed = (path: string, has: (p: HopPermission) => boolean) => TABS.find((t) => t.to === path)?.any.some(has) ?? false;

const EVENT_KEY = "tkp.hop.event";
const AT_KEY = "tkp.hop.practiceAt";

export function HopLayout() {
  const { pathname } = useLocation();
  const list = useHopEvents();
  const [chosen, setChosen] = useState(() => localStorage.getItem(EVENT_KEY) ?? "");
  const items = list.data?.items ?? [];
  const id = items.find((e) => e.id === chosen)?.id ?? items[0]?.id;
  const ev = useHopEvent(id);
  const [at, setAtState] = useState<string | undefined>(() => (env.useMocks ? (sessionStorage.getItem(AT_KEY) ?? undefined) : undefined));
  const setAt = (v: string | undefined) => {
    setAtState(v);
    if (v) sessionStorage.setItem(AT_KEY, v);
    else sessionStorage.removeItem(AT_KEY);
  };
  const ctx = useMemo<HopCtx | null>(() => {
    if (!ev.data) return null;
    const perms = new Set(ev.data.my.permissions);
    return { event: ev.data, has: (p) => perms.has(p), at, canCreate: !!list.data?.canCreate };
  }, [ev.data, at, list.data?.canCreate]);

  if (list.isError) return <ErrorBanner>{errText(list.error)}</ErrorBanner>;
  if (!list.data) return <Skeleton className="h-125 w-full rounded-3xl" />;
  if (!items.length)
    return list.data.canCreate ? (
      <StartYear />
    ) : (
      <EmptyState icon={<Music />} title="168 Hours of Praise">
        You&apos;re not on the 168 Hours of Praise roster. Ask the Choir Director to add you.
      </EmptyState>
    );
  if (ev.isError) return <ErrorBanner>{errText(ev.error)}</ErrorBanner>;
  if (!ctx) return <Skeleton className="h-125 w-full rounded-3xl" />;
  const e = ctx.event;
  return (
    <HopContext value={ctx}>
      <div className="space-y-5">
        <PageHeader
          title={e.name}
          meta={`${zoneDay(e.startsAt, e.timeZone)} – ${zoneDay(e.endsAt, e.timeZone)} · ${e.status === "draft" ? "Draft: members can't see it yet" : e.unpublishedChanges ? `${e.unpublishedChanges} unpublished changes` : "Published"}`}
          actions={
            <>
              {items.length > 1 ? (
                <label>
                  <span className="sr-only">Year</span>
                  <select
                    value={id}
                    onChange={(x) => {
                      setChosen(x.target.value);
                      localStorage.setItem(EVENT_KEY, x.target.value);
                    }}
                    className={cn(selectClass(), "h-10 w-auto")}
                  >
                    {items.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.year} {x.status === "draft" ? "(draft)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </>
          }
        />
        <nav aria-label="168 Hours of Praise" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {TABS.filter((t) => t.any.some(ctx.has)).map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              className={({ isActive }) =>
                cn("shrink-0 rounded-full px-4 py-2 text-sm font-bold whitespace-nowrap transition-colors", isActive ? "bg-maroon-700 text-cream-50" : "bg-white text-ink ring-1 ring-line hover:bg-cream-100")
              }
            >
              {t.label}
            </NavLink>
          ))}
        </nav>
        {env.useMocks && CLOCK_TABS.includes(pathname) ? <DemoClock tz={e.timeZone} at={at} setAt={setAt} startsAt={e.startsAt} /> : null}
        <Suspense fallback={<Skeleton className="h-100 w-full rounded-3xl" />}>
          <Outlet />
        </Suspense>
      </div>
    </HopContext>
  );
}

/** The tabs whose content depends on the time; the demo clock shows only there. */
const CLOCK_TABS = ["/hop", "/hop/live", "/hop/approvals", "/hop/hours"];

/**
 * Demo only (mock data): see the module as it will be at another moment, since
 * nothing is live until 24 December. It changes My schedule (clock-in), Now and
 * next, Approvals and Hours, so it shows on those tabs only.
 */
function DemoClock({ tz, at, setAt, startsAt }: { tz: string; at: string | undefined; setAt: (v: string | undefined) => void; startsAt: string }) {
  const presets: [string, number][] = [
    ["First evening", 75],
    ["A double booking", 30 * 60 + 20],
    ["No Duty Manager", 140 * 60 + 10],
  ];
  return (
    <div className={cn("space-y-2 rounded-2xl px-4 py-3 ring-1", at ? "bg-gold-100 ring-gold-300" : "bg-white ring-line")}>
      <div className="flex flex-wrap items-center gap-2">
        <Clock className="size-4 text-maroon-700" aria-hidden />
        <label className="text-sm font-bold text-ink" htmlFor="hop-at">
          Demo clock
        </label>
        <input id="hop-at" type="datetime-local" value={at ? toZoneLocal(at, tz) : ""} onChange={(x) => setAt(x.target.value ? fromZoneLocal(x.target.value, tz) : undefined)} className="h-8 rounded-lg border border-line bg-white px-2 text-sm" />
        {presets.map(([label, min]) => {
          const p = new Date(Date.parse(startsAt) + min * 60_000).toISOString();
          return (
            <button key={label} type="button" onClick={() => setAt(p)} title={`${zoneDay(p, tz)} ${zoneTime(p, tz)}`} className={cn("rounded-lg px-2 py-1 text-xs font-bold hover:bg-cream-100", at === p ? "bg-maroon-700 text-cream-50 hover:bg-maroon-700" : "text-maroon-700")}>
              {label}
            </button>
          );
        })}
        {at ? (
          <button type="button" onClick={() => setAt(undefined)} className="rounded-lg px-2 py-1 text-xs font-bold text-crit hover:bg-crit-soft">
            Back to real time
          </button>
        ) : null}
      </div>
      <p className="text-xs text-muted">
        {at ? (
          <>
            <span className="font-bold text-ink">Showing 168 as if it&apos;s {zoneDay(at, tz)}, {zoneTime(at, tz)}.</span> Only for demos: it moves the time on My schedule, Now and next, Approvals and Hours. Members never see it.
          </>
        ) : (
          "Only for demos: nothing is live until the event starts, so pick a moment to see My schedule, Now and next, Approvals and Hours as they'll be then."
        )}
      </p>
    </div>
  );
}

/** Tech Admin and Church Admin start a year; then they add its first Choir Director in Members. */
export function StartYear({ onDone }: { onDone?: () => void }) {
  const year = new Date().getFullYear();
  const [f, setF] = useState({ name: `168 Hours of Praise ${year}`, year, startsLocal: `${year}-12-24T19:00` });
  const m = useHopMutation(() => api.hop.create(f));
  return (
    <div className="mx-auto max-w-lg rounded-3xl bg-white p-6 shadow-card">
      <h2 className="font-display text-2xl font-semibold text-maroon-950">Start a 168 Hours of Praise year</h2>
      <p className="mt-1 text-sm text-muted">It starts as a draft with the eight positions. Then add the Choir Director in Members; they run the rest.</p>
      <div className="mt-5 space-y-4">
        <Field label="Name" htmlFor="sy-name">
          <input id="sy-name" value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} className={inputClass()} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Year" htmlFor="sy-year">
            <input id="sy-year" type="number" value={f.year} onChange={(x) => setF({ ...f, year: Number(x.target.value) })} className={inputClass()} />
          </Field>
          <Field label="Starts (church time)" htmlFor="sy-start">
            <input id="sy-start" type="datetime-local" value={f.startsLocal} onChange={(x) => setF({ ...f, startsLocal: x.target.value })} className={inputClass()} />
          </Field>
        </div>
        {m.error ? <p className="text-sm font-bold text-crit" role="alert">{errText(m.error)}</p> : null}
        <Button onClick={() => m.mutate(undefined, { onSuccess: () => onDone?.() })} loading={m.isPending}>
          Start the year
        </Button>
      </div>
    </div>
  );
}
