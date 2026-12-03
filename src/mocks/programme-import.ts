import { fromZoneLocal, toZoneLocal, zoneDate, zoneRange } from "@/features/events/event-time";
import { SLOT_STATUS_LABEL, SLOT_TYPE_LABEL, type CoverRoleKind, type SlotStatus, type SlotType } from "@/features/events/event-types";
import {
  SCHEDULE_FIELD_LABEL,
  type ImportColumn,
  type ImportCounts,
  type ImportFix,
  type ImportIssue,
  type ImportLayout,
  type ImportListResponse,
  type ImportMode,
  type ImportPatch,
  type ImportSettings,
  type PreviewDirectory,
  type PreviewRow,
  type PreviewShift,
  type ProgrammeImport,
  type ScheduleField,
  type SheetRole,
} from "@/features/events/import-types";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { accessTo } from "./event-api";
import { nameOf as refName } from "./music-core";
import { nationalPhone } from "./programme-api";
import {
  detectSheet,
  fillDown,
  filled,
  hhmm,
  isMonthBanner,
  joinBandRows,
  normHeader,
  normName,
  numberHeaders,
  parseBackup,
  parseCoverCell,
  parseDayHeader,
  parseEmails,
  parseMinister,
  parsePhone,
  parseSeat,
  parseTimeRange,
  splitBandColumn,
  weekdayMismatch,
  yearHint,
  type Tokens,
} from "./hop-parse";
import type { Cell, RawSheet } from "./import-parse";
import type { PersonRecord } from "./seed/event-people";
import { BAND_COLOURS } from "@/features/events/event-types";
import type { BandRecord, EventRecord, ShiftRecord, SlotRecord } from "./seed/events";
import type { StaffRecord } from "./seed/staff";

/**
 * The programme import engine (M10 step 4, PRD EV-23 to EV-29; docs/API.md
 * §23). Upload, detect the sheets and layout, map the columns, settings,
 * preview with row outcomes, fix in place, commit as one batch, and undo
 * within 30 days. An import only makes draft changes: it never publishes and
 * never notifies anyone.
 */

const ok = <T,>(body: T, status = 200): Result<T> => ({ ok: true, status, body });
const no = (status: number, code: string, message: string, fields?: Record<string, string[]>): Result<never> => ({ ok: false, status, code, message, ...(fields ? { fields } : {}) });
const DAY = 86_400_000;
export const IMPORT_LIMITS = { bytes: 10 * 1024 * 1024, rows: 5000, undoDays: 30, fileDays: 30 };
const DEFAULT_SETTINGS: ImportSettings = { mode: "update", namedStatus: "pencilled", marker: "highlight", unknownColumns: "notes", shiftYear: true, openTokens: "FREE", naTokens: "NA, N/A", rememberColumns: true };

type Snapshot = {
  touched: SlotRecord[];
  added: string[];
  removed: SlotRecord[];
  versionsAfter: Record<string, number>;
  positions: EventRecord["positions"];
  bands: BandRecord[];
  coverRoles: EventRecord["coverRoles"];
  shifts: ShiftRecord[];
  shiftsAfter: string;
  createdPeople: string[];
  startsAt: string | null;
  endsAt: string | null;
};

export type ImportRecord = {
  id: string;
  eventId: string;
  fileName: string;
  fileSize: number;
  byId: string;
  createdAt: string;
  status: ProgrammeImport["status"];
  sheets: { name: string; data: string[][] }[];
  roles: Record<string, SheetRole>;
  suggested: Record<string, { role: SheetRole; confidence: number; note: string | null }>;
  columns: Omit<ImportColumn, "sample">[];
  savedFrom: { department: string; savedAt: string; byId: string } | null;
  settings: ImportSettings;
  fixes: Record<string, ImportFix>;
  idempotencyKey: string | null;
  committedAt: string | null;
  committedMode: ImportMode | null;
  result: ImportCounts | null;
  snapshot: Snapshot | null;
  undoneAt: string | null;
};
export type MappingRecord = { department: string; signature: string; columns: { index: number; field: ScheduleField }[]; savedAt: string; byId: string };

const nameOf = (id: string) => db.staff.find((s) => s.id === id)?.fullName ?? "Former staff";

/* ======================================================= reading cells */

const cellText = (c: Cell): string => {
  if (c === null || c === undefined) return "";
  if (c instanceof Date) return `${c.getUTCFullYear()}-${String(c.getUTCMonth() + 1).padStart(2, "0")}-${String(c.getUTCDate()).padStart(2, "0")}`;
  if (typeof c === "boolean") return c ? "Yes" : "No";
  return String(c).trim();
};

const ALIASES: [ScheduleField, string[]][] = [
  ["time", ["time"]],
  ["date", ["date", "day"]],
  ["start", ["start", "starts", "start time", "from"]],
  ["end", ["end", "ends", "end time", "to"]],
  ["title", ["title", "theme", "title or theme"]],
  ["type", ["type", "slot type"]],
  ["status", ["status"]],
  ["minister", ["minister", "ministers", "ministering", "who", "minister s"]],
  ["email", ["email", "email address", "e mail", "emails"]],
  ["phone", ["cell number", "phone", "cell", "mobile", "phone number", "telephone"]],
  ["band", ["band contact", "band", "band and line up"]],
  ["backup", ["backup team", "backup", "backup singers", "back up team"]],
  ["choir_director", ["daily choir director", "choir director", "choir directors"]],
  ["duty_manager", ["duty managers", "duty manager"]],
  ["public", ["public", "show in public"]],
  ["notes", ["notes", "note", "internal note", "comments"]],
];

/** EV-29: a field for each header, with a confidence. */
export function suggestField(header: string): { field: ScheduleField; confidence: number } {
  const h = normHeader(header);
  if (!h) return { field: "ignore", confidence: 1 };
  if (h.includes("honorarium")) return { field: "honorarium", confidence: 1 };
  for (const [f, names] of ALIASES) if (names.includes(h)) return { field: f, confidence: 1 };
  for (const [f, names] of ALIASES) if (names.some((n) => n.length > 3 && h.includes(n))) return { field: f, confidence: 0.7 };
  return { field: "other", confidence: 0 };
}

const KNOWN = new Set<ScheduleField>(["time", "date", "start", "minister"]);
/** The header row: the first of the top 15 rows with two or more recognised columns. */
function headerRow(data: string[][]): number {
  for (let i = 0; i < Math.min(15, data.length); i++) if (data[i]!.filter((c) => KNOWN.has(suggestField(c).field)).length >= 2) return i;
  return 0;
}
const signature = (headers: string[]) => headers.map(normHeader).join("|");
const tokensOf = (s: ImportSettings): Tokens => ({ open: s.openTokens.split(",").map((x) => x.trim()).filter(Boolean), notNeeded: s.naTokens.split(",").map((x) => x.trim()).filter(Boolean) });

/* ======================================================= the plan: what the file would do */

