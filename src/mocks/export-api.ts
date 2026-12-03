import { toZoneLocal, zoneDate, zoneDay, zoneRange, zoneSlot, zoneTime, zoneWhen } from "@/features/events/event-time";
import { SLOT_STATUS_LABEL, SLOT_TYPE_LABEL } from "@/features/events/event-types";
import { EXPORT_LABEL, type ExportInput, type ExportResult, type ExportsResponse, type ExportTable, type IcsScope } from "@/features/events/publish-types";
import { can } from "@/lib/permissions";
import type { Result } from "./connect-api";
import { audit, db } from "./db";
import { accessTo } from "./event-api";
import { covers, nameOf as refName } from "./music-core";
import { nationalPhone } from "./programme-api";
import { publicSlot, slugOf } from "./publish-api";
import type { EventRecord, SlotRecord } from "./seed/events";
import type { StaffRecord } from "./seed/staff";

/**
 * Exports and calendar files (M10 step 5, PRD EV-19, EV-31; docs/API.md §24).
 * The server returns the rows; the screen writes the PDF, Excel or CSV
 * (cells are written as text, never formulas). Contacts need
 * event.contacts.export and a confirmation. Honorarium is never exported.
 * Every export is written to the audit log.
 */

const ok = <T,>(body: T, status = 200): Result<T> => ({ ok: true, status, body });
const no = (status: number, code: string, message: string, fields?: Record<string, string[]>): Result<never> => ({ ok: false, status, code, message, ...(fields ? { fields } : {}) });
const allowed = (u: StaffRecord, p: Parameters<typeof can>[1]) => u.roles.some((r) => can(r, p));
const staffName = (id: string | null) => (id ? (db.staff.find((s) => s.id === id)?.fullName ?? "Former staff") : "TKP Hub");
const sorted = (e: EventRecord) => [...e.slots].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
const person = (id: string) => db.eventPeople.find((p) => p.id === id);
const pname = (id: string) => {
  const p = person(id);
  return p ? [p.title, p.name].filter(Boolean).join(" ") : "Someone removed";
};
const phone = (v: string) => (v ? nationalPhone(v) : "");
const slug = (s: string) => s.replace(/[^\w ]+/g, "").trim();

function load(u: StaffRecord, id: string, now: number): { e: EventRecord; a: ReturnType<typeof accessTo> } | { error: Result<never> } {
  const e = db.events.find((x) => x.id === id);
  if (!e) return { error: no(404, "NOT_FOUND", "That event no longer exists.") };
  const a = accessTo(u, e, now);
  if (!a.sees) return { error: no(403, "FORBIDDEN", "You don't have access to this.") };
  return { e, a };
}

/* ======================================================= the tables */

const coverAt = (e: EventRecord, s: SlotRecord, kind: string) => {
  const role = e.coverRoles.find((r) => r.kind === kind);
  const sh = role ? e.coverShifts.find((x) => x.roleId === role.id && covers(x, s)) : undefined;
  return sh ? refName(sh) : "";
};

function runSheet(e: EventRecord, contacts: boolean): ExportTable[] {
  const cols = ["Day", "Time", "Title", "Type", "Status", "People", ...(contacts ? ["Email", "Phone"] : []), "Band", "Choir director", "Duty manager", "Internal note"];
  return [
    {
      title: "Run sheet",
      columns: cols,
      rows: sorted(e).map((s) => {
        const ppl = s.participants.map((x) => person(x.personId));
        return [
          zoneDay(s.startsAt, e.timeZone),
          zoneSlot(s.startsAt, s.endsAt, e.timeZone),
          s.title,
          SLOT_TYPE_LABEL[s.type],
          SLOT_STATUS_LABEL[s.status],
          s.participants[0]?.label ?? s.participants.map((x) => pname(x.personId)).join(" / "),
          ...(contacts ? [ppl.map((p) => p?.email ?? "").filter(Boolean).join("; "), ppl.map((p) => phone(p?.phone ?? "")).filter(Boolean).join("; ")] : []),
          e.bands.find((b) => b.id === s.bandId)?.name ?? "",
          coverAt(e, s, "choir_director"),
          coverAt(e, s, "duty_manager"),
          s.internalNote,
        ];
      }),
    },
  ];
}

