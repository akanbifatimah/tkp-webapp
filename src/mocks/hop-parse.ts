/**
 * Parser rules for programme imports (PRD §5.9, "Import rules for the 168HOP
 * workbook and the template"). Each rule is a small pure function with its own
 * unit test in hop-parse.test.ts, using fictional fixtures.
 */
import type { SheetRole } from "@/features/events/import-types";

export type Level = "error" | "warning" | "info";
export type Issue = { level: Level; text: string };

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
export const pad = (n: number) => String(n).padStart(2, "0");

/* ------------------------------------------------------------ sheets (rule: Sheets) */

export const normHeader = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Suggest what a sheet holds from its name and header row, with a confidence from 0 to 1. */
export function detectSheet(name: string, headers: string[]): { role: SheetRole; confidence: number; note: string | null } {
  const n = normHeader(name);
  const h = headers.map(normHeader);
  const has = (re: RegExp) => h.some((x) => re.test(x));
  if (/read ?me/.test(n)) return { role: "readme", confidence: 1, note: null };
  if (/lookup/.test(n)) return { role: "lookups", confidence: 1, note: null };
  if (/honorarium/.test(n) || (has(/honorarium/) && h.length <= 3)) return { role: "honorarium", confidence: 0.9, note: null };
  if (/band|formation/.test(n) || (has(/piano|drums|bass/) && !has(/^time$/))) return { role: "band", confidence: /band|formation/.test(n) && has(/piano|drums|bass|band/) ? 0.95 : 0.7, note: null };
  if (/cover|shift|duty/.test(n) && has(/role|name/)) return { role: "cover", confidence: 0.9, note: null };
  if (/comprehensive/.test(n)) return { role: "directory", confidence: 0.5, note: "A sheet named like Comprehensive List: confirm with the team what it holds (PRD 8.4)." };
  if (/contact|directory|people/.test(n) || (has(/^name$/) && has(/email|phone|cell/) && !has(/time|start/))) return { role: "directory", confidence: 0.8, note: null };
  if (has(/^time$/) && has(/minister/)) return { role: "schedule", confidence: /schedule|programme|program|168|hop/.test(n) ? 0.98 : 0.85, note: null };
  if (has(/^date$/) && has(/^start/)) return { role: "schedule", confidence: 0.95, note: null };
  if (/schedule|programme|program/.test(n)) return { role: "schedule", confidence: 0.6, note: null };
  return { role: "skip", confidence: 0.4, note: "Not recognised. Skipped unless you choose what it holds." };
}

/* ------------------------------------------------------------ title, banner and day header rows */

export const filled = (row: string[]) => row.filter((c) => c.trim() !== "");

/** A row with only a month name, like the workbook's yellow "DEC" row. */
export function isMonthBanner(row: string[]): boolean {
  const f = filled(row);
  return f.length === 1 && MONTHS.some((m) => m.startsWith(f[0]!.trim().toLowerCase().replace(/\.$/, "")) && f[0]!.trim().length >= 3);
}

/** A year in a title row such as "168 HOURS OF PRAISE 2025 SCHEDULE" is kept as a hint. */
export const yearHint = (text: string): number | null => {
  const m = text.match(/\b(20\d{2})\b/);
  return m ? Number(m[1]) : null;
};

export type DayHeader = { month: number; day: number; year: number | null; weekday: number | null };

/** "THURSDAY 24TH DECEMBER", "Thu, Dec 24 2026", "24 December": a weekday, a day number with an optional ordinal, a month and an optional year. */
export function parseDayHeader(text: string): DayHeader | null {
  const t = text.toLowerCase().replace(/[,.]/g, " ");
  const words = t.split(/\s+/).filter(Boolean);
  let month = -1;
  let weekday: number | null = null;
  for (const w of words) {
    const mi = MONTHS.findIndex((m) => w.length >= 3 && m.startsWith(w));
    if (mi >= 0 && month < 0) month = mi;
    const wi = WEEKDAYS.findIndex((d) => w.length >= 3 && d.startsWith(w));
    if (wi >= 0 && weekday === null) weekday = wi;
  }
  const d = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/);
  if (month < 0 || !d) return null;
  // Nothing else allowed but words for the weekday and month, the day, ordinals and a year.
  const rest = words.filter((w) => !/^\d{1,2}(st|nd|rd|th)?$/.test(w) && !/^20\d{2}$/.test(w) && !MONTHS.some((m) => w.length >= 3 && m.startsWith(w)) && !WEEKDAYS.some((x) => w.length >= 3 && x.startsWith(w)));
  if (rest.length) return null;
  const day = Number(d[1]);
  if (day < 1 || day > 31) return null;
  return { month: month + 1, day, year: yearHint(t), weekday };
}

