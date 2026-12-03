import { describe, expect, it } from "vitest";
import {
  detectSheet,
  fillDown,
  hhmm,
  isMonthBanner,
  joinBandRows,
  nameLikeness,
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
  splitTitle,
  weekdayMismatch,
  yearHint,
} from "./hop-parse";

/** One test per rule in PRD §5.9 "Import rules for the 168HOP workbook". Every name and number is made up. */

const range = (t: string) => {
  const r = parseTimeRange(t);
  return r ? `${hhmm(r.start)}-${hhmm(r.end)}${r.nextDay ? "+1" : ""}` : null;
};

describe("sheets", () => {
  it("suggests a meaning from the sheet name and header row", () => {
    expect(detectSheet("2025 SCHEDULE", ["TIME", "MINISTER", "EMAIL ADDRESS", "CELL NUMBER"]).role).toBe("schedule");
    expect(detectSheet("Band formation", ["MINISTER", "BAND", "PIANO", "PIANO", "BASS GUITAR"]).role).toBe("band");
    expect(detectSheet("Comprehensive List", ["NAME", "PHONE"])).toMatchObject({ role: "directory", confidence: 0.5 });
    expect(detectSheet("Honorarium", ["MINISTERS HONORARIUM: NAME"]).role).toBe("honorarium");
    expect(detectSheet("Sheet3", ["foo", "bar"]).role).toBe("skip");
    expect(detectSheet("Schedule", ["Date", "Start", "End", "Minister"]).role).toBe("schedule");
  });
});

describe("title, banner and day header rows", () => {
  it("keeps a year from a title row as a hint and ignores month banners", () => {
    expect(yearHint("168 HOURS OF PRAISE 2025 SCHEDULE")).toBe(2025);
    expect(isMonthBanner(["DEC", "", ""])).toBe(true);
    expect(isMonthBanner(["December"])).toBe(true);
    expect(isMonthBanner(["DEC", "Pastor A"])).toBe(false);
  });
  it("reads a day header with a weekday, an ordinal and an optional year, and checks the weekday", () => {
    expect(parseDayHeader("THURSDAY 24TH DECEMBER")).toEqual({ month: 12, day: 24, year: null, weekday: 4 });
    expect(parseDayHeader("Thu, Dec 24 2026")).toEqual({ month: 12, day: 24, year: 2026, weekday: 4 });
    expect(parseDayHeader("Pastor Adebayo")).toBeNull();
    expect(parseDayHeader("7pm-8pm")).toBeNull();
    expect(weekdayMismatch(parseDayHeader("THURSDAY 24TH DECEMBER")!, 2026)).toBeNull();
    expect(weekdayMismatch(parseDayHeader("THURSDAY 24TH DECEMBER")!, 2025)).toBe("The header says Thursday, but December 24, 2025 is a Wednesday.");
  });
});

describe("time cells", () => {
  it("reads the workbook's forms; midnight is 00:00, noon is 12:00, an end not after the start is the next day", () => {
    expect(range("7pm-8pm")).toBe("19:00-20:00");
    expect(range("7pm - 8pm")).toBe("19:00-20:00");
    expect(range("7 PM to 8 PM")).toBe("19:00-20:00");
    expect(range("11pm-12midnight")).toBe("23:00-00:00+1");
    expect(range("12am-1am")).toBe("00:00-01:00");
    expect(range("12noon - 1pm")).toBe("12:00-13:00");
    expect(range("19:00-20:00")).toBe("19:00-20:00");
    expect(range("7-8pm")).toBe("19:00-20:00");
    expect(range("Pastor A")).toBeNull();
  });
  it("flags 12am and 12pm for a check", () => {
    expect(parseTimeRange("12am-1am")!.issues[0]!.text).toMatch(/midnight/);
    expect(parseTimeRange("12pm-1pm")!.issues[0]!.text).toMatch(/noon/);
    expect(parseTimeRange("12noon-1pm")!.issues).toEqual([]);
  });
});

describe("minister cells", () => {
  it("moves titles, including common misspellings, to the title field", () => {
    expect(splitTitle("Pst. Grace Eze")).toEqual({ title: "Pastor", name: "Grace Eze" });
    expect(splitTitle("Minster Tola Ade")).toEqual({ title: "Minister", name: "Tola Ade" });
    expect(splitTitle("Rev Dr Funke Bamidele")).toEqual({ title: "Rev Dr", name: "Funke Bamidele" });
  });
  it("splits several people and keeps the original text as the label", () => {
    const m = parseMinister("Min. Grace Eze / Min. Ruth Danjuma");
    expect(m.people).toEqual([
      { title: "Minister", name: "Grace Eze" },
      { title: "Minister", name: "Ruth Danjuma" },
    ]);
    expect(m.label).toBe("Min. Grace Eze / Min. Ruth Danjuma");
    expect(parseMinister("Pastor A Bello & Pastor C Diya").people.map((p) => p.name)).toEqual(["A Bello", "C Diya"]);
    expect(parseMinister("Bro Tade and Sis Ope").people).toHaveLength(2);
    expect(parseMinister("Rev Okafor, Dr Bamidele").people).toHaveLength(2);
  });
  it("reads brackets as the slot title, family and choir rows, markers, FREE and TBC", () => {
    expect(parseMinister("Pastor Joy Ilesanmi (Christmas morning)")).toMatchObject({ title: "Christmas morning", people: [{ title: "Pastor", name: "Joy Ilesanmi" }] });
    expect(parseMinister("Family hour - The Adeleke family")).toMatchObject({ type: "family", group: "The Adeleke family" });
    expect(parseMinister("Choir - Sis Toyin Ige")).toMatchObject({ type: "choir", group: "Sis Toyin Ige", people: [{ title: "Sis", name: "Toyin Ige" }] });
    expect(parseMinister("Minister Tola Ade*")).toMatchObject({ marker: true, people: [{ name: "Tola Ade" }] });
    expect(parseMinister("FREE").status).toBe("open");
    expect(parseMinister("TBC").status).toBe("pencilled");
  });
});