function publicSheet(e: EventRecord): ExportTable[] {
  const extra = [...(e.sharing.showBand ? ["Band"] : []), ...(e.sharing.showBackup ? ["Backup"] : [])];
  return [
    {
      title: "Programme",
      columns: ["Day", "Time", "Title", "Ministering", "Note", ...extra],
      rows: sorted(e)
        .filter((s) => s.isPublic && s.status !== "cancelled")
        .map((s) => {
          const p = publicSlot(e, s);
          return [zoneDay(s.startsAt, e.timeZone), zoneSlot(s.startsAt, s.endsAt, e.timeZone), p.title || SLOT_TYPE_LABEL[p.type], p.who ?? (p.open ? "" : "To be announced"), p.note ?? "", ...(e.sharing.showBand ? [p.band ?? ""] : []), ...(e.sharing.showBackup ? [(p.backup ?? []).join(", ")] : [])];
        }),
    },
  ];
}

function bandSheet(e: EventRecord): ExportTable[] {
  const pos = e.positions.filter((p) => !p.hidden);
  return [
    {
      title: "Band sheet",
      columns: ["Day", "Time", "Minister", "Band", ...pos.map((p) => p.label), "Backup"],
      rows: sorted(e).map((s) => [
        zoneDay(s.startsAt, e.timeZone),
        zoneSlot(s.startsAt, s.endsAt, e.timeZone),
        s.participants.map((x) => pname(x.personId)).join(" / "),
        e.bands.find((b) => b.id === s.bandId)?.name ?? "",
        ...pos.map((p) => {
          const c = s.lineup.find((x) => x.positionId === p.id);
          return !c || c.state === "open" ? "FREE" : c.state === "not_needed" ? "NA" : refName(c);
        }),
        s.backup.map(refName).join(", "),
      ]),
    },
  ];
}

function coverSheet(e: EventRecord, contacts: boolean): ExportTable[] {
  return e.coverRoles.map((r) => ({
    title: r.label,
    columns: ["Shift", "Name", ...(contacts ? ["Phone"] : []), "Slots"],
    rows: e.coverShifts
      .filter((x) => x.roleId === r.id)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .map((x) => [zoneRange(x.startsAt, x.endsAt, e.timeZone), refName(x), ...(contacts ? [phone(x.phone || (x.personId ? (person(x.personId)?.phone ?? "") : ""))] : []), String(e.slots.filter((s) => covers(x, s)).length)]),
  }));
}

function personSheet(e: EventRecord, pid: string): ExportTable[] {
  const rows: string[][] = [];
  for (const s of sorted(e)) {
    const at = [zoneDay(s.startsAt, e.timeZone), zoneSlot(s.startsAt, s.endsAt, e.timeZone)];
    const part = s.participants.find((x) => x.personId === pid);
    if (part) rows.push([...at, part.role === "minister" ? "Minister" : part.role === "co_minister" ? "Co-minister" : "Host", s.title, SLOT_STATUS_LABEL[s.status]]);
    for (const c of s.lineup) if (c.personId === pid) rows.push([...at, e.positions.find((p) => p.id === c.positionId)?.label ?? "Band", s.title, SLOT_STATUS_LABEL[s.status]]);
    if (s.backup.some((x) => x.personId === pid)) rows.push([...at, "Backup singer", s.title, SLOT_STATUS_LABEL[s.status]]);
  }
  for (const sh of e.coverShifts.filter((x) => x.personId === pid)) rows.push([zoneDay(sh.startsAt, e.timeZone), zoneRange(sh.startsAt, sh.endsAt, e.timeZone).split(", ").slice(1).join(", "), e.coverRoles.find((r) => r.id === sh.roleId)?.label ?? "Cover", "", ""]);
  return [{ title: pname(pid), columns: ["Day", "Time", "As", "Slot", "Status"], rows }];
}

