import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowLeft, Check, ChevronDown, CircleAlert, LayoutGrid, Loader2, Music, PanelRightOpen, Rows3, Search, ShieldCheck, Undo2, Upload, Users, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Card, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { inputClass, selectClass } from "@/features/admin/parts";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { errText, LevelChip, SlotStatusChip } from "./event-parts";
import { useProgramme } from "./event-queries";
import { civilDay, zoneDate, zoneDay, zoneSlot, zoneTime } from "./event-time";
import {
  CHECK_LABEL,
  SLOT_STATUS_LABEL,
  SLOT_TYPE_LABEL,
  zoneLabel,
  type Check as ProgrammeCheck,
  type CheckKind,
  type CheckLevel,
  type ProgrammeResponse,
  type ProgrammeSlot,
  type SlotStatus,
  type SlotType,
} from "./event-types";
import { useSlotSaver } from "./programme-hooks";
import { useChangeAsker } from "./ChangeDialog";
import { SlotDrawer } from "./SlotDrawer";

/**
 * The programme (M10 step 2, PRD EV-11 to EV-13): a grid by day with inline
 * edits that save row by row, bulk changes, undo of the last change,
 * keyboard moves and virtual scrolling; a day-by-hour timeline; and the checks.
 */

export function ProgrammePage() {
  const { id } = useParams();
  const q = useProgramme(id);
  if (q.isError) return <ErrorBanner>{q.error.message}</ErrorBanner>;
  if (!q.data) return <Skeleton className="mt-6 h-150 w-full rounded-3xl" />;
  return <View p={q.data} />;
}

type Filters = { day: string; q: string; status: "" | SlotStatus; type: "" | SlotType; attention: boolean };

function View({ p }: { p: ProgrammeResponse }) {
  const navigate = useNavigate();
  const tz = p.event.timeZone;
  const changer = useChangeAsker();
  const saver = useSlotSaver(p.event.id, changer.ask);
  const [view, setView] = useState<"grid" | "timeline">("grid");
  const [f, setF] = useState<Filters>({ day: p.days[0]?.date ?? "", q: "", status: "", type: "", attention: false });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const openSlot = p.slots.find((s) => s.id === open) ?? null;

  const rows = useMemo(() => {
    const term = f.q.trim().toLowerCase();
    return p.slots.filter(
      (s) =>
        (!f.day || zoneDate(s.startsAt, tz) === f.day) &&
        (!f.status || s.status === f.status) &&
        (!f.type || s.type === f.type) &&
        (!f.attention || s.level === "error" || s.level === "flag") &&
        (!term || `${s.title} ${s.display}`.toLowerCase().includes(term)),
    );
  }, [p.slots, f, tz]);

  // Ctrl+Z undoes the last change, unless you're typing in a field.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) && saver.last) {
        e.preventDefault();
        void saver.undo();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [saver]);

  const counts = { error: 0, flag: 0, info: 0 } as Record<CheckLevel, number>;
  for (const c of p.checks) counts[c.level] += 1;

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-5">
      <motion.div variants={fadeUp}>
        <Link to={`/events/${p.event.id}`} className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> {p.event.name}
        </Link>
      </motion.div>
      <PageHeader meta={`${p.slots.length} slots over ${p.days.length} days, in ${zoneLabel(tz).toLowerCase()}.${p.can.edit ? " Changes save as you go." : ""}`}
        title="Programme"
        actions={
          <>
            <div className="inline-flex rounded-xl border border-line bg-white p-1" role="group" aria-label="View">
              {(
                [
                  ["grid", "Grid", Rows3],
                  ["timeline", "Timeline", LayoutGrid],
                ] as const
              ).map(([v, label, Icon]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-bold", view === v ? "bg-maroon-700 text-cream-50" : "text-muted hover:text-ink")}
                >
                  <Icon className="size-4" aria-hidden /> {label}
                </button>
              ))}
            </div>
            {p.can.edit ? (
              <Button variant="ghost" icon={<Upload className="size-4" />} onClick={() => void navigate(`/events/${p.event.id}/import`)}>
                Import
              </Button>
            ) : null}
            <Button variant="ghost" icon={<Music className="size-4" />} onClick={() => void navigate(`/events/${p.event.id}/music`)}>
              Band Formation
            </Button>
            <Button variant="ghost" icon={<ShieldCheck className="size-4" />} onClick={() => void navigate(`/events/${p.event.id}/cover`)}>
              Cover Shifts
            </Button>
            {p.can.directory ? (
              <Button variant="ghost" icon={<Users className="size-4" />} onClick={() => void navigate("/events/people")}>
                People Directory
              </Button>
            ) : null}
          </>
        }
      />

      <motion.div variants={fadeUp}>
        <ChecksPanel checks={p.checks} counts={counts} onOpen={setOpen} />
      </motion.div>

      {view === "grid" ? (
        <motion.div variants={fadeUp} className="space-y-3">
          <Toolbar p={p} f={f} setF={setF} />
          <BulkBar p={p} selected={selected} clear={() => setSelected(new Set())} saver={saver} />
          {saver.last && p.can.edit ? (
            <div className="flex items-center gap-2 text-sm">
              <Button size="sm" variant="ghost" icon={<Undo2 className="size-4" />} onClick={() => void saver.undo()}>
                Undo
              </Button>
              <span className="text-muted">{saver.last.label} (Ctrl+Z)</span>
            </div>
          ) : null}
          <Grid p={p} rows={rows} all={!f.day} selected={selected} setSelected={setSelected} onOpen={setOpen} saver={saver} />
        </motion.div>
      ) : (
        <motion.div variants={fadeUp}>
          <Timeline p={p} onOpen={setOpen} />
        </motion.div>
      )}
      <SlotDrawer p={p} slot={openSlot} onClose={() => setOpen(null)} saver={saver} />
      {changer.dialog}
    </motion.div>
  );
}