type Person = { title: string; name: string; email: string | null; phone: string | null; personId: string | null; group: boolean; key: string };
type Built = {
  id: string;
  sheet: string;
  rowNo: number;
  dateText: string;
  timeText: string;
  ministerText: string;
  startsAt: string | null;
  endsAt: string | null;
  people: Person[];
  label: string | null;
  title: string;
  type: SlotType;
  status: SlotStatus;
  isPublic: boolean | null;
  notes: string[];
  band: string | null;
  seats: { label: string; state: "assigned" | "open" | "not_needed"; name: string | null }[] | null;
  backup: string[] | null;
  issues: ImportIssue[];
  fixed: boolean;
  existing: SlotRecord | null;
  outcome: PreviewRow["outcome"];
  changes: string[];
};
type BuiltShift = { kind: CoverRoleKind; name: string; phone: string | null; personId: string | null; startsAt: string; endsAt: string; issues: ImportIssue[] };
type BuiltDir = { title: string; name: string; organisation: string; email: string | null; phone: string | null; tags: string[]; existing: PersonRecord | null; issues: ImportIssue[] };
type Plan = { rows: Built[]; shifts: BuiltShift[]; dir: BuiltDir[]; removed: SlotRecord[]; notes: string[]; layout: ImportLayout; layoutConfidence: number; yearInFile: number | null; newPositions: string[] };

const err = (text: string): ImportIssue => ({ level: "error", text });
const warn = (text: string): ImportIssue => ({ level: "warning", text });

function labelMatch<T extends string>(raw: string, labels: Record<T, string>): T | null {
  const t = normHeader(raw);
  if (!t) return null;
  return ((Object.keys(labels) as T[]).find((k) => normHeader(k) === t || normHeader(labels[k]) === t) ?? null) as T | null;
}

/** A date cell in the template: 2026-12-24, 12/24/2026 or "Thu, Dec 24, 2026". */
function parseDateCell(raw: string, fallbackYear: number): { y: number; m: number; d: number } | null {
  const t = raw.trim();
  let x = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (x) return { y: +x[1]!, m: +x[2]!, d: +x[3]! };
  x = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (x) return { y: x[3]!.length === 2 ? 2000 + +x[3]! : +x[3]!, m: +x[1]!, d: +x[2]! };
  const h = parseDayHeader(t);
  return h ? { y: h.year ?? fallbackYear, m: h.month, d: h.day } : null;
}
const ymd = (v: { y: number; m: number; d: number }) => `${v.y}-${String(v.m).padStart(2, "0")}-${String(v.d).padStart(2, "0")}`;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);

function findPerson(email: string | null, phone: string | null): PersonRecord | undefined {
  return db.eventPeople.find((p) => p.active && ((email && p.email === email) || (phone && p.phone === phone)));
}