/** The import template's shape (EV-24, EV-31), so the file can be changed and imported again. */
function workbook(e: EventRecord, contacts: boolean): ExportTable[] {
  const t = (iso: string) => zoneTime(iso, e.timeZone).toUpperCase();
  const d = (iso: string) => toZoneLocal(iso, e.timeZone).slice(0, 10);
  const pos = e.positions.filter((p) => !p.hidden);
  return [
    {
      title: "Schedule",
      columns: ["Date", "Start", "End", "Title", "Type", "Status", "Minister", "Email", "Phone", "Public", "Backup team", "Notes"],
      rows: sorted(e).map((s) => {
        const first = s.participants[0] ? person(s.participants[0].personId) : undefined;
        return [
          d(s.startsAt),
          t(s.startsAt),
          t(s.endsAt),
          s.title,
          SLOT_TYPE_LABEL[s.type],
          SLOT_STATUS_LABEL[s.status],
          s.participants[0]?.label ?? s.participants.map((x) => pname(x.personId)).join(" / "),
          contacts ? (first?.email ?? "") : "",
          contacts ? phone(first?.phone ?? "") : "",
          s.isPublic ? "Yes" : "No",
          s.backup.map(refName).join(", "),
          s.internalNote,
        ];
      }),
    },
    {
      title: "Band formation",
      columns: ["Date", "Start", "Band", ...pos.map((p) => p.label)],
      rows: sorted(e)
        .filter((s) => s.bandId || s.lineup.length)
        .map((s) => [d(s.startsAt), t(s.startsAt), e.bands.find((b) => b.id === s.bandId)?.name ?? "", ...pos.map((p) => {
          const c = s.lineup.find((x) => x.positionId === p.id);
          return !c || c.state === "open" ? "FREE" : c.state === "not_needed" ? "NA" : refName(c);
        })]),
    },
    {
      title: "Cover shifts",
      columns: ["Role", "Name", "Phone", "Start date", "Start time", "End date", "End time"],
      rows: [...e.coverShifts]
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
        .map((x) => [e.coverRoles.find((r) => r.id === x.roleId)?.label ?? "", refName(x), contacts ? phone(x.phone || (x.personId ? (person(x.personId)?.phone ?? "") : "")) : "", d(x.startsAt), t(x.startsAt), d(x.endsAt), t(x.endsAt)]),
    },
  ];
}

/* ======================================================= exports */

export function runExport(u: StaffRecord, id: string, b: Partial<ExportInput> & { format?: string; confirmed?: boolean }, now = Date.now()): Result<ExportResult> {
  const g = load(u, id, now);
  if ("error" in g) return g.error;
  const { e, a } = g;
  const kind = b.kind;
  if (!kind || !(kind in EXPORT_LABEL)) return no(422, "VALIDATION_FAILED", "Choose what to export.");
  // Totals-only access (the Lead Pastor) can take the public programme, nothing with names behind it.
  if (a.summary && kind !== "public") return no(403, "FORBIDDEN", "You can export the public programme only.");
  if (e.type !== "programmed") return no(409, "STANDARD", "Only a programmed event has a programme to export.");
  const contacts = !!b.contacts && kind !== "public" && kind !== "band" && kind !== "person";
  if (contacts && !allowed(u, "event.contacts.export")) return no(403, "FORBIDDEN", "Exporting phone numbers and emails needs Church Admin.");
  if (contacts && !b.confirmed) return no(428, "CONFIRM_CONTACTS", "Confirm that you'll keep the phone numbers and emails safe.");
  if (kind === "person" && !(b.personId && person(b.personId))) return no(422, "VALIDATION_FAILED", "Choose the person.", { personId: ["Choose the person."] });
  const tables =
    kind === "run" ? runSheet(e, contacts) : kind === "public" ? publicSheet(e) : kind === "band" ? bandSheet(e) : kind === "cover" ? coverSheet(e, contacts) : kind === "person" ? personSheet(e, b.personId!) : workbook(e, contacts);
  if (b.day) for (const t of tables) t.rows = t.rows.filter((r) => r[0] === zoneDay(`${b.day}T18:00:00Z`, e.timeZone) || r[0] === b.day);
  const who = kind === "person" ? ` - ${pname(b.personId!)}` : "";
  audit(u.id, "events.export", e.id, { after: { what: `${EXPORT_LABEL[kind]}${who}`, format: b.format ?? "", contacts: contacts ? "Included" : "None", rows: tables.reduce((n, t) => n + t.rows.length, 0) } });
  return ok({
    fileName: `${slug(e.name)} - ${EXPORT_LABEL[kind].replace(/ \(.*\)/, "")}${who}`,
    title: `${EXPORT_LABEL[kind].replace(/ \(.*\)/, "")}${who}`,
    subtitle: `${e.name} · times in ${e.timeZone === "America/Chicago" ? "Central time" : e.timeZone} · ${contacts ? "CONTAINS PHONE NUMBERS AND EMAILS · keep safe" : kind === "public" ? "public" : "internal, no contacts"} · made ${zoneWhen(new Date(now).toISOString(), e.timeZone)}`,
    tables,
    contacts,
  });
}

/* ======================================================= calendar files (EV-19) */

