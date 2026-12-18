import { AlertTriangle, CalendarDays, Check, CheckCheck, ChevronLeft, ChevronRight, Eye, ListTodo, Pencil, Plus, RotateCcw, Trash2, Upload, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/auth";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { fieldError, useDepartments } from "@/features/people/people-queries";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { churchDate, formatDayTime, formatStamp, formatTime, fromChurchLocal, toChurchLocal } from "@/lib/time";
import { useCalendar, useMgtMutation, useTasks } from "./mgt-queries";
import { ENTRY_KIND_LABEL, REMINDER_CHOICES, REPEAT_LABEL, TASK_STATUS_LABEL, type Assignable, type CalEntry, type EntryForm, type EntryKind, type Repeat } from "./mgt-types";
import { TaskChip, textareaClass } from "./parts";
import { dateOnly } from "@/features/people/parts";
import { TRACK_STATUS_LABEL, TRACKER_LABEL } from "./tracker-types";

/**
 * TKP 360 admin calendar and its Daily and Weekly Tasks (Management 360 PRD
 * §8.5). A separate calendar for the COO (TKP 360 Admin): tasks, deadlines
 * and office activities, with reminders. Tasks are done by the assignee and
 * approved by the HOD or the TKP 360 Admin.
 */

const KIND_TONE: Record<EntryKind, ChipTone> = { task: "maroon", deadline: "crit", activity: "phase" };
const KIND_DOT: Record<EntryKind, string> = { task: "bg-maroon-600", deadline: "bg-crit", activity: "bg-phase" };
const when = (e: CalEntry) => (e.allDay ? `${dateOnly(churchDate(e.startsAt))} (all day)` : formatDayTime(e.startsAt));

function entryDetails(e: CalEntry): [string, string][] {
  return [
    ["What", ENTRY_KIND_LABEL[e.kind]],
    ["When", when(e)],
    ["Repeats", REPEAT_LABEL[e.repeat]],
    ["Who does it", e.assigneeName ?? "Nobody"],
    ["Department", e.departmentName ?? "None"],
    ["Reminders", [...e.reminders.map((m) => REMINDER_CHOICES.find((r) => r.minutes === m)?.label ?? `${m} min before`), ...e.reminderAt.map((r) => formatDayTime(r))].join(", ") || "None"],
    ...(e.kind === "task" ? ([["Status", e.overdue ? "Overdue" : TASK_STATUS_LABEL[e.status]]] as [string, string][]) : []),
    ...(e.doneAt ? ([["Done", formatStamp(e.doneAt)]] as [string, string][]) : []),
    ...(e.approvedBy ? ([["Approved by", e.approvedBy]] as [string, string][]) : []),
    ["Added by", e.createdBy],
    ["Notes", e.notes || "None"],
    ...(e.tracker
      ? ([
          ["Tracker", `${TRACKER_LABEL[e.tracker.kind]} · ${e.tracker.period}`],
          ["Owner in the tracker", e.tracker.owner],
          [e.tracker.kind === "readiness" ? "Deliverable" : "Goals", e.tracker.goals],
          ["Actual / results", e.tracker.results || "None yet"],
          ["Tracker status", TRACK_STATUS_LABEL[e.tracker.trackStatus]],
          ["Evidence", e.tracker.evidence || "None yet"],
          [e.tracker.kind === "monthly" ? "Corrective action" : "Next action", e.tracker.nextAction || "None"],
        ] as [string, string][])
      : []),
  ];
}

/* ------------------------------------------------------------ entry dialog */

function EntryDialog({ entry, from, day, people, onClose }: { entry: CalEntry | null; from: "calendar" | "tasks"; day?: string; people: Assignable[]; onClose: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const depts = useDepartments();
  const [f, setF] = useState<EntryForm>(
    entry
      ? { kind: entry.kind, title: entry.title, notes: entry.notes, startsAt: toChurchLocal(entry.startsAt), allDay: entry.allDay, assigneeId: entry.assigneeId, departmentId: entry.departmentId, reminders: entry.reminders, reminderAt: entry.reminderAt.map((r) => toChurchLocal(r)), repeat: entry.repeat }
      : { kind: "task", title: "", notes: "", startsAt: `${day ?? churchDate(new Date())}T09:00`, allDay: false, assigneeId: null, departmentId: null, reminders: [60], reminderAt: [], repeat: "none" },
  );
  const save = useMgtMutation((b: EntryForm) => {
    const body = { ...b, startsAt: b.startsAt ? fromChurchLocal(b.allDay ? `${b.startsAt.slice(0, 10)}T00:00` : b.startsAt) : "", reminderAt: b.reminderAt.map((r) => fromChurchLocal(r)) };
    return entry ? api.mgt.updateEntry(entry.id, body) : api.mgt.createEntry({ ...body, from });
  });
  const del = useMgtMutation(() => api.mgt.deleteEntry(entry!.id));
  const set = <K extends keyof EntryForm>(k: K, v: EntryForm[K]) => setF((p) => ({ ...p, [k]: v }));
  const err = (k: string) => fieldError(save.error, k);
  const [newReminder, setNewReminder] = useState("");
  // Department first: once it's chosen, only its people are listed.
  const choices = f.departmentId ? people.filter((p) => p.departmentIds.includes(f.departmentId!)) : people;
  const chooseDept = (id: string | null) => setF((p) => ({ ...p, departmentId: id, assigneeId: p.assigneeId && id && !people.find((x) => x.id === p.assigneeId)?.departmentIds.includes(id) ? null : p.assigneeId }));
  const addReminder = () => {
    if (!newReminder || f.reminderAt.includes(newReminder)) return;
    set("reminderAt", [...f.reminderAt, newReminder].sort());
    setNewReminder("");
  };

  const remove = async () => {
    if (!entry) return;
    const ok = await confirm({ title: `Delete "${entry.title}"?`, body: `It comes off the calendar${entry.assigneeName ? ` and ${entry.assigneeName}'s task list` : ""} for good.`, confirmLabel: "Delete entry" });
    if (ok) del.mutate(undefined, { onSuccess: () => (toast.show("Deleted"), onClose()) });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={entry ? `Edit ${ENTRY_KIND_LABEL[entry.kind].toLowerCase()}` : from === "tasks" ? "New task" : "Add to the calendar"}
      className="max-w-2xl"
      footer={
        <>
          {entry ? (
            <Button variant="ghost" className="mr-auto text-crit" icon={<Trash2 className="size-4" />} onClick={() => void remove()}>
              Delete
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate(f, { onSuccess: () => (toast.show(entry ? "Saved" : f.assigneeId ? "Added. They've been told." : "Added"), onClose()) })}>
            {entry ? "Save" : "Add"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        {from === "calendar" || entry ? (
          <fieldset className="sm:col-span-2">
            <legend className="mb-1.5 text-sm font-bold text-ink">What is it?</legend>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(ENTRY_KIND_LABEL) as EntryKind[]).map((k) => (
                <button key={k} type="button" aria-pressed={f.kind === k} onClick={() => set("kind", k)} className={cn("rounded-full px-3.5 py-2 text-sm font-bold ring-1", f.kind === k ? "bg-maroon-700 text-cream-50 ring-maroon-700" : "bg-white text-ink ring-line hover:bg-cream-100")}>
                  {ENTRY_KIND_LABEL[k]}
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}
        <Field label="Title" htmlFor="e-title" error={err("title")} className="sm:col-span-2">
          <input id="e-title" data-autofocus value={f.title} onChange={(e) => set("title", e.target.value)} className={inputClass(!!err("title"))} />
        </Field>
        <Field label={f.kind === "activity" ? "When" : "Due date"} htmlFor="e-when" error={err("startsAt")}>
          {f.allDay ? (
            <input id="e-when" type="date" value={f.startsAt.slice(0, 10)} onChange={(e) => set("startsAt", `${e.target.value}T00:00`)} className={inputClass(!!err("startsAt"))} />
          ) : (
            <input id="e-when" type="datetime-local" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} className={inputClass(!!err("startsAt"))} />
          )}
        </Field>
        <Field label="Repeats" htmlFor="e-rep">
          <select id="e-rep" value={f.repeat} onChange={(e) => set("repeat", e.target.value as Repeat)} className={selectClass(f.repeat !== "none")}>
            {(Object.keys(REPEAT_LABEL) as Repeat[]).map((r) => (
              <option key={r} value={r}>
                {REPEAT_LABEL[r]}
              </option>
            ))}
          </select>
        </Field>
        <label className="flex items-center gap-2.5 text-sm text-ink sm:col-span-2">
          <input type="checkbox" checked={f.allDay} onChange={(e) => set("allDay", e.target.checked)} className="size-4 accent-maroon-700" />
          All day
        </label>
        <Field label={f.kind === "task" ? "Department" : "Department (optional)"} htmlFor="e-dept" error={err("departmentId")} hint={f.kind === "task" ? "Choose it first: the list below shows its people." : undefined}>
          <select id="e-dept" value={f.departmentId ?? ""} onChange={(e) => chooseDept(e.target.value || null)} className={selectClass(!!f.departmentId)}>
            <option value="">{f.kind === "task" ? "Any department" : "None"}</option>
            {(depts.data?.items ?? []).filter((d) => d.status === "active").map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={f.kind === "task" ? "Who does it" : "Who's involved (optional)"} htmlFor="e-who" error={err("assigneeId")}>
          <select id="e-who" value={f.assigneeId ?? ""} onChange={(e) => set("assigneeId", e.target.value || null)} className={selectClass(!!f.assigneeId)}>
            <option value="">{f.kind === "task" ? (choices.length ? "Choose someone" : "Nobody in this department yet") : "Nobody"}</option>
            {choices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 text-sm font-bold text-ink">Reminders</legend>
          <div className="flex flex-wrap gap-2">
            {REMINDER_CHOICES.map((r) => {
              const on = f.reminders.includes(r.minutes);
              return (
                <button
                  key={r.minutes}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set("reminders", on ? f.reminders.filter((m) => m !== r.minutes) : [...f.reminders, r.minutes])}
                  className={cn("rounded-full px-3 py-1.5 text-xs font-bold ring-1", on ? "bg-gold-300 text-maroon-950 ring-gold-400" : "bg-white text-ink ring-line hover:bg-cream-100")}
                >
                  {r.label}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label htmlFor="e-remind-at" className="text-sm font-semibold text-ink">
              Or on a date and time
            </label>
            <input id="e-remind-at" type="datetime-local" value={newReminder} onChange={(e) => setNewReminder(e.target.value)} className={cn(inputClass(!!err("reminderAt")), "h-10 w-auto")} />
            <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} disabled={!newReminder} onClick={addReminder}>
              Add reminder
            </Button>
          </div>
          {f.reminderAt.length ? (
            <ul className="mt-2 flex flex-wrap gap-2">
              {f.reminderAt.map((r) => (
                <li key={r} className="inline-flex items-center gap-1.5 rounded-full bg-gold-300 py-1 pr-1.5 pl-3 text-xs font-bold text-maroon-950">
                  {formatDayTime(fromChurchLocal(r))}
                  <button type="button" aria-label={`Remove the reminder on ${formatDayTime(fromChurchLocal(r))}`} onClick={() => set("reminderAt", f.reminderAt.filter((x) => x !== r))} className="grid size-5 cursor-pointer place-items-center rounded-full hover:bg-gold-400">
                    <X className="size-3" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {err("reminderAt") ? <p className="mt-1.5 text-sm font-semibold text-crit">{err("reminderAt")}</p> : null}
        </fieldset>
        <Field label="Notes (optional)" htmlFor="e-notes" className="sm:col-span-2">
          <textarea id="e-notes" rows={3} value={f.notes} onChange={(e) => set("notes", e.target.value)} className={textareaClass} />
        </Field>
      </div>
    </Dialog>
  );
}

/* --------------------------------------------------------------- calendar */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** Which days of a month an entry falls on, repeats included. */
function daysOf(e: CalEntry, y: number, m: number): number[] {
  const start = churchDate(e.startsAt);
  const [sy, sm, sd] = start.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const out: number[] = [];
  for (let d = 1; d <= last; d++) {
    const key = ymd(y, m, d);
    if (key < start) continue;
    if (key === start) out.push(d);
    else if (e.repeat === "daily") out.push(d);
    else if (e.repeat === "weekly" && new Date(Date.UTC(y, m, d)).getUTCDay() === new Date(Date.UTC(sy, sm - 1, sd)).getUTCDay()) out.push(d);
    else if (e.repeat === "monthly" && d === sd) out.push(d);
  }
  return out;
}

export function CalendarPage() {
  const cal = useCalendar();
  const today = churchDate(new Date());
  const [ym, setYm] = useState(() => ({ y: +today.slice(0, 4), m: +today.slice(5, 7) - 1 }));
  const [view, setView] = useState<"month" | "list">("month");
  const [editing, setEditing] = useState<{ entry: CalEntry | null; day?: string } | null>(null);
  const [viewing, setViewing] = useState<CalEntry | null>(null);

  const byDay = useMemo(() => {
    const map = new Map<number, CalEntry[]>();
    for (const e of cal.data?.items ?? []) for (const d of daysOf(e, ym.y, ym.m)) map.set(d, [...(map.get(d) ?? []), e]);
    for (const list of map.values()) list.sort((a, b) => toChurchLocal(a.startsAt).slice(11).localeCompare(toChurchLocal(b.startsAt).slice(11)));
    return map;
  }, [cal.data, ym]);

  const first = new Date(Date.UTC(ym.y, ym.m, 1)).getUTCDay();
  const days = new Date(Date.UTC(ym.y, ym.m + 1, 0)).getUTCDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const shift = (n: number) => setYm(({ y, m }) => ({ y: m + n < 0 ? y - 1 : m + n > 11 ? y + 1 : y, m: (m + n + 12) % 12 }));
  const monthName = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(ym.y, ym.m, 1)));

  const columns: Column<CalEntry>[] = [
    { id: "when", header: "When", value: (e) => e.startsAt, cell: (e) => when(e), className: "whitespace-nowrap" },
    { id: "title", header: "Title", value: (e) => e.title, cell: (e) => <span className="font-bold text-ink">{e.title}</span> },
    { id: "kind", header: "What", value: (e) => ENTRY_KIND_LABEL[e.kind], cell: (e) => <Chip tone={KIND_TONE[e.kind]}>{ENTRY_KIND_LABEL[e.kind]}</Chip>, hideBelow: "md" },
    { id: "who", header: "Who", value: (e) => e.assigneeName ?? "", cell: (e) => e.assigneeName ?? <span className="text-muted">Nobody</span>, hideBelow: "lg" },
    { id: "rep", header: "Repeats", value: (e) => REPEAT_LABEL[e.repeat], cell: (e) => REPEAT_LABEL[e.repeat], hideBelow: "xl" },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="TKP 360 Calendar"
        actions={
          <Button icon={<Plus className="size-4" />} onClick={() => setEditing({ entry: null })}>
            Add to calendar
          </Button>
        }
      />
      {cal.isError ? <ErrorBanner>{cal.error.message}</ErrorBanner> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="grid size-9 place-items-center rounded-xl bg-white ring-1 ring-line hover:bg-cream-100">
            <ChevronLeft className="size-4" />
          </button>
          <h2 className="min-w-44 text-center font-display text-lg font-bold text-ink">{monthName}</h2>
          <button type="button" aria-label="Next month" onClick={() => shift(1)} className="grid size-9 place-items-center rounded-xl bg-white ring-1 ring-line hover:bg-cream-100">
            <ChevronRight className="size-4" />
          </button>
          <Button size="sm" variant="ghost" onClick={() => setYm({ y: +today.slice(0, 4), m: +today.slice(5, 7) - 1 })}>
            Today
          </Button>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden items-center gap-3 text-xs font-semibold text-muted sm:flex">
            {(Object.keys(ENTRY_KIND_LABEL) as EntryKind[]).map((k) => (
              <span key={k} className="flex items-center gap-1.5">
                <span className={cn("size-2 rounded-full", KIND_DOT[k])} />
                {ENTRY_KIND_LABEL[k]}
              </span>
            ))}
          </span>
          <div className="flex rounded-xl bg-white p-0.5 ring-1 ring-line">
            {(["month", "list"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cn("rounded-lg px-3 py-1.5 text-xs font-bold", view === v ? "bg-maroon-700 text-cream-50" : "text-ink hover:bg-cream-100")}>
                {v === "month" ? "Month" : "List"}
              </button>
            ))}
          </div>
        </div>
      </div>
      {!cal.data ? (
        <Skeleton className="h-130 w-full" />
      ) : view === "list" ? (
        <DataTable
          rows={cal.data.items}
          columns={columns}
          rowKey={(e) => e.id}
          itemLabel={["entry", "entries"]}
          exportName="tkp-360-calendar"
          printTitle="TKP 360 Calendar"
          numbered
          initialSort={{ id: "when", dir: "asc" }}
          empty={<EmptyState icon={<CalendarDays />} title="Nothing on the calendar" />}
          rowActions={(e) => (
            <>
              <RowAction label="View" icon={<Eye />} onClick={() => setViewing(e)} />
              <RowAction label="Edit" icon={<Pencil />} onClick={() => setEditing({ entry: e })} />
            </>
          )}
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="grid grid-cols-7 border-b border-line bg-cream-50 text-center text-xs font-bold text-muted">
            {WEEKDAYS.map((d) => (
              <div key={d} className="py-2">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {cells.map((d, i) => {
              const key = d ? ymd(ym.y, ym.m, d) : null;
              const list = d ? (byDay.get(d) ?? []) : [];
              return (
                <div key={i} className={cn("min-h-28 border-r border-b border-line p-1.5 nth-[7n]:border-r-0", !d && "bg-cream-50/60")}>
                  {d ? (
                    <>
                      <button
                        type="button"
                        aria-label={`Add on ${key}`}
                        onClick={() => setEditing({ entry: null, day: key! })}
                        className={cn("mb-1 grid size-7 place-items-center rounded-full text-xs font-bold hover:bg-cream-200", key === today ? "bg-maroon-700 text-cream-50 hover:bg-maroon-600" : "text-ink")}
                      >
                        {d}
                      </button>
                      <div className="space-y-1">
                        {list.slice(0, 3).map((e) => (
                          <button key={e.id} type="button" onClick={() => setViewing(e)} className="flex w-full items-center gap-1.5 truncate rounded-md px-1.5 py-1 text-left text-[11px] font-semibold text-ink hover:bg-cream-100" title={e.title}>
                            <span className={cn("size-1.5 shrink-0 rounded-full", KIND_DOT[e.kind])} />
                            <span className="truncate">
                              {e.allDay ? "" : `${formatTime(e.startsAt)} `}
                              {e.title}
                            </span>
                          </button>
                        ))}
                        {list.length > 3 ? <p className="px-1.5 text-[11px] font-bold text-muted">+{list.length - 3} more</p> : null}
                      </div>
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>
        </Card>
      )}
      <Dialog
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing?.title ?? ""}
        meta={viewing ? <div className="mt-1.5 flex gap-1.5"><Chip tone={KIND_TONE[viewing.kind]}>{ENTRY_KIND_LABEL[viewing.kind]}</Chip>{viewing.kind === "task" ? <TaskChip s={viewing.status} /> : null}</div> : null}
        footer={viewing ? <Button icon={<Pencil className="size-4" />} onClick={() => (setEditing({ entry: viewing }), setViewing(null))}>Edit</Button> : null}
      >
        {viewing ? <div className="p-5 sm:p-6"><DetailList items={entryDetails(viewing)} /></div> : null}
      </Dialog>
      {editing && cal.data ? <EntryDialog entry={editing.entry} day={editing.day} from="calendar" people={cal.data.people} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ tasks */

type Range = "today" | "week" | "overdue" | "open" | "review" | "all";
const RANGE_LABEL: Record<Range, string> = { today: "Today", week: "This week", overdue: "Overdue", open: "All to do", review: "Waiting for approval", all: "Everything" };

export function TasksPage() {
  const tasks = useTasks();
  const { has } = useAuth();
  const toast = useToast();
  const [range, setRange] = useState<Range>("week");
  const [viewing, setViewing] = useState<CalEntry | null>(null);
  const [editing, setEditing] = useState<CalEntry | "new" | null>(null);
  const status = useMgtMutation(({ id, action }: { id: string; action: "done" | "approve" | "reopen" }) => api.mgt.taskStatus(id, action));
  const act = (e: CalEntry, action: "done" | "approve" | "reopen") =>
    status.mutate({ id: e.id, action }, { onSuccess: () => toast.show(action === "done" ? "Marked done. Sent for approval." : action === "approve" ? "Approved" : "Reopened") });

  const today = churchDate(new Date());
  const weekEnd = churchDate(new Date(Date.now() + 6 * 86400000));
  const rows = (tasks.data?.items ?? []).filter((e) => {
    const d = churchDate(e.startsAt);
    if (range === "today") return e.status === "open" && (d <= today || e.repeat === "daily");
    if (range === "week") return e.status === "open" && (d <= weekEnd || e.repeat === "daily" || e.repeat === "weekly");
    if (range === "overdue") return e.overdue;
    if (range === "open") return e.status === "open";
    if (range === "review") return e.status === "done";
    return true;
  });
  const reviewCount = (tasks.data?.items ?? []).filter((e) => e.canApprove).length;

  const columns: Column<CalEntry>[] = [
    {
      id: "title",
      header: "Task",
      value: (e) => e.title,
      cell: (e) => (
        <span className="min-w-0">
          <span className="block font-bold text-ink">{e.title}</span>
          <span className="block text-xs text-muted">
            {e.repeat !== "none" ? `${REPEAT_LABEL[e.repeat]} · ` : ""}
            {e.tracker ? `${TRACKER_LABEL[e.tracker.kind]}, ${e.tracker.period} · ` : ""}
            {e.departmentName ?? "No department"}
          </span>
        </span>
      ),
    },
    { id: "due", header: "Due", value: (e) => e.startsAt, cell: (e) => <span className={cn(e.status === "open" && churchDate(e.startsAt) < today && e.repeat === "none" && "font-bold text-crit")}>{when(e)}</span>, className: "whitespace-nowrap", hideBelow: "md" },
    { id: "who", header: "Who", value: (e) => e.assigneeName ?? e.tracker?.owner ?? "", cell: (e) => e.assigneeName ?? (e.tracker ? <span className="text-muted">{e.tracker.owner}</span> : <span className="text-muted">Nobody</span>), hideBelow: "lg" },
    { id: "status", header: "Status", value: (e) => (e.overdue ? "Overdue" : TASK_STATUS_LABEL[e.status]), cell: (e) => (e.overdue ? <Chip tone="crit">Overdue</Chip> : <TaskChip s={e.status} />) },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tasks"
        actions={
          <>
            {has("mgt.import") ? (
              <Link to="/mgt/import" className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-bold text-ink hover:border-maroon-200">
                <Upload className="size-4" aria-hidden />
                Import tasks
              </Link>
            ) : null}
            {has("mgt.tasks") ? (
              <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
                New task
              </Button>
            ) : null}
          </>
        }
      />
      {tasks.isError ? <ErrorBanner>{tasks.error.message}</ErrorBanner> : null}
      {tasks.data ? (
        <p className="text-sm text-muted">
          {tasks.data.scope === "all" ? "Every department's tasks." : tasks.data.scope === "department" ? "Your department's tasks, and your own." : "The tasks given to you."}
          {reviewCount ? ` ${reviewCount} waiting for your approval.` : ""}
        </p>
      ) : null}
      {tasks.data?.overdue ? (
        <button
          type="button"
          onClick={() => setRange("overdue")}
          className="flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-crit/30 bg-crit/10 px-4 py-3 text-left text-sm font-bold text-crit hover:bg-crit/15"
        >
          <AlertTriangle className="size-5 shrink-0" aria-hidden />
          {tasks.data.overdue} {tasks.data.overdue === 1 ? "task is" : "tasks are"} overdue. Show {tasks.data.overdue === 1 ? "it" : "them"}.
        </button>
      ) : null}
      {!tasks.data ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(e) => e.id}
          itemLabel={["task", "tasks"]}
          exportName="tkp-360-tasks"
          printTitle={`Tasks: ${RANGE_LABEL[range]}`}
          numbered
          initialSort={{ id: "due", dir: "asc" }}
          toolbar={
            <label className="block">
              <span className="sr-only">Show</span>
              <select value={range} onChange={(e) => setRange(e.target.value as Range)} className={cn(selectClass(range !== "all"), "h-10 w-auto")}>
                {(Object.keys(RANGE_LABEL) as Range[]).map((r) => (
                  <option key={r} value={r}>
                    {RANGE_LABEL[r]}
                    {r === "review" && reviewCount ? ` (${reviewCount})` : ""}
                    {r === "overdue" && tasks.data?.overdue ? ` (${tasks.data.overdue})` : ""}
                  </option>
                ))}
              </select>
            </label>
          }
          rowClassName={(e) => e.status === "approved" && "text-muted"}
          empty={<EmptyState icon={<ListTodo />} title="Nothing here">No tasks in this view.</EmptyState>}
          rowActions={(e) => (
            <>
              <RowAction label="View" icon={<Eye />} onClick={() => setViewing(e)} />
              {e.canComplete && e.status === "open" ? <RowAction label="Mark done" icon={<Check />} tone="primary" onClick={() => act(e, "done")} /> : null}
              {e.canApprove ? <RowAction label="Approve" icon={<CheckCheck />} tone="primary" onClick={() => act(e, "approve")} /> : null}
              {e.canApprove ? <RowAction label="Send back" icon={<RotateCcw />} onClick={() => act(e, "reopen")} /> : null}
              {has("mgt.tasks") ? <RowAction label="Edit" icon={<Pencil />} onClick={() => setEditing(e)} /> : null}
            </>
          )}
        />
      )}
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.title ?? ""} meta={viewing ? <div className="mt-1.5"><TaskChip s={viewing.status} /></div> : null}>
        {viewing ? <div className="p-5 sm:p-6"><DetailList items={entryDetails(viewing)} /></div> : null}
      </Dialog>
      {editing && tasks.data ? <EntryDialog entry={editing === "new" ? null : editing} from="tasks" people={tasks.data.people} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