export function plan(job: ImportRecord, e: EventRecord): Plan {
  const tz = e.timeZone;
  const eventYear = Number(toZoneLocal(e.startsAt ?? new Date().toISOString(), tz).slice(0, 4));
  const s = job.settings;
  const tokens = tokensOf(s);
  const notes: string[] = [];
  const sheetsBy = (role: SheetRole) => job.sheets.filter((x) => job.roles[x.name] === role);
  const sched = sheetsBy("schedule")[0];
  const rows: Built[] = [];
  const shifts: BuiltShift[] = [];
  const dir: BuiltDir[] = [];
  const visiblePositions = e.positions.filter((p) => !p.hidden).map((p) => p.label);
  const newPositions: string[] = [];
  let yearInFile: number | null = null;
  const fileYearNote = new Set<string>();

  for (const x of sheetsBy("honorarium")) notes.push(`The ${x.name} sheet was skipped: importing honorarium needs event.honorarium.edit, which no role has by default.`);
  if (job.columns.some((c) => c.field === "honorarium")) notes.push("The honorarium columns were skipped: importing them needs event.honorarium.edit, which no role has by default.");
  for (const x of job.sheets.filter((y) => job.roles[y.name] === "skip")) notes.push(`The ${x.name} sheet was skipped.`);

  const col = (f: ScheduleField) => job.columns.find((c) => c.field === f)?.index;
  if (sheetsBy("band").length && col("band") !== undefined) notes.push("The BAND / CONTACT column is ignored: the band formation sheet is used instead.");
  const layout: ImportLayout = col("time") === undefined && col("date") !== undefined && col("start") !== undefined ? "template" : "workbook";

  // The year to use for a date written in the file, moved to the event's year if asked.
  const yearFor = (fileYear: number | null) => {
    if (fileYear && fileYear !== eventYear) {
      yearInFile = fileYear;
      if (s.shiftYear) {
        if (!fileYearNote.has("shift")) notes.push(`The file is for ${fileYear}; its dates were moved to ${eventYear}, keeping the same calendar dates.`);
        fileYearNote.add("shift");
        return eventYear;
      }
    }
    return fileYear ?? eventYear;
  };

  /* ---------------- the Schedule sheet */
  const coverCells: { kind: CoverRoleKind; dayKey: string; row: Built; text: string }[] = [];
  if (sched) {
    const head = headerRow(sched.data);
    const headers = sched.data[head] ?? [];
    let titleYear: number | null = null;
    for (let i = 0; i < head; i++) titleYear = titleYear ?? yearHint(sched.data[i]!.join(" "));
    let current: string | null = null;
    let currentKey = "start";
    let pending: ImportIssue | null = null;
    let roll = zoneDate(e.startsAt ?? new Date().toISOString(), tz);
    let prevStart: number | null = null;
    const firstDay = roll;

    for (let r = head + 1; r < sched.data.length; r++) {
      const cells = sched.data[r]!;
      const f = filled(cells);
      if (!f.length) continue;
      if (f.length === 1 && col("time") !== undefined) {
        if (isMonthBanner(cells)) continue;
        const dh = parseDayHeader(f[0]!);
        if (dh) {
          const origYear = dh.year ?? titleYear ?? eventYear;
          const mis = weekdayMismatch(dh, origYear);
          pending = mis ? err(mis) : null;
          current = ymd({ y: yearFor(dh.year ?? titleYear), m: dh.month, d: dh.day });
          currentKey = current;
          prevStart = null;
          continue;
        }
        if (!cells[col("time")!]?.trim()) continue; // a title row
      }
      const id = `${sched.name}:${r + 1}`;
      const fix = job.fixes[id];
      const get = (fld: ScheduleField) => {
        const i = col(fld);
        return i === undefined ? "" : (cells[i] ?? "").trim();
      };
      const issues: ImportIssue[] = [];
      if (pending) {
        issues.push(pending);
        pending = null;
      }
      const timeText = fix?.time ?? (layout === "template" ? [get("start"), get("end")].filter(Boolean).join(" - ") : get("time"));
      const ministerText = fix?.minister ?? get("minister");
      let dateText = fix?.date ?? (layout === "template" ? get("date") : (current ?? ""));
      // Time: a range, or a template start with the event's slot length.
      let tr = parseTimeRange(timeText);
      if (!tr && layout === "template" && timeText && !get("end")) {
        const one = parseTimeRange(`${timeText}-${timeText}`);
        if (one) tr = { start: one.start, end: (one.start + e.slotMinutes) % 1440, nextDay: one.start + e.slotMinutes >= 1440, issues: [] };
      }
      let date: string | null = null;
      if (fix?.date || layout === "template") {
        const d = parseDateCell(dateText, eventYear);
        date = d ? ymd({ ...d, y: yearFor(d.y) }) : null;
        if (!d) issues.push(err(dateText ? `Can't read the date "${dateText}". Fix it here.` : "No date. Fix it here."));
      } else if (current) date = current;
      else if (tr) {
        // No day headers: dates follow row order from the event's first day.
        if (prevStart !== null && tr.start < prevStart) roll = addDays(roll, 1);
        date = roll;
        dateText = date;
      }
      if (!tr) issues.push(err(timeText ? `Can't read the time "${timeText}". Fix it here.` : "No time. Fix it here."));
      else {
        issues.push(...tr.issues);
        prevStart = tr.start;
      }
      let startsAt: string | null = null;
      let endsAt: string | null = null;
      if (tr && date) {
        startsAt = fromZoneLocal(`${date}T${hhmm(tr.start)}`, tz);
        const mins = (tr.nextDay ? tr.end + 1440 : tr.end) - tr.start;
        endsAt = new Date(Date.parse(startsAt) + mins * 60000).toISOString();
        if (mins !== e.slotMinutes) issues.push(warn(`${mins} minutes long; the event's slots are ${e.slotMinutes}.`));
        if (e.startsAt && e.endsAt && (Date.parse(startsAt) < Date.parse(e.startsAt) - DAY || Date.parse(startsAt) > Date.parse(e.endsAt) + DAY))
          issues.push(err(`Outside the event's dates (${zoneRange(e.startsAt, e.endsAt, tz)}).`));
      }
      void firstDay;

      // People, title, type and status
      const m = parseMinister(ministerText);
      const emails = parseEmails(get("email"));
      const phone = parsePhone(get("phone"));
      issues.push(...emails.issues, ...phone.issues);
      const people: Person[] = m.people.map((p, i) => {
        const email = i === 0 ? emails.primary : null;
        const ph = i === 0 ? phone.phone : null;
        const group = !!m.group;
        const found = group ? db.eventPeople.find((x) => x.active && x.tags.includes("group") && normName(x.name) === normName(p.name)) : findPerson(email, ph);
        return { title: p.title, name: p.name, email, phone: ph, personId: found?.id ?? null, group, key: email || ph || `n:${normName(p.name)}` };
      });
      if (emails.primary && phone.phone) {
        const a = findPerson(emails.primary, null);
        const b = findPerson(null, phone.phone);
        if (a && b && a.id !== b.id) issues.push(warn(`The email matches ${a.name} and the phone matches ${b.name} in the directory. Check People Directory › Duplicates.`));
      }
      const typeCol = get("type");
      const type: SlotType = (typeCol && labelMatch(typeCol, SLOT_TYPE_LABEL)) || m.type || (people.length ? "ministration" : "ministration");
      if (typeCol && !labelMatch(typeCol, SLOT_TYPE_LABEL)) issues.push(warn(`Unknown slot type "${typeCol}"; used Ministration.`));
      const statusCol = get("status");
      let status: SlotStatus = (statusCol && labelMatch(statusCol, SLOT_STATUS_LABEL)) || m.status || (people.length ? s.namedStatus : "open");
      if (statusCol && !labelMatch(statusCol, SLOT_STATUS_LABEL)) issues.push(warn(`Unknown status "${statusCol}".`));
      const slotNotes: string[] = [];
      if (m.marker) {
        if (s.marker === "pencilled" && people.length) status = "pencilled";
        else slotNotes.push(s.marker === "highlight" ? "★ Marked with * in the file." : "Marked with * in the file.");
      }
      // Pencilled needs someone named: a TBC row stays Open, with a note.
      if (["pencilled", "invited", "confirmed", "declined"].includes(status) && !people.length) {
        if (m.status === "pencilled") {
          slotNotes.push("TBC in the file.");
          issues.push({ level: "info", text: "TBC: kept Open with a note, since Pencilled needs someone named." });
        }
        status = "open";
      }
      const notesCol = get("notes");
      if (notesCol) slotNotes.push(notesCol);
      if (s.unknownColumns === "notes")
        for (const c of job.columns.filter((x) => x.field === "other")) {
          const v = (cells[c.index] ?? "").trim();
          if (v) slotNotes.push(`${headers[c.index] ?? "Column"}: ${v}`);
        }
      const pub = get("public");

      // Band column (only without a band formation sheet)
      let band: string | null = null;
      let seats: Built["seats"] = null;
      if (!sheetsBy("band").length && col("band") !== undefined && get("band")) {
        const b = splitBandColumn(get("band"), visiblePositions, tokens);
        band = b.band;
        seats = b.seats.map((x) => ({ label: x.position, state: x.state, name: x.name }));
        issues.push(...b.issues, ...b.seats.flatMap((x) => x.issues));
      }
      const bk = col("backup") !== undefined ? parseBackup(get("backup")) : null;

      const row: Built = {
        id,
        sheet: sched.name,
        rowNo: r + 1,
        dateText,
        timeText,
        ministerText,
        startsAt,
        endsAt,
        people,
        label: m.label,
        title: m.title ?? get("title"),
        type,
        status,
        isPublic: pub ? /^(y|yes|true|1)$/i.test(pub) : null,
        notes: slotNotes,
        band,
        seats,
        backup: bk ? bk.names : null,
        issues,
        fixed: !!fix,
        existing: null,
        outcome: "added",
        changes: [],
      };
      rows.push(row);
      for (const [kind, fld] of [
        ["choir_director", "choir_director"],
        ["duty_manager", "duty_manager"],
      ] as const)
        if (col(fld) !== undefined) coverCells.push({ kind, dayKey: currentKey === "start" ? (date ?? "") : currentKey, row, text: (cells[col(fld)!] ?? "").trim() });
    }
  }

  /* ---------------- the Band formation sheet */
  const band = sheetsBy("band")[0];
  if (band) {
    const head = band.data.findIndex((r) => r.some((c) => /piano|drum|bass|guitar|band/i.test(c)));
    const headers = band.data[Math.max(0, head)] ?? [];
    const hn = headers.map(normHeader);
    const mi = hn.findIndex((h) => /minister|name/.test(h));
    const bi = hn.findIndex((h) => h === "band");
    const di = hn.findIndex((h) => h === "date");
    const si = hn.findIndex((h) => /^start/.test(h));
    const posIdx = hn.map((_h, i) => i).filter((i) => ![mi, bi, di, si].includes(i) && hn[i]);
    const posLabels = numberHeaders(posIdx.map((i) => headers[i]!));
    const evLabels = e.positions.map((p) => p.label.toLowerCase());
    for (const l of posLabels) if (!evLabels.includes(l.toLowerCase()) && !newPositions.includes(l)) newPositions.push(l);
    if (newPositions.length) notes.push(`New music positions from the file: ${newPositions.join(", ")}. They're added to the event.`);
    const data = band.data.slice(head + 1).filter((r) => filled(r).length > 1 || (filled(r).length === 1 && !isMonthBanner(r) && !parseDayHeader(filled(r)[0]!)));
    const lines = data.map((r) => ({
      minister: mi >= 0 ? (r[mi] ?? "") : "",
      band: bi >= 0 ? (r[bi] ?? "").trim() || null : null,
      seats: posIdx.map((ci, k) => ({ label: posLabels[k]!, ...parseSeat(r[ci] ?? "", tokens) })),
      key: di >= 0 && si >= 0 ? (() => {
        const d = parseDateCell(r[di] ?? "", eventYear);
        const t = parseTimeRange(`${r[si]}-${r[si]}`);
        return d && t ? fromZoneLocal(`${ymd({ ...d, y: yearFor(d.y) })}T${hhmm(t.start)}`, tz) : null;
      })() : null,
    }));
    const valid = rows.filter((x) => x.startsAt);
    let unmatched = 0;
    const attach = (row: Built, l: (typeof lines)[number], confidence: number) => {
      row.band = l.band;
      row.seats = l.seats.map((x) => ({ label: x.label, state: x.state, name: x.name }));
      row.issues.push(...l.seats.flatMap((x) => x.issues));
      if (confidence < 0.85) row.issues.push(warn(`The band line-up was matched by the minister's name (${Math.round(confidence * 100)}% alike). Check it.`));
    };
    if (layout === "template" && lines.every((l) => l.key)) {
      for (const l of lines) {
        const row = valid.find((x) => x.startsAt === l.key);
        if (row) attach(row, l, 1);
        else unmatched += 1;
      }
    } else {
      const j = joinBandRows(
        valid.map((x) => x.ministerText),
        lines.map((l) => l.minister),
      );
      for (const m of j) {
        if (m.schedule === null) unmatched += 1;
        else attach(valid[m.schedule]!, lines[m.band]!, m.confidence);
      }
    }
    if (unmatched) notes.push(`${unmatched} band formation ${unmatched === 1 ? "row didn't" : "rows didn't"} match a schedule row and ${unmatched === 1 ? "was" : "were"} left out.`);
  }

  /* ---------------- cover shifts: from the Schedule columns (fill down) or a Cover shifts sheet */
  for (const kind of ["choir_director", "duty_manager"] as const) {
    const cells = coverCells.filter((c) => c.kind === kind && c.row.startsAt);
    const days = [...new Set(cells.map((c) => c.dayKey))];
    for (const d of days) {
      const inDay = cells.filter((c) => c.dayKey === d);
      const values = fillDown(inDay.map((c) => c.text));
      let i = 0;
      while (i < inDay.length) {
        const v = values[i]!;
        let j = i;
        while (j + 1 < inDay.length && values[j + 1] === v) j += 1;
        if (v) {
          const cell = parseCoverCell(v);
          const first = inDay[i]!.row;
          const last = inDay[j]!.row;
          let startsAt = first.startsAt!;
          let endsAt = last.endsAt!;
          if (cell.window) {
            const date = zoneDate(first.startsAt!, tz);
            startsAt = fromZoneLocal(`${date}T${hhmm(cell.window.start)}`, tz);
            endsAt = fromZoneLocal(`${cell.window.end <= cell.window.start ? addDays(date, 1) : date}T${hhmm(cell.window.end)}`, tz);
          }
          const found = cell.phone ? findPerson(null, cell.phone) : undefined;
          shifts.push({ kind, name: cell.name, phone: cell.phone, personId: found?.id ?? null, startsAt, endsAt, issues: [] });
        }
        i = j + 1;
      }
    }
  }
  const coverSheet = sheetsBy("cover")[0];
  if (coverSheet) {
    const hn = (coverSheet.data[0] ?? []).map(normHeader);
    const at = (re: RegExp) => hn.findIndex((h) => re.test(h));
    const ri = at(/role/);
    const ni = at(/^name|who/);
    const pi = at(/phone|cell/);
    const sd = at(/start date|starts on|^start$/);
    const st = at(/start time/);
    const ed = at(/end date|ends on|^end$/);
    const et = at(/end time/);
    coverSheet.data.slice(1).forEach((r, k) => {
      if (!filled(r).length) return;
      const role = (r[ri] ?? "").toLowerCase();
      const kind: CoverRoleKind = /choir/.test(role) ? "choir_director" : /duty/.test(role) ? "duty_manager" : "custom";
      const issues: ImportIssue[] = [];
      const when = (di: number, ti: number) => {
        const d = parseDateCell(r[di] ?? "", eventYear);
        const t = parseTimeRange(`${r[ti]}-${r[ti]}`);
        return d && t ? fromZoneLocal(`${ymd({ ...d, y: yearFor(d.y) })}T${hhmm(t.start)}`, tz) : null;
      };
      const startsAt = when(sd, st);
      const endsAt = when(ed, et);
      if (!startsAt || !endsAt) issues.push(err(`Row ${k + 2}: can't read when the shift starts and ends.`));
      if (kind === "custom") issues.push(err(`Row ${k + 2}: "${r[ri] ?? ""}" isn't a cover role this import knows. Use Daily choir director or Duty manager.`));
      const phone = parsePhone(r[pi] ?? "").phone;
      const found = phone ? findPerson(null, phone) : undefined;
      shifts.push({ kind, name: (r[ni] ?? "").trim(), phone, personId: found?.id ?? null, startsAt: startsAt ?? "", endsAt: endsAt ?? "", issues });
    });
  }
  // Shifts must line up with whole slots and can't overlap in a role.
  const bounds = new Set([...e.slots.map((x) => x.startsAt), ...rows.map((x) => x.startsAt).filter(Boolean)] as string[]);
  const ends = new Set([...e.slots.map((x) => x.endsAt), ...rows.map((x) => x.endsAt).filter(Boolean)] as string[]);
  shifts.forEach((sh, i) => {
    if (sh.issues.some((x) => x.level === "error")) return;
    if (!sh.name) sh.issues.push(err("No name."));
    if (!bounds.has(sh.startsAt) || !ends.has(sh.endsAt)) sh.issues.push(err("Doesn't line up with the slots: a shift starts when a slot starts and ends when one ends."));
    const o = shifts.slice(0, i).find((x) => x.kind === sh.kind && !x.issues.some((y) => y.level === "error") && x.startsAt < sh.endsAt && sh.startsAt < x.endsAt);
    if (o) sh.issues.push(err(`Overlaps ${o.name}'s shift (${zoneRange(o.startsAt, o.endsAt, tz)}).`));
  });

  /* ---------------- the Directory sheet (template) */
  const dirSheet = sheetsBy("directory")[0];
  if (dirSheet) {
    const hn = (dirSheet.data[0] ?? []).map(normHeader);
    const at = (re: RegExp) => hn.findIndex((h) => re.test(h));
    const [ti, ni, oi, ei, pi, gi] = [at(/^title$/), at(/^name$|full name/), at(/church|organisation|organization/), at(/email/), at(/phone|cell/), at(/tag/)];
    for (const r of dirSheet.data.slice(1)) {
      if (!filled(r).length) continue;
      const issues: ImportIssue[] = [];
      const em = parseEmails(r[ei] ?? "");
      const ph = parsePhone(r[pi] ?? "");
      issues.push(...em.issues, ...ph.issues);
      const name = (r[ni] ?? "").trim();
      if (name.length < 2) issues.push(err("No name."));
      const existing = findPerson(em.primary, ph.phone) ?? null;
      dir.push({ title: (r[ti] ?? "").trim(), name, organisation: (r[oi] ?? "").trim(), email: em.primary, phone: ph.phone, tags: (r[gi] ?? "").split(/[,;]/).map((x) => x.trim().toLowerCase().replace(/\s+/g, "_")).filter(Boolean), existing, issues });
    }
  }

  /* ---------------- keys, overlaps and the comparison (EV-27) */
  const byKey = new Map(e.slots.map((x) => [x.startsAt, x]));
  const seenKey = new Map<string, Built>();
  for (const row of rows) {
    if (!row.startsAt || row.issues.some((x) => x.level === "error")) continue;
    const dup = seenKey.get(row.startsAt);
    if (dup) {
      row.issues.push(err(`Row ${dup.rowNo} has the same start time. Two rows can't be the same slot.`));
      continue;
    }
    seenKey.set(row.startsAt, row);
    row.existing = byKey.get(row.startsAt) ?? null;
    if (!row.existing && s.mode !== "replace") {
      const o = e.slots.find((x) => x.startsAt < row.endsAt! && row.startsAt! < x.endsAt);
      if (o) row.issues.push(err(`Overlaps the ${zoneRange(o.startsAt, o.endsAt, tz)} slot. Fix the time.`));
    }
  }
  for (const row of rows) {
    if (row.issues.some((x) => x.level === "error")) {
      row.outcome = "error";
      continue;
    }
    if (!row.existing) {
      row.outcome = "added";
      continue;
    }
    if (s.mode === "add") {
      row.outcome = "skipped";
      continue;
    }
    row.changes = diff(e, row.existing, row);
    row.outcome = row.changes.length ? "changed" : "unchanged";
  }
  const keys = new Set(rows.filter((x) => x.outcome !== "error").map((x) => x.startsAt));
  const removed = s.mode === "replace" ? e.slots.filter((x) => !keys.has(x.startsAt)) : [];

  const conf = Object.entries(job.suggested).filter(([name, x]) => x.role !== "skip" && job.roles[name] === x.role).map(([, x]) => x);
  const layoutConfidence = conf.length ? Math.min(...conf.map((x) => x.confidence)) : 0;
  return { rows, shifts, dir, removed, notes, layout, layoutConfidence, yearInFile, newPositions };
}

