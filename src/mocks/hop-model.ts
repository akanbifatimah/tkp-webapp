import type { Answer, Check, DutyBlock, HopRole, LineupState } from "@/features/hop/hop-types";
import type { HopEventRecord, HopSlotRecord } from "./seed/hop";

/**
 * The 168HOP rules that don't depend on who is asking (docs/API.md §26): who a
 * slot's people are, their assignments, duty blocks and the schedule checks.
 * Pure functions, shared by the seed and the mock API.
 */

export const HOUR = 3_600_000;
export const MIN = 60_000;
const ms = (iso: string) => Date.parse(iso);

export type Seat = { memberId: string; role: HopRole; positionId: string | null };

/** Everyone a slot names, one seat each (a person in two seats appears twice). */
export function seatsOf(s: HopSlotRecord): Seat[] {
  const out: Seat[] = [];
  if (s.ministerId) out.push({ memberId: s.ministerId, role: "minister", positionId: null });
  for (const l of s.lineup) if (l.state === "assigned" && l.memberId) out.push({ memberId: l.memberId, role: "band", positionId: l.positionId });
  for (const id of s.backupIds) out.push({ memberId: id, role: "backup", positionId: null });
  if (s.choirDirectorId) out.push({ memberId: s.choirDirectorId, role: "choir_director", positionId: null });
  if (s.dutyManagerId) out.push({ memberId: s.dutyManagerId, role: "duty_manager", positionId: null });
  if (s.protocolId) out.push({ memberId: s.protocolId, role: "protocol", positionId: null });
  return out;
}

/** An assignment's id is its seat, so an unchanged seat keeps its answer across edits and imports. */
export const seatKey = (slotId: string, x: Seat) => `${slotId}:${x.memberId}:${x.role}:${x.positionId ?? ""}`;

/** Makes the slot's assignments match its seats: new seats wait for an answer, removed ones go. */
export function syncAssignments(e: HopEventRecord, s: HopSlotRecord, answer: Answer = "pending") {
  const keys = new Set(seatsOf(s).map((x) => seatKey(s.id, x)));
  e.assignments = e.assignments.filter((a) => a.slotId !== s.id || keys.has(a.id));
  for (const x of seatsOf(s)) {
    const id = seatKey(s.id, x);
    if (!e.assignments.some((a) => a.id === id)) e.assignments.push({ id, slotId: s.id, memberId: x.memberId, role: x.role, positionId: x.positionId, answer, reason: null, answeredAt: null, replacedById: null });
  }
}

/** What members are told about: the live fields (status, actual times) aren't schedule changes. */
export function stripLive(s: HopSlotRecord) {
  const { rowVer: _r, ministerStatus: _m, statusVersion: _v, actualStart: _a, actualEnd: _b, liveNote: _n, ...rest } = s;
  return rest;
}

export const sortedSlots = (e: HopEventRecord) => [...e.slots].sort((a, b) => a.startsAt.localeCompare(b.startsAt));

/**
 * Duty blocks (brief: "show back-to-back assignments as one duty block"): one
 * person's slots in one role, joined while each starts when the last one ends.
 */
export function dutyBlocks(e: HopEventRecord, memberId?: string): DutyBlock[] {
  const bySeat = new Map<string, HopSlotRecord[]>();
  for (const s of sortedSlots(e))
    for (const x of seatsOf(s)) {
      if (memberId && x.memberId !== memberId) continue;
      const k = `${x.memberId}:${x.role}`;
      const list = bySeat.get(k) ?? [];
      if (list.at(-1)?.id !== s.id) list.push(s);
      bySeat.set(k, list);
    }
  const out: DutyBlock[] = [];
  for (const [k, slots] of bySeat) {
    const [mid, role] = k.split(":") as [string, HopRole];
    let cur: DutyBlock | null = null;
    for (const s of slots) {
      if (cur && cur.endsAt === s.startsAt) {
        cur.endsAt = s.endsAt;
        cur.slotIds.push(s.id);
      } else {
        cur = { id: `${mid}:${role}:${s.id}`, memberId: mid, role, startsAt: s.startsAt, endsAt: s.endsAt, slotIds: [s.id] };
        out.push(cur);
      }
    }
  }
  return out.sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.memberId.localeCompare(b.memberId));
}

