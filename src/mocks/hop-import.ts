import { fromZoneLocal } from "@/features/events/event-time";
import { HOP_ROLE_LABEL, HOP_ROLES, type HopRole, type ImportKind, type ImportPreview, type ImportRow, type LineupState } from "@/features/hop/hop-types";
import type { Result } from "./connect-api";
import { audit, isErr, load, no, ok } from "./hop-core";
import { memberErrors, matchPerson, placeMember, type MemberInput } from "./hop-members";
import { checksOf, fullLineup, syncAssignments } from "./hop-model";
import type { HopEventRecord, HopSlotRecord } from "./seed/hop";
import type { StaffRecord } from "./seed/staff";

/**
 * The two CSV imports (docs/API.md §26 "CSV imports"): People, then Schedule.
 * Every row is checked first; nothing is saved while any row has an error.
 */

/** RFC 4180-ish: quotes, doubled quotes, CRLF and a leading BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") row.push(cell), (cell = "");
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      (row = []), (cell = "");
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csv = (rows: string[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
const list = (v: string) => v.split(";").map((x) => x.trim()).filter(Boolean);
const lc = (v: string) => v.trim().toLowerCase();

export const PEOPLE_COLUMNS = ["short_name", "full_name", "email", "phone", "roles", "positions"];
const scheduleColumns = (e: HopEventRecord) => ["date", "start_time", "end_time", "minister", "band", ...activePositions(e).map((p) => p.key), "backup_team", "daily_choir_director", "duty_manager", "protocol"];
const activePositions = (e: HopEventRecord) => e.positions.filter((p) => p.active).sort((a, b) => a.order - b.order);

/** The templates, with the brief's example rows. The schedule has one column per active position. */
export function templates(u: StaffRecord, id: string): Result<{ people: string; schedule: string }> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  const people = csv([PEOPLE_COLUMNS, ["Pastor Ade", "Ade Example", "ade@example.com", "+18325550101", "Minister", ""], ["Tunde K", "Tunde Example", "tunde@example.com", "+17135550102", "Band", "Piano 1;Piano 2"]]);
  const cols = scheduleColumns(c.e);
  const blank = (v: Record<string, string>) => cols.map((k) => v[k] ?? "");
  const schedule = csv([cols, blank({ date: "2026-12-24", start_time: "19:00", end_time: "20:00", minister: "Pastor Ade", band: "TKP", piano_1: "Tunde K", piano_2: "OPEN", backup_team: "Ruth B", daily_choir_director: "Bukky C", duty_manager: "Sola D", protocol: "Joy P" })]);
  return ok({ people, schedule });
}

type Pending = { eventId: string; kind: ImportKind; rows: ImportRow[]; people?: (MemberInput & { existingId: string | null })[]; slots?: HopSlotRecord[] };
const pending = new Map<string, Pending>();

const roleOf = (label: string): HopRole | null => HOP_ROLES.find((r) => lc(HOP_ROLE_LABEL[r]) === lc(label) || r === lc(label).replace(/ /g, "_")) ?? null;

function previewPeople(e: HopEventRecord, table: string[][]): Pending | string {
  const [head, ...body] = table;
  const cols = (head ?? []).map(lc);
  const missing = PEOPLE_COLUMNS.filter((k) => !cols.includes(k));
  if (missing.length) return `The People file needs these columns: ${missing.join(", ")}.`;
  const seen = new Map<string, number>();
  const people: Pending["people"] = [];
  const rows: ImportRow[] = body.map((cells, i) => {
    const v = Object.fromEntries(cols.map((k, j) => [k, (cells[j] ?? "").trim()]));
    const roles = list(v.roles ?? "").map((r) => ({ label: r, role: roleOf(r) }));
    const positions = list(v.positions ?? "").map((p) => ({ label: p, pos: e.positions.find((x) => lc(x.label) === lc(p) || x.key === lc(p)) }));
    const existing = e.members.find((m) => lc(m.email) === lc(v.email ?? "")) ?? null;
    const input: MemberInput = { shortName: v.short_name ?? "", fullName: v.full_name ?? "", email: v.email ?? "", phone: v.phone ?? "", roles: roles.map((r) => r.role).filter((r): r is HopRole => !!r), positionIds: positions.map((p) => p.pos?.id).filter((p): p is string => !!p) };
    const errors = Object.values(memberErrors(e, input, existing?.id ?? null)).flat();
    for (const r of roles) if (!r.role) errors.push(`"${r.label}" isn't a role. Use ${HOP_ROLES.map((x) => HOP_ROLE_LABEL[x]).join(", ")}.`);
    for (const p of positions) if (!p.pos) errors.push(`"${p.label}" isn't a position.`);
    const twice = seen.get(lc(input.shortName));
    if (input.shortName && twice !== undefined) errors.push(`The short name is also on row ${twice}.`);
    seen.set(lc(input.shortName), i + 2);
    const warnings = existing ? ["Already on the roster: their details, roles and positions will be updated."] : [];
    const match = existing ? "existing_user" : matchPerson(e, input.email, input.phone, null).match;
    if (match === "phone_conflict") warnings.push("This phone number belongs to someone else. They'll be flagged for you to resolve.");
    people.push({ ...input, existingId: existing?.id ?? null });
    return { row: i + 2, values: v, errors: [...new Set(errors)], warnings, match };
  });
  return { eventId: e.id, kind: "people", rows, people };
}

