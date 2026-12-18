import { CONDITION_LABEL, CHECK_LABEL, type CheckResult, type Condition } from "@/features/mgt/mgt-types";
import {
  IMPORT_ORDER,
  IMPORT_TARGETS,
  KPI_RULES,
  parseCadence,
  parseTrackStatus,
  TRACK_STATUS_LABEL,
  TRACKER_LABEL,
  type Cadence,
  type ImportCountsByStatus,
  type ImportTarget,
  type KpiRule,
  type MgtImportJob,
  type MgtImportListItem,
  type MgtImportPatch,
  type NameKind,
  type NameMatch,
  type PreviewRow,
  type RowStatus,
  type Scorecard,
  type SheetPlan,
  type TaskTracker,
  type TrackerKind,
  type TrackStatus,
} from "@/features/mgt/tracker-types";
import { ROLE_LABEL, ROLES, type Role } from "@/lib/permissions";
import { fromChurchLocal } from "@/lib/time";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { cellText, parseDate } from "./import-api";
import type { Cell, RawSheet } from "./import-parse";
import { addFacilityRecord } from "./mgt-tracker-api";
import { allowed, deptName, inviteUser, nameOf, no, ok } from "./people-api";
import type { AssetRecord, AuditRecord, EntryRecord } from "./seed/mgt";
import type { StaffRecord } from "./seed/staff";
import type { MgtImportRecord, TrackerCollection, UndoLog } from "./seed/tracker";

/**
 * The management tracker import (review, 18 Dec 2026). One upload of
 * TKP_2027_Management_Tracker_Master.xlsx (or a CSV of one of its sheets):
 * each sheet is matched to what it fills, names are matched to people,
 * departments and facilities, every row is previewed as new, update, same or
 * a problem, and the import runs in the suggested order: Users, Facilities,
 * Assets, KPIs and the Process Register; then Tasks and the calendar; then
 * checks. An import can be undone for 30 days.
 */

const store = () => db.mgt;
const FORBIDDEN = "Only the TKP 360 Admin imports the management tracker.";
const UNDO_DAYS = 30;
const DAY = 86_400_000;
export const MGT_IMPORT_MAX_BYTES = 10 * 1024 * 1024;

/* ============================================================ sheets */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();

/** Sheets that are not data to import, and why. */
const SKIPPED: [RegExp, string][] = [
  [/^dashboard$/, "TKP Hub draws its own dashboard from the imported rows."],
  [/^start here$/, "Instructions for the workbook; nothing to import."],
  [/appraisal$/, "TKP Hub works the appraisal out from the KPI scores."],
  [/^manual tracking summary$/, "TKP Hub counts this from the monitoring items."],
  [/^impact house$/, "Impact House is tracked in the manual, apart from this tracker."],
];

/** The sheet name says what it is, where it can. */
function targetFromName(name: string): ImportTarget | null {
  const n = norm(name);
  if (/kpis?$/.test(n)) return "kpis";
  if (n === "weekly tracker") return "weekly";
  if (n === "monthly tracker") return "monthly";
  if (n === "january readiness") return "readiness";
  if (n === "process register") return "processes";
  if (n === "action log") return "actions";
  if (n === "key dates") return "keyDates";
  if (n === "operational checks") return "opChecks";
  if (/monitoring$|^sla register$|^annual milestones$|^annual totals$|^major events$|dashboard areas$/.test(n)) return "monitoring";
  if (n === "users" || n === "user management") return "users";
  if (n === "facilities") return "facilities";
  if (n === "assets" || n === "asset register") return "assets";
  if (n === "asset check" || n === "asset checks" || n === "asset check results") return "assetChecks";
  return null;
}

const fieldNames = (t: ImportTarget) => IMPORT_TARGETS[t].fields.map((f) => ({ key: f.key, names: [f.label, ...(f.aliases ?? [])].map(norm) }));

/** Each header to a field of the target; a repeated header (Operational checks' summary block) is left out. */
function mapColumns(t: ImportTarget, headers: string[]) {
  const fields = fieldNames(t);
  const used = new Set<string>();
  return headers.map((h) => {
    const n = norm(h);
    const f = n ? fields.find((x) => x.names.includes(n) && !used.has(x.key)) : undefined;
    if (!f) return { header: h, field: null };
    used.add(f.key);
    return { header: h, field: f.key.startsWith("ignored") ? null : f.key };
  });
}

const requiredMissing = (t: ImportTarget, columns: { field: string | null }[]) =>
  IMPORT_TARGETS[t].fields.filter((f) => f.required && !columns.some((c) => c.field === f.key)).map((f) => f.label);

/** The header row: the first of the top six rows that names two or more columns of any target. */
function headerRow(data: Cell[][]): number {
  let best = { row: -1, hits: 1 };
  for (let r = 0; r < Math.min(6, data.length); r++) {
    const cells = (data[r] ?? []).map((c) => norm(cellText(c)));
    for (const t of IMPORT_ORDER) {
      const names = fieldNames(t).flatMap((f) => f.names);
      const hits = new Set(cells.filter((c) => c && names.includes(c))).size;
      if (hits > best.hits) best = { row: r, hits };
    }
  }
  return best.row;
}

function bestTarget(headers: string[]): ImportTarget | null {
  let best: { t: ImportTarget | null; score: number } = { t: null, score: 0 };
  for (const t of IMPORT_ORDER) {
    const cols = mapColumns(t, headers);
    if (requiredMissing(t, cols).length) continue;
    const score = cols.filter((c) => c.field).length;
    if (score > best.score) best = { t, score };
  }
  return best.t;
}

function planSheet(s: RawSheet, forced?: ImportTarget | null): SheetPlan {
  const skip = SKIPPED.find(([re]) => re.test(norm(s.name)));
  const h = headerRow(s.data);
  const headers = h < 0 ? [] : (s.data[h] ?? []).map((c) => cellText(c));
  const dataRows = h < 0 ? 0 : s.data.slice(h + 1).filter((r) => r.some((c) => cellText(c))).length;
  const target = forced !== undefined ? forced : skip ? null : (targetFromName(s.name) ?? bestTarget(headers));
  if (!target) {
    const reason = forced === null ? "Left out of this import." : skip ? skip[1] : h < 0 ? "No header row found in the first six rows." : "Its columns don't match anything TKP Hub imports.";
    return { sheet: s.name, rows: dataRows, target: null, reason, columns: headers.filter(Boolean).map((header) => ({ header, field: null })), missing: [] };
  }
  const columns = mapColumns(target, headers);
  return { sheet: s.name, rows: dataRows, target, reason: null, columns: columns.filter((c) => c.header), missing: requiredMissing(target, columns) };
}

/** "TKP 2027" in the title row of any sheet; otherwise next year. */
function yearOf(sheets: RawSheet[]): number {
  for (const s of sheets)
    for (const r of s.data.slice(0, 2))
      for (const c of r) {
        const m = cellText(c).match(/TKP\s+(20\d\d)/i);
        if (m) return Number(m[1]);
      }
  return new Date().getFullYear() + 1;
}

/* ============================================================ rows */

type Values = Record<string, string>;
type RawRow = { sheet: string; rowNo: number; target: ImportTarget; v: Values; sheetName: string };