/* ======================================================= comparing a row with its slot */

const personLabel = (p: { title: string; name: string }) => [p.title, p.name].filter(Boolean).join(" ");
const slotPeople = (s: SlotRecord) =>
  s.participants.map((x) => {
    const p = db.eventPeople.find((y) => y.id === x.personId);
    return normName(p?.name ?? "");
  });
const slotSeats = (e: EventRecord, s: SlotRecord) =>
  e.positions
    .filter((p) => !p.hidden)
    .map((p) => {
      const c = s.lineup.find((x) => x.positionId === p.id);
      return `${p.label.toLowerCase()}=${!c || c.state === "open" ? "open" : c.state === "not_needed" ? "na" : refName(c).toLowerCase()}`;
    })
    .join("|");
const rowSeats = (e: EventRecord, r: Built) =>
  e.positions
    .filter((p) => !p.hidden)
    .map((p) => {
      const c = r.seats!.find((x) => x.label.toLowerCase() === p.label.toLowerCase());
      return `${p.label.toLowerCase()}=${!c || c.state === "open" ? "open" : c.state === "not_needed" ? "na" : (c.name ?? "").toLowerCase()}`;
    })
    .join("|");

function diff(e: EventRecord, s: SlotRecord, r: Built): string[] {
  const out: string[] = [];
  if (r.title && r.title !== s.title) out.push("Title");
  if (r.type !== s.type) out.push("Type");
  if (r.status !== s.status) out.push("Status");
  if (r.isPublic !== null && r.isPublic !== s.isPublic) out.push("Public");
  if (r.people.map((p) => normName(p.name)).join("|") !== slotPeople(s).join("|")) out.push("People");
  const bandName = e.bands.find((b) => b.id === s.bandId)?.name ?? null;
  if (r.seats) {
    if ((r.band ?? "").toLowerCase() !== (bandName ?? "").toLowerCase()) out.push("Band");
    if (rowSeats(e, r) !== slotSeats(e, s)) out.push("Line-up");
  }
  if (r.backup && r.backup.map((x) => x.toLowerCase()).join("|") !== s.backup.map((x) => refName(x).toLowerCase()).join("|")) out.push("Backup");
  return out;
}

