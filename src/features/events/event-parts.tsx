import { Check, CircleAlert, Flag, Info, Loader2, OctagonAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/time";
import { civilDay, daySpan, spanLabel, zoneWhen } from "./event-time";
import {
  EVENT_TYPE_LABEL,
  SLOT_STATUS_LABEL,
  stepsFor,
  VISIBILITY_LABEL,
  type CheckLevel,
  type DaySummary,
  type EventType,
  type SetupStep,
  type SlotStatus,
  type Visibility,
} from "./event-types";

/** Small building blocks shared by the Events screens (M10). */

const VIS_TONE: Record<Visibility, ChipTone> = { draft: "neutral", internal: "maroon", public: "ok" };
export const VisibilityChip = ({ v }: { v: Visibility }) => <Chip tone={VIS_TONE[v]}>{VISIBILITY_LABEL[v]}</Chip>;
export const TypeChip = ({ t }: { t: EventType }) => <Chip tone={t === "programmed" ? "gold" : "neutral"}>{EVENT_TYPE_LABEL[t]}</Chip>;

const STATUS_TONE: Record<SlotStatus, ChipTone> = {
  open: "neutral",
  pencilled: "phase",
  invited: "gold",
  confirmed: "ok",
  declined: "crit",
  cancelled: "crit",
  completed: "maroon",
};
export const SlotStatusChip = ({ s, n }: { s: SlotStatus; n?: number }) => (
  <Chip tone={STATUS_TONE[s]}>
    {SLOT_STATUS_LABEL[s]}
    {n !== undefined ? ` ${n}` : ""}
  </Chip>
);

/** "Thu, Dec 24, 2026 · 7:00 pm → Thu, Dec 31, 2026 · 7:00 pm (7 days)" */
export function WhenRange({ from, to, tz, className }: { from: string | null; to: string | null; tz: string; className?: string }) {
  if (!from || !to) return <span className={cn("text-muted", className)}>No dates yet</span>;
  return (
    <span className={className}>
      {zoneWhen(from, tz)} → {zoneWhen(to, tz)} <span className="text-muted">({spanLabel(from, to)})</span>
    </span>
  );
}

/** "5 of 7 ready" as a thin bar with words (never colour alone). */
export function ReadyMeter({ done, total, className }: { done: number; total: number; className?: string }) {
  const full = done === total;
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-cream-200" aria-hidden>
        <div className={cn("h-full rounded-full", full ? "bg-ok" : "bg-gold-500")} style={{ width: `${(done / Math.max(total, 1)) * 100}%` }} />
      </div>
      <span className={cn("text-xs font-bold", full ? "text-ok" : "text-muted")}>{full ? "Ready to publish" : `${done} of ${total} ready`}</span>
    </div>
  );
}

/** The six setup steps (EV-2). Steps already reached are links. */
export function SetupStepper({ id, type, at, reached }: { id: string | null; type: EventType; at: SetupStep; reached: SetupStep }) {
  const steps = stepsFor(type);
  return (
    <ol className="flex flex-wrap gap-x-2 gap-y-2" aria-label="Setup steps">
      {steps.map((s, i) => {
        const done = s.n < at && s.n < reached;
        // Once the draft exists, any step can be opened.
        const open = id && s.n !== at;
        const badge = (
          <>
            <span
              className={cn(
                "grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold",
                s.n === at ? "bg-maroon-700 text-cream-50" : done ? "bg-ok text-white" : "bg-cream-200 text-muted",
              )}
            >
              {done ? <Check className="size-3.5" aria-hidden /> : i + 1}
            </span>
            <span className={cn("text-sm font-bold", s.n === at ? "text-maroon-900" : "text-muted", open && "group-hover:text-maroon-700")}>{s.label}</span>
          </>
        );
        return (
          <li key={s.n} aria-current={s.n === at ? "step" : undefined} className="flex items-center gap-2">
            {open ? (
              <Link to={`/events/${id}/setup/${s.n}`} className="group flex items-center gap-2 rounded-lg">
                {badge}
              </Link>
            ) : (
              <span className="flex items-center gap-2">{badge}</span>
            )}
            {i < steps.length - 1 ? <span className="mx-1 hidden h-px w-6 bg-line lg:block" aria-hidden /> : null}
          </li>
        );
      })}
    </ol>
  );
}

/* ------------------------------------------------------------ autosave (EV-2) */

export type SaveState = { status: "idle" | "waiting" | "saving" | "saved" | "error"; at: number | null; message: string | null; fields: Record<string, string[]> };
const IDLE: SaveState = { status: "idle", at: null, message: null, fields: {} };

/**
 * Every setup step saves itself as a Draft (EV-2): a short pause after the last
 * change, one save at a time so each sends the newest version number.
 */
export function useAutosave<T>(value: T, save: (v: T) => Promise<unknown>, { enabled = true, delay = 800 }: { enabled?: boolean; delay?: number } = {}) {
  const [state, setState] = useState<SaveState>(IDLE);
  const key = JSON.stringify(value);
  const first = useRef(key);
  const latest = useRef({ value, save });
  latest.current = { value, save };
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);

  const run = useCallback(() => {
    dirty.current = false;
    chain.current = chain.current.then(async () => {
      setState((s) => ({ ...s, status: "saving" }));
      try {
        await latest.current.save(latest.current.value);
        setState({ status: "saved", at: Date.now(), message: null, fields: {} });
        return true;
      } catch (e) {
        setState({
          status: "error",
          at: null,
          message: e instanceof ApiError ? e.message : "That didn't save. Check your connection and try again.",
          fields: e instanceof ApiError ? (e.fields ?? {}) : {},
        });
        return false;
      }
    });
    return chain.current;
  }, []);

  useEffect(() => {
    if (key === first.current || !enabled) return;
    dirty.current = true;
    setState((s) => ({ ...s, status: "waiting" }));
    timer.current = setTimeout(() => void run(), delay);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [key, enabled, delay, run]);

  /** Save now (Continue): resolves true when everything is saved. */
  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    if (dirty.current && enabled) return run();
    return chain.current;
  }, [enabled, run]);

  return { state, flush, fieldError: (k: string) => state.fields[k]?.[0] };
}