function previewSchedule(e: HopEventRecord, table: string[][]): Pending | string {
  if (!e.members.length) return "PEOPLE_FIRST";
  const [head, ...body] = table;
  const cols = (head ?? []).map(lc);
  const need = ["date", "start_time", "end_time", "minister", "band", "backup_team", "daily_choir_director", "duty_manager", "protocol"];
  const missing = need.filter((k) => !cols.includes(k));
  if (missing.length) return `The Schedule file needs these columns: ${missing.join(", ")}.`;
  const unknown = cols.filter((k) => !need.includes(k) && !e.positions.some((p) => p.key === k));
  if (unknown.length) return `These columns aren't positions in this event: ${unknown.join(", ")}.`;
  const byShort = (n: string) => e.members.find((m) => m.active && lc(m.shortName) === lc(n));
  const slots: HopSlotRecord[] = [];
  const rowOf = new Map<string, number>();
  const rows: ImportRow[] = body.map((cells, i) => {
    const v = Object.fromEntries(cols.map((k, j) => [k, (cells[j] ?? "").trim()]));
    const errors: string[] = [];
    const person = (col: string, role: HopRole, value = v[col] ?? ""): string | null => {
      if (!value || /^(open|na)$/i.test(value)) return null;
      const m = byShort(value);
      if (!m) errors.push(`${col}: nobody on the roster has the short name "${value}".`);
      else if (!m.roles.includes(role)) errors.push(`${col}: ${m.shortName} isn't ${HOP_ROLE_LABEL[role]}.`);
      return m?.id ?? null;
    };
    const okDate = /^\d{4}-\d{2}-\d{2}$/.test(v.date ?? "");
    const okTimes = /^\d{1,2}:\d{2}$/.test(v.start_time ?? "") && /^\d{1,2}:\d{2}$/.test(v.end_time ?? "");
    if (!okDate) errors.push("date: use YYYY-MM-DD.");
    if (!okTimes) errors.push("start_time and end_time: use HH:MM (24-hour).");
    const band = v.band ? e.bands.find((b) => lc(b.code) === lc(v.band!)) : undefined;
    if (v.band && !/^(open|na)$/i.test(v.band) && !band) errors.push(`band: there's no band with the code "${v.band}".`);
    const lineup = activePositions(e).map((p) => {
      const cell = v[p.key] ?? "";
      if (/^na$/i.test(cell)) return { positionId: p.id, memberId: null, state: "na" as LineupState };
      if (/^open$/i.test(cell)) return { positionId: p.id, memberId: null, state: "open" as LineupState };
      const memberId = cell ? person(p.key, "band") : (band?.defaultLineup[p.id] ?? null);
      return { positionId: p.id, memberId, state: (memberId ? "assigned" : "open") as LineupState };
    });
    const s: HopSlotRecord = {
      id: "", startsAt: "", endsAt: "", bandId: band?.id ?? null, lineup: fullLineup(e, lineup), note: "",
      ministerId: person("minister", "minister"),
      backupIds: list(v.backup_team ?? "").map((n) => person("backup_team", "backup", n)).filter((x): x is string => !!x),
      choirDirectorId: person("daily_choir_director", "choir_director"), dutyManagerId: person("duty_manager", "duty_manager"), protocolId: person("protocol", "protocol"),
      rowVer: 1, ministerStatus: "none", statusVersion: 1, actualStart: null, actualEnd: null, liveNote: "",
    };
    if (okDate && okTimes) {
      const pad = (t: string) => t.padStart(5, "0");
      s.startsAt = fromZoneLocal(`${v.date}T${pad(v.start_time!)}`, e.timeZone);
      let end = Date.parse(fromZoneLocal(`${v.date}T${pad(v.end_time!)}`, e.timeZone));
      if (end <= Date.parse(s.startsAt)) end += 86_400_000; // 23:00 to 00:00 ends the next day
      s.endsAt = new Date(end).toISOString();
      s.id = `hs-${s.startsAt.replace(/[-:]/g, "").slice(0, 13)}`;
      if (slots.some((x) => x.id === s.id)) errors.push("Another row starts at the same time.");
      else {
        slots.push(s);
        rowOf.set(s.id, i);
      }
    }
    return { row: i + 2, values: v, errors: [...new Set(errors)], warnings: [] as string[], match: null };
  });
  // The schedule checks, on the imported schedule, become row warnings.
  const trial = { ...e, slots };
  for (const ch of checksOf(trial as HopEventRecord)) {
    const i = ch.slotIds.map((sid) => rowOf.get(sid)).find((x) => x !== undefined);
    if (i !== undefined) rows[i]!.warnings.push(ch.message);
  }
  return { eventId: e.id, kind: "schedule", rows, slots };
}