/** The weekday a header names must match its date. */
export function weekdayMismatch(h: DayHeader, year: number): string | null {
  if (h.weekday === null) return null;
  const real = new Date(Date.UTC(year, h.month - 1, h.day)).getUTCDay();
  if (real === h.weekday) return null;
  const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
  return `The header says ${cap(WEEKDAYS[h.weekday]!)}, but ${cap(MONTHS[h.month - 1]!)} ${h.day}, ${year} is a ${cap(WEEKDAYS[real]!)}.`;
}

/* ------------------------------------------------------------ time cells */

export type TimeRange = { start: number; end: number; nextDay: boolean; issues: Issue[] };

const SIDE = /^(?:(\d{1,2})(?::?(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*(noon|midnight|mid-night|mn)?|(noon|midnight|mid-night))$/;

function side(raw: string): { h: number; m: number; ap: "am" | "pm" | null; word: "noon" | "midnight" | null } | null {
  const s = raw.trim().toLowerCase();
  const x = s.match(SIDE);
  if (!x) return null;
  const wordRaw = x[4] ?? x[5] ?? null;
  const word = wordRaw ? (wordRaw.startsWith("noon") ? "noon" : "midnight") : null;
  if (!x[1]) return { h: word === "noon" ? 12 : 0, m: 0, ap: null, word };
  const h = Number(x[1]);
  const m = Number(x[2] ?? 0);
  if (m > 59 || h > 24) return null;
  const ap = x[3] ? (x[3].startsWith("a") ? "am" : "pm") : null;
  return { h, m, ap, word };
}

const minutesOf = (p: NonNullable<ReturnType<typeof side>>, fallbackAp: "am" | "pm" | null): number => {
  if (p.word === "noon") return 12 * 60;
  if (p.word === "midnight") return 0;
  const ap = p.ap ?? fallbackAp;
  if (!ap) return (p.h % 24) * 60 + p.m;
  const h = (p.h % 12) + (ap === "pm" ? 12 : 0);
  return h * 60 + p.m;
};

/**
 * "7pm-8pm", "7pm - 8pm", "7 PM to 8 PM", "11pm-12midnight", "12am-1am",
 * "12noon - 1pm" and 24-hour forms like "19:00-20:00". Midnight is 00:00 and
 * noon 12:00. If the end isn't after the start, the end is on the next day.
 */
export function parseTimeRange(text: string): TimeRange | null {
  const t = text.trim().toLowerCase().replace(/[–—]/g, "-").replace(/\s+to\s+/g, "-").replace(/\s*-\s*/g, "-");
  const parts = t.split("-").filter(Boolean);
  // "12-mid-night" style splits: join a dangling "mid" back on
  if (parts.length === 3 && parts[1]!.endsWith("mid") && parts[2] === "night") parts.splice(1, 2, `${parts[1]}night`);
  if (parts.length !== 2) return null;
  const a = side(parts[0]!);
  const b = side(parts[1]!);
  if (!a || !b) return null;
  const issues: Issue[] = [];
  // "7-8pm": the start borrows the end's am or pm.
  const start = minutesOf(a, a.ap ?? (a.word ? null : b.ap));
  const end = minutesOf(b, b.ap ?? (b.word ? null : a.ap));
  for (const p of [a, b]) if (p.h === 12 && p.ap && !p.word) issues.push({ level: "warning", text: `"12${p.ap}" is easy to mix up: check it means ${p.ap === "am" ? "midnight" : "noon"}.` });
  return { start, end, nextDay: end <= start, issues };
}

export const hhmm = (min: number) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;

/* ------------------------------------------------------------ minister cells */

export const TITLES: Record<string, string> = {
  pastor: "Pastor",
  pst: "Pastor",
  pas: "Pastor",
  past: "Pastor",
  ptr: "Pastor",
  minister: "Minister",
  min: "Minister",
  minster: "Minister",
  rev: "Rev",
  revd: "Rev",
  reverend: "Rev",
  dr: "Dr",
  doc: "Dr",
  prof: "Prof",
  professor: "Prof",
  bishop: "Bishop",
  bp: "Bishop",
  evang: "Evangelist",
  evangelist: "Evangelist",
  deacon: "Deacon",
  dcn: "Deacon",
  deaconess: "Deaconess",
  dcns: "Deaconess",
  bro: "Bro",
  brother: "Bro",
  sis: "Sis",
  sister: "Sis",
};

/** "Pst. Grace Eze" → { title: "Pastor", name: "Grace Eze" }. */
export function splitTitle(raw: string): { title: string; name: string } {
  let name = raw.trim();
  const titles: string[] = [];
  for (;;) {
    const m = name.match(/^([A-Za-z]+)\.?\s+(.+)$/);
    const t = m ? TITLES[m[1]!.toLowerCase()] : undefined;
    if (!m || !t) break;
    titles.push(t);
    name = m[2]!.trim();
  }
  return { title: titles.join(" "), name };
}

export type MinisterCell = {
  people: { title: string; name: string }[];
  label: string | null;
  title: string | null;
  marker: boolean;
  status: "open" | "pencilled" | null;
  type: "family" | "choir" | "prayer" | null;
  group: string | null;
};

/**
 * Several people split on slash, ampersand, "and", and a comma followed by a
 * name. The original text stays as the display label. Bracketed text is the
 * slot title. "Family hour - group" and "Choir - leader" set the type. A
 * trailing asterisk is a marker. FREE is an Open slot; TBC and TBA are Pencilled.
 */
export function parseMinister(text: string): MinisterCell {
  let t = text.trim();
  const out: MinisterCell = { people: [], label: null, title: null, marker: false, status: null, type: null, group: null };
  if (!t) return out;
  if (/\*\s*$/.test(t)) {
    out.marker = true;
    t = t.replace(/\*+\s*$/, "").trim();
  }
  if (/^free$/i.test(t)) return { ...out, status: "open" };
  if (/^open\s+prayers?$/i.test(t)) return { ...out, status: "open", type: "prayer" };
  if (/^(tbc|tba|tbd)$/i.test(t)) return { ...out, status: "pencilled" };
  const br = t.match(/\(([^)]*)\)/);
  if (br) {
    out.title = br[1]!.trim() || null;
    t = t.replace(br[0], " ").replace(/\s+/g, " ").trim();
  }
  const fam = t.match(/^family(?:\s+hour)?\s*[-–:]\s*(.+)$/i);
  if (fam) return { ...out, type: "family", group: fam[1]!.trim(), people: [{ title: "", name: fam[1]!.trim() }] };
  const choir = t.match(/^(?:the\s+)?choir\s*[-–:]\s*(.+)$/i);
  if (choir) return { ...out, type: "choir", group: choir[1]!.trim(), people: [splitTitle(choir[1]!.trim())] };
  if (/\bchoir\b/i.test(t) && !/[/&,]/.test(t)) return { ...out, type: "choir", group: t, people: [{ title: "", name: t }] };
  const parts = t
    .split(/\s*(?:\/|&|\band\b)\s*|,\s*(?=[A-Z])/i)
    .map((x) => x.trim())
    .filter(Boolean);
  out.people = parts.map(splitTitle).filter((p) => p.name);
  if (out.people.length > 1) out.label = t;
  return out;
}

/* ------------------------------------------------------------ email and phone cells */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Trimmed and lower-cased; several addresses allowed, the first is primary. An invalid one is a warning. */
export function parseEmails(text: string): { primary: string | null; others: string[]; issues: Issue[] } {
  const all = text
    .split(/[;,\s]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  const good = all.filter((x) => EMAIL.test(x));
  const bad = all.filter((x) => !EMAIL.test(x));
  return { primary: good[0] ?? null, others: good.slice(1), issues: bad.map((b) => ({ level: "warning", text: `"${b}" isn't an email address. Fix it here or later in the directory.` })) };
}

/** Spaces, dashes and brackets removed. A ten-digit number is taken as US (with a note); a country code keeps its country. */
export function parsePhone(text: string): { phone: string | null; issues: Issue[] } {
  const t = text.trim();
  if (!t) return { phone: null, issues: [] };
  const d = t.replace(/\D/g, "");
  if (t.startsWith("+") || t.startsWith("00")) {
    const x = t.startsWith("00") ? d.slice(2) : d;
    if (x.length >= 8 && x.length <= 15) return { phone: `+${x}`, issues: [] };
  } else if (d.length === 10) return { phone: `+1${d}`, issues: [{ level: "info", text: `${t}: taken as a US number.` }] };
  else if (d.length === 11 && d.startsWith("1")) return { phone: `+${d}`, issues: [] };
  else if (d.length >= 11 && d.length <= 13 && /^(234|44)/.test(d)) return { phone: `+${d}`, issues: [] };
  return { phone: null, issues: [{ level: "warning", text: `"${t}" isn't a phone number we can read. It was left out.` }] };
}

/* ------------------------------------------------------------ band and position cells */

export type Tokens = { open: string[]; notNeeded: string[] };
export const DEFAULT_TOKENS: Tokens = { open: ["FREE"], notNeeded: ["NA", "N/A"] };

export type Seat = { state: "assigned" | "open" | "not_needed"; name: string | null; issues: Issue[] };

/** Blank or FREE is Open; NA or N/A is Not needed. "A OR B" keeps both as written, with a warning. A single letter is a warning. */
export function parseSeat(text: string, tokens: Tokens = DEFAULT_TOKENS): Seat {
  const t = text.trim();
  const up = t.toUpperCase();
  if (!t || tokens.open.some((x) => x.toUpperCase() === up)) return { state: "open", name: null, issues: [] };
  if (tokens.notNeeded.some((x) => x.toUpperCase() === up)) return { state: "not_needed", name: null, issues: [] };
  const issues: Issue[] = [];
  if (/\s+or\s+/i.test(t)) issues.push({ level: "warning", text: `"${t}" names two people. Both are kept as written; choose one later.` });
  if (/^[A-Za-z]\.?$/.test(t)) issues.push({ level: "warning", text: `"${t}" is a single letter. Check who it means.` });
  return { state: "assigned", name: t, issues };
}

/** With no band formation sheet, the BAND / CONTACT column is "band, then positions in order". Low confidence. */
export function splitBandColumn(text: string, positions: string[], tokens: Tokens = DEFAULT_TOKENS): { band: string | null; seats: (Seat & { position: string })[]; issues: Issue[] } {
  const items = text.split(",").map((x) => x.trim());
  while (items.length && !items.at(-1)) items.pop();
  if (!items.length) return { band: null, seats: [], issues: [] };
  const [band, ...rest] = items;
  const issues: Issue[] = [{ level: "info", text: "The band and line-up were read from the BAND / CONTACT column, which is a guess. Check them." }];
  if (rest.length > positions.length) issues.push({ level: "warning", text: `${rest.length} names for ${positions.length} positions; the extra ones were left out.` });
  return { band: band || null, seats: rest.slice(0, positions.length).map((x, i) => ({ position: positions[i]!, ...parseSeat(x, tokens) })), issues };
}

/** Repeated headers are numbered: PIANO, PIANO → Piano 1, Piano 2. Words are capitalised. */
export function numberHeaders(headers: string[]): string[] {
  const label = (h: string) => h.trim().toLowerCase().replace(/(^|[\s-])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
  const counts = new Map<string, number>();
  headers.forEach((h) => counts.set(label(h), (counts.get(label(h)) ?? 0) + 1));
  const seen = new Map<string, number>();
  return headers.map((h) => {
    const l = label(h);
    if ((counts.get(l) ?? 0) < 2) return l;
    const n = (seen.get(l) ?? 0) + 1;
    seen.set(l, n);
    return `${l} ${n}`;
  });
}

/** The backup cell, split on commas, initials kept as written. A cell naming a choir is the choir group. */
export function parseBackup(text: string): { names: string[]; group: string | null } {
  const t = text.trim();
  if (!t) return { names: [], group: null };
  if (/\bchoir\b/i.test(t) && !t.includes(",")) return { names: [t], group: t };
  return {
    names: t
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
    group: null,
  };
}

/* ------------------------------------------------------------ choir director and duty manager cells */

const DITTO = /^(["”“'']{1,2}|do|ditto|-do-|〃)$/i;

/** Fill down over merged cells, blanks and ditto marks until the next value. */
export function fillDown(values: string[]): string[] {
  let last = "";
  return values.map((v) => {
    const t = v.trim();
    if (t && !DITTO.test(t)) last = t;
    return last;
  });
}

/** "Bro Wale Ajayi 281-555-0133 (midnight - 6am)" → name, phone and a shift window. */
export function parseCoverCell(text: string): { name: string; phone: string | null; window: { start: number; end: number } | null } {
  let t = text.trim();
  let window: { start: number; end: number } | null = null;
  const inBrackets = t.match(/\(([^)]*)\)/);
  const tryWindow = (s: string) => {
    const r = parseTimeRange(s);
    return r ? { start: r.start, end: r.end } : null;
  };
  if (inBrackets && tryWindow(inBrackets[1]!)) {
    window = tryWindow(inBrackets[1]!);
    t = t.replace(inBrackets[0], " ").trim();
  } else {
    const side = String.raw`(?:\d{1,2}(?::\d{2})?\s*(?:am|pm|noon|midnight)?|noon|midnight)`;
    const trailing = t.match(new RegExp(String.raw`${side}\s*(?:-|to)\s*${side}\s*$`, "i"));
    if (trailing && tryWindow(trailing[0])) {
      window = tryWindow(trailing[0]);
      t = t.slice(0, trailing.index).trim();
    }
  }
  t = t.replace(/[\s,;:-]+$/, "");
  const ph = t.match(/[\s,:-]*(\+?\d[\d\s().-]{8,}\d)\s*$/);
  let phone: string | null = null;
  if (ph) {
    phone = parsePhone(ph[1]!).phone;
    t = t.slice(0, ph.index).trim();
  }
  return { name: t.replace(/[,:-]+$/, "").trim(), phone, window };
}

/* ------------------------------------------------------------ names, for joining the band formation sheet */

/** Titles and punctuation removed, lower case: "Pst. Grace Eze*" → "grace eze". */
export const normName = (s: string) => splitTitle(s.replace(/\*+/g, "").replace(/\([^)]*\)/g, "")).name.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

const bigrams = (s: string) => {
  const t = ` ${s} `;
  const out: string[] = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
};
/** A 0–1 likeness of two names (Dice on letter pairs), after normName. */
export function nameLikeness(a: string, b: string): number {
  const x = normName(a);
  const y = normName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const A = bigrams(x);
  const B = bigrams(y);
  const pool = [...B];
  let hit = 0;
  for (const g of A) {
    const i = pool.indexOf(g);
    if (i >= 0) {
      hit += 1;
      pool.splice(i, 1);
    }
  }
  return (2 * hit) / (A.length + B.length);
}

/**
 * Join band formation rows to schedule rows. The sheet has no time column and
 * a minister can appear in several slots, so rows join by the normalised
 * minister name and the order the name appears. If both sheets have the same
 * number of rows, they join by row order and the names are checked.
 */
export function joinBandRows(schedule: string[], band: string[]): { band: number; schedule: number | null; confidence: number }[] {
  if (schedule.length === band.length)
    return band.map((b, i) => ({ band: i, schedule: i, confidence: !normName(b) && !normName(schedule[i]!) ? 1 : nameLikeness(b, schedule[i]!) }));
  const used = new Set<number>();
  return band.map((b, i) => {
    let best: number | null = null;
    let score = 0;
    schedule.forEach((s, j) => {
      if (used.has(j)) return;
      const l = nameLikeness(b, s);
      // The first unused row with the best likeness keeps the order the name appears in.
      if (l > score + 1e-9) {
        score = l;
        best = j;
      }
    });
    if (best !== null && score >= 0.6) {
      used.add(best);
      return { band: i, schedule: best, confidence: score };
    }
    return { band: i, schedule: null, confidence: score };
  });
}