describe("email and phone cells", () => {
  it("lower-cases emails, takes the first as primary and warns on a bad one", () => {
    const e = parseEmails(" Grace.Eze@Example.org; second@example.org, nope ");
    expect(e.primary).toBe("grace.eze@example.org");
    expect(e.others).toEqual(["second@example.org"]);
    expect(e.issues).toHaveLength(1);
  });
  it("reads phones to international format; ten digits are taken as US with a note", () => {
    expect(parsePhone("(281) 555-0128")).toEqual({ phone: "+12815550128", issues: [{ level: "info", text: "(281) 555-0128: taken as a US number." }] });
    expect(parsePhone("+234 803 555 0101").phone).toBe("+2348035550101");
    expect(parsePhone("2348035550101").phone).toBe("+2348035550101");
    expect(parsePhone("555").issues[0]!.level).toBe("warning");
  });
});

describe("band and position cells", () => {
  it("numbers repeated headers", () => {
    expect(numberHeaders(["PIANO", "PIANO", "BASS GUITAR", "G-DRUMS"])).toEqual(["Piano 1", "Piano 2", "Bass Guitar", "G-Drums"]);
  });
  it("reads blank and FREE as Open, NA and N/A as Not needed, and warns on OR and single letters", () => {
    expect(parseSeat("").state).toBe("open");
    expect(parseSeat("free").state).toBe("open");
    expect(parseSeat("N/A").state).toBe("not_needed");
    expect(parseSeat("Tunde OR Kola")).toMatchObject({ state: "assigned", name: "Tunde OR Kola", issues: [{ level: "warning" }] });
    expect(parseSeat("X").issues[0]!.text).toMatch(/single letter/);
    expect(parseSeat("OPEN", { open: ["OPEN"], notNeeded: ["NONE"] }).state).toBe("open");
  });
  it("splits the BAND / CONTACT column as band, then positions; fewer items are allowed", () => {
    const r = splitBandColumn("Glory Band, Femi, FREE, Ada,,", ["Piano 1", "Piano 2", "Bass guitar", "Guitar"]);
    expect(r.band).toBe("Glory Band");
    expect(r.seats.map((s) => `${s.position}:${s.state}:${s.name ?? ""}`)).toEqual(["Piano 1:assigned:Femi", "Piano 2:open:", "Bass guitar:assigned:Ada"]);
    expect(r.issues[0]!.level).toBe("info");
  });
  it("splits the backup cell and treats a choir name as the group", () => {
    expect(parseBackup("Sis. Bimpe Adu, R.A., Bro Femi")).toEqual({ names: ["Sis. Bimpe Adu", "R.A.", "Bro Femi"], group: null });
    expect(parseBackup("TKP Mass Choir")).toEqual({ names: ["TKP Mass Choir"], group: "TKP Mass Choir" });
  });
});

describe("choir director and duty manager cells", () => {
  it("fills down over blanks and ditto marks", () => {
    expect(fillDown(["Sis Toyin", "", '"', "do", "Bro Chuka", ""])).toEqual(["Sis Toyin", "Sis Toyin", "Sis Toyin", "Sis Toyin", "Bro Chuka", "Bro Chuka"]);
  });
  it("splits a name from a phone number and reads a time range beside it", () => {
    expect(parseCoverCell("Deacon Wale Ajayi 281-555-0133")).toEqual({ name: "Deacon Wale Ajayi", phone: "+12815550133", window: null });
    expect(parseCoverCell("Bro Segun (midnight - 6am)")).toEqual({ name: "Bro Segun", phone: null, window: { start: 0, end: 360 } });
    expect(parseCoverCell("Sis Kemi, +2348035550199, 6am-12noon")).toEqual({ name: "Sis Kemi", phone: "+2348035550199", window: { start: 360, end: 720 } });
  });
});

describe("joining the band formation sheet", () => {
  it("compares names without titles and punctuation, with a likeness", () => {
    expect(normName("Pst. Grace Eze*")).toBe("grace eze");
    expect(nameLikeness("Min Grace Eze", "Grace Eze")).toBe(1);
    expect(nameLikeness("Grace Ezeh", "Grace Eze")).toBeGreaterThan(0.8);
    expect(nameLikeness("Tola Ade", "Grace Eze")).toBeLessThan(0.3);
  });
  it("joins by row order when the counts match, else by name and the order a name appears", () => {
    expect(joinBandRows(["A Bello", "C Diya"], ["A Bello", "C Diya"]).map((x) => x.schedule)).toEqual([0, 1]);
    const j = joinBandRows(["Grace Eze", "Tola Ade", "Grace Eze", "Funke B"], ["Tola Ade", "Grace Eze", "Grace Ezeh"]);
    expect(j.map((x) => x.schedule)).toEqual([1, 0, 2]);
    expect(j[2]!.confidence).toBeLessThan(1);
    expect(joinBandRows(["Grace Eze"], ["Nobody Here", "Other"])[0]!.schedule).toBeNull();
  });
});
