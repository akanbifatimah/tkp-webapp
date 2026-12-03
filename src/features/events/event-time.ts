/**
 * Time in an event's own zone (EV-37). Slots are stored in UTC and labelled in
 * the event time zone (church Central by default); weekday names come from the
 * local date, and daylight saving is handled by re-reading the offset.
 */

const cache = new Map<string, Intl.DateTimeFormat>();
const fmt = (tz: string, key: string, o: Intl.DateTimeFormatOptions, locale = "en-US") => {
  const k = `${tz}|${key}|${locale}`;
  let f = cache.get(k);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { timeZone: tz, ...o });
    cache.set(k, f);
  }
  return f;
};
const at = (d: Date | string) => (typeof d === "string" ? new Date(d) : d);

/** "2026-12-24T19:00": the wall clock in `tz` (for datetime-local inputs). */
export function toZoneLocal(d: Date | string, tz: string): string {
  const parts = fmt(tz, "wall", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }, "en-CA").formatToParts(at(d));
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

const offsetAt = (ms: number, tz: string) => {
  const l = toZoneLocal(new Date(ms), tz);
  const asUtc = Date.UTC(+l.slice(0, 4), +l.slice(5, 7) - 1, +l.slice(8, 10), +l.slice(11, 13), +l.slice(14, 16));
  return Math.round((asUtc - Math.floor(ms / 60000) * 60000) / 60000);
};

/** "2026-12-24T19:00" in `tz` → a UTC ISO string. */
export function fromZoneLocal(local: string, tz: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!m) throw new Error(`Not a local date-time: ${local}`);
  const wall = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  let ms = wall - offsetAt(wall, tz) * 60000;
  ms = wall - offsetAt(ms, tz) * 60000;
  return new Date(ms).toISOString();
}

/** The local calendar date, "2026-12-24". */
export const zoneDate = (d: Date | string, tz: string) => toZoneLocal(d, tz).slice(0, 10);
/** The local year (a series edition). */
export const zoneYear = (d: Date | string, tz: string) => Number(toZoneLocal(d, tz).slice(0, 4));

/** "7:00 pm" */
export const zoneTime = (d: Date | string, tz: string) =>
  fmt(tz, "time", { hour: "numeric", minute: "2-digit" }).format(at(d)).replace("AM", "am").replace("PM", "pm");
/** "Thu, Dec 24" */
export const zoneDay = (d: Date | string, tz: string) => fmt(tz, "day", { weekday: "short", month: "short", day: "numeric" }).format(at(d));
/** "Thursday, December 24, 2026" */
export const zoneLongDay = (d: Date | string, tz: string) => fmt(tz, "long", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(at(d));
/** "Thu, Dec 24, 2026 · 7:00 pm" */
export const zoneWhen = (d: Date | string, tz: string) =>
  `${fmt(tz, "dayYear", { weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(at(d))} · ${zoneTime(d, tz)}`;
/** An end time at 00:00 reads "midnight", as the team's workbook writes it ("11pm-12midnight"). */
export const zoneEnd = (d: Date | string, tz: string) => (toZoneLocal(d, tz).endsWith("T00:00") ? "midnight" : zoneTime(d, tz));
/** "7:00 pm – 8:00 pm", "11:00 pm – midnight" */
export const zoneSlot = (from: string, to: string, tz: string) => `${zoneTime(from, tz)} – ${zoneEnd(to, tz)}`;
/** A programme day's span: "All day" when it covers the whole day. */
export const daySpan = (from: string, to: string, tz: string) =>
  toZoneLocal(from, tz).endsWith("T00:00") && toZoneLocal(to, tz).endsWith("T00:00") && Date.parse(to) - Date.parse(from) >= 23 * 3_600_000 ? "All day" : zoneSlot(from, to, tz);

/** A calendar date "2026-12-24" written out: "Thu, Dec 24". */
export const civilDay = (iso: string) =>
  fmt("UTC", "civil", { weekday: "short", month: "short", day: "numeric" }).format(new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10), 12)));

/** "8 days", "1 day", "3 hours" */
export function spanLabel(fromIso: string, toIso: string): string {
  const mins = Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60000);
  if (mins < 60 * 24) {
    const h = Math.round(mins / 60);
    return mins < 60 ? `${mins} minutes` : `${h} ${h === 1 ? "hour" : "hours"}`;
  }
  const d = Math.round(mins / 1440);
  return `${d} ${d === 1 ? "day" : "days"}`;
}

/** A shift or gap: "Thu, Dec 24, 7:00 pm – midnight", or "Thu, Dec 24, 7:00 pm – Fri, Dec 25, 7:00 am" across days. */
export function zoneRange(from: string, to: string, tz: string): string {
  const sameDay = zoneDate(from, tz) === zoneDate(new Date(Date.parse(to) - 1), tz);
  return sameDay ? `${zoneDay(from, tz)}, ${zoneSlot(from, to, tz)}` : `${zoneDay(from, tz)}, ${zoneTime(from, tz)} – ${zoneDay(to, tz)}, ${zoneEnd(to, tz)}`;
}