export function SaveStatus({ state }: { state: SaveState }) {
  if (state.status === "idle") return <span className="text-xs font-bold text-muted">Saved as a draft</span>;
  if (state.status === "waiting" || state.status === "saving")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-muted" role="status">
        <Loader2 className="size-3.5 animate-spin" aria-hidden /> Saving…
      </span>
    );
  if (state.status === "saved")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ok" role="status">
        <Check className="size-3.5" aria-hidden /> Saved {state.at ? formatTime(new Date(state.at)) : ""}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-crit" role="alert">
      <CircleAlert className="size-3.5" aria-hidden /> Not saved: {state.message}
    </span>
  );
}

/* ------------------------------------------------------------ programme by day (EV-12) */

const ORDER: SlotStatus[] = ["open", "pencilled", "invited", "confirmed", "declined", "cancelled", "completed"];

export function DayTable({ days, tz, compact }: { days: DaySummary[]; tz: string; compact?: boolean }) {
  if (!days.length) return <p className="text-sm text-muted">No slots yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-120 text-left text-sm">
        <thead>
          <tr className="border-b border-line text-xs font-extrabold tracking-wider text-muted uppercase">
            <th scope="col" className="py-2 pr-3">
              Day
            </th>
            <th scope="col" className="py-2 pr-3">
              Slots
            </th>
            <th scope="col" className="py-2 pr-3">
              Times
            </th>
            {compact ? null : (
              <th scope="col" className="py-2">
                Status
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.date} className="border-b border-line/60 last:border-0">
              <th scope="row" className="py-2.5 pr-3 font-bold text-ink">
                {civilDay(d.date)}
              </th>
              <td className="py-2.5 pr-3 tabular-nums">
                {d.slots}
                {d.gaps ? <span className="ml-2 text-xs font-bold text-gold-800">{d.gaps === 1 ? "1 gap" : `${d.gaps} gaps`}</span> : null}
              </td>
              <td className="py-2.5 pr-3 whitespace-nowrap text-muted">{daySpan(d.firstStart, d.lastEnd, tz)}</td>
              {compact ? null : (
                <td className="py-2.5">
                  <span className="flex flex-wrap gap-1.5">
                    {ORDER.filter((s) => d.byStatus[s]).map((s) => (
                      <SlotStatusChip key={s} s={s} n={d.byStatus[s]} />
                    ))}
                  </span>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A titled white card section used across the Events screens. */
export function Panel({ title, hint, actions, children, className }: { title: ReactNode; hint?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-3xl border border-white bg-white p-5 shadow-card sm:p-6", className)}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-semibold text-maroon-800">{title}</h2>
          {hint ? <p className="text-sm text-muted">{hint}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

/** Radio cards (Where, Who it's for). */
export function ChoiceCards<T extends string>({
  name,
  value,
  onChange,
  options,
  disabled,
}: {
  name: string;
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string; hint?: string }[];
  disabled?: boolean;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-3" role="radiogroup">
      {options.map((o) => (
        <label
          key={o.id}
          className={cn(
            "flex cursor-pointer flex-col gap-0.5 rounded-2xl border p-3.5 transition-colors has-focus-visible:ring-4 has-focus-visible:ring-maroon-600/15",
            value === o.id ? "border-maroon-600 bg-maroon-100/40" : "border-line bg-white hover:border-maroon-200",
            disabled && "cursor-not-allowed opacity-60",
          )}
        >
          <span className="flex items-center gap-2 text-sm font-bold text-ink">
            <input type="radio" name={name} value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} disabled={disabled} className="accent-maroon-700" />
            {o.label}
          </span>
          {o.hint ? <span className="pl-5.5 text-xs text-muted">{o.hint}</span> : null}
        </label>
      ))}
    </div>
  );
}

/** A checkbox with a label and a line of explanation. */
export function CheckRow({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3", disabled && "cursor-not-allowed opacity-60")}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} className="mt-0.5 size-4 shrink-0 accent-maroon-700" />
      <span>
        <span className="block text-sm font-bold text-ink">{label}</span>
        {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

export const errText = (e: unknown) => (e instanceof ApiError ? e.message : "That didn't work. Try again.");

/** A check's level in words and an icon, never colour alone (EV-38). */
const LEVEL: Record<CheckLevel, { label: string; tone: ChipTone; icon: ReactNode }> = {
  error: { label: "Error", tone: "crit", icon: <OctagonAlert className="size-3.5" aria-hidden /> },
  flag: { label: "Flag", tone: "gold", icon: <Flag className="size-3.5" aria-hidden /> },
  info: { label: "Note", tone: "neutral", icon: <Info className="size-3.5" aria-hidden /> },
};
export const LevelChip = ({ level, n }: { level: CheckLevel; n?: number }) => (
  <Chip tone={LEVEL[level].tone} icon={LEVEL[level].icon}>
    {n !== undefined ? `${n} ${n === 1 ? LEVEL[level].label.toLowerCase() : `${LEVEL[level].label.toLowerCase()}s`}` : LEVEL[level].label}
  </Chip>
);
