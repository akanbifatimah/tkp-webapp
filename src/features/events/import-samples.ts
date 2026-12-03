import type { XSheet } from "@/lib/xlsx-write";
import { SLOT_STATUS_LABEL, SLOT_TYPE_LABEL } from "./event-types";

/**
 * The files the import screen hands out (M10 step 4):
 * - the TKP Hub template (EV-24): Read me, Schedule, Band formation, Cover
 *   shifts, Directory and Lookups, with drop-downs, fictional sample rows and
 *   the date and time formats;
 * - a fictional sample in the layout of the team's own 168HOP workbook (EV-25),
 *   for trying the importer. Every name, email and number is made up.
 */

export type TemplateInput = { eventName: string; firstDate: string; positions: string[]; bands: string[]; roles: string[] };

const MAX = 1200;

export function templateSheets(t: TemplateInput): XSheet[] {
  const types = Object.values(SLOT_TYPE_LABEL);
  const statuses = Object.values(SLOT_STATUS_LABEL);
  const bands = t.bands.length ? t.bands : ["Example Band"];
  const roles = t.roles.length ? t.roles : ["Daily choir director", "Duty manager"];
  const lookups: XSheet = {
    name: "Lookups",
    header: true,
    widths: [18, 14, 22, 24, 10],
    rows: [["Type", "Status", "Band", "Cover role", "Yes or no"], ...Array.from({ length: Math.max(types.length, statuses.length, bands.length, roles.length, 2) }, (_, i) => [types[i] ?? null, statuses[i] ?? null, bands[i] ?? null, roles[i] ?? null, ["Yes", "No"][i] ?? null])],
  };
  const list = (col: string, n: number) => `Lookups!$${col}$2:$${col}$${n + 1}`;
  const d = t.firstDate;
  return [
    {
      name: "Read me",
      widths: [110],
      rows: [
        [`TKP Hub programme import template · ${t.eventName}`],
        [""],
        ["Fill in the Schedule sheet: one row per slot. The other sheets are optional."],
        ["Dates: 2026-12-24 (year-month-day). Times: 7:00 PM or 19:00. Times are in the event's time zone."],
        ["End can be left blank: the slot then lasts the event's slot length."],
        ["Minister: several people can share a slot, written 'Min. A / Min. B'. FREE means open; TBC means pencilled."],
        ["Band formation: one row per slot, matched by Date and Start. Blank or FREE is Open; NA is Not needed."],
        ["Cover shifts: each shift starts when a slot starts and ends when a slot ends. Shifts in one role can't overlap."],
        ["Directory: people to add. Anyone whose email or phone is already in the directory is left as they are."],
        ["Choose from the drop-downs where there is one. The example rows can be deleted."],
        ["Never type a formula: cells starting with = are read as text."],
      ],
    },
    {
      name: "Schedule",
      header: true,
      widths: [12, 10, 10, 26, 16, 14, 32, 30, 18, 10, 34, 30],
      rows: [
        ["Date", "Start", "End", "Title", "Type", "Status", "Minister", "Email", "Phone", "Public", "Backup team", "Notes"],
        [d, "7:00 PM", "8:00 PM", "Opening praise", "Ministration", "Pencilled", "Pastor Jane Example", "jane.example@example.com", "(281) 555-0100", "Yes", "Sis. Ann Example, Bro. Ben Example", ""],
        [d, "8:00 PM", "9:00 PM", "", "Ministration", "Open", "", "", "", "Yes", "", "Example: an open slot"],
      ],
      validations: [
        { column: 4, fromRow: 2, toRow: MAX, list: list("A", types.length) },
        { column: 5, fromRow: 2, toRow: MAX, list: list("B", statuses.length) },
        { column: 9, fromRow: 2, toRow: MAX, list: list("E", 2) },
      ],
    },
    {
      name: "Band formation",
      header: true,
      widths: [12, 10, 20, ...t.positions.map(() => 16)],
      rows: [
        ["Date", "Start", "Band", ...t.positions],
        [d, "7:00 PM", bands[0]!, ...t.positions.map((_, i) => (i === 1 ? "FREE" : i >= t.positions.length - 2 ? "NA" : `Bro. Example ${i + 1}`))],
      ],
      validations: [{ column: 2, fromRow: 2, toRow: MAX, list: list("C", bands.length) }],
    },
    {
      name: "Cover shifts",
      header: true,
      widths: [24, 26, 18, 12, 11, 12, 11],
      rows: [
        ["Role", "Name", "Phone", "Start date", "Start time", "End date", "End time"],
        [roles[0]!, "Sis. Example Director", "(281) 555-0101", d, "7:00 PM", d, "9:00 PM"],
      ],
      validations: [{ column: 0, fromRow: 2, toRow: MAX, list: list("D", roles.length) }],
    },
    {
      name: "Directory",
      header: true,
      widths: [10, 26, 30, 30, 18, 24],
      rows: [
        ["Title", "Name", "Church", "Email", "Phone", "Tags"],
        ["Pastor", "Jane Example", "Example Church, Katy", "jane.example@example.com", "(281) 555-0100", "minister"],
      ],
    },
    lookups,
  ];
}

/* ------------------------------------------------------------ a sample in the team's workbook layout */

