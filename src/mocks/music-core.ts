import { zoneRange } from "@/features/events/event-time";
import type { Check, CoverGap, SlotCover, SlotMusic } from "@/features/events/event-types";
import { db } from "./db";
import type { EventRecord, NameRecord, ShiftRecord, SlotRecord } from "./seed/events";

/**
 * Shared by the programme, the checks and the music server (M10 step 3,
 * PRD EV-8 to EV-10): names that are a directory person or typed text,
 * what a slot shows about its band and cover, and the cover gaps.
 */

/** "Bro Femi Johnson" for a directory person, the typed text otherwise. */
export function nameOf(r: NameRecord): string {
  if (r.personId) {
    const p = db.eventPeople.find((x) => x.id === r.personId);
    return p ? [p.title, p.name].filter(Boolean).join(" ") : "Someone removed from the directory";
  }
  return r.freeText ?? "";
}

const sortedSlots = (e: EventRecord) => [...e.slots].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
/** A shift covers a slot when it spans the whole slot. */
export const covers = (sh: { startsAt: string; endsAt: string }, s: { startsAt: string; endsAt: string }) => sh.startsAt <= s.startsAt && sh.endsAt >= s.endsAt;

export function slotMusic(e: EventRecord, s: SlotRecord): SlotMusic {
  const b = e.bands.find((x) => x.id === s.bandId) ?? null;
  return {
    band: b ? { id: b.id, name: b.name, code: b.code, colour: b.colour, icon: b.icon } : null,
    lineup: e.positions
      .filter((p) => !p.hidden)
      .map((p) => {
        const c = s.lineup.find((x) => x.positionId === p.id);
        return { position: p.label, text: !c || c.state === "open" ? "Open" : c.state === "not_needed" ? "Not needed" : nameOf(c) };
      }),
    backup: s.backup.map(nameOf),
  };
}

export function slotCover(e: EventRecord, s: SlotRecord): SlotCover[] {
  return e.coverRoles.map((r) => {
    const sh = e.coverShifts.find((x) => x.roleId === r.id && covers(x, s));
    return { role: r.label, name: sh ? nameOf(sh) : "" };
  });
}

/** EV-10: the runs of slots nobody covers, for each cover role. */
export function coverGaps(e: EventRecord): CoverGap[] {
  const slots = sortedSlots(e);
  const out: CoverGap[] = [];
  for (const r of e.coverRoles) {
    const mine = e.coverShifts.filter((x) => x.roleId === r.id);
    let run: SlotRecord[] = [];
    const flush = () => {
      if (run.length) out.push({ roleId: r.id, startsAt: run[0]!.startsAt, endsAt: run.at(-1)!.endsAt, slotIds: run.map((s) => s.id) });
      run = [];
    };
    for (const s of slots) {
      if (mine.some((x) => covers(x, s))) flush();
      else {
        if (run.length && run.at(-1)!.endsAt !== s.startsAt) flush();
        run.push(s);
      }
    }
    flush();
  }
  return out;
}

export function coverChecks(e: EventRecord): Check[] {
  return coverGaps(e).map((g) => {
    const r = e.coverRoles.find((x) => x.id === g.roleId)!;
    return { id: `cov-${g.roleId}-${g.slotIds[0]}`, level: "flag", kind: "cover_gap", slotIds: g.slotIds, personId: null, text: `${r.label}: nobody on shift ${zoneRange(g.startsAt, g.endsAt, e.timeZone)}.` };
  });
}

/** The shift for a role that overlaps a time range, other than `except`. */
export const overlapping = (e: EventRecord, roleId: string, from: string, to: string, except: string | null): ShiftRecord | undefined =>
  e.coverShifts.find((x) => x.id !== except && x.roleId === roleId && x.startsAt < to && from < x.endsAt);