const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsTime = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** Lines over 75 octets are folded, as RFC 5545 asks. */
const fold = (line: string) => (line.length <= 74 ? line : line.match(/.{1,73}/g)!.join("\r\n "));

export function buildIcs(name: string, events: { uid: string; start: string; end: string; summary: string; description: string; location: string }[], now: number): string {
  const stamp = icsTime(new Date(now).toISOString());
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TKP Hub//Programme//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${icsText(name)}`];
  for (const v of events) lines.push("BEGIN:VEVENT", `UID:${v.uid}@hub.tkp.example`, `DTSTAMP:${stamp}`, `DTSTART:${icsTime(v.start)}`, `DTEND:${icsTime(v.end)}`, `SUMMARY:${icsText(v.summary)}`, `DESCRIPTION:${icsText(v.description)}`, `LOCATION:${icsText(v.location)}`, "END:VEVENT");
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** The team's view of slots (names, never contacts), for a scope. */
function icsFor(e: EventRecord, scope: IcsScope, q: { day?: string; slotId?: string; personId?: string }, team: boolean, now: number): string {
  const loc = [e.venue, e.streamUrl].filter(Boolean).join(" · ");
  let slots = sorted(e).filter((s) => s.status !== "cancelled" && (team || s.isPublic));
  if (scope === "event") {
    if (!team) return buildIcs(e.name, [{ uid: e.id, start: e.startsAt!, end: e.endsAt!, summary: e.name, description: e.description, location: loc }], now);
  }
  if (scope === "day") slots = slots.filter((s) => zoneDate(s.startsAt, e.timeZone) === q.day);
  if (scope === "slot") slots = slots.filter((s) => s.id === q.slotId);
  if (scope === "person") slots = slots.filter((s) => s.participants.some((x) => x.personId === q.personId) || s.lineup.some((x) => x.personId === q.personId) || s.backup.some((x) => x.personId === q.personId));
  const who = (s: SlotRecord) => (team ? s.participants.map((x) => pname(x.personId)).join(" / ") : (publicSlot(e, s).who ?? ""));
  const events = slots.map((s) => ({ uid: s.id, start: s.startsAt, end: s.endsAt, summary: `${e.name}: ${s.title || who(s) || SLOT_TYPE_LABEL[s.type]}`, description: [who(s), s.publicNote].filter(Boolean).join("\n"), location: loc }));
  if (scope === "person" && q.personId) for (const sh of e.coverShifts.filter((x) => x.personId === q.personId)) events.push({ uid: sh.id, start: sh.startsAt, end: sh.endsAt, summary: `${e.name}: ${e.coverRoles.find((r) => r.id === sh.roleId)?.label ?? "Cover"}`, description: "", location: loc });
  return buildIcs(scope === "person" && q.personId ? `${e.name} - ${pname(q.personId)}` : e.name, events, now);
}

/** GET /events/{id}/calendar.ics: for the team (logged like any export). */
export function eventIcs(u: StaffRecord, id: string, q: { scope?: string; day?: string; slotId?: string; personId?: string }, now = Date.now()): Result<{ fileName: string; text: string }> {
  const g = load(u, id, now);
  if ("error" in g) return g.error;
  const { e, a } = g;
  const scope = (["event", "day", "slot", "person"].includes(q.scope ?? "") ? q.scope : "event") as IcsScope;
  if (a.summary && scope !== "event") return no(403, "FORBIDDEN", "You can download the event only.");
  if (!e.startsAt) return no(409, "NO_DATES", "The event has no dates yet.");
  const text = icsFor(e, scope, q, !a.summary, now);
  audit(u.id, "events.export", e.id, { after: { what: `Calendar file (${scope})`, format: "ics", contacts: "None" } });
  return ok({ fileName: `${slug(e.name)}${scope === "person" && q.personId ? ` - ${pname(q.personId)}` : scope === "day" ? ` - ${q.day}` : ""}.ics`, text });
}

/** GET /public/events/{slug}/calendar.ics: the public programme's slots (no sign-in). */
export function publicIcs(s: string, q: { scope?: string; day?: string; slotId?: string }, now = Date.now()): Result<{ fileName: string; text: string }> {
  const e = db.events.find((x) => slugOf(x) === s && x.visibility === "public");
  if (!e || !e.startsAt) return no(404, "NOT_FOUND", "That programme isn't published.");
  const scope = (["event", "day", "slot"].includes(q.scope ?? "") ? q.scope : "event") as IcsScope;
  return ok({ fileName: `${slug(e.name)}.ics`, text: icsFor(e, scope, q, false, now) });
}

/* ======================================================= private feeds (EV-19) */

export function getExports(u: StaffRecord, id: string, now = Date.now()): Result<ExportsResponse> {
  const g = load(u, id, now);
  if ("error" in g) return g.error;
  const { e, a } = g;
  const ids = new Set(e.slots.flatMap((s) => [...s.participants.map((x) => x.personId), ...s.lineup.map((x) => x.personId), ...s.backup.map((x) => x.personId)]).filter(Boolean) as string[]);
  for (const sh of e.coverShifts) if (sh.personId) ids.add(sh.personId);
  const onTeam = e.grants.some((x) => x.staffId === u.id && (!x.expiresAt || Date.parse(x.expiresAt) > now)) || a.manages;
  return ok({
    event: { id: e.id, name: e.name, timeZone: e.timeZone, days: [...new Set(e.slots.map((s) => zoneDate(s.startsAt, e.timeZone)))].sort() },
    people: a.summary ? [] : [...ids].map((pid) => ({ id: pid, name: pname(pid) })).sort((x, y) => x.name.localeCompare(y.name)),
    feeds: a.summary ? [] : e.feeds.filter((f) => a.manages || f.staffId === u.id).map((f) => ({ id: f.id, staffName: staffName(f.staffId), createdAt: f.createdAt, url: `/public/feeds/${f.token}.ics`, mine: f.staffId === u.id })),
    log: db.audit
      .filter((x) => x.action === "events.export" && x.target === e.id)
      .slice(0, 50)
      .map((x) => ({ at: x.at, by: staffName(x.actorId), what: `${String(x.meta?.after?.what ?? "")}${x.meta?.after?.format ? ` (${String(x.meta.after.format).toUpperCase()})` : ""}`, contacts: x.meta?.after?.contacts === "Included" })),
    can: { contacts: allowed(u, "event.contacts.export") && !a.summary, feeds: onTeam && !a.summary },
  });
}

export function createFeed(u: StaffRecord, id: string, now = Date.now()): Result<ExportsResponse> {
  const g = load(u, id, now);
  if ("error" in g) return g.error;
  const { e, a } = g;
  const onTeam = e.grants.some((x) => x.staffId === u.id && (!x.expiresAt || Date.parse(x.expiresAt) > now)) || a.manages;
  if (!onTeam || a.summary) return no(403, "FORBIDDEN", "Calendar feeds are for the event team.");
  if (e.feeds.some((f) => f.staffId === u.id)) return no(409, "EXISTS", "You already have a feed. Revoke it to make a new address.");
  const token = Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, "0")).join("");
  e.feeds.push({ id: `feed-${crypto.randomUUID().slice(0, 8)}`, staffId: u.id, token, createdAt: new Date(now).toISOString() });
  audit(u.id, "events.feed.create", e.id);
  return getExports(u, id, now);
}

