import { zoneDay, zoneSlot } from "@/features/events/event-time";
import type { Check, CheckLevel } from "@/features/events/event-types";
import { db } from "./db";
import { coverChecks } from "./music-core";
import type { PersonRecord } from "./seed/event-people";
import type { EventRecord, SlotRecord } from "./seed/events";

/**
 * The programme checks (PRD EV-13), worked out on every read:
 * - the same person in overlapping slots, in any event: an error, which blocks publishing;
 * - more than N slots in a row (default 3): a flag;
 * - a participant with no phone number or email: a flag;
 * - invited and not confirmed after N days: a flag;
 * - a slot with nobody in it: a flag, or a note for Open prayer;
 * - a gap between slots: a note;
 * - a cover role with nobody on shift (EV-10): a flag.
 */

const CLOSED = new Set(["cancelled", "declined"]);
export const personOf = (id: string): PersonRecord | undefined => db.eventPeople.find((p) => p.id === id);
export const personName = (p: PersonRecord | undefined) => (p ? [p.title, p.name].filter(Boolean).join(" ") : "Someone removed from the directory");
const sorted = (e: EventRecord) => [...e.slots].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
const when = (s: SlotRecord, tz: string) => `${zoneDay(s.startsAt, tz)}, ${zoneSlot(s.startsAt, s.endsAt, tz)}`;
const overlaps = (a: { startsAt: string; endsAt: string }, b: { startsAt: string; endsAt: string }) => a.startsAt < b.endsAt && b.startsAt < a.endsAt;

/** Where else this person is booked at the same time, in any event (the clash check). */
export function clashesFor(personId: string, slot: { id: string; startsAt: string; endsAt: string }): { event: EventRecord; slot: SlotRecord }[] {
  const out: { event: EventRecord; slot: SlotRecord }[] = [];
  for (const e of db.events)
    for (const s of e.slots)
      if (s.id !== slot.id && !CLOSED.has(s.status) && s.participants.some((x) => x.personId === personId) && overlaps(s, slot)) out.push({ event: e, slot: s });
  return out;
}

export function checksFor(e: EventRecord, now = Date.now()): Check[] {
  if (e.type !== "programmed") return [];
  const tz = e.timeZone;
  const out: Check[] = [];
  const slots = sorted(e);
  const live = (s: SlotRecord) => !CLOSED.has(s.status);

  // Clashes, with this event or any other
  const seen = new Set<string>();
  for (const s of slots.filter(live))
    for (const x of s.participants)
      for (const c of clashesFor(x.personId, s)) {
        const key = [x.personId, ...[s.id, c.slot.id].sort()].join("|");
        if (seen.has(key)) continue;
        seen.add(key);
        const other = c.event.id === e.id ? when(c.slot, tz) : `${c.event.name}, ${when(c.slot, c.event.timeZone)}`;
        out.push({ id: `clash-${key}`, level: "error", kind: "clash", slotIds: c.event.id === e.id ? [s.id, c.slot.id] : [s.id], personId: x.personId, text: `${personName(personOf(x.personId))} is in two slots at once: ${when(s, tz)} and ${other}.` });
      }

  // Runs of back-to-back slots for one person
  const limit = e.rules.consecutiveLimit;
  const people = new Set(slots.flatMap((s) => s.participants.map((x) => x.personId)));
  for (const pid of people) {
    let run: SlotRecord[] = [];
    const flush = () => {
      if (run.length > limit)
        out.push({ id: `run-${pid}-${run[0]!.id}`, level: "flag", kind: "consecutive", slotIds: run.map((s) => s.id), personId: pid, text: `${personName(personOf(pid))} has ${run.length} slots in a row, from ${when(run[0]!, tz).split(",")[0]} ${zoneSlot(run[0]!.startsAt, run.at(-1)!.endsAt, tz)}. The limit is ${limit}.` });
      run = [];
    };
    for (const s of slots) {
      const has = live(s) && s.participants.some((x) => x.personId === pid);
      if (has && run.length && run.at(-1)!.endsAt !== s.startsAt) flush();
      if (has) run.push(s);
      else flush();
    }
    flush();
  }

  for (const s of slots) {
    if (!live(s) || s.status === "completed") continue;
    for (const x of s.participants) {
      const p = personOf(x.personId);
      if (p && !p.email && !p.phone)
        out.push({ id: `nc-${s.id}-${x.personId}`, level: "flag", kind: "no_contact", slotIds: [s.id], personId: x.personId, text: `${personName(p)} (${when(s, tz)}) has no phone number or email, so they can't be asked to confirm.` });
    }
    if (s.status === "invited" && s.invitedAt && now - Date.parse(s.invitedAt) > e.rules.unconfirmedDays * 86_400_000) {
      const d = Math.floor((now - Date.parse(s.invitedAt)) / 86_400_000);
      out.push({ id: `unc-${s.id}`, level: "flag", kind: "unconfirmed", slotIds: [s.id], personId: s.participants[0]?.personId ?? null, text: `${when(s, tz)}: invited ${d} days ago and not confirmed yet.` });
    }
    if (!s.participants.length)
      out.push(
        s.type === "prayer"
          ? { id: `op-${s.id}`, level: "info", kind: "open_prayer", slotIds: [s.id], personId: null, text: `${when(s, tz)}: open prayer, nobody named.` }
          : { id: `empty-${s.id}`, level: "flag", kind: "empty", slotIds: [s.id], personId: null, text: `${when(s, tz)}: nobody in this slot yet.` },
      );
  }

  slots.forEach((s, i) => {
    const prev = slots[i - 1];
    if (prev && prev.endsAt < s.startsAt)
      out.push({ id: `gap-${s.id}`, level: "info", kind: "gap", slotIds: [prev.id, s.id], personId: null, text: `A gap from ${zoneSlot(prev.endsAt, s.startsAt, tz)} on ${zoneDay(prev.endsAt, tz)}.` });
  });
  out.push(...coverChecks(e));
  return out;
}

const RANK: Record<CheckLevel, number> = { error: 3, flag: 2, info: 1 };
/** The worst check on each slot. */
export function levelsBySlot(checks: Check[]): Map<string, CheckLevel> {
  const m = new Map<string, CheckLevel>();
  for (const c of checks) for (const id of c.slotIds) if (!m.has(id) || RANK[c.level] > RANK[m.get(id)!]) m.set(id, c.level);
  return m;
}