/* ============================================================ checks (EV-13) */

const KIND_ORDER: CheckKind[] = ["clash", "consecutive", "no_contact", "unconfirmed", "empty", "cover_gap", "open_prayer", "gap"];

function ChecksPanel({ checks, counts, onOpen }: { checks: ProgrammeCheck[]; counts: Record<CheckLevel, number>; onOpen: (id: string) => void }) {
  const [show, setShow] = useState(false);
  const groups = KIND_ORDER.map((k) => ({ kind: k, items: checks.filter((c) => c.kind === k) })).filter((g) => g.items.length);
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-lg font-semibold text-maroon-800">Checks</h2>
        {counts.error ? (
          <LevelChip level="error" n={counts.error} />
        ) : (
          <span className="inline-flex items-center gap-1 text-sm font-bold text-ok">
            <Check className="size-4" aria-hidden /> Nobody booked in two places at once
          </span>
        )}
        {counts.flag ? <LevelChip level="flag" n={counts.flag} /> : null}
        {counts.info ? <LevelChip level="info" n={counts.info} /> : null}
        {groups.length ? (
          <button type="button" aria-expanded={show} onClick={() => setShow((x) => !x)} className="ml-auto inline-flex items-center gap-1 text-sm font-bold text-maroon-700 hover:underline">
            {show ? "Hide the list" : "Show the list"} <ChevronDown className={cn("size-4 transition-transform", show && "rotate-180")} aria-hidden />
          </button>
        ) : null}
      </div>
      {show ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {groups.map((g) => (
            <section key={g.kind}>
              <h3 className="mb-2 text-sm font-bold text-ink">
                {CHECK_LABEL[g.kind]} ({g.items.length})
              </h3>
              <ul className="space-y-1.5">
                {g.items.slice(0, 6).map((c) => (
                  <li key={c.id} className="flex items-start gap-2 text-sm">
                    <LevelChip level={c.level} />
                    <span className="flex-1 text-ink">{c.text}</span>
                    <button type="button" onClick={() => onOpen(c.slotIds[0]!)} className="shrink-0 text-xs font-bold text-maroon-700 hover:underline">
                      Open
                    </button>
                  </li>
                ))}
                {g.items.length > 6 ? <li className="text-xs text-muted">and {g.items.length - 6} more. Filter the grid by "Needs attention" to see them.</li> : null}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

/* ============================================================ toolbar and bulk actions */

function Toolbar({ p, f, setF }: { p: ProgrammeResponse; f: Filters; setF: (f: Filters) => void }) {
  return (
    <Card className="space-y-3 p-4 sm:p-5">
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Day">
        {[{ date: "", label: "All days", n: p.slots.length }, ...p.days.map((d) => ({ date: d.date, label: civilDay(d.date), n: d.slots }))].map((d) => (
          <button
            key={d.date || "all"}
            type="button"
            aria-pressed={f.day === d.date}
            onClick={() => setF({ ...f, day: d.date })}
            className={cn(
              "inline-flex h-9 shrink-0 items-center rounded-full border px-3.5 text-sm font-bold whitespace-nowrap transition-colors",
              f.day === d.date ? "border-maroon-700 bg-maroon-700 text-cream-50" : "border-line bg-white text-muted hover:text-ink",
            )}
          >
            {d.label} ({d.n})
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_11rem_11rem_auto]">
        <label className="relative block">
          <span className="sr-only">Search the programme</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Search by minister or title…" className={cn(inputClass(), "pl-10")} />
        </label>
        <label>
          <span className="sr-only">Status</span>
          <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Filters["status"] })} className={selectClass(!!f.status)}>
            <option value="">Every status</option>
            {Object.entries(SLOT_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Type</span>
          <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as Filters["type"] })} className={selectClass(!!f.type)}>
            <option value="">Every type</option>
            {Object.entries(SLOT_TYPE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          aria-pressed={f.attention}
          onClick={() => setF({ ...f, attention: !f.attention })}
          className={cn("inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border px-3.5 text-sm font-bold", f.attention ? "border-gold-600 bg-gold-100 text-gold-800" : "border-line bg-white text-muted hover:text-ink")}
        >
          <CircleAlert className="size-4" aria-hidden /> Needs attention
        </button>
      </div>
    </Card>
  );
}

function BulkBar({ p, selected, clear, saver }: { p: ProgrammeResponse; selected: Set<string>; clear: () => void; saver: ReturnType<typeof useSlotSaver> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  if (!p.can.edit || (!selected.size && !skipped.length)) return null;
  const run = async (patch: { status?: SlotStatus; type?: SlotType; isPublic?: boolean }) => {
    setBusy(true);
    try {
      const chosen = p.slots.filter((s) => selected.has(s.id));
      const items = chosen.map((s) => ({ id: s.id, version: s.version }));
      const change = await saver.askFor(chosen, Object.keys(patch), `${chosen.length} ${chosen.length === 1 ? "slot" : "slots"} changed`);
      if (change === null) {
        setBusy(false);
        return;
      }
      const r = await api.events.bulk(p.event.id, items, patch, change);
      saver.replace(r.programme);
      setSkipped(r.skipped.map((x) => x.reason));
      toast.show(`${r.changed} ${r.changed === 1 ? "slot" : "slots"} changed${r.skipped.length ? `, ${r.skipped.length} skipped` : ""}`);
      clear();
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
    setBusy(false);
  };
  return (
    <div className="space-y-2 rounded-2xl border border-maroon-200 bg-maroon-100/40 p-3">
      {selected.size ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-maroon-900">{selected.size} selected</span>
          <label>
            <span className="sr-only">Set status</span>
            <select value="" disabled={busy} onChange={(e) => e.target.value && void run({ status: e.target.value as SlotStatus })} className={cn(selectClass(), "h-9 w-40")}>
              <option value="">Set status…</option>
              {Object.entries(SLOT_STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Set type</span>
            <select value="" disabled={busy} onChange={(e) => e.target.value && void run({ type: e.target.value as SlotType })} className={cn(selectClass(), "h-9 w-40")}>
              <option value="">Set type…</option>
              {Object.entries(SLOT_TYPE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <Button size="sm" variant="ghost" onClick={() => void run({ isPublic: true })} disabled={busy}>
            Show in public
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void run({ isPublic: false })} disabled={busy}>
            Hide from public
          </Button>
          <Button size="sm" variant="subtle" icon={<X className="size-4" />} onClick={clear}>
            Clear
          </Button>
          {busy ? <Loader2 className="size-4 animate-spin text-maroon-700" aria-label="Saving" /> : null}
        </div>
      ) : null}
      {skipped.length ? (
        <div className="text-sm">
          <p className="flex items-center justify-between font-bold text-ink">
            Not changed ({skipped.length})
            <button type="button" className="text-xs font-bold text-maroon-700 hover:underline" onClick={() => setSkipped([])}>
              Dismiss
            </button>
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">
            {skipped.slice(0, 8).map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/* ============================================================ the grid (EV-11) */

const COLS = "grid grid-cols-[2.75rem_10rem_minmax(11rem,1.1fr)_minmax(13rem,1.5fr)_9.5rem_9.5rem_4.5rem_4.5rem] items-center";
const COL_NAMES = ["Select", "Time", "Title or theme", "Who", "Type", "Status", "Public", "Open"];

function Grid({
  p,
  rows,
  all,
  selected,
  setSelected,
  onOpen,
  saver,
}: {
  p: ProgrammeResponse;
  rows: ProgrammeSlot[];
  all: boolean;
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
  onOpen: (id: string) => void;
  saver: ReturnType<typeof useSlotSaver>;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => 60, overscan: 8 });
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id));

  /** Arrow keys move between cells (inside a list or a text field, hold Ctrl). */
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    const row = Number(t.dataset.row);
    const col = Number(t.dataset.col);
    if (Number.isNaN(row) || Number.isNaN(col)) return;
    const typing = t.tagName === "SELECT" || (t.tagName === "INPUT" && (t as HTMLInputElement).type === "text");
    if (typing && !e.ctrlKey && !e.metaKey) return;
    const d = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }[e.key];
    if (!d) return;
    e.preventDefault();
    const r = Math.min(rows.length - 1, Math.max(0, row + d[0]!));
    let c = col + d[1]!;
    if (c < 0 || c > 7) c = col;
    if (!p.can.edit && c !== 3 && c !== 7) c = d[1]! ? col : 7;
    v.scrollToIndex(r, { align: "auto" });
    requestAnimationFrame(() => scroller.current?.querySelector<HTMLElement>(`[data-row="${r}"][data-col="${c}"]`)?.focus());
  };

  if (!rows.length) return <Card className="p-8 text-center text-sm text-muted">No slots match. Try another day or filter.</Card>;

  return (
    <div className="overflow-hidden rounded-3xl border border-white bg-white shadow-card">
      <p className="border-b border-line px-4 py-2 text-xs text-muted">
        {rows.length} {rows.length === 1 ? "slot" : "slots"}. {p.can.edit ? "Each row saves on its own. Arrow keys move between rows; inside a list or a text field, hold Ctrl." : "You can look, not change."}
      </p>
      <div ref={scroller} style={{ height: rows.length * 60 + 46 }} className="max-h-[65vh] overflow-auto" role="grid" aria-label="Programme" aria-rowcount={rows.length + 1} aria-multiselectable="true" onKeyDown={onKey}>
        <div className="min-w-240">
          <div role="row" aria-rowindex={1} className={cn(COLS, "sticky top-0 z-10 border-b border-line bg-cream-50 px-2 text-xs font-extrabold tracking-wider text-muted uppercase")}>
            <div role="columnheader" className="py-2.5 pl-1">
              {p.can.edit ? (
                <input type="checkbox" aria-label="Select every slot shown" checked={allOn} onChange={() => setSelected(allOn ? new Set() : new Set(rows.map((r) => r.id)))} className="size-4 accent-maroon-700" />
              ) : (
                <span className="sr-only">Select</span>
              )}
            </div>
            {COL_NAMES.slice(1).map((c) => (
              <div key={c} role="columnheader" className={cn("py-2.5 pr-2", c === "Open" && "sr-only")}>
                {c}
              </div>
            ))}
          </div>
          <div style={{ height: v.getTotalSize() }} className="relative">
            {v.getVirtualItems().map((vi) => {
              const s = rows[vi.index]!;
              return (
                <Row
                  key={s.id}
                  s={s}
                  i={vi.index}
                  top={vi.start}
                  tz={p.event.timeZone}
                  all={all}
                  edit={p.can.edit}
                  checked={selected.has(s.id)}
                  onCheck={() => {
                    const n = new Set(selected);
                    if (n.has(s.id)) n.delete(s.id);
                    else n.add(s.id);
                    setSelected(n);
                  }}
                  onOpen={() => onOpen(s.id)}
                  state={saver.rows[s.id]}
                  save={(patch, label) => void saver.patch(s.id, patch, label)}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({
  s,
  i,
  top,
  tz,
  all,
  edit,
  checked,
  onCheck,
  onOpen,
  state,
  save,
}: {
  s: ProgrammeSlot;
  i: number;
  top: number;
  tz: string;
  all: boolean;
  edit: boolean;
  checked: boolean;
  onCheck: () => void;
  onOpen: () => void;
  state: string | undefined;
  save: (p: Partial<ProgrammeSlot>, label: string) => void;
}) {
  const [title, setTitle] = useState(s.title);
  useEffect(() => setTitle(s.title), [s.title]);
  const when = `${zoneDay(s.startsAt, tz)} ${zoneTime(s.startsAt, tz)}`;
  const commit = () => {
    if (title.trim() !== s.title) save({ title }, `Title of ${when}`);
  };
  const cell = (col: number) => ({ "data-row": i, "data-col": col });
  return (
    <div
      role="row"
      aria-rowindex={i + 2}
      aria-selected={checked}
      style={{ transform: `translateY(${top}px)` }}
      className={cn(COLS, "absolute inset-x-0 top-0 h-15 border-b border-line/70 px-2 text-sm", checked ? "bg-maroon-100/40" : s.level === "error" ? "bg-crit-soft/50" : "hover:bg-cream-50")}
    >
      <div role="gridcell" className="pl-1">
        {edit ? <input {...cell(0)} type="checkbox" aria-label={`Select ${when}`} checked={checked} onChange={onCheck} className="size-4 accent-maroon-700" /> : null}
      </div>
      <div role="gridcell" className="pr-2 leading-tight">
        {all ? <span className="block text-xs font-bold text-muted">{zoneDay(s.startsAt, tz)}</span> : null}
        <span className="font-bold whitespace-nowrap text-ink">{zoneSlot(s.startsAt, s.endsAt, tz)}</span>
        {s.level === "error" || s.level === "flag" ? (
          <span className="block">
            <LevelChip level={s.level} />
          </span>
        ) : null}
      </div>
      <div role="gridcell" className="pr-2">
        {edit ? (
          <input
            {...cell(2)}
            type="text"
            value={title}
            maxLength={80}
            aria-label={`Title of ${when}`}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") setTitle(s.title);
            }}
            placeholder="Add a title"
            className="h-9 w-full rounded-lg border border-transparent bg-transparent px-2 text-sm hover:border-line focus:border-maroon-600 focus:bg-white focus:ring-4 focus:ring-maroon-600/10 focus:outline-none"
          />
        ) : (
          <span className="px-2">{s.title || <span className="text-muted">—</span>}</span>
        )}
      </div>
      <div role="gridcell" className="min-w-0 pr-2">
        <button {...cell(3)} type="button" onClick={onOpen} className="w-full truncate rounded-lg px-2 py-1.5 text-left hover:bg-cream-100" aria-label={`${s.display || "Nobody yet"}: open ${when}`}>
          {s.display ? <span className="font-semibold text-ink">{s.display}</span> : <span className="text-muted">{s.type === "prayer" ? "Open prayer" : edit ? "Add people" : "Nobody yet"}</span>}
        </button>
      </div>
      <div role="gridcell" className="pr-2">
        {edit ? (
          <select {...cell(4)} value={s.type} aria-label={`Type of ${when}`} onChange={(e) => save({ type: e.target.value as SlotType }, `Type of ${when}`)} className={cn(selectClass(), "h-9")}>
            {Object.entries(SLOT_TYPE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        ) : (
          SLOT_TYPE_LABEL[s.type]
        )}
      </div>
      <div role="gridcell" className="pr-2">
        {edit ? (
          <select {...cell(5)} value={s.status} aria-label={`Status of ${when}`} onChange={(e) => save({ status: e.target.value as SlotStatus }, `Status of ${when}`)} className={cn(selectClass(), "h-9")}>
            {Object.entries(SLOT_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        ) : (
          <SlotStatusChip s={s.status} />
        )}
      </div>
      <div role="gridcell" className="flex items-center gap-1.5">
        <input
          {...cell(6)}
          type="checkbox"
          checked={s.isPublic}
          disabled={!edit}
          aria-label={`Show ${when} in public`}
          onChange={(e) => save({ isPublic: e.target.checked }, `Public setting of ${when}`)}
          className="size-4 accent-maroon-700"
        />
        <span className="text-xs text-muted">{s.isPublic ? "Yes" : "No"}</span>
      </div>
      <div role="gridcell" className="flex items-center gap-1">
        <button {...cell(7)} type="button" onClick={onOpen} aria-label={`Open ${when}`} className="grid size-9 place-items-center rounded-xl text-muted hover:bg-cream-200 hover:text-maroon-700">
          <PanelRightOpen className="size-4.5" aria-hidden />
        </button>
        <span className="w-4" aria-live="polite">
          {state === "saving" ? <Loader2 className="size-3.5 animate-spin text-muted" aria-label="Saving" /> : state === "saved" ? <Check className="size-3.5 text-ok" aria-label="Saved" /> : state === "error" ? <CircleAlert className="size-3.5 text-crit" aria-label="Not saved" /> : null}
        </span>
      </div>
    </div>
  );
}

/* ============================================================ the timeline (EV-12) */

const SHORT: Record<SlotStatus, string> = { open: "O", pencilled: "P", invited: "I", confirmed: "C", declined: "D", cancelled: "X", completed: "✓" };
const CELL: Record<SlotStatus, string> = {
  open: "bg-white text-muted border-line",
  pencilled: "bg-phase-soft text-phase border-phase/30",
  invited: "bg-gold-100 text-gold-800 border-gold-300",
  confirmed: "bg-ok-soft text-ok border-ok/30",
  declined: "bg-crit-soft text-crit border-crit/30",
  cancelled: "bg-crit-soft text-crit border-crit/30",
  completed: "bg-maroon-100 text-maroon-700 border-maroon-200",
};

function Timeline({ p, onOpen }: { p: ProgrammeResponse; onOpen: (id: string) => void }) {
  const tz = p.event.timeZone;
  const byDay = new Map<string, Map<number, ProgrammeSlot>>();
  for (const s of p.slots) {
    const d = zoneDate(s.startsAt, tz);
    const h = Number(toHour(s.startsAt, tz));
    if (!byDay.has(d)) byDay.set(d, new Map());
    if (!byDay.get(d)!.has(h)) byDay.get(d)!.set(h, s);
  }
  const hours = Array.from({ length: 24 }, (_, h) => h);
  return (
    <Card className="p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap gap-2" aria-label="Key">
        {(Object.keys(SHORT) as SlotStatus[]).map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5 text-xs font-bold text-muted">
            <span className={cn("grid size-5 place-items-center rounded border text-[10px] font-extrabold", CELL[s])}>{SHORT[s]}</span>
            {SLOT_STATUS_LABEL[s]}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-muted">
          <span className="size-2 rounded-full bg-gold-600" /> Has a flag
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-1 text-xs">
          <thead>
            <tr>
              <th scope="col" className="sr-only">
                Day
              </th>
              {hours.map((h) => (
                <th key={h} scope="col" className="w-7 text-center text-[11px] font-bold text-muted">
                  {h === 0 ? "12a" : h < 12 ? `${h}a` : h === 12 ? "12p" : `${h - 12}p`}
                </th>
              ))}
              <th scope="col" className="pl-2 text-left font-bold text-muted">
                Slots
              </th>
            </tr>
          </thead>
          <tbody>
            {p.days.map((d) => (
              <tr key={d.date}>
                <th scope="row" className="pr-2 text-left font-bold whitespace-nowrap text-ink">
                  {civilDay(d.date)}
                </th>
                {hours.map((h) => {
                  const s = byDay.get(d.date)?.get(h);
                  return (
                    <td key={h} className="p-0">
                      {s ? (
                        <button
                          type="button"
                          onClick={() => onOpen(s.id)}
                          aria-label={`${civilDay(d.date)}, ${zoneSlot(s.startsAt, s.endsAt, tz)}: ${s.display || "nobody yet"}, ${SLOT_STATUS_LABEL[s.status]}${s.level === "error" ? ", has an error" : s.level === "flag" ? ", has a flag" : ""}`}
                          title={`${zoneSlot(s.startsAt, s.endsAt, tz)} · ${s.display || "Nobody yet"} · ${SLOT_STATUS_LABEL[s.status]}`}
                          className={cn("relative grid size-7 place-items-center rounded-md border font-extrabold transition-transform hover:scale-110", CELL[s.status], s.level === "error" && "ring-2 ring-crit")}
                        >
                          {SHORT[s.status]}
                          {s.level === "flag" ? <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-gold-600" aria-hidden /> : null}
                        </button>
                      ) : (
                        <span className="block size-7 rounded-md bg-cream-100" aria-hidden />
                      )}
                    </td>
                  );
                })}
                <td className="pl-2 leading-tight whitespace-nowrap">
                  <span className="block font-bold text-ink">{d.slots}</span>
                  <span className="block text-[11px] text-muted">
                    {d.byStatus.confirmed ?? d.byStatus.completed ?? 0} {d.byStatus.completed ? "done" : "confirmed"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const toHour = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(new Date(iso));