export function startImport(u: StaffRecord, id: string, b: { kind: ImportKind; text: string }): Result<ImportPreview> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  const table = parseCsv(b.text ?? "");
  if (table.length < 2) return no(422, "VALIDATION_FAILED", "The file has no rows under its header.");
  const p = b.kind === "people" ? previewPeople(c.e, table) : previewSchedule(c.e, table);
  if (p === "PEOPLE_FIRST") return no(409, "PEOPLE_FIRST", "Import the People file first: the schedule names people by their short name.");
  if (typeof p === "string") return no(422, "VALIDATION_FAILED", p);
  const importId = crypto.randomUUID();
  pending.set(importId, p);
  const counts = { ok: p.rows.filter((r) => !r.errors.length).length, errors: p.rows.filter((r) => r.errors.length).length, warnings: p.rows.filter((r) => r.warnings.length).length };
  return ok({ importId, kind: p.kind, rows: p.rows, counts });
}

export function commitImport(u: StaffRecord, id: string, importId: string): Result<{ created: number; updated: number; removed: number }> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  const p = pending.get(importId);
  if (!p || p.eventId !== id) return no(404, "NOT_FOUND", "That import has expired. Upload the file again.");
  if (p.rows.some((r) => r.errors.length)) return no(422, "IMPORT_HAS_ERRORS", "Fix the rows with errors and upload the file again. Nothing has been saved.");
  let created = 0;
  let updated = 0;
  let removed = 0;
  if (p.kind === "people")
    for (const x of p.people!) {
      const m = x.existingId ? c.e.members.find((y) => y.id === x.existingId) : null;
      if (m) {
        Object.assign(m, { shortName: x.shortName, fullName: x.fullName, phone: x.phone, roles: [...new Set([...m.roles, ...x.roles])], positionIds: [...new Set([...m.positionIds, ...x.positionIds])], rowVer: m.rowVer + 1 });
        updated++;
      } else {
        placeMember(c.e, x);
        created++;
      }
    }
  else {
    // One pass: the file becomes the schedule. Unchanged places keep their answers.
    const ids = new Set(p.slots!.map((s) => s.id));
    removed = c.e.slots.filter((s) => !ids.has(s.id)).length;
    c.e.assignments = c.e.assignments.filter((a) => ids.has(a.slotId));
    for (const s of p.slots!) {
      const old = c.e.slots.find((x) => x.id === s.id);
      if (old) updated++;
      else created++;
      Object.assign(s, { rowVer: (old?.rowVer ?? 0) + 1 });
    }
    c.e.slots = p.slots!;
    for (const s of c.e.slots) syncAssignments(c.e, s);
  }
  pending.delete(importId);
  audit(u.id, `hop.import.${p.kind}`, c.e.id, { after: { created, updated, removed } });
  return ok({ created, updated, removed });
}

export function discardImport(u: StaffRecord, id: string, importId: string): Result<{ removed: true }> {
  const c = load(u, id, "hop.admin");
  if (isErr(c)) return c.error;
  pending.delete(importId);
  return ok({ removed: true });
}