/* ======================================================= the view */

const maskEmail = (v: string | null) => (v ? `${v[0]}•••@${v.split("@")[1] ?? ""}` : null);
const maskPhone = (v: string | null) => (v ? `•••-••${v.slice(-2)}` : null);
const showPhone = (contacts: boolean, v: string | null) => (!v ? null : contacts ? nationalPhone(v) : maskPhone(v));

function counts(p: Plan): ImportCounts {
  const n = (o: PreviewRow["outcome"]) => p.rows.filter((r) => r.outcome === o).length;
  return {
    total: p.rows.length,
    added: n("added"),
    changed: n("changed"),
    unchanged: n("unchanged"),
    skipped: n("skipped"),
    removed: p.removed.length,
    errors: n("error") + p.shifts.filter((x) => x.issues.some((i) => i.level === "error")).length,
    warnings: p.rows.filter((r) => r.outcome !== "error" && r.issues.some((i) => i.level === "warning")).length,
    shifts: p.shifts.filter((x) => !x.issues.some((i) => i.level === "error")).length,
    people: p.dir.filter((x) => x.existing === null && !x.issues.some((i) => i.level === "error")).length,
  };
}

function toView(u: StaffRecord, j: ImportRecord, e: EventRecord, now: number): ProgrammeImport {
  const a = accessTo(u, e, now);
  const p = plan(j, e);
  const show = (v: string | null, mask: (x: string | null) => string | null) => (a.contacts ? v : mask(v));
  const roleLabel = (k: CoverRoleKind) => e.coverRoles.find((r) => r.kind === k)?.label ?? (k === "choir_director" ? "Daily choir director" : k === "duty_manager" ? "Duty manager" : "Cover");
  const sched = j.sheets.find((x) => j.roles[x.name] === "schedule");
  const head = sched ? headerRow(sched.data) : 0;
  return {
    id: j.id,
    event: { id: e.id, name: e.name, timeZone: e.timeZone, year: Number(toZoneLocal(e.startsAt ?? new Date(now).toISOString(), e.timeZone).slice(0, 4)), slotMinutes: e.slotMinutes, department: e.department },
    fileName: j.fileName,
    fileSize: j.fileSize,
    status: j.status,
    layout: p.layout,
    layoutConfidence: p.layoutConfidence,
    sheets: j.sheets.map((x) => ({ name: x.name, role: j.roles[x.name]!, suggested: j.suggested[x.name]!.role, confidence: j.suggested[x.name]!.confidence, note: j.suggested[x.name]!.note, rows: x.data.length, headers: (x.data[x === sched ? head : 0] ?? []).filter(Boolean).slice(0, 12) })),
    columns: j.columns.map((c) => ({ ...c, sample: sched ? (sched.data.slice(head + 1).filter((r) => filled(r).length > 1).map((r) => r[c.index] ?? "").find((v) => v.trim()) ?? "") : "" })),
    savedColumns: j.savedFrom ? { department: j.savedFrom.department, savedAt: j.savedFrom.savedAt, by: nameOf(j.savedFrom.byId) } : null,
    settings: j.settings,
    yearInFile: p.yearInFile,
    rows: p.rows.map((r) => ({
      id: r.id,
      sheet: r.sheet,
      rowNo: r.rowNo,
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      dateText: r.dateText,
      timeText: r.timeText,
      ministerText: r.ministerText,
      display: r.label ?? r.people.map(personLabel).join(" / "),
      people: r.people.map((x) => ({ title: x.title, name: x.name, email: show(x.email, maskEmail), phone: showPhone(a.contacts, x.phone), match: x.personId ? "directory" : "new" })),
      title: r.title,
      type: SLOT_TYPE_LABEL[r.type],
      status: SLOT_STATUS_LABEL[r.status],
      band: r.band,
      lineup: (r.seats ?? []).map((x) => ({ position: x.label, text: x.state === "assigned" ? (x.name ?? "") : x.state === "open" ? "Open" : "Not needed" })),
      backup: r.backup ?? [],
      issues: r.issues,
      outcome: r.outcome,
      changes: r.changes,
      fixed: r.fixed,
    })),
    removed: p.removed.map((x) => ({ id: x.id, startsAt: x.startsAt, endsAt: x.endsAt, display: x.participants.map((y) => db.eventPeople.find((q) => q.id === y.personId)?.name ?? "").join(" / ") })),
    shifts: p.shifts.map((x): PreviewShift => ({ role: roleLabel(x.kind), name: x.name, phone: showPhone(a.contacts, x.phone), startsAt: x.startsAt, endsAt: x.endsAt, issues: x.issues })),
    directory: p.dir.map((x): PreviewDirectory => ({ name: personLabel(x), email: show(x.email, maskEmail), phone: showPhone(a.contacts, x.phone), outcome: x.issues.some((i) => i.level === "error") ? "error" : x.existing ? "existing" : "new", issues: x.issues })),
    notes: p.notes,
    counts: counts(p),
    createdAt: j.createdAt,
    by: nameOf(j.byId),
    committedAt: j.committedAt,
    committedMode: j.committedMode,
    result: j.result,
    undoUntil: j.committedAt ? new Date(Date.parse(j.committedAt) + IMPORT_LIMITS.undoDays * DAY).toISOString() : null,
    undoneAt: j.undoneAt,
    fileDeleteAt: new Date(Date.parse(j.createdAt) + IMPORT_LIMITS.fileDays * DAY).toISOString(),
    scan: "clean",
    can: { contacts: a.contacts, edit: a.schedule },
  };
}

