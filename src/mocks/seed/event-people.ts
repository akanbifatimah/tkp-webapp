import { toZoneLocal } from "@/features/events/event-time";
import type { Channel, Consent, PersonTag, SlotStatus } from "@/features/events/event-types";
import type { BandRecord, LineupRecord, NameRecord, ShiftRecord, SlotRecord } from "./events";

/**
 * The programme directory (PRD EV-7): ministers, choirs, musicians, choir
 * directors and duty managers. Ministers don't need TKP Hub accounts.
 * Every name, email and number here is made up (example domains, 555 numbers).
 */
export type PersonRecord = {
  id: string;
  name: string;
  /** The titles joined for display; `titles` holds them one by one (older records only have `title`). */
  title: string;
  titles?: string[];
  organisation: string;
  /** Lower-case. */
  email: string;
  /** International format, "+12815550123". */
  phone: string;
  country: string;
  notes: string;
  tags: PersonTag[];
  /** A youth choir: the public programme shows its group name only (EV-35). */
  youth: boolean;
  /** An optional link to a TKP Hub Person ID (verified-contact flow, A-6). */
  personId: string | null;
  consent: Record<Channel, Consent>;
  active: boolean;
  /** Set when this entry was merged into another (EV-40); it stays, inactive, so the merge can be undone. */
  mergedInto?: string | null;
  createdAt: string;
  createdById: string | null;
  rowVer: number;
};

const AT = "2026-10-15T15:00:00.000Z";
const yes = (source: string): Consent => ({ given: true, at: AT, source });
const no: Consent = { given: false, at: null, source: null };
const all = (src = "2025 workbook, confirmed by phone"): Record<Channel, Consent> => ({ email: yes(src), whatsapp: yes(src), text: yes(src) });

let n = 0;
const p = (title: string, name: string, org: string, tags: PersonTag[], extra: Partial<PersonRecord> = {}): PersonRecord => {
  n += 1;
  const slug = name.toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "");
  return {
    id: `pp-${String(n).padStart(3, "0")}`,
    name,
    title,
    organisation: org,
    email: `${slug}@example.org`,
    phone: `+1281555${String(1000 + n * 7).slice(-4)}`,
    country: "US",
    notes: "",
    tags,
    youth: false,
    personId: null,
    consent: all(),
    active: true,
    createdAt: AT,
    createdById: "u04",
    rowVer: 1,
    ...extra,
  };
};