function rowsOf(sheets: RawSheet[], plans: SheetPlan[]): RawRow[] {
  const out: RawRow[] = [];
  for (const p of plans) {
    if (!p.target || p.missing.length) continue;
    const s = sheets.find((x) => x.name === p.sheet);
    if (!s) continue;
    const h = headerRow(s.data);
    const headers = (s.data[h] ?? []).map((c) => cellText(c));
    const cols = mapColumns(p.target, headers);
    s.data.slice(h + 1).forEach((r, i) => {
      const v: Values = {};
      cols.forEach((c, ci) => {
        if (c.field) v[c.field] = cellText(r[ci] ?? null);
      });
      const filled = Object.entries(v).filter(([k, x]) => x && k !== "status" && k !== "ref" && k !== "cadence");
      // The Action log ships with fifty numbered, empty rows: an ID and "Not started" alone is not a row.
      if (!filled.length) return;
      out.push({ sheet: p.sheet, rowNo: h + i + 2, target: p.target!, v, sheetName: s.name });
    });
  }
  return out;
}

/* ============================================================ names */

const TITLES = /^(pastor|pst|rev|reverend|dr|bro|brother|sis|sister|deacon|deaconess|mr|mrs|ms|miss|elder)\.?\s+/i;
const plainName = (s: string) => s.replace(TITLES, "").trim().toLowerCase();
const nameKey = (kind: NameKind, text: string) => `${kind}:${text.trim().toLowerCase()}`;

/** Which columns hold a person, a department or a facility. */
const NAME_FIELDS: Partial<Record<ImportTarget, [string, NameKind][]>> = {
  users: [["department", "department"]],
  facilities: [["department", "department"]],
  assets: [["department", "department"], ["location", "facility"]],
  processes: [["accountable", "person"]],
  weekly: [["owner", "person"]],
  monthly: [["owner", "person"]],
  readiness: [["owner", "person"]],
  actions: [["owner", "person"]],
  monitoring: [["owner", "person"]],
  assetChecks: [["checkedBy", "person"]],
};

/** A role named in the tracker's Owner column ("COO", "Admin", "Senior Pastor / COO"): its first holder. */
const ROLE_WORDS: [RegExp, Role][] = [
  [/^coo\b/, "coo"],
  [/^senior pastor\b|^lead pastor\b/, "lead_pastor"],
  [/^admin\b|^church admin\b/, "church_admin"],
  [/^super admin\b/, "super_admin"],
];

function suggest(kind: NameKind, text: string, fileUsers: { name: string; email: string }[]): string | null {
  const t = text.trim().toLowerCase();
  if (kind === "department") {
    const ds = store().departments;
    const d = ds.find((x) => x.name.toLowerCase() === t) ?? ds.find((x) => x.name.toLowerCase().replace(/\s*\(.*\)$/, "") === t);
    return d?.id ?? null;
  }
  if (kind === "facility") {
    const f = store().facilities.find((x) => x.name.toLowerCase() === t);
    return f ? f.name : "new";
  }
  const plain = plainName(text);
  const staff = db.staff.filter((s) => s.isActive);
  const exact = staff.find((s) => s.fullName.toLowerCase() === plain || s.fullName.toLowerCase() === t);
  if (exact) return exact.id;
  const fromFile = fileUsers.find((x) => plainName(x.name) === plain);
  if (fromFile) return `new:${fromFile.email.toLowerCase()}`;
  const role = ROLE_WORDS.find(([re]) => re.test(t))?.[1];
  if (role) return staff.find((s) => s.roles.includes(role))?.id ?? null;
  return null;
}

function collectNames(rows: RawRow[], prev: NameMatch[]): NameMatch[] {
  const fileUsers = rows.filter((r) => r.target === "users" && r.v.email).map((r) => ({ name: r.v.name ?? "", email: r.v.email! }));
  const out = new Map<string, NameMatch>();
  for (const r of rows)
    for (const [field, kind] of NAME_FIELDS[r.target] ?? []) {
      const text = (r.v[field] ?? "").trim();
      if (!text) continue;
      const key = nameKey(kind, text);
      const have = out.get(key);
      if (have) {
        have.uses++;
        continue;
      }
      const old = prev.find((p) => nameKey(p.kind, p.text) === key && !p.suggested);
      const match = old ? old.match : suggest(kind, text, fileUsers);
      out.set(key, { kind, text, uses: 1, match, suggested: !old });
    }
  return [...out.values()].sort((a, b) => a.kind.localeCompare(b.kind) || b.uses - a.uses || a.text.localeCompare(b.text));
}

const matchOf = (names: NameMatch[], kind: NameKind, text: string) => (text.trim() ? (names.find((n) => nameKey(n.kind, n.text) === nameKey(kind, text))?.match ?? null) : null);

/** A matched name as the reader sees it. */
function matchLabel(kind: NameKind, match: string | null, text: string): string {
  if (!match) return kind === "person" ? `${text} (as written)` : kind === "department" ? "No department" : text;
  if (kind === "department") return deptName(match) ?? text;
  if (kind === "facility") return match === "new" ? `${text} (new facility)` : match;
  if (match.startsWith("new:")) return `${text} (new user)`;
  return nameOf(match) ?? text;
}

