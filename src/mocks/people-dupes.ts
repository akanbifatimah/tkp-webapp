import { PERSON_MERGE_FIELDS, type DupGroup, type DupPerson, type DupResponse, type PersonMergeField } from "@/features/events/import-types";
import type { Channel } from "@/features/events/event-types";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { directoryAccess } from "./event-api";
import { nationalPhone } from "./programme-api";
import type { PersonRecord } from "./seed/event-people";
import type { SlotRecord } from "./seed/events";
import type { StaffRecord } from "./seed/staff";

/**
 * Directory duplicates (M10 step 4, PRD EV-40), reusing the Welcome pattern
 * (W-14, A-1): entries are matched by email or phone only, never by name.
 * Staff review a group, choose the entry to keep and the value to keep where
 * they differ, and merge. Every slot, line-up, backup team and cover shift
 * that used the others moves to the one kept. A merge can be undone.
 */

const ok = <T,>(body: T, status = 200): Result<T> => ({ ok: true, status, body });
const no = (status: number, code: string, message: string, fields?: Record<string, string[]>): Result<never> => ({ ok: false, status, code, message, ...(fields ? { fields } : {}) });

type Moved =
  | { kind: "slot"; eventId: string; slotId: string; before: Pick<SlotRecord, "participants" | "lineup" | "backup">; versionAfter: number }
  | { kind: "shift"; eventId: string; shiftId: string; personId: string; versionAfter: number };
export type PersonMergeRow = { id: string; keptId: string; mergedIds: string[]; before: PersonRecord[]; moved: Moved[]; at: string; byId: string; undone: boolean };
export type DismissedPeopleRow = { key: string; ids: [string, string]; at: string; byId: string };

const nameOf = (p: PersonRecord) => [p.title, p.name].filter(Boolean).join(" ");
const staffName = (id: string) => db.staff.find((s) => s.id === id)?.fullName ?? "Former staff";
const pairKey = (a: string, b: string) => [a, b].sort().join("|");
const maskEmail = (v: string) => (v ? `${v[0]}•••@${v.split("@")[1] ?? ""}` : null);
const maskPhone = (v: string) => (v ? `•••-••${v.slice(-2)}` : null);
const uses = (pid: string) =>
  db.events.reduce(
    (n, e) => n + e.slots.filter((s) => s.participants.some((x) => x.personId === pid) || s.lineup.some((x) => x.personId === pid) || s.backup.some((x) => x.personId === pid)).length + e.coverShifts.filter((x) => x.personId === pid).length,
    0,
  );

/** Groups of active entries that share an email or a phone, minus pairs marked "not the same person". */
function groups(): { people: PersonRecord[]; reasons: DupGroup["reasons"] }[] {
  const live = db.eventPeople.filter((p) => p.active && !p.mergedInto);
  const dismissed = new Set(db.dismissedPeople.map((d) => d.key));
  const parent = new Map(live.map((p) => [p.id, p.id]));
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  const reasons = new Map<string, DupGroup["reasons"]>();
  for (let i = 0; i < live.length; i++)
    for (let k = i + 1; k < live.length; k++) {
      const a = live[i]!;
      const b = live[k]!;
      if (dismissed.has(pairKey(a.id, b.id))) continue;
      const why: DupGroup["reasons"] = [];
      if (a.email && a.email === b.email) why.push({ kind: "email", value: a.email });
      if (a.phone && a.phone === b.phone) why.push({ kind: "phone", value: a.phone });
      if (!why.length) continue;
      parent.set(find(a.id), find(b.id));
      reasons.set(pairKey(a.id, b.id), why);
    }
  const by = new Map<string, PersonRecord[]>();
  for (const p of live) by.set(find(p.id), [...(by.get(find(p.id)) ?? []), p]);
  return [...by.values()]
    .filter((g) => g.length > 1)
    .map((g) => {
      const ids = new Set(g.map((p) => p.id));
      const rs = [...reasons.entries()].filter(([k]) => k.split("|").every((x) => ids.has(x))).flatMap(([, v]) => v);
      const seen = new Set<string>();
      return { people: g.sort((x, y) => x.createdAt.localeCompare(y.createdAt)), reasons: rs.filter((r) => !seen.has(`${r.kind}:${r.value}`) && seen.add(`${r.kind}:${r.value}`)) };
    });
}