export function seedPeople(): PersonRecord[] {
  n = 0;
  return [
    // Ministers (TKP and visiting churches)
    p("Pastor", "Adebayo Ogunbiyi", "RCCG The King's Palace", ["minister"]),
    p("Minister", "Grace Eze", "RCCG The King's Palace", ["minister", "singer"]),
    p("Pastor", "Michael Thompson", "Living Waters Fellowship, Houston", ["minister"]),
    p("Rev", "Chinedu Okafor", "RCCG Jesus House, Houston", ["minister"]),
    p("Minister", "Tola Ade", "RCCG The King's Palace", ["minister", "singer"]),
    p("Dr", "Funke Bamidele", "Grace Assembly, Sugar Land", ["minister"]),
    p("Pastor", "Kelechi Nwankwo", "RCCG Victory Centre, Dallas", ["minister"]),
    p("Minister", "Ruth Danjuma", "RCCG The King's Palace", ["minister", "singer"]),
    p("Bishop", "Samuel Akinola", "New Covenant Church, Katy", ["minister"]),
    p("Minister", "David Osei", "Harvest Praise, Austin", ["minister", "musician"]),
    p("Pastor", "Joy Ilesanmi", "RCCG The King's Palace", ["minister"]),
    p("Minister", "Emeka Obi", "RCCG Restoration Chapel, Houston", ["minister"]),
    p("Pastor", "Sarah Mitchell", "Cornerstone Church, Katy", ["minister"]),
    p("Minister", "Bukola Adewumi", "RCCG The King's Palace", ["minister", "singer"]),
    p("Prof", "Olumide Alabi", "RCCG Covenant House, Atlanta", ["minister"]),
    p("Minister", "Precious Okon", "RCCG The King's Palace", ["minister", "singer"]),
    p("Pastor", "Yemi Fakorede", "RCCG House of Praise, San Antonio", ["minister"]),
    p("Minister", "Daniel Kuti", "RCCG The King's Palace", ["minister", "musician"]),
    p("Rev", "Andrew Wallace", "St Mark's Community Church, Katy", ["minister"]),
    p("Minister", "Ife Oladele", "RCCG The King's Palace", ["minister", "singer"]),
    // A visiting minister the team has no contact for yet (EV-13 check)
    p("Minister", "Seun Afolabi", "Visiting from Lagos", ["minister"], { email: "", phone: "", country: "NG", consent: { email: no, whatsapp: no, text: no }, notes: "Contact through Pastor Ogunbiyi." }),
    // Groups and choirs
    p("", "TKP Mass Choir", "RCCG The King's Palace", ["group", "singer"], { email: "choir@tkp.example" }),
    p("", "TKP Youth Choir", "RCCG The King's Palace", ["group", "singer"], { youth: true, email: "youth@tkp.example", notes: "Under-18s: the public programme shows the group name only." }),
    p("", "The Adeleke family", "RCCG The King's Palace", ["group"]),
    p("", "The Martins family", "RCCG The King's Palace", ["group"]),
    p("", "Men of Valour fellowship", "RCCG The King's Palace", ["group"]),
    p("", "Women of Grace fellowship", "RCCG The King's Palace", ["group"]),
    // Musicians, choir directors and duty managers (line-ups and cover shifts, M10 step 3)
    p("Bro", "Femi Johnson", "RCCG The King's Palace", ["musician"]),
    p("Sis", "Ada Nnaji", "RCCG The King's Palace", ["musician"]),
    p("Bro", "Kayode Bello", "RCCG The King's Palace", ["musician"]),
    p("Sis", "Toyin Ige", "RCCG The King's Palace", ["choir_director", "singer"]),
    p("Bro", "Chuka Eze", "RCCG The King's Palace", ["choir_director"]),
    p("Deacon", "Wale Ajayi", "RCCG The King's Palace", ["duty_manager"], { consent: { email: yes("Entered by Bisi Coker"), whatsapp: yes("Entered by Bisi Coker"), text: no } }),
    p("Deaconess", "Kemi Olatunji", "RCCG The King's Palace", ["duty_manager"]),
    // Entered from the 2025 workbook before duplicates were checked: the same people twice (EV-40 review).
    p("Pst", "Michael Thompson", "Living Waters, Houston", ["minister"], { phone: "+12815551021", email: "pastor.mike@example.org", createdAt: "2025-11-20T15:00:00.000Z", notes: "From the 2025 workbook." }),
    p("Sis", "Bukola Adewumi", "", ["singer"], { email: "bukola.adewumi@example.org", phone: "", createdAt: "2025-11-20T15:00:00.000Z", notes: "From the 2025 workbook." }),
  ];
}

const MINISTERS = Array.from({ length: 20 }, (_, i) => `pp-${String(i + 1).padStart(3, "0")}`);
const FAMILIES = ["pp-024", "pp-025", "pp-026", "pp-027"];
const STATUS_CYCLE: SlotStatus[] = ["confirmed", "confirmed", "confirmed", "invited", "pencilled", "confirmed", "invited"];

/**
 * Fill a 168HOP programme with people (fictional): most ministration hours
 * have a minister, every ninth has a co-minister, the family hours have a
 * family, 9 pm is a choir, and some hours are still open. One minister covers
 * four night hours in a row, so the "in a row" check has something to show.
 */