/* ======================================================= routes */

function loadEvent(u: StaffRecord, id: string, now: number, edit: boolean): { e: EventRecord } | { error: Result<never> } {
  const e = db.events.find((x) => x.id === id);
  if (!e) return { error: no(404, "NOT_FOUND", "That event no longer exists.") };
  const a = accessTo(u, e, now);
  if (!a.sees || a.summary) return { error: no(403, "FORBIDDEN", "You don't have access to this.") };
  if (e.type !== "programmed") return { error: no(409, "STANDARD", "Only a programmed event has a programme to import.") };
  if (edit && !a.schedule) return { error: no(403, "FORBIDDEN", "Only the event's owner or programme coordinator can import a programme.") };
  return { e };
}
function loadJob(u: StaffRecord, id: string, now: number, edit: boolean): { j: ImportRecord; e: EventRecord } | { error: Result<never> } {
  const j = db.programmeImports.find((x) => x.id === id);
  if (!j) return { error: no(404, "NOT_FOUND", "This import isn't here any more. It may have been discarded.") };
  const g = loadEvent(u, j.eventId, now, edit);
  if ("error" in g) return g;
  return { j, e: g.e };
}

export function listImports(u: StaffRecord, eventId: string, now = Date.now()): Result<ImportListResponse> {
  const g = loadEvent(u, eventId, now, false);
  if ("error" in g) return g.error;
  const a = accessTo(u, g.e, now);
  const items = db.programmeImports
    .filter((j) => j.eventId === eventId)
    .sort((x, y) => y.createdAt.localeCompare(x.createdAt))
    .map((j) => ({
      id: j.id,
      fileName: j.fileName,
      status: j.status,
      createdAt: j.createdAt,
      by: nameOf(j.byId),
      committedAt: j.committedAt,
      mode: j.committedMode,
      result: j.result,
      undoUntil: j.committedAt ? new Date(Date.parse(j.committedAt) + IMPORT_LIMITS.undoDays * DAY).toISOString() : null,
      undoneAt: j.undoneAt,
    }));
  return ok({ event: { id: g.e.id, name: g.e.name, timeZone: g.e.timeZone }, items, can: { import: a.schedule } });
}

/** EV-26: .xlsx or .csv only, 10 MB and 5,000 rows at most; the file is scanned and kept privately for 30 days. */
export function analyseImport(u: StaffRecord, eventId: string, b: { fileName?: string; fileSize?: number; sheets?: RawSheet[] | null; parseError?: string }, now = Date.now()): Result<ProgrammeImport> {
  const g = loadEvent(u, eventId, now, true);
  if ("error" in g) return g.error;
  const e = g.e;
  const name = b.fileName ?? "";
  const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase();
  if (ext === "xlsm" || ext === "xltm") return no(422, "MACROS", "Files with macros (.xlsm) aren't accepted. Save it as an .xlsx workbook and upload that.");
  if (ext !== "xlsx" && ext !== "csv") return no(422, "FILE_TYPE", "Upload an .xlsx workbook or a .csv file.");
  if ((b.fileSize ?? 0) > IMPORT_LIMITS.bytes) return no(422, "FILE_TOO_LARGE", "The file is over 10 MB. Split it, or remove sheets you don't need.");
  if (b.parseError || !b.sheets) return no(422, "UNREADABLE", "We couldn't read that file. Check it opens in Excel, then try again.");
  const sheets = b.sheets.map((s) => ({ name: s.name, data: s.data.map((r) => r.map(cellText)) }));
  const rowCount = sheets.reduce((n, s) => n + s.data.length, 0);
  if (rowCount > IMPORT_LIMITS.rows) return no(422, "TOO_MANY_ROWS", `The file has ${rowCount} rows; 5,000 at most.`);
  const suggested: ImportRecord["suggested"] = {};
  const roles: ImportRecord["roles"] = {};
  for (const s of sheets) {
    const head = headerRow(s.data);
    const d = detectSheet(s.name === "CSV" ? "Schedule" : s.name, s.data[head] ?? []);
    suggested[s.name] = d;
    // A sheet we're unsure of (like a Comprehensive List) starts skipped until someone confirms it.
    roles[s.name] = d.confidence > 0.5 ? d.role : "skip";
  }
  // One schedule: the most likely one.
  const scheds = sheets.filter((s) => roles[s.name] === "schedule").sort((x, y) => suggested[y.name]!.confidence - suggested[x.name]!.confidence);
  for (const s of scheds.slice(1)) roles[s.name] = "skip";
  const sched = scheds[0];
  const headers = sched ? (sched.data[headerRow(sched.data)] ?? []) : [];
  const saved = db.importMappings.find((m) => m.department === e.department && m.signature === signature(headers));
  const columns = headers.map((h, index) => {
    const s = saved?.columns.find((c) => c.index === index);
    return s ? { index, header: h, field: s.field, confidence: 1 } : { index, header: h, ...suggestField(h) };
  });
  const j: ImportRecord = {
    id: `pim-${crypto.randomUUID().slice(0, 8)}`,
    eventId,
    fileName: name,
    fileSize: b.fileSize ?? 0,
    byId: u.id,
    createdAt: new Date(now).toISOString(),
    status: "draft",
    sheets,
    roles,
    suggested,
    columns,
    savedFrom: saved ? { department: saved.department, savedAt: saved.savedAt, byId: saved.byId } : null,
    settings: { ...DEFAULT_SETTINGS },
    fixes: {},
    idempotencyKey: null,
    committedAt: null,
    committedMode: null,
    result: null,
    snapshot: null,
    undoneAt: null,
  };
  db.programmeImports.push(j);
  audit(u.id, "events.import.upload", e.id, { after: { file: name, sheets: sheets.length } });
  return ok(toView(u, j, e, now), 201);
}

export function getImport(u: StaffRecord, id: string, now = Date.now()): Result<ProgrammeImport> {
  const g = loadJob(u, id, now, false);
  if ("error" in g) return g.error;
  return ok(toView(u, g.j, g.e, now));
}