export function listDuplicates(u: StaffRecord, now = Date.now()): Result<DupResponse> {
  const a = directoryAccess(u, now);
  if (!a.view) return no(403, "FORBIDDEN", "You don't have access to this.");
  const show = (v: string, f: "email" | "phone") => (a.reveal ? (f === "phone" ? nationalPhone(v) : v) || null : f === "phone" ? maskPhone(v) : maskEmail(v));
  const toPerson = (p: PersonRecord): DupPerson => ({
    id: p.id,
    name: nameOf(p),
    fields: { title: p.title || null, name: p.name, organisation: p.organisation || null, email: show(p.email, "email"), phone: show(p.phone, "phone") },
    tags: p.tags,
    slots: uses(p.id),
    createdAt: p.createdAt,
    source: p.notes.startsWith("From the") || p.notes.startsWith("Added by") ? p.notes : p.createdById ? `Added by ${staffName(p.createdById)}` : "Seeded",
    rowVer: p.rowVer,
  });
  return ok({
    groups: groups().map((g) => ({
      id: g.people.map((p) => p.id).join("-"),
      reasons: g.reasons.map((r) => ({ kind: r.kind, value: show(r.value, r.kind) ?? "" })),
      namesDiffer: new Set(g.people.map((p) => p.name.toLowerCase().replace(/[^a-z]/g, ""))).size > 1,
      people: g.people.map(toPerson),
    })),
    merged: db.personMerges.map((m) => ({
      id: m.id,
      keptId: m.keptId,
      keptName: nameOf(db.eventPeople.find((p) => p.id === m.keptId) ?? m.before[0]!),
      mergedNames: m.before.filter((p) => m.mergedIds.includes(p.id)).map(nameOf),
      moved: m.moved.length,
      at: m.at,
      by: staffName(m.byId),
      undone: m.undone,
    })),
    dismissed: db.dismissedPeople.map((d) => ({ key: d.key, names: d.ids.map((id) => nameOf(db.eventPeople.find((p) => p.id === id)!)), at: d.at, by: staffName(d.byId) })),
    can: { merge: a.edit },
  });
}

/**
 * Merge: `keepId` stays; for each field, `fields` names the entry whose value
 * is kept (default: the kept entry, or the first that has a value). Tags and
 * consent are combined. `rowVers` guards against changes made meanwhile.
 */
export function mergePeople(
  u: StaffRecord,
  b: { keepId?: string; ids?: string[]; fields?: Partial<Record<PersonMergeField, string>>; rowVers?: Record<string, number> },
  now = Date.now(),
): Result<DupResponse> {
  if (!directoryAccess(u, now).edit) return no(403, "FORBIDDEN", "You can't merge directory entries.");
  const ids = [...new Set(b.ids ?? [])];
  if (!b.keepId || !ids.includes(b.keepId) || ids.length < 2) return no(422, "VALIDATION_FAILED", "Choose the entry to keep and at least one to merge into it.");
  const people = ids.map((id) => db.eventPeople.find((p) => p.id === id));
  if (people.some((p) => !p || !p.active || p.mergedInto)) return no(404, "NOT_FOUND", "One of these entries was changed or merged meanwhile. Reload the list.");
  const g = groups().find((x) => ids.every((id) => x.people.some((p) => p.id === id)));
  if (!g) return no(409, "NOT_DUPLICATES", "These entries don't share an email or phone, so they can't be merged here.");
  if (people.some((p) => b.rowVers?.[p!.id] !== p!.rowVer)) return no(409, "STALE", "Someone changed one of these entries meanwhile. Reload and review again.");
  const keep = people.find((p) => p!.id === b.keepId)!;
  const others = people.filter((p) => p!.id !== b.keepId) as PersonRecord[];
  const before = people.map((p) => structuredClone(p!));
  const at = new Date(now).toISOString();

  for (const f of PERSON_MERGE_FIELDS) {
    const src = b.fields?.[f] ? people.find((p) => p!.id === b.fields![f]) : keep[f] ? keep : people.find((p) => p![f]);
    if (src) (keep as Record<string, unknown>)[f] = src[f];
  }
  keep.tags = [...new Set(people.flatMap((p) => p!.tags))];
  keep.youth = people.some((p) => p!.youth);
  for (const c of Object.keys(keep.consent) as Channel[]) {
    const given = people.find((p) => p!.consent[c].given);
    if (given && !keep.consent[c].given) keep.consent[c] = { ...given.consent[c] };
  }
  keep.notes = [keep.notes, ...others.map((o) => o.notes)].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" ").slice(0, 500);
  keep.rowVer += 1;

  // Move every use of the others to the one kept.
  const gone = new Set(others.map((o) => o.id));
  const moved: Moved[] = [];
  for (const e of db.events) {
    for (const s of e.slots) {
      const hit = s.participants.some((x) => gone.has(x.personId)) || s.lineup.some((x) => x.personId && gone.has(x.personId)) || s.backup.some((x) => x.personId && gone.has(x.personId));
      if (!hit) continue;
      const snap = structuredClone({ participants: s.participants, lineup: s.lineup, backup: s.backup });
      const seen = new Set<string>();
      s.participants = s.participants
        .map((x) => (gone.has(x.personId) ? { ...x, personId: keep.id } : x))
        .filter((x) => !seen.has(x.personId) && !!seen.add(x.personId));
      s.lineup = s.lineup.map((x) => (x.personId && gone.has(x.personId) ? { ...x, personId: keep.id } : x));
      const seenB = new Set<string>();
      s.backup = s.backup.map((x) => (x.personId && gone.has(x.personId) ? { ...x, personId: keep.id } : x)).filter((x) => !x.personId || (!seenB.has(x.personId) && !!seenB.add(x.personId)));
      s.version += 1;
      moved.push({ kind: "slot", eventId: e.id, slotId: s.id, before: snap, versionAfter: s.version });
    }
    for (const sh of e.coverShifts)
      if (sh.personId && gone.has(sh.personId)) {
        moved.push({ kind: "shift", eventId: e.id, shiftId: sh.id, personId: sh.personId, versionAfter: sh.version + 1 });
        sh.personId = keep.id;
        sh.version += 1;
      }
  }
  for (const o of others) {
    o.active = false;
    o.mergedInto = keep.id;
    o.rowVer += 1;
  }
  const row: PersonMergeRow = { id: `pm-${crypto.randomUUID().slice(0, 8)}`, keptId: keep.id, mergedIds: others.map((o) => o.id), before, moved, at, byId: u.id, undone: false };
  db.personMerges.unshift(row);
  audit(u.id, "events.people.merge", keep.id, { after: { name: nameOf(keep), merged: others.map(nameOf).join(", "), moved: moved.length } });
  return listDuplicates(u, now);
}