export function fillHop(prefix: string, slots: SlotRecord[], tz: string, done: boolean) {
  let k = 0;
  let pid = 0;
  const add = (s: SlotRecord, personId: string, role: "minister" | "co_minister" | "host" = "minister", label: string | null = null) =>
    s.participants.push({ id: `${prefix}-pa${++pid}`, personId, role, label });
  slots.forEach((s, i) => {
    const hour = Number(toZoneLocal(s.startsAt, tz).slice(11, 13));
    if (s.type === "prayer") return; // Open prayer: nobody named
    if (s.type === "family") {
      add(s, FAMILIES[i % FAMILIES.length]!, "host");
      s.title = "Family hour";
      s.status = done ? "completed" : "confirmed";
      return;
    }
    if (hour === 21) {
      s.type = "choir";
      add(s, i % 2 ? "pp-022" : "pp-023");
      s.title = i % 2 ? "Choir hour" : "Youth choir hour";
      s.status = done ? "completed" : "confirmed";
      return;
    }
    // About one hour in five is still open (2026); every hour was filled in 2025.
    if (!done && i % 5 === 4) return;
    add(s, MINISTERS[(k * 7) % MINISTERS.length]!);
    if (k % 9 === 4) add(s, MINISTERS[(k * 7 + 3) % MINISTERS.length]!, "co_minister");
    k += 1;
    s.status = done ? "completed" : STATUS_CYCLE[i % STATUS_CYCLE.length]!;
    if (s.status === "invited") s.invitedAt = i % 2 ? "2026-11-10T15:00:00.000Z" : "2026-11-25T15:00:00.000Z";
  });
  if (done) {
    // In 2025 the duplicate entry for Pastor Michael Thompson (pp-035) was used for his hours.
    for (const s of slots) for (const x of s.participants) if (x.personId === "pp-003") x.personId = "pp-035";
    return;
  }
  // Minister Tola Ade (pp-005) covers midnight to 4 am on Dec 26: four in a row.
  const night = slots.filter((s) => toZoneLocal(s.startsAt, tz).startsWith("2026-12-26T0") && Number(toZoneLocal(s.startsAt, tz).slice(11, 13)) < 4);
  for (const s of night) {
    s.participants = [];
    add(s, "pp-005");
    s.status = "confirmed";
    s.invitedAt = null;
  }
  // Seun Afolabi (no contact yet) is pencilled for one hour on Dec 27.
  const one = slots.find((s) => toZoneLocal(s.startsAt, tz) === "2026-12-27T15:00");
  if (one) {
    one.participants = [];
    add(one, "pp-021");
    one.status = "pencilled";
    one.invitedAt = null;
  }
  // A shared hour shown the workbook's way, two names joined with a slash.
  const shared = slots.find((s) => toZoneLocal(s.startsAt, tz) === "2026-12-25T19:00");
  if (shared) {
    shared.participants = [];
    add(shared, "pp-002", "minister", "Min. Grace Eze / Min. Ruth Danjuma");
    add(shared, "pp-008", "co_minister");
    shared.title = "Christmas night praise";
    shared.status = "confirmed";
    shared.invitedAt = null;
  }
}

/* ------------------------------------------------------------ music and cover (M10 step 3) */

const dir = (personId: string): NameRecord => ({ personId, freeText: null });
const typed = (freeText: string): NameRecord => ({ personId: null, freeText });
const OPEN = "open" as const;
const NA = "na" as const;
type Seat = NameRecord | typeof OPEN | typeof NA;

/**
 * Four fictional bands. Each line-up lists the eight 168HOP positions in
 * order: Piano 1, Piano 2, Bass guitar, Guitar, Drums, G-Drums, Talking
 * drums, Omele. Most names are typed, the way the workbook has them, and
 * are linked to the directory later.
 */
const BANDS: { name: string; code: string; colour: BandRecord["colour"]; icon: BandRecord["icon"]; label: string; seats: Seat[]; backup: string[] }[] = [
  {
    name: "Glory Band",
    code: "GB",
    colour: "maroon",
    icon: "music",
    label: "Main auditorium band",
    seats: [dir("pp-028"), typed("Bro. Tunde Ola"), dir("pp-029"), typed("Bro. Kola Ige"), dir("pp-030"), typed("Bro. Dayo Ojo"), NA, NA],
    backup: ["Sis. Bimpe Adu", "Sis. Ronke Ali", "Bro. Femi Oke"],
  },
  {
    name: "Zion Band",
    code: "ZB",
    colour: "blue",
    icon: "piano",
    label: "Night watch",
    seats: [typed("Sis. Lola Martins"), OPEN, typed("Bro. Ike Okoro"), typed("Bro. Sam Udo"), typed("Bro. Tobi Ade"), NA, typed("Bro. Jide Olu"), NA],
    backup: ["Sis. Yinka Bello", "Sis. Chioma Eke"],
  },
  {
    name: "Judah Band",
    code: "JB",
    colour: "green",
    icon: "drum",
    label: "Afternoons",
    seats: [typed("Bro. Kunle Bamidele"), typed("Sis. Nkem Obi"), typed("Bro. Peter Lawal"), OPEN, typed("Bro. Bola Ade"), typed("Bro. Tayo Fash"), NA, typed("Bro. Gbenga Ola")],
    backup: ["Sis. Funmi Ade", "Bro. Wale Ojo", "Sis. Esther Ayo"],
  },
  {
    name: "Youth Band",
    code: "YB",
    colour: "gold",
    icon: "guitar",
    label: "Youth department",
    seats: [typed("Tomi A."), NA, typed("Dami K."), typed("Ore B."), typed("Seyi M."), NA, NA, NA],
    backup: ["Youth singers"],
  },
];