export const blockById = (e: HopEventRecord, id: string) => dutyBlocks(e, id.split(":")[0]).find((b) => b.id === id) ?? null;

const lineupLabel = (e: HopEventRecord, positionId: string) => e.positions.find((p) => p.id === positionId)?.label ?? "a position";
const nameOf = (e: HopEventRecord, id: string) => e.members.find((m) => m.id === id)?.shortName ?? "Someone";

/** The five warnings (brief: "Warn on…"). They never block publishing. */
export function checksOf(e: HopEventRecord): Check[] {
  const out: Check[] = [];
  const slots = sortedSlots(e);
  // Overlapping slots, and gaps in the event's window.
  let cursor = ms(e.startsAt);
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]!;
    if (ms(s.startsAt) > cursor) out.push({ kind: "gap", slotIds: [s.id], memberId: null, message: `Nothing is scheduled for ${Math.round((ms(s.startsAt) - cursor) / MIN)} minutes before this slot.` });
    const n = slots[i + 1];
    if (n && ms(n.startsAt) < ms(s.endsAt)) out.push({ kind: "overlap", slotIds: [s.id, n.id], memberId: null, message: "These two slots overlap." });
    cursor = Math.max(cursor, ms(s.endsAt));
  }
  if (cursor < ms(e.endsAt)) out.push({ kind: "gap", slotIds: [], memberId: null, message: `The last ${Math.round((ms(e.endsAt) - cursor) / MIN)} minutes of the event have no slot.` });
  // A person in two places at once: two seats in one slot, or seats in overlapping slots.
  const seen = new Set<string>();
  for (let i = 0; i < slots.length; i++) {
    const a = slots[i]!;
    const mine = seatsOf(a);
    const twice = mine.filter((x, j) => mine.findIndex((y) => y.memberId === x.memberId) !== j);
    for (const x of twice) {
      const k = `${a.id}:${x.memberId}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push({ kind: "double_booked", slotIds: [a.id], memberId: x.memberId, message: `${nameOf(e, x.memberId)} has two places in this slot.` });
      }
    }
    for (let j = i + 1; j < slots.length && ms(slots[j]!.startsAt) < ms(a.endsAt); j++) {
      const b = slots[j]!;
      for (const x of mine)
        if (seatsOf(b).some((y) => y.memberId === x.memberId) && !seen.has(`${a.id}|${b.id}:${x.memberId}`)) {
          seen.add(`${a.id}|${b.id}:${x.memberId}`);
          out.push({ kind: "double_booked", slotIds: [a.id, b.id], memberId: x.memberId, message: `${nameOf(e, x.memberId)} is in two slots at once.` });
        }
    }
    // Unfilled: no minister, or a position that must be filled.
    if (!a.ministerId) out.push({ kind: "unfilled", slotIds: [a.id], memberId: null, message: "No minister." });
    for (const l of a.lineup)
      if (l.state === "open" || (l.state === "assigned" && !l.memberId)) out.push({ kind: "unfilled", slotIds: [a.id], memberId: null, message: `${lineupLabel(e, l.positionId)} is open.` });
    if (!a.dutyManagerId) out.push({ kind: "no_duty_manager", slotIds: [a.id], memberId: null, message: "Nobody is on duty for this slot." });
  }
  return out;
}

/** A lineup row for every active position, kept in position order. */
export function fullLineup(e: HopEventRecord, given: { positionId: string; memberId: string | null; state: LineupState }[]) {
  return e.positions
    .filter((p) => p.active)
    .sort((a, b) => a.order - b.order)
    .map((p) => given.find((g) => g.positionId === p.id) ?? { positionId: p.id, memberId: null, state: "na" as LineupState });
}