type Row = (string | null)[];
const hours = ["12am-1am", "1am-2am", "2am-3am", "3am-4am", "4am-5am", "5am-6am", "6am-7am", "7am-8am", "8am-9am", "9am-10am", "10am-11am", "11am-12noon", "12noon-1pm", "1pm-2pm", "2pm-3pm", "3pm-4pm", "4pm-5pm", "5pm-6pm", "6pm-7pm", "7pm-8pm", "8pm-9pm", "9pm-10pm", "10pm-11pm", "11pm-12midnight"];

/**
 * Christmas Eve 7 pm to Boxing Day noon, the way the 2025 workbook lays it
 * out: a title row with the year, a month banner, day header rows, time
 * ranges, several ministers in one cell, a comma band column, ditto marks for
 * the choir director and duty manager, and one time typed wrong ("7pn").
 */
export function sampleWorkbookSheets(): XSheet[] {
  const ministers: [string, string, string][] = [
    ["Pastor Adebayo Ogunbiyi", "adebayo.ogunbiyi@example.org", "(281) 555-1007"],
    ["Min. Grace Eze / Min. Ruth Danjuma", "grace.eze@example.org", ""],
    ["Rev Chinedu Okafor", "chinedu.okafor@example.org", ""],
    ["Minster Tola Ade*", "", ""],
    ["Pst Lanre Bakare", "lanre.bakare@example.net", "281 555 0441"],
    ["Dr. Funke Bamidele", "funke.bamidele@example.org", ""],
    ["FREE", "", ""],
    ["Bishop Samuel Akinola (Christmas morning)", "samuel.akinola@example.org", ""],
    ["Sis Yemisi Cole & Bro Dapo Cole", "the.coles@example.net", "+234 803 555 0199"],
    ["TBC", "", ""],
    ["Minister Precious Okon", "precious.okon@example.org", ""],
    ["Pastor Kelechi Nwankwo", "kelechi.nwankwo@example.org", "nope@"],
  ];
  const head: Row = ["TIME", "MINISTER", "EMAIL ADDRESS", "CELL NUMBER", "BAND / CONTACT", "BACKUP TEAM", "DAILY CHOIR DIRECTOR", "DUTY MANAGERS", "MINISTERS HONORARIUM: NAME"];
  const rows: Row[] = [["168 HOURS OF PRAISE 2025 SCHEDULE"], [], head, ["DEC"]];
  const band: Row[] = [["MINISTER", "BAND", "PIANO", "PIANO", "BASS GUITAR", "GUITAR", "DRUMS", "G-DRUMS", "TALKING DRUMS", "OMELE"]];
  let k = 0;
  const day = (label: string, slots: string[], director: string, dutyFirst: string, dutySecond: string, from: number) => {
    rows.push([label]);
    slots.forEach((t, i) => {
      const h = from + i;
      let who: string;
      let email = "";
      let phone = "";
      if (h === 6) who = "Open prayer";
      else if (h === 12) who = "Family hour - The Adeleke family";
      else if (h === 21) who = "Choir - TKP Mass Choir";
      else {
        const m = ministers[k++ % ministers.length]!;
        [who, email, phone] = m;
      }
      const time = label.startsWith("WEDNESDAY") && i === 1 ? "8pn-9pm" : t;
      const bandName = h < 6 || h >= 22 ? "Zion Band" : h >= 12 && h < 18 ? "Judah Band" : "Glory Band";
      const duty = i === 0 ? dutyFirst : h === 7 ? dutySecond : i % 3 === 0 ? '"' : "";
      rows.push([time, who, email, phone, `${bandName}, Bro. Tunde Ola, FREE, Sis. Ada Nnaji`, h === 21 ? "TKP Mass Choir" : "Sis. Bimpe Adu, Sis. Ronke Ali", i === 0 ? director : "", duty, who === "FREE" ? "" : "Paid"]);
      if (h !== 6) band.push([who, bandName, "Bro. Tunde Ola", h % 4 === 0 ? "FREE" : "Sis. Lola Martins", "Bro. Ike Okoro", "Bro. Sam Udo", "Bro. Tobi Ade", "NA", h < 6 ? "Bro. Jide Olu" : "NA", "N/A"]);
    });
  };
  day("WEDNESDAY 24TH DECEMBER", hours.slice(19), "Sis Toyin Ige 281-555-1224", "Deacon Wale Ajayi (7pm - 12midnight)", "", 19);
  day("THURSDAY 25TH DECEMBER", hours, "Bro Chuka Eze", "Deacon Wale Ajayi", "Deaconess Kemi Olatunji 281-555-1262", 0);
  day("FRIDAY 26TH DECEMBER", hours.slice(0, 12), "Sis Toyin Ige", "Deaconess Kemi Olatunji", "Bro. Segun Adeyemi 281-555-0190", 0);
  return [
    { name: "2025 SCHEDULE", rows, widths: [16, 40, 30, 16, 50, 34, 30, 34, 20] },
    { name: "BAND FORMATION", rows: band, widths: [40, 14, 18, 18, 18, 16, 16, 10, 16, 10] },
    { name: "Comprehensive List", rows: [["NAME", "PHONE"], ["Bro. Tunde Ola", "281 555 0302"]] },
  ];
}