/** Undo a merge: the entries come back as they were and every moved use goes back. Later edits to those slots stop it unless forced. */
export function unmergePeople(u: StaffRecord, mergeId: string, b: { force?: boolean }, now = Date.now()): Result<DupResponse> {
  if (!directoryAccess(u, now).edit) return no(403, "FORBIDDEN", "You can't undo merges.");
  const m = db.personMerges.find((x) => x.id === mergeId);
  if (!m || m.undone) return no(404, "NOT_FOUND", "That merge isn't here any more, or was already undone.");
  const changed: string[] = [];
  for (const x of m.moved) {
    const e = db.events.find((y) => y.id === x.eventId);
    const cur = x.kind === "slot" ? e?.slots.find((s) => s.id === x.slotId) : e?.coverShifts.find((s) => s.id === x.shiftId);
    if (!cur || cur.version !== x.versionAfter) changed.push(`${e?.name ?? "An event"}: a ${x.kind === "slot" ? "slot" : "cover shift"} was changed after the merge.`);
  }
  if (changed.length && !b.force) return no(409, "CHANGED_SINCE", "Some of what the merge moved has been edited since. Undoing puts it back as it was, losing those edits.", { changed });
  for (const p of m.before) {
    const i = db.eventPeople.findIndex((x) => x.id === p.id);
    const back = { ...structuredClone(p), rowVer: (db.eventPeople[i]?.rowVer ?? p.rowVer) + 1 };
    if (i >= 0) db.eventPeople[i] = back;
    else db.eventPeople.push(back);
  }
  for (const x of m.moved) {
    const e = db.events.find((y) => y.id === x.eventId);
    if (!e) continue;
    if (x.kind === "slot") {
      const s = e.slots.find((y) => y.id === x.slotId);
      if (s) Object.assign(s, structuredClone(x.before), { version: s.version + 1 });
    } else {
      const sh = e.coverShifts.find((y) => y.id === x.shiftId);
      if (sh) Object.assign(sh, { personId: x.personId, version: sh.version + 1 });
    }
  }
  m.undone = true;
  audit(u.id, "events.people.unmerge", m.keptId, { after: { names: m.before.map(nameOf).join(", "), overwritten: changed.length } });
  return listDuplicates(u, now);
}

/** "Not the same person": the pair stops showing as a duplicate. */
export function dismissPair(u: StaffRecord, b: { ids?: string[] }, now = Date.now()): Result<DupResponse> {
  if (!directoryAccess(u, now).edit) return no(403, "FORBIDDEN", "You can't change the duplicates list.");
  const [a, c] = b.ids ?? [];
  if (!a || !c || a === c) return no(422, "VALIDATION_FAILED", "Choose two entries.");
  const key = pairKey(a, c);
  if (!db.dismissedPeople.some((d) => d.key === key)) db.dismissedPeople.push({ key, ids: [a, c].sort() as [string, string], at: new Date(now).toISOString(), byId: u.id });
  audit(u.id, "events.people.not_duplicate", a, { after: { pair: key } });
  return listDuplicates(u, now);
}

export function restorePair(u: StaffRecord, key: string, now = Date.now()): Result<DupResponse> {
  if (!directoryAccess(u, now).edit) return no(403, "FORBIDDEN", "You can't change the duplicates list.");
  db.dismissedPeople = db.dismissedPeople.filter((d) => d.key !== key);
  return listDuplicates(u, now);
}
