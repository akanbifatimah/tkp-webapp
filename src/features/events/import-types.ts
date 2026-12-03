/**
 * Programme imports (M10 step 4, PRD EV-23 to EV-29; docs/API.md §23): the
 * team's 168HOP workbook or the TKP Hub template, read into a draft that is
 * checked, previewed, fixed in place and committed as one batch that can be
 * undone for 30 days.
 */

export type SheetRole = "schedule" | "band" | "cover" | "directory" | "honorarium" | "lookups" | "readme" | "skip";
export const SHEET_ROLE_LABEL: Record<SheetRole, string> = {
  schedule: "Schedule",
  band: "Band formation",
  cover: "Cover shifts",
  directory: "Directory",
  honorarium: "Honorarium",
  lookups: "Lookups",
  readme: "Read me",
  skip: "Skip this sheet",
};

/** What a Schedule column holds. "other" columns follow the setting for unrecognised columns. */
export type ScheduleField =
  | "date"
  | "time"
  | "start"
  | "end"
  | "title"
  | "type"
  | "status"
  | "minister"
  | "email"
  | "phone"
  | "band"
  | "backup"
  | "choir_director"
  | "duty_manager"
  | "public"
  | "notes"
  | "honorarium"
  | "other"
  | "ignore";
export const SCHEDULE_FIELD_LABEL: Record<ScheduleField, string> = {
  date: "Date",
  time: "Time (start and end)",
  start: "Start time",
  end: "End time",
  title: "Title or theme",
  type: "Slot type",
  status: "Status",
  minister: "Minister",
  email: "Email",
  phone: "Phone",
  band: "Band and line-up (comma list)",
  backup: "Backup team",
  choir_director: "Daily choir director",
  duty_manager: "Duty manager",
  public: "Show in public",
  notes: "Internal note",
  honorarium: "Honorarium",
  other: "Not recognised",
  ignore: "Ignore",
};

export type ImportLayout = "template" | "workbook";
export const LAYOUT_LABEL: Record<ImportLayout, string> = { template: "TKP Hub template", workbook: "The team's 168HOP workbook" };

export type ImportMode = "add" | "update" | "replace";
export const MODE_LABEL: Record<ImportMode, string> = { add: "Add new slots only", update: "Update matching slots", replace: "Replace the whole schedule" };
export const MODE_HINT: Record<ImportMode, string> = {
  add: "Slots already in the programme are left alone.",
  update: "Slots are matched by their start time. Matching slots take the file's details; new times are added.",
  replace: "The programme becomes exactly what's in the file. Slots not in the file are removed. A snapshot is kept for undo.",
};

export type ImportSettings = {
  mode: ImportMode;
  /** The status for a slot that names someone, when the file doesn't say. */
  namedStatus: "pencilled" | "confirmed";
  /** A trailing asterisk on a minister (PRD 8.4: meaning to confirm with the team). */
  marker: "highlight" | "pencilled" | "note";
  unknownColumns: "notes" | "ignore";
  /** The file is for another year than the event: move its dates to the event's year. */
  shiftYear: boolean;
  /** Position cell tokens, comma-separated. */
  openTokens: string;
  naTokens: string;
  rememberColumns: boolean;
};
export const MARKER_LABEL: Record<ImportSettings["marker"], string> = { highlight: "Highlight (a note on the slot)", pencilled: "Pencilled", note: "Internal note only" };

export type IssueLevel = "error" | "warning" | "info";
export type ImportIssue = { level: IssueLevel; text: string };

export type ImportSheet = { name: string; role: SheetRole; suggested: SheetRole; confidence: number; note: string | null; rows: number; headers: string[] };
export type ImportColumn = { index: number; header: string; field: ScheduleField; confidence: number; sample: string };

/** Added, Changed, Unchanged and Removed are the comparison (EV-27); Skipped is "add new only" leaving a slot alone. */
export type RowOutcome = "added" | "changed" | "unchanged" | "skipped" | "error";
export const OUTCOME_LABEL: Record<RowOutcome, string> = { added: "Added", changed: "Changed", unchanged: "Unchanged", skipped: "Skipped", error: "Error" };