export function patchImport(u: StaffRecord, id: string, b: ImportPatch, now = Date.now()): Result<ProgrammeImport> {
  const g = loadJob(u, id, now, true);
  if ("error" in g) return g.error;
  const { j, e } = g;
  if (j.status !== "draft") return no(409, "NOT_DRAFT", "This import has already been committed.");
  if (b.sheets) for (const [k, v] of Object.entries(b.sheets)) if (k in j.roles) j.roles[k] = v;
  if (Object.values(j.roles).filter((r) => r === "schedule").length > 1) return no(422, "VALIDATION_FAILED", "Choose one Schedule sheet.");
  if (b.columns) for (const c of b.columns) {
    const x = j.columns.find((y) => y.index === c.index);
    if (x && c.field in SCHEDULE_FIELD_LABEL) Object.assign(x, { field: c.field, confidence: 1 });
  }
  if (b.settings) j.settings = { ...j.settings, ...b.settings };
  if (b.fixes) for (const [k, v] of Object.entries(b.fixes)) {
    if (v === null) delete j.fixes[k];
    else j.fixes[k] = { ...j.fixes[k], ...v };
  }
  return ok(toView(u, j, e, now));
}

export function discardImport(u: StaffRecord, id: string, now = Date.now()): Result<{ discarded: true }> {
  const g = loadJob(u, id, now, true);
  if ("error" in g) return g.error;
  if (g.j.status !== "draft") return no(409, "NOT_DRAFT", "A committed import can be undone, not discarded.");
  db.programmeImports = db.programmeImports.filter((x) => x.id !== id);
  audit(u.id, "events.import.discard", g.e.id, { before: { file: g.j.fileName } });
  return ok({ discarded: true });
}

/* ======================================================= commit (EV-27) */

const clone = <T,>(x: T): T => structuredClone(x);
const initials = (name: string) => (name.match(/\b[A-Za-z0-9]/g) ?? ["B"]).join("").slice(0, 4).toUpperCase();

export function commitImport(u: StaffRecord, id: string, b: { mode?: ImportMode; confirmName?: string; idempotencyKey?: string }, now = Date.now()): Result<ProgrammeImport> {
  const g = loadJob(u, id, now, true);
  if ("error" in g) return g.error;
  const { j, e } = g;
  // Committing twice with the same key does nothing the second time.
  if (j.status !== "draft") return j.idempotencyKey && j.idempotencyKey === b.idempotencyKey ? ok(toView(u, j, e, now)) : no(409, "NOT_DRAFT", "This import has already been committed.");
  const mode = b.mode ?? j.settings.mode;
  j.settings.mode = mode;
  if (mode === "replace" && (b.confirmName ?? "").trim().toLowerCase() !== e.name.trim().toLowerCase()) return no(422, "VALIDATION_FAILED", "Type the event's name to replace the whole schedule.", { confirmName: [`Type ${e.name} to confirm.`] });
  const p = plan(j, e);
  const good = p.rows.filter((r) => r.outcome === "added" || r.outcome === "changed");
  const goodShifts = p.shifts.filter((x) => !x.issues.some((i) => i.level === "error"));
  const newDir = p.dir.filter((x) => !x.existing && !x.issues.some((i) => i.level === "error"));
  if (!good.length && !p.removed.length && !goodShifts.length && !newDir.length) return no(409, "NOTHING", "Nothing in the file would change the programme.");

  const snap: Snapshot = {
    touched: good.filter((r) => r.existing).map((r) => clone(r.existing!)),
    added: [],
    removed: p.removed.map(clone),
    versionsAfter: {},
    positions: clone(e.positions),
    bands: clone(e.bands),
    coverRoles: clone(e.coverRoles),
    shifts: clone(e.coverShifts),
    shiftsAfter: "",
    createdPeople: [],
    startsAt: e.startsAt,
    endsAt: e.endsAt,
  };
  const at = new Date(now).toISOString();
  const source = `Added by the import of ${j.fileName}`;

  // People: the directory by email or phone; new people otherwise (once per file).
  const made = new Map<string, string>();
  const personFor = (x: Person): string => {
    if (x.personId) return x.personId;
    const hit = made.get(x.key);
    if (hit) return hit;
    const pr: PersonRecord = {
      id: `pp-${crypto.randomUUID().slice(0, 8)}`,
      name: x.name,
      title: x.title,
      organisation: "",
      email: x.email ?? "",
      phone: x.phone ?? "",
      country: x.phone && !x.phone.startsWith("+1") ? "" : "US",
      notes: `${source}.`,
      tags: [x.group ? "group" : "minister"],
      youth: false,
      personId: null,
      consent: { email: { given: false, at: null, source: null }, whatsapp: { given: false, at: null, source: null }, text: { given: false, at: null, source: null } },
      active: true,
      createdAt: at,
      createdById: u.id,
      rowVer: 1,
    };
    db.eventPeople.push(pr);
    snap.createdPeople.push(pr.id);
    made.set(x.key, pr.id);
    return pr.id;
  };
  for (const d of newDir) {
    const x = personFor({ title: d.title, name: d.name, email: d.email, phone: d.phone, personId: null, group: d.tags.includes("group"), key: d.email || d.phone || `n:${normName(d.name)}` });
    const pr = db.eventPeople.find((y) => y.id === x)!;
    pr.organisation = d.organisation;
    if (d.tags.length) pr.tags = d.tags.filter((t) => ["minister", "musician", "singer", "choir_director", "duty_manager", "group"].includes(t)) as PersonRecord["tags"];
  }

  // Positions and bands named in the file
  for (const l of p.newPositions) if (e.positions.length < 20) e.positions.push({ id: `${e.id}-pos-${crypto.randomUUID().slice(0, 6)}`, label: l, hidden: false });
  const bandFor = (name: string | null) => {
    if (!name) return null;
    const found = e.bands.find((x) => x.name.toLowerCase() === name.toLowerCase() || x.code.toLowerCase() === name.toLowerCase());
    if (found) return found.id;
    let code = initials(name);
    while (e.bands.some((x) => x.code === code)) code = `${code.slice(0, 3)}${e.bands.length}`;
    const colour = BAND_COLOURS.find((c) => !e.bands.some((x) => x.colour === c.id))?.id ?? "grey";
    const nb: BandRecord = { id: `${e.id}-band-${crypto.randomUUID().slice(0, 6)}`, name, code, colour, icon: "music", label: "From an import", version: 1 };
    e.bands.push(nb);
    return nb.id;
  };

  if (mode === "replace") e.slots = e.slots.filter((x) => !p.removed.includes(x));
  for (const r of good) {
    let s = r.existing;
    if (!s) {
      s = {
        id: `${e.id}-i${crypto.randomUUID().slice(0, 6)}`,
        startsAt: r.startsAt!,
        endsAt: r.endsAt!,
        title: "",
        type: r.type,
        status: "open",
        isPublic: true,
        version: 0,
        internalNote: "",
        publicNote: "",
        participants: [],
        invitedAt: null,
        bandId: null,
        lineup: [],
        backup: [],
        live: null,
        opsNotes: [],
      };
      e.slots.push(s);
      snap.added.push(s.id);
    }
    if (r.title) s.title = r.title.slice(0, 80);
    s.type = r.type;
    s.status = r.status;
    if (r.status !== "invited") s.invitedAt = null;
    if (r.isPublic !== null) s.isPublic = r.isPublic;
    if (r.notes.length) s.internalNote = [s.internalNote, ...r.notes].filter(Boolean).join("\n").slice(0, 500);
    s.participants = r.people.slice(0, 6).map((x, i) => ({ id: `pa-${crypto.randomUUID().slice(0, 8)}`, personId: personFor(x), role: i === 0 ? (x.group ? "host" : "minister") : "co_minister", label: i === 0 ? r.label : null }));
    if (r.seats) {
      s.bandId = bandFor(r.band);
      s.lineup = r.seats
        .map((x) => {
          const pos = e.positions.find((y) => y.label.toLowerCase() === x.label.toLowerCase());
          return pos ? { positionId: pos.id, state: x.state, personId: null, freeText: x.state === "assigned" ? x.name : null } : null;
        })
        .filter((x): x is NonNullable<typeof x> => !!x);
    }
    if (r.backup) s.backup = r.backup.slice(0, 12).map((n) => ({ id: `bk-${crypto.randomUUID().slice(0, 8)}`, personId: null, freeText: n }));
    s.version += 1;
  }
  e.slots.sort((x, y) => x.startsAt.localeCompare(y.startsAt));
  if (e.slots.length) {
    e.startsAt = e.slots[0]!.startsAt;
    e.endsAt = e.slots.at(-1)!.endsAt;
  }

  // Cover shifts: roles by kind; overlapping shifts in a role give way to the file's (in add mode the file's give way).
  let shiftsAdded = 0;
  for (const kind of [...new Set(goodShifts.map((x) => x.kind))]) {
    let role = e.coverRoles.find((r) => r.kind === kind);
    if (!role) {
      role = { id: `${e.id}-cov-${crypto.randomUUID().slice(0, 6)}`, label: kind === "choir_director" ? "Daily choir director" : "Duty manager", kind };
      e.coverRoles.push(role);
    }
    if (mode === "replace") e.coverShifts = e.coverShifts.filter((x) => x.roleId !== role!.id);
    for (const sh of goodShifts.filter((x) => x.kind === kind)) {
      const clash = e.coverShifts.filter((x) => x.roleId === role!.id && x.startsAt < sh.endsAt && sh.startsAt < x.endsAt);
      if (clash.length && mode === "add") continue;
      e.coverShifts = e.coverShifts.filter((x) => !clash.includes(x));
      e.coverShifts.push({ id: `sh-${crypto.randomUUID().slice(0, 8)}`, roleId: role.id, personId: sh.personId, freeText: sh.personId ? null : sh.name, phone: sh.personId ? "" : (sh.phone ?? ""), startsAt: sh.startsAt, endsAt: sh.endsAt, version: 1 });
      shiftsAdded += 1;
    }
  }

  for (const s of e.slots) if (snap.added.includes(s.id) || snap.touched.some((x) => x.id === s.id)) snap.versionsAfter[s.id] = s.version;
  snap.shiftsAfter = JSON.stringify(e.coverShifts);
  const c = counts(p);
  j.result = { ...c, shifts: shiftsAdded, people: snap.createdPeople.length };
  j.status = "committed";
  j.committedAt = at;
  j.committedMode = mode;
  j.idempotencyKey = b.idempotencyKey ?? null;
  j.snapshot = snap;
  e.updatedAt = at;
  e.rowVer += 1;
  e.history.push({ at, byId: u.id, action: `Imported ${j.fileName}: ${c.added} added, ${c.changed} changed${c.removed ? `, ${c.removed} removed` : ""}`, note: null });
  if (j.settings.rememberColumns) {
    const sched = j.sheets.find((x) => j.roles[x.name] === "schedule");
    if (sched) {
      const sig = signature(sched.data[headerRow(sched.data)] ?? []);
      db.importMappings = db.importMappings.filter((m) => !(m.department === e.department && m.signature === sig));
      db.importMappings.push({ department: e.department, signature: sig, columns: j.columns.map((x) => ({ index: x.index, field: x.field })), savedAt: at, byId: u.id });
    }
  }
  audit(u.id, "events.import.commit", e.id, { after: { file: j.fileName, mode, added: c.added, changed: c.changed, removed: c.removed, shifts: shiftsAdded, people: snap.createdPeople.length, errors: c.errors } });
  return ok(toView(u, j, e, now));
}

