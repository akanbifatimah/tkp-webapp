import { createContext, use, type ReactNode } from "react";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { selectClass } from "@/features/admin/parts";
import { toZoneLocal, zoneDay, zoneEnd, zoneSlot, zoneTime } from "@/features/events/event-time";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import {
  ANSWER_LABEL,
  HOP_ROLE_LABEL,
  INVITE_LABEL,
  MINISTER_STATUS_LABEL,
  TIME_LOG_LABEL,
  type Answer,
  type HopEventDetail,
  type HopMemberRow,
  type HopPermission,
  type HopRole,
  type InviteStatus,
  type MinisterStatus,
  type SlotView,
  type TimeLogStatus,
} from "./hop-types";

/** Small pieces shared by the 168HOP pages. */

export type HopCtx = {
  event: HopEventDetail;
  has: (p: HopPermission) => boolean;
  /** A practice time (demo only); undefined means the real time. */
  at: string | undefined;
  canCreate: boolean;
};
export const HopContext = createContext<HopCtx | null>(null);
export function useHop() {
  const c = use(HopContext);
  if (!c) throw new Error("useHop must be used inside the 168HOP layout");
  return c;
}

export const errText = (e: unknown) => (e instanceof ApiError ? e.message : "That didn't work. Try again.");
export const fieldErr = (e: unknown, k: string) => (e instanceof ApiError ? e.fields?.[k]?.[0] : undefined);

/**
 * "Thu, Dec 24 · 7:00 pm – 8:00 pm". A duty that runs into another day names
 * both days, and a long one gives its length:
 * "Sat, Dec 26 · 7:00 pm – Sun, Dec 27 · 7:00 pm (24 h)".
 */
export function slotWhen(s: { startsAt: string; endsAt: string }, tz: string) {
  const hours = (Date.parse(s.endsAt) - Date.parse(s.startsAt)) / 3_600_000;
  const length = hours > 3 ? ` (${Number.isInteger(hours) ? hours : hours.toFixed(1)} h)` : "";
  // An end at midnight belongs to the day it closes: "11:00 pm – midnight".
  const endDay = toZoneLocal(new Date(Date.parse(s.endsAt) - 1), tz).slice(0, 10);
  if (endDay === toZoneLocal(s.startsAt, tz).slice(0, 10)) return `${zoneDay(s.startsAt, tz)} · ${zoneSlot(s.startsAt, s.endsAt, tz)}${length}`;
  return `${zoneDay(s.startsAt, tz)} · ${zoneTime(s.startsAt, tz)} – ${zoneDay(s.endsAt, tz)} · ${zoneEnd(s.endsAt, tz)}${length}`;
}
export const timeOrDash = (iso: string | null, tz: string) => (iso ? zoneTime(iso, tz) : "—");

export function hoursText(min: number | null) {
  if (min === null) return "—";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

const ANSWER_TONE: Record<Answer, ChipTone> = { pending: "warn", confirmed: "ok", declined: "crit" };
export const AnswerChip = ({ a }: { a: Answer }) => <Chip tone={ANSWER_TONE[a]}>{ANSWER_LABEL[a]}</Chip>;

const LOG_TONE: Record<TimeLogStatus, ChipTone> = { clocked_in: "phase", pending: "warn", approved: "ok", rejected: "crit" };
export const LogChip = ({ s }: { s: TimeLogStatus }) => <Chip tone={LOG_TONE[s]}>{TIME_LOG_LABEL[s]}</Chip>;

const INVITE_TONE: Record<InviteStatus, ChipTone> = { not_sent: "neutral", sent: "phase", failed: "crit", accepted: "ok" };
export const InviteChip = ({ s }: { s: InviteStatus }) => <Chip tone={INVITE_TONE[s]}>{INVITE_LABEL[s]}</Chip>;

const STATUS_TONE: Record<MinisterStatus, ChipTone> = { none: "neutral", contacted: "phase", en_route: "gold", arrived: "ok", ministering: "maroon" };
export const MinisterChip = ({ s }: { s: MinisterStatus }) => <Chip tone={STATUS_TONE[s]}>{MINISTER_STATUS_LABEL[s]}</Chip>;

export const roleList = (roles: HopRole[]) => roles.map((r) => HOP_ROLE_LABEL[r]).join(", ");

/** The names in one role of a slot ("Open" when the slot needs someone). */
export function namesIn(s: SlotView, role: HopRole) {
  const p = s.people.filter((x) => x.role === role);
  return p.length ? p.map((x) => x.name).join(", ") : "";
}

/** Choose someone on the roster who has `role`. */
export function MemberSelect({
  id,
  members,
  role,
  value,
  onChange,
  empty = "Nobody",
  invalid,
}: {
  id?: string;
  members: HopMemberRow[];
  role: HopRole;
  value: string | null;
  onChange: (v: string | null) => void;
  empty?: string;
  invalid?: boolean;
}) {
  const list = members.filter((m) => m.active && m.roles.includes(role));
  return (
    <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} className={cn(selectClass(!!value), invalid && "border-crit")}>
      <option value="">{empty}</option>
      {list.map((m) => (
        <option key={m.id} value={m.id}>
          {m.shortName}
        </option>
      ))}
    </select>
  );
}

/** A filter select for a DataTable toolbar. */
export function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <label className="block">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={cn(selectClass(!!value), "h-10 w-auto")}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "crit" | "ok"; children: ReactNode }) {
  return (
    <p
      role={tone === "crit" ? "alert" : undefined}
      className={cn("rounded-xl px-3.5 py-2.5 text-sm font-semibold", tone === "crit" ? "bg-crit-soft text-crit" : tone === "ok" ? "bg-ok-soft text-ok" : "bg-cream-200 text-ink")}
    >
      {children}
    </p>
  );
}

/** Saves a text file in the browser. */
export function downloadText(name: string, text: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "5 confirmed · 2 waiting · 1 declined" */
export function answerSummary(s: SlotView) {
  const n = (a: Answer) => s.people.filter((p) => p.answer === a).length;
  return [n("confirmed") && `${n("confirmed")} confirmed`, n("pending") && `${n("pending")} waiting`, n("declined") && `${n("declined")} declined`].filter(Boolean).join(" · ") || "Nobody";
}