/* ============================================================ values */

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const pad = (n: number) => String(n).padStart(2, "0");
const dateOf = (s: string) => (s.trim() ? parseDate(s, "MDY") : null);
const numberOf = (s: string): number | null | "bad" => {
  const t = s.trim().replace(/[%,]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : "bad";
};
const statusOf = (s: string): TrackStatus | "bad" => parseTrackStatus(s) ?? "bad";
const STATUS_HELP = `Status must be one of: ${Object.values(TRACK_STATUS_LABEL).join(", ")}`;
const monthIndex = (s: string) => MONTHS.findIndex((m) => m.startsWith(s.trim().toLowerCase().slice(0, 3)) && s.trim().length >= 3);
const lastDay = (y: number, m0: number) => `${y}-${pad(m0 + 1)}-${pad(new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate())}`;
const at5pm = (date: string) => fromChurchLocal(`${date}T17:00`);
const fmtDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function roleOf(word: string): Role | null {
  const w = word.trim().toLowerCase();
  if (!w) return null;
  const byLabel = (ROLES as readonly Role[]).find((r) => ROLE_LABEL[r].toLowerCase() === w || r === w.replace(/\s+/g, "_"));
  if (byLabel) return byLabel;
  if (w === "admin") return "church_admin";
  if (w === "senior pastor" || w === "lead pastor") return "lead_pastor";
  if (w === "staff" || w === "worker") return "staff";
  if (w === "hod" || w === "head of department") return "hod";
  if (w === "sub-admin" || w === "sub admin" || w === "tkp 360 sub-admin") return "mgt_subadmin";
  return null;
}

/** Business day n of a month (Monday to Friday). */
function businessDay(y: number, m0: number, n: number): string {
  let count = 0;
  for (let d = 1; d <= 31; d++) {
    const t = new Date(Date.UTC(y, m0, d));
    if (t.getUTCMonth() !== m0) break;
    const wd = t.getUTCDay();
    if (wd !== 0 && wd !== 6 && ++count === n) return t.toISOString().slice(0, 10);
  }
  return lastDay(y, m0);
}
const firstWeekday = (y: number, weekday: number) => {
  const t = new Date(Date.UTC(y, 0, 1));
  while (t.getUTCDay() !== weekday) t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** Key dates: a date, or a repeat ("Every Friday", "Weekly", "Third business day following month"). */
function whenOf(raw: string, year: number): { date: string; repeat: "none" | "weekly" | "monthly"; note: string } | null {
  const s = raw.trim().toLowerCase();
  const date = dateOf(raw);
  if (date) return { date, repeat: "none", note: "" };
  const wd = WEEKDAYS.findIndex((d) => s === `every ${d}`);
  if (wd >= 0) return { date: firstWeekday(year, wd), repeat: "weekly", note: raw.trim() };
  if (s === "weekly" || s === "every week") return { date: firstWeekday(year, 1), repeat: "weekly", note: raw.trim() };
  const bd = s.match(/^(\w+) business day (?:of the )?following month$/);
  if (bd) {
    const n = ORDINALS.indexOf(bd[1]!) + 1 || Number(bd[1]!.replace(/\D/g, "")) || 0;
    if (n > 0) return { date: businessDay(year, 1, n), repeat: "monthly", note: raw.trim() };
  }
  if (s === "monthly" || s === "every month") return { date: `${year}-01-31`, repeat: "monthly", note: raw.trim() };
  return null;
}

/* ============================================================ the plan of each row */

type Ctx = { u: StaffRecord; year: number; names: NameMatch[]; newUserIds: Map<string, string>; undo: UndoLog };
type Plan = { label: string; key: string; error: string | null; detail: [string, string][]; find: () => Found | null; differs: (f: Found) => boolean; apply: (ctx: Ctx, f: Found | null) => void };
type Found = { collection: TrackerCollection | "staff"; rec: Record<string, unknown> };

const personId = (ctx: Pick<Ctx, "names" | "newUserIds">, text: string) => {
  const m = matchOf(ctx.names, "person", text);
  if (!m) return null;
  if (m.startsWith("new:")) return ctx.newUserIds.get(m.slice(4)) ?? null;
  return db.staff.some((s) => s.id === m) ? m : null;
};
const deptId = (names: NameMatch[], text: string) => {
  const m = matchOf(names, "department", text);
  return m && store().departments.some((d) => d.id === m) ? m : null;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const pick = (rec: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.map((k) => [k, rec[k]]));

function track(ctx: Ctx, collection: TrackerCollection, rec: { id: string }, before: Record<string, unknown> | null) {
  if (before) ctx.undo.updated.push({ collection, id: rec.id, before });
  else ctx.undo.created.push({ collection, id: rec.id });
}

/** Updates a record in place, keeping what it was for Undo. */
function patch(ctx: Ctx, collection: TrackerCollection, rec: Record<string, unknown> & { id: string }, next: Record<string, unknown>) {
  track(ctx, collection, rec, pick(rec, Object.keys(next)));
  Object.assign(rec, next);
}

function buildPlan(r: RawRow, names: NameMatch[], year: number, importer: StaffRecord): Plan {
  const v = r.v;
  const t = r.target;
  const detail: [string, string][] = IMPORT_TARGETS[t].fields
    .filter((f) => !f.key.startsWith("ignored") && v[f.key] !== undefined && v[f.key] !== "")
    .map((f) => {
      const kind = (NAME_FIELDS[t] ?? []).find(([k]) => k === f.key)?.[1];
      return [f.label, kind ? matchLabel(kind, matchOf(names, kind, v[f.key]!), v[f.key]!) : v[f.key]!];
    });
  const bad = (label: string, error: string): Plan => ({ label, key: `${r.sheet}#${r.rowNo}`, error, detail, find: () => null, differs: () => false, apply: () => undefined });
  const need = (key: string) => (v[key] ?? "").trim();

  switch (t) {
    /* ---------------------------------------------------------------- users */
    case "users": {
      const name = need("name").replace(/\s+/g, " ");
      const email = need("email").toLowerCase();
      const label = name || email || "A user";
      const parts = name.split(" ");
      if (parts.length < 2) return bad(label, "Write the first and last name");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(label, "Enter a valid email address");
      const words = need("role").split(/[,;/]|\band\b/).map((w) => w.trim()).filter(Boolean);
      const roles = words.map(roleOf);
      const unknown = words.filter((_, i) => !roles[i]);
      if (!words.length) return bad(label, "Give them a role");
      if (unknown.length) return bad(label, `TKP Hub has no role called ${unknown.join(", ")}`);
      if (!allowed(importer, "people.users")) return bad(label, "Only someone who manages users can add people");
      const found = () => {
        const s = db.staff.find((x) => x.email === email);
        return s ? ({ collection: "staff", rec: s as unknown as Record<string, unknown> } as Found) : null;
      };
      return {
        label,
        key: `users:${email}`,
        error: null,
        detail,
        find: found,
        // Someone already on TKP Hub keeps their roles: an import never changes who can do what.
        differs: () => false,
        apply: (ctx, f) => {
          if (f) return;
          const res = inviteUser(ctx.u, { firstName: parts.slice(0, -1).join(" "), lastName: parts.at(-1)!, email, phone: "", roles: roles as Role[], templateIds: [], departmentId: deptId(ctx.names, need("department")), jobTitle: "", startDate: "" });
          if (res.ok) {
            ctx.newUserIds.set(email, res.body.user.id);
            ctx.undo.users.push(res.body.user.id);
          }
        },
      };
    }

    /* ---------------------------------------------------------------- facilities */
    case "facilities": {
      const name = need("name").replace(/\s+/g, " ");
      if (name.length < 2) return bad(name || "A facility", "Name the facility");
      const next = () => ({ name, type: need("type") || "Other", departmentId: deptId(names, need("department")) });
      const find = () => {
        const f = store().facilities.find((x) => x.name.toLowerCase() === name.toLowerCase());
        return f ? ({ collection: "facilities", rec: f } as Found) : null;
      };
      return {
        label: name,
        key: `facilities:${name.toLowerCase()}`,
        error: null,
        detail,
        find,
        differs: (f) => !same(pick(f.rec, ["type", "departmentId"]), pick(next(), ["type", "departmentId"])),
        apply: (ctx, f) => {
          const n = next();
          if (f) return patch(ctx, "facilities", f.rec as never, { type: n.type, departmentId: deptId(ctx.names, need("department")) });
          track(ctx, "facilities", addFacilityRecord({ ...n, departmentId: deptId(ctx.names, need("department")) }), null);
        },
      };
    }

    /* ---------------------------------------------------------------- assets */
    case "assets": {
      const tag = need("tag").toUpperCase();
      const name = need("name");
      const label = name ? `${tag} ${name}` : tag || "An asset";
      if (!tag) return bad(label, "Give the asset its tag");
      if (name.length < 2) return bad(label, "Name the asset");
      const condText = need("condition").toLowerCase();
      const condition = (condText ? (Object.keys(CONDITION_LABEL) as Condition[]).find((c) => c === condText || CONDITION_LABEL[c].toLowerCase() === condText) : "good") ?? null;
      if (!condition) return bad(label, `Condition must be ${Object.values(CONDITION_LABEL).join(", ")}`);
      const location = need("location");
      if (!location) return bad(label, "Say where the asset is");
      const loc = matchOf(names, "facility", location);
      const next = () => ({ name, condition, location: loc && loc !== "new" ? loc : location, departmentId: deptId(names, need("department")) });
      const find = () => {
        const a = store().assets.find((x) => x.tag.toUpperCase() === tag);
        return a ? ({ collection: "assets", rec: a } as Found) : null;
      };
      return {
        label,
        key: `assets:${tag}`,
        error: null,
        detail,
        find,
        differs: (f) => !same(pick(f.rec, ["name", "condition", "location", "departmentId"]), next()),
        apply: (ctx, f) => {
          const n = next();
          if (loc === "new" && !store().facilities.some((x) => x.name.toLowerCase() === location.toLowerCase())) track(ctx, "facilities", addFacilityRecord({ name: location, type: "Other", departmentId: null }), null);
          if (f) return patch(ctx, "assets", f.rec as never, n);
          const rec: AssetRecord = { id: `as-${crypto.randomUUID().slice(0, 8)}`, tag, ...n, category: "equipment", fundingSource: "", maintainedBy: "", acquiredOn: new Date().toISOString().slice(0, 10), fromOffer: null };
          store().assets.push(rec);
          track(ctx, "assets", rec, null);
        },
      };
    }

    /* ---------------------------------------------------------------- KPIs */
    case "kpis": {
      const scorecard: Scorecard | null = (() => {
        const s = norm(need("scorecard") || r.sheetName);
        if (s.startsWith("coo")) return "coo";
        if (s.startsWith("admin")) return "admin";
        if (s.startsWith("service")) return "services";
        return null;
      })();
      const kra = need("kra");
      const indicator = need("indicator");
      const quarter = Number(need("quarter").replace(/^q/i, ""));
      const label = `${kra} ${indicator}`.trim() || "An indicator";
      if (!scorecard) return bad(label, "Say whose scorecard it is: COO, Admin or Services");
      if (!kra || !indicator) return bad(label, "Every indicator needs its KRA and the indicator");
      if (![1, 2, 3, 4].includes(quarter)) return bad(label, "Quarter must be 1, 2, 3 or 4");
      const rule = KPI_RULES.find((x) => x.toLowerCase() === need("rule").toLowerCase()) as KpiRule | undefined;
      if (!rule) return bad(label, `Rule must be one of: ${KPI_RULES.join(", ")}`);
      const weight = numberOf(need("weight"));
      const numericTarget = numberOf(need("numericTarget"));
      const actual = numberOf(need("actual"));
      const override = numberOf(need("override"));
      if (weight === "bad" || numericTarget === "bad" || actual === "bad") return bad(label, "Weight, numeric target and actual must be numbers");
      if (override === "bad" || (override !== null && (override < 0 || override > 100))) return bad(label, "An approved override is a score from 0 to 100");
      const evidence = need("evidence");
      if (actual !== null && !evidence) return bad(label, "An actual needs its evidence");
      const next = { scorecard, kra, resultArea: need("resultArea"), weight, indicator, quarter: quarter as 1 | 2 | 3 | 4, target: need("target"), rule, numericTarget, actual, evidence, override, corrective: need("corrective"), source: need("source") };
      const find = () => {
        const k = store().kpis.find((x) => x.scorecard === scorecard && x.kra === kra && x.indicator.toLowerCase() === indicator.toLowerCase() && x.quarter === quarter);
        return k ? ({ collection: "kpis", rec: k } as Found) : null;
      };
      return {
        label: `${label} · Q${quarter}`,
        key: `kpis:${scorecard}:${kra}:${indicator.toLowerCase()}:${quarter}`,
        error: null,
        detail,
        find,
        differs: (f) => !same(pick(f.rec, Object.keys(next)), next),
        apply: (ctx, f) => {
          if (f) return patch(ctx, "kpis", f.rec as never, next);
          const rec = { id: `kp-${crypto.randomUUID().slice(0, 8)}`, ...next };
          store().kpis.push(rec);
          track(ctx, "kpis", rec, null);
        },
      };
    }

    /* ---------------------------------------------------------------- Process Register */
    case "processes": {
      const process = need("process");
      if (process.length < 3) return bad(process || "A process", "Name the process");
      const a = statusOf(need("approvalStatus"));
      const i = statusOf(need("implementationStatus"));
      if (a === "bad" || i === "bad") return bad(process, STATUS_HELP);
      const next = (ns: NameMatch[], ids: Ctx["newUserIds"]) => ({
        accountableId: personId({ names: ns, newUserIds: ids }, need("accountable")),
        accountableText: need("accountable"),
        approvalMonth: need("approvalMonth"),
        implementationMonth: need("implementationMonth"),
        approvalStatus: a,
        implementationStatus: i,
        evidence: need("evidence"),
      });
      const find = () => {
        const p = store().processes.find((x) => x.process.toLowerCase() === process.toLowerCase());
        return p ? ({ collection: "processes", rec: p } as Found) : null;
      };
      return {
        label: process,
        key: `processes:${process.toLowerCase()}`,
        error: null,
        detail,
        find,
        differs: (f) => !same(pick(f.rec, ["approvalMonth", "implementationMonth", "approvalStatus", "implementationStatus", "evidence", "accountableText"]), pick(next(names, new Map()), ["approvalMonth", "implementationMonth", "approvalStatus", "implementationStatus", "evidence", "accountableText"])),
        apply: (ctx, f) => {
          const n = next(ctx.names, ctx.newUserIds);
          if (f) return patch(ctx, "processes", f.rec as never, n);
          const rec = { id: `pr-${crypto.randomUUID().slice(0, 8)}`, process, ...n };
          store().processes.push(rec);
          track(ctx, "processes", rec, null);
        },
      };
    }

    /* ---------------------------------------------------------------- the tasks: weekly, monthly, January readiness */
    case "weekly":
    case "monthly":
    case "readiness": {
      const owner = need("owner");
      const goals = need(t === "readiness" ? "deliverable" : "goals");
      let due: string | null;
      let period: string;
      if (t === "weekly") {
        due = dateOf(need("due"));
        const week = need("week").replace(/^week\s*/i, "");
        period = `Week ${week}`;
        if (!week) return bad(goals || "A weekly goal", "Say which week");
      } else if (t === "monthly") {
        const m = monthIndex(need("month"));
        if (m < 0) return bad(goals || "A monthly goal", "Month must be a month's name, such as January");
        due = lastDay(year, m);
        period = `${MONTHS[m]![0]!.toUpperCase()}${MONTHS[m]!.slice(1)} ${year}`;
      } else {
        due = dateOf(need("due"));
        period = "January readiness";
      }
      const label = `${period} · ${owner || "No owner"}`;
      if (!owner) return bad(label, "Say who owns it");
      if (!goals) return bad(label, t === "readiness" ? "Write the deliverable" : "Write the goals");
      if (!due) return bad(label, t === "weekly" ? "Friday due must be a date, such as 2027-01-01" : "Due must be a date, such as 2027-01-31");
      const st = statusOf(need("status"));
      if (st === "bad") return bad(label, STATUS_HELP);
      const kind = t as TrackerKind;
      const tracker: TaskTracker = { kind, period, owner, goals, results: need("results"), trackStatus: st, evidence: need("evidence"), nextAction: need("nextAction") };
      const title = goals.length > 120 ? `${goals.slice(0, 117)}…` : goals;
      const find = () => {
        const e = store().entries.find((x) => x.tracker && x.tracker.kind === kind && x.tracker.period === period && x.tracker.owner.toLowerCase() === owner.toLowerCase() && (kind !== "readiness" || x.tracker.goals.toLowerCase() === goals.toLowerCase()));
        return e ? ({ collection: "entries", rec: e } as Found) : null;
      };
      const startsAt = at5pm(due);
      return {
        label: `${label} · ${title}`,
        key: `${kind}:${period}:${owner.toLowerCase()}${kind === "readiness" ? `:${goals.toLowerCase()}` : ""}`,
        error: null,
        detail: [["Kind", TRACKER_LABEL[kind]], ...detail],
        find,
        differs: (f) => !same(f.rec.tracker, tracker) || f.rec.startsAt !== startsAt,
        apply: (ctx, f) => {
          const assigneeId = personId(ctx, owner);
          const departmentId = assigneeId ? (db.staff.find((s) => s.id === assigneeId)?.departmentId ?? null) : null;
          const status = st === "complete" ? "done" : "open";
          if (f) return patch(ctx, "entries", f.rec as never, { title, tracker, startsAt, assigneeId, status, doneAt: status === "done" ? ((f.rec.doneAt as string | null) ?? new Date().toISOString()) : null });
          const rec: EntryRecord = {
            id: `ce-${crypto.randomUUID().slice(0, 8)}`,
            kind: "task",
            title,
            notes: [tracker.results && `Results: ${tracker.results}`, tracker.nextAction && `Next action: ${tracker.nextAction}`].filter(Boolean).join("\n"),
            startsAt,
            allDay: true,
            assigneeId,
            departmentId,
            reminders: [1440],
            repeat: "none",
            status,
            doneAt: status === "done" ? new Date().toISOString() : null,
            approvedById: null,
            createdById: ctx.u.id,
            source: "tasks",
            tracker,
          };
          store().entries.push(rec);
          track(ctx, "entries", rec, null);
        },
      };
    }

    /* ---------------------------------------------------------------- Key dates */
    case "keyDates": {
      const what = need("deliverable");
      const when = whenOf(need("when"), year);
      const label = `${need("when")} · ${what}`;
      if (!what) return bad(label, "Write the deliverable");
      if (!when) return bad(label, "Date / cadence must be a date (2027-01-31) or a repeat such as Every Friday");
      const startsAt = at5pm(when.date);
      const find = () => {
        const e = store().entries.find((x) => x.kind === "deadline" && x.title.toLowerCase() === what.toLowerCase() && (when.repeat !== "none" ? x.repeat === when.repeat : x.startsAt === startsAt));
        return e ? ({ collection: "entries", rec: e } as Found) : null;
      };
      return {
        label,
        key: `keyDates:${what.toLowerCase()}:${when.repeat}:${when.repeat === "none" ? when.date : ""}`,
        error: null,
        detail: [...detail, ["On the calendar", when.repeat === "none" ? fmtDate(when.date) : `${when.note}, from ${fmtDate(when.date)}`]],
        find,
        differs: (f) => f.rec.startsAt !== startsAt || f.rec.repeat !== when.repeat,
        apply: (ctx, f) => {
          if (f) return patch(ctx, "entries", f.rec as never, { startsAt, repeat: when.repeat });
          const rec: EntryRecord = { id: `ce-${crypto.randomUUID().slice(0, 8)}`, kind: "deadline", title: what, notes: when.note ? `Key date: ${when.note}` : "Key date", startsAt, allDay: true, assigneeId: null, departmentId: null, reminders: [10080, 1440], repeat: when.repeat, status: "open", doneAt: null, approvedById: null, createdById: ctx.u.id, source: "calendar" };
          store().entries.push(rec);
          track(ctx, "entries", rec, null);
        },
      };
    }

    /* ---------------------------------------------------------------- Operational checks */
    case "opChecks": {
      const due = dateOf(need("due"));
      const category = need("category");
      const check = need("check");
      const label = `${need("due")} · ${category}`;
      if (!due) return bad(label, "Due date must be a date, such as 2027-01-04");
      if (!category || !check) return bad(label, "Every check needs its category and what to check");
      const st = statusOf(need("status"));
      if (st === "bad") return bad(label, STATUS_HELP);
      const completedOn = need("completedOn") ? dateOf(need("completedOn")) : null;
      if (need("completedOn") && !completedOn) return bad(label, "Actual completion must be a date");
      // Asset register and Audit readiness rows are asset checks to run on the day: they go to the Asset Register.
      if (/^(asset register|audit readiness)$/i.test(category)) {
        const name = `${category} check, ${fmtDate(due)}`;
        const find = () => {
          const s = store().scheduledChecks.find((x) => x.due === due && x.category.toLowerCase() === category.toLowerCase());
          return s ? ({ collection: "scheduledChecks", rec: s } as Found) : null;
        };
        return {
          label: `${label} · scheduled asset check`,
          key: `scheduled:${category.toLowerCase()}:${due}`,
          error: null,
          detail: [...detail, ["Goes to", "Asset Register › Asset check (scheduled), and the TKP 360 Calendar"]],
          find,
          differs: (f) => f.rec.team !== need("team"),
          apply: (ctx, f) => {
            if (f) return patch(ctx, "scheduledChecks", f.rec as never, { team: need("team") });
            const entry: EntryRecord = { id: `ce-${crypto.randomUUID().slice(0, 8)}`, kind: "deadline", title: `Asset check due: ${name}`, notes: check, startsAt: at5pm(due), allDay: true, assigneeId: null, departmentId: "d-facilities", reminders: [10080, 1440], repeat: "none", status: "open", doneAt: null, approvedById: null, createdById: ctx.u.id, source: "calendar" };
            store().entries.push(entry);
            track(ctx, "entries", entry, null);
            const rec = { id: `sc-${crypto.randomUUID().slice(0, 8)}`, name, due, category, team: need("team"), auditId: null, entryId: entry.id };
            store().scheduledChecks.push(rec);
            track(ctx, "scheduledChecks", rec, null);
          },
        };
      }
      const next = { dueDate: due, category, check, deadline: need("deadline"), team: need("team"), status: st, completedOn, evidence: need("evidence"), verifiedBy: need("verifiedBy") };
      const find = () => {
        const c = store().opChecks.find((x) => x.dueDate === due && x.category.toLowerCase() === category.toLowerCase() && x.check.toLowerCase() === check.toLowerCase());
        return c ? ({ collection: "opChecks", rec: c } as Found) : null;
      };
      return {
        label: `${label} · ${check.length > 70 ? `${check.slice(0, 67)}…` : check}`,
        key: `opChecks:${due}:${category.toLowerCase()}:${check.toLowerCase()}`,
        error: null,
        detail,
        find,
        differs: (f) => !same(pick(f.rec, Object.keys(next)), next),
        apply: (ctx, f) => {
          if (f) return patch(ctx, "opChecks", f.rec as never, next);
          const rec = { id: `oc-${crypto.randomUUID().slice(0, 8)}`, ...next };
          store().opChecks.push(rec);
          track(ctx, "opChecks", rec, null);
        },
      };
    }

    /* ---------------------------------------------------------------- Action log */
    case "actions": {
      const issue = need("issue");
      const ref = need("ref");
      const label = `${ref ? `#${ref} ` : ""}${issue}`;
      if (issue.length < 3) return bad(label || "An action", "Describe the issue or risk");
      const due = need("due") ? dateOf(need("due")) : null;
      if (need("due") && !due) return bad(label, "Due must be a date");
      const st = statusOf(need("status"));
      if (st === "bad") return bad(label, STATUS_HELP);
      const next = (ns: NameMatch[], ids: Ctx["newUserIds"]) => ({ ownerId: personId({ names: ns, newUserIds: ids }, need("owner")), ownerText: need("owner"), issue, rootCause: need("rootCause"), corrective: need("corrective"), due, status: st, evidence: need("evidence") });
      const find = () => {
        const a = ref ? store().actions.find((x) => x.ref === ref) : store().actions.find((x) => x.issue.toLowerCase() === issue.toLowerCase());
        return a ? ({ collection: "actions", rec: a } as Found) : null;
      };
      const keys = ["ownerText", "issue", "rootCause", "corrective", "due", "status", "evidence"];
      return {
        label,
        key: ref ? `actions:${ref}` : `actions:${issue.toLowerCase()}`,
        error: null,
        detail,
        find,
        differs: (f) => !same(pick(f.rec, keys), pick(next(names, new Map()), keys)),
        apply: (ctx, f) => {
          const n = next(ctx.names, ctx.newUserIds);
          if (f) return patch(ctx, "actions", f.rec as never, n);
          const r2 = ref || String(store().seqAction + 1);
          if (/^\d+$/.test(r2)) store().seqAction = Math.max(store().seqAction, Number(r2));
          const rec = { id: `ac-${crypto.randomUUID().slice(0, 8)}`, ref: r2, ...n };
          store().actions.push(rec);
          track(ctx, "actions", rec, null);
        },
      };
    }

    /* ---------------------------------------------------------------- Monitoring */
    case "monitoring": {
      const ref = need("ref");
      const trackable = need("trackable");
      const label = `${ref} · ${trackable}`;
      const cadence: Cadence | null = parseCadence(need("cadence")) ?? parseCadence(r.sheetName);
      if (!cadence) return bad(label, "Say the cadence: Daily, Weekly, Monthly, Quarterly, SLA, Annual milestone, Annual total, Compliance or Major event");
      if (!ref || !trackable) return bad(label, "Every item needs its ID and what is tracked");
      const st = statusOf(need("status"));
      if (st === "bad") return bad(label, STATUS_HELP);
      const next = (ns: NameMatch[], ids: Ctx["newUserIds"]) => ({ cadence, ownerId: personId({ names: ns, newUserIds: ids }, need("owner")), ownerText: need("owner"), trackable, standard: need("standard"), source: need("source"), status: st, actual: need("actual"), evidence: need("evidence"), corrective: need("corrective") });
      const keys = ["cadence", "ownerText", "trackable", "standard", "source", "status", "actual", "evidence", "corrective"];
      const find = () => {
        const m = store().monitoring.find((x) => x.ref === ref);
        return m ? ({ collection: "monitoring", rec: m } as Found) : null;
      };
      return {
        label,
        key: `monitoring:${ref}`,
        error: null,
        detail: [["Cadence", cadence], ...detail.filter(([k]) => k !== "Cadence")],
        find,
        differs: (f) => !same(pick(f.rec, keys), pick(next(names, new Map()), keys)),
        apply: (ctx, f) => {
          const n = next(ctx.names, ctx.newUserIds);
          if (f) return patch(ctx, "monitoring", f.rec as never, n);
          const rec = { id: `mo-${crypto.randomUUID().slice(0, 8)}`, ref, ...n };
          store().monitoring.push(rec);
          track(ctx, "monitoring", rec, null);
        },
      };
    }

    /* ---------------------------------------------------------------- Asset check results */
    case "assetChecks": {
      const checkName = need("checkName");
      const tag = need("tag").toUpperCase();
      const label = `${checkName} · ${tag}`;
      if (checkName.length < 3) return bad(label, "Name the check these results belong to");
      const res = need("result").toLowerCase();
      const result = (Object.keys(CHECK_LABEL) as CheckResult[]).find((k) => k === res || CHECK_LABEL[k].toLowerCase() === res || (k === "found" && ["ok", "present", "found as recorded"].includes(res)) || (k === "missing" && res === "not found") || (k === "other" && res === "others"));
      if (!result) return bad(label, "Result must be Found, Damaged, Missing or Other");
      const note = need("notes");
      if (result !== "found" && note.length < 3) return bad(label, result === "other" ? "Say what was found in Notes" : "Add a short note: what's wrong, or where it was last seen");
      const recordedAt = need("recordedAt") ? dateOf(need("recordedAt")) : new Date().toISOString().slice(0, 10);
      if (!recordedAt) return bad(label, "Recorded at must be a date");
      const asset = store().assets.find((a) => a.tag.toUpperCase() === tag);
      // An asset from the same file is made first (Assets are imported before checks).
      const assetLater = !asset;
      const findAudit = () => store().audits.find((a) => a.name.toLowerCase() === checkName.toLowerCase());
      const find = () => {
        const a = findAudit();
        const as = store().assets.find((x) => x.tag.toUpperCase() === tag);
        const c = a && as ? a.checks.find((k) => k.assetId === as.id) : undefined;
        return a && c ? ({ collection: "audits", rec: a as unknown as Record<string, unknown> } as Found) : null;
      };
      return {
        label,
        key: `assetChecks:${checkName.toLowerCase()}:${tag}`,
        error: null,
        detail: assetLater ? [...detail, ["Asset", "Added by this import (Assets come first)"]] : detail,
        find,
        differs: (f) => {
          const as = store().assets.find((x) => x.tag.toUpperCase() === tag);
          const c = (f.rec as unknown as AuditRecord).checks.find((k) => k.assetId === as?.id);
          return !c || c.result !== result || c.note !== note;
        },
        apply: (ctx, f) => {
          const as = store().assets.find((x) => x.tag.toUpperCase() === tag);
          if (!as) return;
          const byId = personId(ctx, need("checkedBy")) ?? ctx.u.id;
          const atIso = at5pm(recordedAt);
          let a = (f?.rec as unknown as AuditRecord | undefined) ?? findAudit();
          if (!a) {
            a = { id: `au-${crypto.randomUUID().slice(0, 8)}`, name: checkName, deadline: recordedAt, startedById: ctx.u.id, startedAt: atIso, closedAt: atIso, deadlineEntryId: null, checks: [] };
            store().audits.push(a);
            track(ctx, "audits", a, null);
          } else if (!ctx.undo.created.some((c) => c.id === a!.id) && !ctx.undo.updated.some((c) => c.id === a!.id)) {
            track(ctx, "audits", a, { checks: a.checks.map((c) => ({ ...c })), deadline: a.deadline, startedAt: a.startedAt, closedAt: a.closedAt });
          }
          a.checks = [...a.checks.filter((c) => c.assetId !== as.id), { assetId: as.id, result, note, byId, at: atIso }];
          if (a.closedAt && recordedAt > a.deadline) Object.assign(a, { deadline: recordedAt, closedAt: atIso });
          if (atIso < a.startedAt) a.startedAt = atIso;
        },
      };
    }
  }
}

/* ============================================================ preview */

type Built = { row: RawRow; plan: Plan; status: RowStatus; message: string; found: Found | null };

function build(rec: MgtImportRecord, importer: StaffRecord): Built[] {
  const rows = rowsOf(rec.raw, rec.plans);
  const seen = new Map<string, number>();
  const tagsInFile = new Set(rows.filter((r) => r.target === "assets").map((r) => (r.v.tag ?? "").toUpperCase()));
  const out: Built[] = [];
  for (const target of IMPORT_ORDER)
    for (const row of rows.filter((r) => r.target === target)) {
      const plan = buildPlan(row, rec.names, rec.year, importer);
      let error = plan.error;
      if (!error && target === "assetChecks") {
        const tag = (row.v.tag ?? "").toUpperCase();
        if (!store().assets.some((a) => a.tag.toUpperCase() === tag) && !tagsInFile.has(tag)) error = `No asset has the tag ${tag}. Add it on Assets first`;
      }
      if (!error) {
        const dupe = seen.get(plan.key);
        if (dupe !== undefined) error = `Same as row ${dupe} of this sheet`;
        else seen.set(plan.key, row.rowNo);
      }
      if (error) {
        out.push({ row, plan, status: "error", message: error, found: null });
        continue;
      }
      const found = plan.find();
      const status: RowStatus = !found ? "new" : plan.differs(found) ? "update" : "same";
      out.push({ row, plan, status, found, message: status === "new" ? "New" : status === "update" ? "Updates what is in TKP Hub" : "Already in TKP Hub, unchanged" });
    }
  return out;
}

const zero = (): ImportCountsByStatus => ({ new: 0, update: 0, same: 0, error: 0 });

const undoUntil = (r: MgtImportRecord) => (r.importedAt ? new Date(Date.parse(r.importedAt) + UNDO_DAYS * DAY).toISOString() : null);
const canUndo = (r: MgtImportRecord, u: StaffRecord) => r.status === "imported" && !!r.importedAt && Date.now() < Date.parse(r.importedAt) + UNDO_DAYS * DAY && allowed(u, "mgt.import");

function toJob(r: MgtImportRecord, u: StaffRecord): MgtImportJob {
  const built = r.status === "review" ? build(r, u) : [];
  const counts = zero();
  const byTarget = new Map<ImportTarget, ImportCountsByStatus>();
  const rows: PreviewRow[] = built.map((b) => {
    counts[b.status]++;
    const c = byTarget.get(b.row.target) ?? zero();
    c[b.status]++;
    byTarget.set(b.row.target, c);
    return { id: `${b.row.sheet}#${b.row.rowNo}`, sheet: b.row.sheet, rowNo: b.row.rowNo, target: b.row.target, label: b.plan.label, status: b.status, message: b.message, detail: b.plan.detail };
  });
  return {
    id: r.id,
    fileName: r.fileName,
    fileSize: r.fileSize,
    status: r.status,
    createdAt: r.createdAt,
    createdBy: nameOf(r.byId) ?? "—",
    importedAt: r.importedAt,
    undoneAt: r.undoneAt,
    undoUntil: undoUntil(r),
    year: r.year,
    sheets: r.plans,
    names: r.names,
    rows,
    counts,
    byTarget: IMPORT_ORDER.filter((t) => byTarget.has(t)).map((t) => ({ target: t, counts: byTarget.get(t)! })),
    result: r.result,
    canUndo: canUndo(r, u),
    options:
      r.status === "review"
        ? {
            people: db.staff.filter((s) => s.isActive && !(s.roles.length === 1 && (s.roles[0] === "tkp_member" || s.roles[0] === "hop_member"))).map((s) => ({ id: s.id, name: s.fullName })).sort((a, b) => a.name.localeCompare(b.name)),
            departments: store().departments.filter((d) => d.status === "active").map((d) => ({ id: d.id, name: d.name })),
            facilities: store().facilities.map((f) => f.name).sort(),
            newUsers: rowsOf(r.raw, r.plans).filter((x) => x.target === "users" && x.v.email && !db.staff.some((s) => s.email === x.v.email!.toLowerCase())).map((x) => ({ value: `new:${x.v.email!.toLowerCase()}`, label: `${x.v.name || x.v.email} (new user)` })),
          }
        : { people: [], departments: [], facilities: [], newUsers: [] },
  };
}

const toListItem = (r: MgtImportRecord, u: StaffRecord): MgtImportListItem => {
  const j = toJob({ ...r, status: r.status === "review" ? "review" : r.status }, u);
  return { id: j.id, fileName: j.fileName, status: j.status, createdAt: j.createdAt, createdBy: j.createdBy, importedAt: j.importedAt, undoUntil: j.undoUntil, canUndo: j.canUndo, counts: j.counts, result: j.result };
};

/* ============================================================ the API */

export function listMgtImports(u: StaffRecord): Result<{ items: MgtImportListItem[] }> {
  if (!allowed(u, "mgt.import")) return no(403, "FORBIDDEN", FORBIDDEN);
  return ok({ items: store().imports.filter((r) => r.status !== "discarded").sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((r) => toListItem(r, u)) });
}

export function analyseMgtImport(u: StaffRecord, f: { fileName: string; fileSize: number; sheets: RawSheet[] | null; parseError?: string }): Result<MgtImportJob> {
  if (!allowed(u, "mgt.import")) return no(403, "FORBIDDEN", FORBIDDEN);
  if (!f.fileName) return no(422, "VALIDATION_FAILED", "Choose the file to import.", { file: ["Choose a file"] });
  if (!/\.(xlsx|csv)$/i.test(f.fileName)) return no(422, "VALIDATION_FAILED", "Upload the tracker as .xlsx, or one sheet as .csv.", { file: ["Use .xlsx or .csv"] });
  if (f.fileSize > MGT_IMPORT_MAX_BYTES) return no(422, "VALIDATION_FAILED", "The file is over 10 MB.", { file: ["Over 10 MB"] });
  if (!f.sheets) return no(422, "VALIDATION_FAILED", "TKP Hub couldn't read this file. Save it again from Excel as .xlsx and retry.", { file: [f.parseError ?? "Unreadable"] });
  const plans = f.sheets.map((s) => planSheet(s));
  if (!plans.some((p) => p.target)) return no(422, "VALIDATION_FAILED", "None of the sheets match the tracker's columns. Download a template to see the column names.", { file: ["No sheet to import"] });
  const rec: MgtImportRecord = { id: `mi-${crypto.randomUUID().slice(0, 8)}`, fileName: f.fileName, fileSize: f.fileSize, byId: u.id, createdAt: new Date().toISOString(), status: "review", year: yearOf(f.sheets), raw: f.sheets, plans, names: [], importedAt: null, undoneAt: null, result: null, undo: null };
  rec.names = collectNames(rowsOf(rec.raw, rec.plans), []);
  store().imports.push(rec);
  audit(u.id, "mgt.import.upload", rec.id, { after: { file: f.fileName, sheets: plans.filter((p) => p.target).length } });
  return ok(toJob(rec, u), 201);
}

const findImport = (id: string) => store().imports.find((r) => r.id === id && r.status !== "discarded");

export function getMgtImport(u: StaffRecord, id: string): Result<MgtImportJob> {
  if (!allowed(u, "mgt.import")) return no(403, "FORBIDDEN", FORBIDDEN);
  const r = findImport(id);
  if (!r) return no(404, "NOT_FOUND", "That import isn't here any more.");
  return ok(toJob(r, u));
}

/** Change where a sheet goes (or leave it out), what a name matches, or the tracker's year. */
export function patchMgtImport(u: StaffRecord, id: string, b: MgtImportPatch): Result<MgtImportJob> {
  if (!allowed(u, "mgt.import")) return no(403, "FORBIDDEN", FORBIDDEN);
  const r = findImport(id);
  if (!r) return no(404, "NOT_FOUND", "That import isn't here any more.");
  if (r.status !== "review") return no(409, "DONE", "This import has already run.");
  if (b.year !== undefined) {
    if (!Number.isInteger(b.year) || b.year < 2020 || b.year > 2100) return no(422, "VALIDATION_FAILED", "Enter the tracker's year, such as 2027.", { year: ["Enter a year"] });
    r.year = b.year;
  }
  for (const s of b.sheets ?? []) {
    const raw = r.raw.find((x) => x.name === s.sheet);
    if (!raw) continue;
    if (s.target !== null && !(s.target in IMPORT_TARGETS)) return no(422, "VALIDATION_FAILED", "Choose what the sheet holds.");
    r.plans = r.plans.map((p) => (p.sheet === s.sheet ? planSheet(raw, s.target) : p));
  }
  for (const n of b.names ?? []) {
    const have = r.names.find((x) => nameKey(x.kind, x.text) === nameKey(n.kind, n.text));
    if (!have) continue;
    if (n.match !== null) {
      const okMatch =
        n.kind === "department" ? store().departments.some((d) => d.id === n.match) : n.kind === "facility" ? n.match === "new" || store().facilities.some((f) => f.name === n.match) : db.staff.some((s) => s.id === n.match) || (n.match.startsWith("new:") && r.names.length > 0);
      if (!okMatch) return no(422, "VALIDATION_FAILED", `Choose what ${n.text} is.`);
    }
    Object.assign(have, { match: n.match, suggested: false });
  }
  r.names = collectNames(rowsOf(r.raw, r.plans), r.names);
  return ok(toJob(r, u));
}

/** Runs the rows in the suggested order. Rows with a problem are left out; everything else goes in. */
export function commitMgtImport(u: StaffRecord, id: string): Result<MgtImportJob> {
  if (!allowed(u, "mgt.import")) return no(403, "FORBIDDEN", FORBIDDEN);
  const r = findImport(id);
  if (!r) return no(404, "NOT_FOUND", "That import isn't here any more.");
  if (r.status !== "review") return no(409, "DONE", "This import has already run.");
  const built = build(r, u);
  if (!built.some((b) => b.status === "new" || b.status === "update")) return no(422, "NOTHING", "There is nothing new to import: every row is already in TKP Hub or has a problem.");
  const ctx: Ctx = { u, year: r.year, names: r.names, newUserIds: new Map(), undo: { created: [], updated: [], users: [] } };
  const byTarget = new Map<ImportTarget, { created: number; updated: number }>();
  let created = 0;
  let updated = 0;
  // Re-plan each step after the one before, so tasks see the people and checks see the assets just added.
  for (const target of IMPORT_ORDER) {
    const step = target === "assetChecks" ? build(r, u).filter((b) => b.row.target === target) : built.filter((b) => b.row.target === target);
    for (const b of step) {
      if (b.status !== "new" && b.status !== "update") continue;
      const found = b.plan.find();
      b.plan.apply(ctx, found);
      const c = byTarget.get(target) ?? { created: 0, updated: 0 };
      if (found) {
        c.updated++;
        updated++;
      } else {
        c.created++;
        created++;
      }
      byTarget.set(target, c);
    }
  }
  const counts = built.reduce((a, b) => ({ ...a, [b.status]: a[b.status] + 1 }), zero());
  r.status = "imported";
  r.importedAt = new Date().toISOString();
  r.undo = ctx.undo;
  r.result = { created, updated, skipped: counts.same, problems: counts.error, byTarget: IMPORT_ORDER.filter((t) => byTarget.has(t)).map((t) => ({ target: t, ...byTarget.get(t)! })) };
  r.raw = [];
  audit(u.id, "mgt.import.commit", r.id, { after: { file: r.fileName, created, updated } });
  return ok(toJob(r, u));
}

/** Takes the import back out: what it added is removed, what it changed goes back. People it invited who haven't signed in are removed. */
export function undoMgtImport(u: StaffRecord, id: string): Result<MgtImportJob> {
  if (!allowed(u, "mgt.import")) return no(403, "FORBIDDEN", FORBIDDEN);
  const r = findImport(id);
  if (!r) return no(404, "NOT_FOUND", "That import isn't here any more.");
  if (!canUndo(r, u) || !r.undo) return no(409, "TOO_LATE", `An import can be undone for ${UNDO_DAYS} days after it ran.`);
  const coll = (c: TrackerCollection) => store()[c] as unknown as { id?: string }[];
  for (const c of [...r.undo.created].reverse()) {
    if (c.collection === "places") continue;
    if (c.collection === "facilities") {
      const f = store().facilities.find((x) => x.id === c.id);
      if (f && !store().facilities.some((x) => x.id !== c.id && x.name === f.name)) store().places = store().places.filter((p) => p !== f.name);
    }
    (store() as unknown as Record<string, { id: string }[]>)[c.collection] = coll(c.collection).filter((x) => x.id !== c.id) as { id: string }[];
  }
  for (const c of [...r.undo.updated].reverse()) {
    const rec = coll(c.collection).find((x) => x.id === c.id);
    if (rec) Object.assign(rec, c.before);
  }
  let kept = 0;
  for (const id2 of r.undo.users) {
    const s = db.staff.find((x) => x.id === id2);
    if (!s) continue;
    if (s.lastSignInAt) kept++;
    else db.staff = db.staff.filter((x) => x.id !== id2);
  }
  r.status = "undone";
  r.undoneAt = new Date().toISOString();
  audit(u.id, "mgt.import.undo", r.id, { after: { file: r.fileName, keptUsers: kept } });
  return ok(toJob(r, u));
}

export function discardMgtImport(u: StaffRecord, id: string): Result<{ discarded: true }> {
  if (!allowed(u, "mgt.import")) return no(403, "FORBIDDEN", FORBIDDEN);
  const r = findImport(id);
  if (!r) return no(404, "NOT_FOUND", "That import isn't here any more.");
  if (r.status !== "review") return no(409, "DONE", "This import has already run. Undo it instead.");
  r.status = "discarded";
  r.raw = [];
  audit(u.id, "mgt.import.discard", r.id, { before: { file: r.fileName } });
  return ok({ discarded: true });
}