export type PreviewPerson = { title: string; name: string; email: string | null; phone: string | null; match: "directory" | "new" };
export type PreviewRow = {
  id: string;
  sheet: string;
  rowNo: number;
  startsAt: string | null;
  endsAt: string | null;
  /** The cells as written, for fixing in place. */
  dateText: string;
  timeText: string;
  ministerText: string;
  display: string;
  people: PreviewPerson[];
  title: string;
  type: string;
  status: string;
  band: string | null;
  lineup: { position: string; text: string }[];
  backup: string[];
  issues: ImportIssue[];
  outcome: RowOutcome;
  /** For Changed: what changes. */
  changes: string[];
  fixed: boolean;
};
export type PreviewShift = { role: string; name: string; phone: string | null; startsAt: string; endsAt: string; issues: ImportIssue[] };
export type PreviewDirectory = { name: string; email: string | null; phone: string | null; outcome: "new" | "existing" | "error"; issues: ImportIssue[] };
export type ImportCounts = { total: number; added: number; changed: number; unchanged: number; skipped: number; removed: number; errors: number; warnings: number; shifts: number; people: number };

export type ImportFix = { date?: string; time?: string; minister?: string };

export type ProgrammeImport = {
  id: string;
  event: { id: string; name: string; timeZone: string; year: number; slotMinutes: number; department: string };
  fileName: string;
  fileSize: number;
  status: "draft" | "committed" | "undone";
  layout: ImportLayout;
  layoutConfidence: number;
  sheets: ImportSheet[];
  /** The Schedule sheet's columns. */
  columns: ImportColumn[];
  savedColumns: { department: string; savedAt: string; by: string } | null;
  settings: ImportSettings;
  yearInFile: number | null;
  rows: PreviewRow[];
  removed: { id: string; startsAt: string; endsAt: string; display: string }[];
  shifts: PreviewShift[];
  directory: PreviewDirectory[];
  /** What was left out and why (honorarium, unknown sheets). */
  notes: string[];
  counts: ImportCounts;
  createdAt: string;
  by: string;
  committedAt: string | null;
  committedMode: ImportMode | null;
  result: ImportCounts | null;
  undoUntil: string | null;
  undoneAt: string | null;
  /** The uploaded file is deleted from private storage after the retention period (EV-26). */
  fileDeleteAt: string;
  scan: "clean";
  can: { contacts: boolean; edit: boolean };
};

export type ImportListItem = {
  id: string;
  fileName: string;
  status: ProgrammeImport["status"];
  createdAt: string;
  by: string;
  committedAt: string | null;
  mode: ImportMode | null;
  result: ImportCounts | null;
  undoUntil: string | null;
  undoneAt: string | null;
};
export type ImportListResponse = { event: { id: string; name: string; timeZone: string }; items: ImportListItem[]; can: { import: boolean } };

export type ImportPatch = {
  sheets?: Record<string, SheetRole>;
  columns?: { index: number; field: ScheduleField }[];
  settings?: Partial<ImportSettings>;
  fixes?: Record<string, ImportFix | null>;
};

/* ------------------------------------------------------------ copy from an edition (EV-30) */

export type EditionOption = { id: string; name: string; startsAt: string; endsAt: string; slots: number; people: number; bands: number; shifts: number };
export type EditionsResponse = { items: EditionOption[] };
export type CopyEditionInput = { sourceId: string; firstStart: string; people: boolean; rowVer: number };

/* ------------------------------------------------------------ directory duplicates (EV-40) */

export const PERSON_MERGE_FIELDS = ["title", "name", "organisation", "email", "phone"] as const;
export type PersonMergeField = (typeof PERSON_MERGE_FIELDS)[number];
export const PERSON_MERGE_LABEL: Record<PersonMergeField, string> = { title: "Title", name: "Name", organisation: "Church or organisation", email: "Email", phone: "Phone" };
export type DupPerson = {
  id: string;
  name: string;
  /** Contacts masked unless the viewer can reveal them. */
  fields: Record<PersonMergeField, string | null>;
  tags: string[];
  slots: number;
  createdAt: string;
  source: string;
  rowVer: number;
};
export type DupGroup = { id: string; reasons: { kind: "email" | "phone"; value: string }[]; namesDiffer: boolean; people: DupPerson[] };
export type PersonMergeRecord = { id: string; keptId: string; keptName: string; mergedNames: string[]; moved: number; at: string; by: string; undone: boolean };
export type DupResponse = { groups: DupGroup[]; merged: PersonMergeRecord[]; dismissed: { key: string; names: string[]; at: string; by: string }[]; can: { merge: boolean } };