/** Which band plays at an hour of the day (fictional). Open prayer has no band. */
const bandAt = (hour: number, done: boolean, i: number) => {
  if (hour === 6) return -1;
  if (hour < 6 || hour >= 22) return 1;
  if (hour >= 12 && hour < 18) return 2;
  if (hour === 21) return i % 2 ? 0 : 3;
  // 2026: a few morning hours on Dec 30 have no band yet.
  if (!done && i >= 132 && i <= 134) return -1;
  return 0;
};

/**
 * Bands, line-ups, backup singers and cover shifts for a 168HOP edition
 * (EV-8 to EV-10). The 2026 edition leaves Dec 29 without a choir director
 * and one night without a duty manager, so the gap check has something to show.
 */
export function fillHopMusic(prefix: string, slots: SlotRecord[], tz: string, done: boolean): { bands: BandRecord[]; shifts: ShiftRecord[] } {
  const bands: BandRecord[] = BANDS.map((b, i) => ({ id: `${prefix}-band-${i + 1}`, name: b.name, code: b.code, colour: b.colour, icon: b.icon, label: b.label, version: 1 }));
  let bk = 0;
  slots.forEach((s, i) => {
    const hour = Number(toZoneLocal(s.startsAt, tz).slice(11, 13));
    const b = bandAt(hour, done, i);
    if (b < 0) return;
    const band = BANDS[b]!;
    s.bandId = bands[b]!.id;
    s.lineup = band.seats.map((seat, k): LineupRecord => {
      const positionId = `${prefix}-pos-${k + 1}`;
      // Every fourth Glory hour still needs a second pianist.
      if (seat === OPEN || (b === 0 && k === 1 && i % 4 === 0 && !done)) return { positionId, state: "open", personId: null, freeText: null };
      if (seat === NA) return { positionId, state: "not_needed", personId: null, freeText: null };
      return { positionId, state: "assigned", ...seat };
    });
    s.backup = band.backup.map((name) => ({ id: `${prefix}-bk${++bk}`, ...typed(name) }));
  });

  const shifts: ShiftRecord[] = [];
  let sk = 0;
  const shift = (roleId: string, who: NameRecord, from: SlotRecord, to: SlotRecord, phone = "") =>
    shifts.push({ id: `${prefix}-sh${++sk}`, roleId, ...who, phone, startsAt: from.startsAt, endsAt: to.endsAt, version: 1 });

  // A daily choir director, by calendar day; Toyin Ige and Chuka Eze take turns.
  const days = [...new Set(slots.map((s) => toZoneLocal(s.startsAt, tz).slice(0, 10)))];
  days.forEach((d, i) => {
    if (!done && d === "2026-12-29") return;
    const inDay = slots.filter((s) => toZoneLocal(s.startsAt, tz).startsWith(d));
    shift(`${prefix}-cov-1`, dir(i % 2 ? "pp-032" : "pp-031"), inDay[0]!, inDay.at(-1)!);
  });
  // Duty managers in 12-hour shifts, 7 to 7. One typed name with a phone number for the shift.
  const who = [dir("pp-033"), dir("pp-034"), typed("Bro. Segun Adeyemi")];
  for (let k = 0; k * 12 < slots.length; k += 1) {
    if (!done && k === 12) continue;
    const part = slots.slice(k * 12, k * 12 + 12);
    shift(`${prefix}-cov-2`, who[k % 3]!, part[0]!, part.at(-1)!, k % 3 === 2 ? "+12815550190" : "");
  }
  return { bands, shifts };
}