export function revokeFeed(u: StaffRecord, id: string, feedId: string, now = Date.now()): Result<ExportsResponse> {
  const g = load(u, id, now);
  if ("error" in g) return g.error;
  const { e, a } = g;
  const f = e.feeds.find((x) => x.id === feedId);
  if (!f) return no(404, "NOT_FOUND", "That feed was already revoked.");
  if (f.staffId !== u.id && !a.manages) return no(403, "FORBIDDEN", "You can revoke your own feed only.");
  e.feeds = e.feeds.filter((x) => x.id !== feedId);
  audit(u.id, "events.feed.revoke", e.id, { before: { owner: staffName(f.staffId) } });
  return getExports(u, id, now);
}

/** GET /public/feeds/{token}.ics: no sign-in; the token is the key. Stops working once revoked or the grant ends. */
export function feedIcs(token: string, now = Date.now()): Result<{ fileName: string; text: string }> {
  for (const e of db.events) {
    const f = e.feeds.find((x) => x.token === token);
    if (!f) continue;
    const u = db.staff.find((s) => s.id === f.staffId);
    if (!u?.isActive || !accessTo(u, e, now).sees) return no(410, "GONE", "This calendar feed has ended.");
    return ok({ fileName: `${slug(e.name)}.ics`, text: icsFor(e, "event", {}, true, now) });
  }
  return no(404, "NOT_FOUND", "This calendar feed doesn't exist or was revoked.");
}