/* ======================================================= undo (EV-28) */

/** Slots touched by the import that were changed again since; and whether the cover shifts were. */
function changedSince(j: ImportRecord, e: EventRecord): string[] {
  const s = j.snapshot!;
  const out: string[] = [];
  for (const [id, v] of Object.entries(s.versionsAfter)) {
    const now = e.slots.find((x) => x.id === id);
    if (!now) out.push(`A slot the import ${s.added.includes(id) ? "added" : "changed"} has since been removed or merged.`);
    else if (now.version !== v) out.push(`${zoneRange(now.startsAt, now.endsAt, e.timeZone)} was changed after the import.`);
  }
  if (JSON.stringify(e.coverShifts) !== s.shiftsAfter) out.push("The cover shifts were changed after the import.");
  return out;
}

export function undoImport(u: StaffRecord, id: string, b: { force?: boolean }, now = Date.now()): Result<ProgrammeImport> {
  const g = loadJob(u, id, now, true);
  if ("error" in g) return g.error;
  const { j, e } = g;
  if (j.status !== "committed" || !j.snapshot) return no(409, "NOT_COMMITTED", j.status === "undone" ? "This import has already been undone." : "Only a committed import can be undone.");
  if (now - Date.parse(j.committedAt!) > IMPORT_LIMITS.undoDays * DAY) return no(409, "TOO_LATE", "Imports can be undone for 30 days. This one is older.");
  const since = changedSince(j, e);
  // Undoing puts those slots back as they were before the import, so later edits are lost: say so first.
  if (since.length && !b.force) return no(409, "CHANGED_SINCE", "Some of what the import changed has been edited since. Undoing puts it back as it was before the import, losing those edits.", { changed: since });
  const s = j.snapshot;
  e.slots = e.slots.filter((x) => !s.added.includes(x.id));
  for (const t of s.touched) {
    const i = e.slots.findIndex((x) => x.id === t.id);
    const back = { ...clone(t), version: (e.slots[i]?.version ?? t.version) + 1 };
    if (i >= 0) e.slots[i] = back;
    else e.slots.push(back);
  }
  for (const r of s.removed) if (!e.slots.some((x) => x.id === r.id)) e.slots.push(clone(r));
  e.slots.sort((x, y) => x.startsAt.localeCompare(y.startsAt));
  e.positions = clone(s.positions);
  e.bands = clone(s.bands);
  e.coverRoles = clone(s.coverRoles);
  e.coverShifts = clone(s.shifts);
  e.startsAt = s.startsAt;
  e.endsAt = s.endsAt;
  // People the import added come off the directory unless something else uses them now.
  const used = (pid: string) => db.events.some((ev) => ev.slots.some((x) => x.participants.some((y) => y.personId === pid) || x.lineup.some((y) => y.personId === pid) || x.backup.some((y) => y.personId === pid)) || ev.coverShifts.some((x) => x.personId === pid));
  db.eventPeople = db.eventPeople.filter((p) => !s.createdPeople.includes(p.id) || used(p.id));
  const at = new Date(now).toISOString();
  j.status = "undone";
  j.undoneAt = at;
  e.updatedAt = at;
  e.rowVer += 1;
  e.history.push({ at, byId: u.id, action: `Undid the import of ${j.fileName}`, note: since.length ? `${since.length} later ${since.length === 1 ? "change was" : "changes were"} overwritten` : null });
  audit(u.id, "events.import.undo", e.id, { before: { file: j.fileName }, after: { overwritten: since.length } });
  return ok(toView(u, j, e, now));
}
