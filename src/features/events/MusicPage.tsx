import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowUp, Copy, Eye, Link2, Pencil, Plus, Rows3, ShieldCheck, Trash2, X } from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Drawer } from "@/components/ui/Drawer";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, IconAction, inputClass, selectClass } from "@/features/admin/parts";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { CheckRow, errText } from "./event-parts";
import { coverKey, musicKey, programmeKey, useMusic } from "./event-queries";
import { civilDay, zoneDate, zoneDay, zoneSlot } from "./event-time";
import {
  BAND_COLOURS,
  BAND_ICON_LABEL,
  LINEUP_STATE_LABEL,
  type Band,
  type BandColour,
  type BandIcon,
  type BandInput,
  type LineupState,
  type MusicResponse,
  type MusicSlot,
  type UnlinkedName,
} from "./event-types";
import { BAND_ICON, BandChip, bandHex, DayTabs, NamePicker, pickedOf, type Picked } from "./music-parts";

/**
 * Band formation (M10 step 3, PRD EV-8, EV-9): the bands, each slot's
 * line-up by position (a person, Open or Not needed) and its backup
 * singers, and typed names waiting to be linked to the directory.
 */

export function MusicPage() {
  const { id } = useParams();
  const q = useMusic(id);
  if (q.isError) return <ErrorBanner>{q.error.message}</ErrorBanner>;
  if (!q.data) return <Skeleton className="mt-6 h-150 w-full rounded-3xl" />;
  return <View m={q.data} />;
}

/** Cache updates after a save: this board, and the programme and cover pages that show the same slots. */
function useMusicCache(eventId: string) {
  const qc = useQueryClient();
  const touch = () => {
    void qc.invalidateQueries({ queryKey: programmeKey(eventId) });
    void qc.invalidateQueries({ queryKey: coverKey(eventId) });
    void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
  };
  return {
    set: (m: MusicResponse) => {
      qc.setQueryData(musicKey(eventId), m);
      touch();
    },
    patch: (fn: (m: MusicResponse) => MusicResponse) => {
      qc.setQueryData<MusicResponse>(musicKey(eventId), (old) => (old ? fn(old) : old));
      touch();
    },
    reload: () => void qc.invalidateQueries({ queryKey: musicKey(eventId) }),
  };
}

const slotLabel = (s: { startsAt: string; endsAt: string }, tz: string) => `${zoneDay(s.startsAt, tz)}, ${zoneSlot(s.startsAt, s.endsAt, tz)}`;
const cellText = (c: MusicSlot["lineup"][number]) => (c.state === "assigned" ? (c.name ?? "") : LINEUP_STATE_LABEL[c.state]);

function View({ m }: { m: MusicResponse }) {
  const navigate = useNavigate();
  const tz = m.event.timeZone;
  const [day, setDay] = useState(m.days[0]?.date ?? "");
  const [open, setOpen] = useState<string | null>(null);
  const openSlot = m.slots.find((s) => s.id === open) ?? null;
  const filled = m.slots.filter((s) => s.bandId).length;
  const openSeats = m.slots.reduce((n, s) => n + s.lineup.filter((c) => c.state === "open" && m.positions.find((p) => p.id === c.positionId && !p.hidden)).length, 0);

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={fadeUp}>
        <Link to={`/events/${m.event.id}`} className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> {m.event.name}
        </Link>
      </motion.div>
      <PageHeader
        title="Band Formation"
        meta={`${filled} of ${m.slots.length} slots have a band · ${openSeats} open ${openSeats === 1 ? "position" : "positions"}.${m.can.edit ? "" : " You can look, not change."}`}
        actions={
          <>
            <Button variant="ghost" icon={<Rows3 className="size-4" />} onClick={() => void navigate(`/events/${m.event.id}/programme`)}>
              Programme
            </Button>
            <Button variant="ghost" icon={<ShieldCheck className="size-4" />} onClick={() => void navigate(`/events/${m.event.id}/cover`)}>
              Cover Shifts
            </Button>
          </>
        }
      />
      {!m.event.showBand || !m.event.showBackup ? (
        <motion.p variants={fadeUp} className="rounded-2xl bg-cream-200 px-4 py-3 text-sm text-ink">
          {!m.event.showBand && !m.event.showBackup
            ? "Band and backup names stay off the public programme. Change this in the event's setup, step 4."
            : !m.event.showBand
              ? "Band names stay off the public programme. Change this in the event's setup, step 4."
              : "Backup names stay off the public programme. Change this in the event's setup, step 4."}
        </motion.p>
      ) : null}

      <motion.div variants={fadeUp}>
        <Board m={m} day={day} setDay={setDay} onOpen={setOpen} />
      </motion.div>
      <motion.div variants={fadeUp} className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Bands m={m} />
        <Unlinked m={m} />
      </motion.div>
      <LineupDrawer m={m} slot={openSlot} onClose={() => setOpen(null)} tz={tz} />
    </motion.div>
  );
}

/* ============================================================ the board */

function Board({ m, day, setDay, onOpen }: { m: MusicResponse; day: string; setDay: (d: string) => void; onOpen: (id: string) => void }) {
  const tz = m.event.timeZone;
  const toast = useToast();
  const cache = useMusicCache(m.event.id);
  const [band, setBand] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  const visible = m.positions.filter((p) => !p.hidden);
  const bandOf = (id: string | null) => m.bands.find((b) => b.id === id) ?? null;

  const rows = useMemo(
    () =>
      m.slots.filter(
        (s) =>
          (!day || zoneDate(s.startsAt, tz) === day) &&
          (!band || (band === "none" ? !s.bandId : s.bandId === band)) &&
          (!openOnly || s.lineup.some((c) => c.state === "open" && visible.some((p) => p.id === c.positionId))),
      ),
    [m.slots, day, band, openOnly, tz, visible],
  );
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const setBandOn = async (bandId: string | null) => {
    setBusy(true);
    try {
      const items = m.slots.filter((s) => selected.has(s.id)).map((s) => ({ id: s.id, version: s.version }));
      const r = await api.events.bandBulk(m.event.id, { items, bandId });
      cache.set(r.music);
      setSkipped(r.skipped.map((x) => x.reason));
      toast.show(`Band set on ${r.changed} ${r.changed === 1 ? "slot" : "slots"}${r.skipped.length ? `, ${r.skipped.length} skipped` : ""}`);
      setSelected(new Set());
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
      cache.reload();
    }
    setBusy(false);
  };

  const columns: Column<MusicSlot>[] = [
    ...(m.can.edit
      ? [
          {
            id: "select",
            header: <input type="checkbox" aria-label="Select every slot shown" checked={allOn} onChange={() => setSelected(allOn ? new Set() : new Set(rows.map((r) => r.id)))} className="size-4 accent-maroon-700" />,
            label: "Select",
            sortable: false,
            searchable: false,
            exportValue: false as const,
            cell: (s: MusicSlot) => (
              <input
                type="checkbox"
                aria-label={`Select ${slotLabel(s, tz)}`}
                checked={selected.has(s.id)}
                onChange={() => {
                  const n = new Set(selected);
                  if (n.has(s.id)) n.delete(s.id);
                  else n.add(s.id);
                  setSelected(n);
                }}
                className="size-4 accent-maroon-700"
              />
            ),
          },
        ]
      : []),
    {
      id: "time",
      header: "Time",
      value: (s) => s.startsAt,
      exportValue: (s) => slotLabel(s, tz),
      searchable: false,
      className: "whitespace-nowrap",
      cell: (s) => (
        <span className="leading-tight">
          {!day ? <span className="block text-xs font-bold text-muted">{zoneDay(s.startsAt, tz)}</span> : null}
          <span className="font-bold text-ink">{zoneSlot(s.startsAt, s.endsAt, tz)}</span>
        </span>
      ),
    },
    { id: "who", header: "Minister", hideBelow: "lg", value: (s) => s.display, className: "max-w-48 truncate text-sm", cell: (s) => s.display || <span className="text-muted">Nobody yet</span> },
    { id: "band", header: "Band", value: (s) => bandOf(s.bandId)?.name ?? "", cell: (s) => <BandChip band={bandOf(s.bandId)} /> },
    ...visible.map(
      (p): Column<MusicSlot> => ({
        id: `pos-${p.id}`,
        header: p.label,
        hideBelow: "md",
        value: (s) => cellText(s.lineup.find((c) => c.positionId === p.id)!),
        className: "text-sm whitespace-nowrap",
        cell: (s) => {
          const c = s.lineup.find((x) => x.positionId === p.id)!;
          return c.state === "assigned" ? (
            <span className={cn("text-ink", !c.personId && "italic")} title={!c.personId ? "Typed name, not in the directory yet" : undefined}>
              {c.name}
            </span>
          ) : c.state === "open" ? (
            <Chip tone="gold">Open</Chip>
          ) : (
            <span className="text-xs text-muted">Not needed</span>
          );
        },
      }),
    ),
    { id: "backup", header: "Backup", hideBelow: "md", value: (s) => s.backup.map((b) => b.name).join(", "), className: "max-w-56 text-sm", cell: (s) => (s.backup.length ? s.backup.map((b) => b.name).join(", ") : <span className="text-muted">—</span>) },
  ];

  return (
    <div className="space-y-3">
      <Card className="p-4 sm:p-5">
        <DayTabs days={m.days.map((d) => ({ date: d.date, label: civilDay(d.date), n: d.slots }))} value={day} onChange={setDay} all={m.slots.length} />
      </Card>
      {m.can.edit && (selected.size || skipped.length) ? (
        <div className="space-y-2 rounded-2xl border border-maroon-200 bg-maroon-100/40 p-3">
          {selected.size ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-maroon-900">{selected.size} selected</span>
              <label>
                <span className="sr-only">Set the band</span>
                <select value="" disabled={busy} onChange={(e) => e.target.value && void setBandOn(e.target.value === "none" ? null : e.target.value)} className={cn(selectClass(), "h-9 w-48")}>
                  <option value="">Set the band…</option>
                  {m.bands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.name}
                    </option>
                  ))}
                  <option value="none">No band</option>
                </select>
              </label>
              <span className="text-xs text-muted">Line-ups stay as they are.</span>
              <Button size="sm" variant="subtle" icon={<X className="size-4" />} onClick={() => setSelected(new Set())}>
                Clear
              </Button>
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
      ) : null}
      <DataTable
        title="Line-ups"
        rows={rows}
        columns={columns}
        rowKey={(s) => s.id}
        itemLabel={["slot", "slots"]}
        searchPlaceholder="Search by musician, singer or minister"
        exportName={`Band sheet - ${m.event.name}${day ? ` - ${civilDay(day)}` : ""}`}
        printTitle={`Band sheet · ${m.event.name}${day ? ` · ${civilDay(day)}` : ""}`}
        defaultPageSize={50}
        toolbar={
          <>
            <label className="block">
              <span className="sr-only">Band</span>
              <select value={band} onChange={(e) => setBand(e.target.value)} className={cn(selectClass(!!band), "h-10 w-auto")}>
                <option value="">Every band</option>
                {m.bands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.name}
                  </option>
                ))}
                <option value="none">No band yet</option>
              </select>
            </label>
            <CheckRow checked={openOnly} onChange={setOpenOnly} label="Only slots with open positions" />
          </>
        }
        note={<>Names in italics were typed in and aren't in the directory yet. {m.can.edit ? "Open a slot to change its line-up, or select slots to set their band." : ""}</>}
        empty={<EmptyState title="No slots match">Try another day, band or filter.</EmptyState>}
        rowActions={(s) =>
          m.can.edit ? <RowAction label={`Edit the line-up for ${slotLabel(s, tz)}`} icon={<Pencil />} onClick={() => onOpen(s.id)} /> : <RowAction label={`View the line-up for ${slotLabel(s, tz)}`} icon={<Eye />} onClick={() => onOpen(s.id)} />
        }
      />
    </div>
  );
}

/* ============================================================ one slot's line-up */

type Seat = { positionId: string; state: LineupState; who: Picked | null };

function LineupDrawer({ m, slot, onClose, tz }: { m: MusicResponse; slot: MusicSlot | null; onClose: () => void; tz: string }) {
  return (
    <Drawer open={!!slot} onClose={onClose} label={slot ? slotLabel(slot, tz) : "Line-up"}>
      {slot ? <LineupBody key={`${slot.id}-${slot.version}`} m={m} slot={slot} tz={tz} /> : null}
    </Drawer>
  );
}

function LineupBody({ m, slot, tz }: { m: MusicResponse; slot: MusicSlot; tz: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const cache = useMusicCache(m.event.id);
  const edit = m.can.edit;
  const label = slotLabel(slot, tz);
  const visible = m.positions.filter((p) => !p.hidden);
  const hiddenUsed = m.positions.filter((p) => p.hidden && slot.lineup.some((c) => c.positionId === p.id && c.state === "assigned")).length;
  const start = () => ({
    bandId: slot.bandId,
    seats: visible.map((p): Seat => {
      const c = slot.lineup.find((x) => x.positionId === p.id)!;
      return { positionId: p.id, state: c.state, who: c.state === "assigned" ? pickedOf(c) : null };
    }),
    backup: slot.backup.map((b) => pickedOf(b)!),
  });
  const [v, setV] = useState(start);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [copyN, setCopyN] = useState(1);
  const [copyBackup, setCopyBackup] = useState(true);
  const key = (x: typeof v) => JSON.stringify([x.bandId, x.seats.map((s) => [s.positionId, s.state, s.who?.personId, s.who?.freeText]), x.backup.map((b) => [b.personId, b.freeText])]);
  const dirty = key(v) !== key(start());
  const sameDay = m.slots.filter((s) => zoneDate(s.startsAt, tz) === zoneDate(slot.startsAt, tz) && s.startsAt > slot.startsAt);
  const band = m.bands.find((b) => b.id === v.bandId) ?? null;

  if (!edit) {
    const b = m.bands.find((x) => x.id === slot.bandId) ?? null;
    return (
      <div className="space-y-5 p-5 sm:p-6">
        <Head m={m} label={label} slot={slot} />
        <DetailList
          columns={1}
          items={[
            ["Band", b ? <BandChip band={b} /> : "No band"],
            ...visible.map((p): [string, string] => [p.label, cellText(slot.lineup.find((c) => c.positionId === p.id)!)]),
            ["Backup singers", slot.backup.map((x) => x.name).join(", ")],
          ]}
        />
      </div>
    );
  }

  const save = async () => {
    const missing = v.seats.findIndex((s) => s.state === "assigned" && !s.who);
    if (missing >= 0) {
      setFields({ [`lineup.${missing}`]: ["Choose someone, or mark the position Open or Not needed."] });
      return;
    }
    setBusy("save");
    setFields({});
    try {
      const r = await api.events.setLineup(m.event.id, slot.id, {
        bandId: v.bandId,
        lineup: v.seats.map((s) => ({ positionId: s.positionId, state: s.state, personId: s.state === "assigned" ? (s.who?.personId ?? null) : null, freeText: s.state === "assigned" ? (s.who?.freeText ?? null) : null })),
        backup: v.backup.map((b) => ({ personId: b.personId, freeText: b.freeText })),
        version: slot.version,
      });
      cache.patch((old) => ({ ...old, slots: old.slots.map((s) => (s.id === r.slot.id ? r.slot : s)), bands: r.bands, unlinked: r.unlinked }));
      toast.show("Line-up saved");
    } catch (e) {
      if (e instanceof ApiError && e.fields) setFields(e.fields);
      else toast.show(errText(e), { tone: "crit" });
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) cache.reload();
    }
    setBusy(null);
  };

  const copy = async () => {
    const targets = sameDay.slice(0, copyN);
    const replacing = targets.filter((s) => s.bandId || s.lineup.some((c) => c.state === "assigned") || (copyBackup && s.backup.length)).length;
    const ok = await confirm({
      title: `Copy this line-up to ${targets.length} more ${targets.length === 1 ? "slot" : "slots"}?`,
      body: `${zoneSlot(targets[0]!.startsAt, targets.at(-1)!.endsAt, tz)} gets ${band ? band.name : "no band"} and these musicians${copyBackup ? " and backup singers" : ""}.${replacing ? ` The line-up on ${replacing} of them is replaced.` : ""}`,
      confirmLabel: "Copy line-up",
      destructive: replacing > 0,
    });
    if (!ok) return;
    setBusy("copy");
    try {
      const r = await api.events.copyLineup(m.event.id, { fromSlotId: slot.id, items: targets.map((s) => ({ id: s.id, version: s.version })), backup: copyBackup });
      cache.set(r.music);
      toast.show(`Copied to ${r.changed} ${r.changed === 1 ? "slot" : "slots"}${r.skipped.length ? `; ${r.skipped.length} changed by someone else, so skipped` : ""}`);
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
    setBusy(null);
  };

  const setSeat = (i: number, p: Partial<Seat>) => setV((x) => ({ ...x, seats: x.seats.map((s, j) => (j === i ? { ...s, ...p } : s)) }));
  const moveBackup = (i: number, d: -1 | 1) =>
    setV((x) => {
      const b = [...x.backup];
      [b[i], b[i + d]] = [b[i + d]!, b[i]!];
      return { ...x, backup: b };
    });

  return (
    <div className="space-y-6 p-5 sm:p-6">
      <Head m={m} label={label} slot={slot} />

      <Field label="Band" htmlFor="lu-band" error={fields.bandId?.[0]}>
        <select id="lu-band" value={v.bandId ?? ""} onChange={(e) => setV({ ...v, bandId: e.target.value || null })} className={selectClass(!!v.bandId)}>
          <option value="">No band</option>
          {m.bands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.code} · {b.name}
            </option>
          ))}
        </select>
      </Field>

      <section className="space-y-3">
        <h3 className="font-display text-lg font-semibold text-maroon-800">Positions</h3>
        <ol className="space-y-3">
          {v.seats.map((s, i) => {
            const p = visible[i]!;
            const err = fields[`lineup.${i}`]?.[0];
            return (
              <li key={s.positionId} className="rounded-2xl border border-line p-3">
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem] sm:items-center">
                  <span className="text-sm font-bold text-ink">{p.label}</span>
                  <label>
                    <span className="sr-only">{p.label}: who</span>
                    <select value={s.state} onChange={(e) => setSeat(i, { state: e.target.value as LineupState })} className={cn(selectClass(), "h-9")}>
                      {(Object.keys(LINEUP_STATE_LABEL) as LineupState[]).map((k) => (
                        <option key={k} value={k}>
                          {LINEUP_STATE_LABEL[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {s.state === "assigned" ? (
                  <div className="mt-2">
                    <NamePicker id={`lu-${p.id}`} label={`${p.label} player`} value={s.who} onChange={(who) => setSeat(i, { who })} tag="musician" canCreate={m.can.editDirectory} invalid={!!err} />
                  </div>
                ) : null}
                {err ? (
                  <p className="mt-1.5 text-xs font-bold text-crit" role="alert">
                    {err}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
        {hiddenUsed ? <p className="text-xs text-muted">{hiddenUsed} hidden {hiddenUsed === 1 ? "position keeps its name" : "positions keep their names"} on this slot.</p> : null}
      </section>

      <section className="space-y-3">
        <h3 className="font-display text-lg font-semibold text-maroon-800">Backup singers</h3>
        {v.backup.length ? (
          <ol className="space-y-2">
            {v.backup.map((b, i) => (
              <li key={`${b.personId ?? b.freeText}-${i}`} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2">
                <span className="min-w-0 flex-1 text-sm">
                  <span className="font-bold text-ink">
                    {i + 1}. {b.name}
                  </span>
                  {!b.personId ? <span className="block text-xs text-muted">Typed name</span> : null}
                  {fields[`backup.${i}`] ? (
                    <span className="block text-xs font-bold text-crit" role="alert">
                      {fields[`backup.${i}`]![0]}
                    </span>
                  ) : null}
                </span>
                <IconAction label={`Move ${b.name} up`} icon={<ArrowUp />} onClick={() => moveBackup(i, -1)} disabled={i === 0} />
                <IconAction label={`Move ${b.name} down`} icon={<ArrowDown />} onClick={() => moveBackup(i, 1)} disabled={i === v.backup.length - 1} />
                <IconAction
                  label={`Remove ${b.name}`}
                  tone="crit"
                  icon={<Trash2 />}
                  onClick={async () => {
                    if (await confirm({ title: `Take ${b.name} off the backup team?`, body: `They come off ${label} when you save.`, confirmLabel: "Take off" })) setV((x) => ({ ...x, backup: x.backup.filter((_, j) => j !== i) }));
                  }}
                />
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted">No backup singers yet.</p>
        )}
        {fields.backup ? (
          <p className="text-xs font-bold text-crit" role="alert">
            {fields.backup[0]}
          </p>
        ) : null}
        {v.backup.length < 12 ? (
          <NamePicker
            id="lu-backup"
            label="Add a backup singer"
            value={null}
            onChange={(who) => who && setV((x) => ({ ...x, backup: [...x.backup, who] }))}
            tag="singer"
            canCreate={m.can.editDirectory}
          />
        ) : null}
      </section>

      <Button onClick={() => void save()} loading={busy === "save"} disabled={!dirty} disabledReason="Nothing has changed.">
        Save line-up
      </Button>

      {sameDay.length ? (
        <section className="space-y-3 border-t border-line pt-5">
          <h3 className="font-display text-lg font-semibold text-maroon-800">Use this line-up for more slots</h3>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Copy to" htmlFor="lu-copy" className="w-56">
              <select id="lu-copy" value={copyN} onChange={(e) => setCopyN(Number(e.target.value))} className={selectClass()}>
                {sameDay.map((s, i) => (
                  <option key={s.id} value={i + 1}>
                    {i + 1 === sameDay.length ? `The rest of the day (${i + 1})` : i === 0 ? "The next slot" : `The next ${i + 1} slots`}
                  </option>
                ))}
              </select>
            </Field>
            <Button variant="ghost" icon={<Copy className="size-4" />} onClick={() => void copy()} loading={busy === "copy"} disabled={dirty} disabledReason="Save the line-up first.">
              Copy line-up
            </Button>
          </div>
          <CheckRow checked={copyBackup} onChange={setCopyBackup} label="Copy the backup singers too" />
        </section>
      ) : null}
    </div>
  );
}

function Head({ m, label, slot }: { m: MusicResponse; label: string; slot: MusicSlot }) {
  return (
    <header>
      <p className="text-xs font-extrabold tracking-[0.18em] text-gold-600 uppercase">{m.event.name}</p>
      <h2 className="font-display text-2xl font-semibold text-maroon-950">{label}</h2>
      <p className="mt-1 text-sm text-muted">{slot.display ? `Minister: ${slot.display}` : "No minister yet"}</p>
    </header>
  );
}

/* ============================================================ bands */

function Bands({ m }: { m: MusicResponse }) {
  const toast = useToast();
  const confirm = useConfirm();
  const cache = useMusicCache(m.event.id);
  const [edit, setEdit] = useState<Band | "new" | null>(null);
  const columns: Column<Band>[] = [
    { id: "band", header: "Band", value: (b) => `${b.code} ${b.name}`, cell: (b) => <BandChip band={b} /> },
    { id: "label", header: "Label", hideBelow: "sm", value: (b) => b.label, className: "text-sm text-muted", cell: (b) => b.label || "—" },
    { id: "slots", header: "Slots", align: "right", value: (b) => b.slots, searchable: false, className: "tabular-nums", cell: (b) => b.slots },
  ];
  const remove = async (b: Band) => {
    if (!(await confirm({ title: `Delete ${b.name}?`, body: `${b.name} (${b.code}) comes off this event's list of bands. No slot uses it.`, confirmLabel: "Delete band" }))) return;
    try {
      const r = await api.events.removeBand(m.event.id, b.id, b.version);
      cache.patch((old) => ({ ...old, bands: r.bands }));
      toast.show(`${b.name} deleted`);
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
      cache.reload();
    }
  };
  return (
    <>
      <DataTable
        title="Bands"
        rows={m.bands}
        columns={columns}
        rowKey={(b) => b.id}
        itemLabel={["band", "bands"]}
        exportName={`Bands - ${m.event.name}`}
        actions={
          m.can.edit ? (
            <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEdit("new")}>
              Add band
            </Button>
          ) : null
        }
        note="Each band's colour always shows with its code and name."
        empty={<EmptyState title="No bands yet">{m.can.edit ? "Add the bands that play in this event." : "The music coordinator adds the bands."}</EmptyState>}
        rowActions={(b) =>
          m.can.edit ? (
            <>
              <RowAction label={`Edit ${b.name}`} icon={<Pencil />} onClick={() => setEdit(b)} />
              <RowAction
                label={`Delete ${b.name}`}
                icon={<Trash2 />}
                tone="danger"
                onClick={() => void remove(b)}
                disabled={b.slots > 0}
                disabledReason={`Plays in ${b.slots} ${b.slots === 1 ? "slot" : "slots"}. Give ${b.slots === 1 ? "it" : "them"} another band first.`}
              />
            </>
          ) : null
        }
      />
      {edit ? <BandDialog m={m} band={edit === "new" ? null : edit} onClose={() => setEdit(null)} /> : null}
    </>
  );
}

function BandDialog({ m, band, onClose }: { m: MusicResponse; band: Band | null; onClose: () => void }) {
  const toast = useToast();
  const cache = useMusicCache(m.event.id);
  const free = BAND_COLOURS.find((c) => !m.bands.some((b) => b.colour === c.id))?.id ?? "maroon";
  const [v, setV] = useState<BandInput>({ name: band?.name ?? "", code: band?.code ?? "", colour: band?.colour ?? free, icon: band?.icon ?? "music", label: band?.label ?? "" });
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const err = (k: string) => fields[k]?.[0];
  const submit = async () => {
    setBusy(true);
    setFields({});
    try {
      const r = band ? await api.events.editBand(m.event.id, band.id, { ...v, version: band.version }) : await api.events.addBand(m.event.id, v);
      cache.patch((old) => ({ ...old, bands: r.bands }));
      toast.show(band ? `${v.name} saved` : `${v.name} added`);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.fields) setFields(e.fields);
      else toast.show(errText(e), { tone: "crit" });
    }
    setBusy(false);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      subtitle={m.event.name}
      title={band ? `Edit ${band.name}` : "New band"}
      className="max-w-xl"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={busy}>
            {band ? "Save band" : "Add band"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <Field label="Name" htmlFor="bd-name" error={err("name")}>
            <input id="bd-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} className={inputClass(!!err("name"))} maxLength={40} placeholder="Glory Band" />
          </Field>
          <Field label="Code" htmlFor="bd-code" error={err("code")}>
            <input id="bd-code" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} className={inputClass(!!err("code"))} maxLength={4} placeholder="GB" />
          </Field>
        </div>
        <Field label="Label" htmlFor="bd-label" error={err("label")} hint="Optional, e.g. Night watch.">
          <input id="bd-label" value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} className={inputClass(!!err("label"))} maxLength={60} />
        </Field>
        <fieldset>
          <legend className="mb-2 text-sm font-bold text-ink">Colour</legend>
          <div className="flex flex-wrap gap-2">
            {BAND_COLOURS.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={v.colour === c.id}
                onClick={() => setV({ ...v, colour: c.id as BandColour })}
                className={cn("inline-flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-bold", v.colour === c.id ? "border-maroon-700 bg-cream-100 text-ink ring-2 ring-maroon-700/20" : "border-line bg-white text-muted hover:text-ink")}
              >
                <span className="size-4 rounded-full" style={{ backgroundColor: bandHex(c.id) }} aria-hidden />
                {c.label}
              </button>
            ))}
          </div>
          {err("colour") ? <p className="mt-1 text-xs font-bold text-crit">{err("colour")}</p> : null}
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-bold text-ink">Icon</legend>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(BAND_ICON_LABEL) as BandIcon[]).map((k) => {
              const Icon = BAND_ICON[k];
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={v.icon === k}
                  onClick={() => setV({ ...v, icon: k })}
                  className={cn("inline-flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-bold", v.icon === k ? "border-maroon-700 bg-cream-100 text-ink ring-2 ring-maroon-700/20" : "border-line bg-white text-muted hover:text-ink")}
                >
                  <Icon className="size-4" aria-hidden /> {BAND_ICON_LABEL[k]}
                </button>
              );
            })}
          </div>
        </fieldset>
        <div className="rounded-xl bg-cream-100 p-3 text-sm">
          <span className="mr-2 text-xs font-bold text-muted">Preview</span>
          <BandChip band={{ id: "preview", name: v.name || "Band name", code: v.code || "CODE", colour: v.colour, icon: v.icon }} />
        </div>
      </div>
    </Dialog>
  );
}

/* ============================================================ typed names to link (EV-8) */

function Unlinked({ m }: { m: MusicResponse }) {
  const [link, setLink] = useState<UnlinkedName | null>(null);
  const columns: Column<UnlinkedName>[] = [
    { id: "name", header: "Typed name", value: (x) => x.name, cell: (x) => <span className="font-bold text-ink">{x.name}</span> },
    { id: "uses", header: "Used", align: "right", value: (x) => x.uses, searchable: false, className: "tabular-nums", cell: (x) => `${x.uses} ${x.uses === 1 ? "time" : "times"}` },
  ];
  return (
    <>
      <DataTable
        title="Names to link"
        rows={m.unlinked}
        columns={columns}
        rowKey={(x) => x.name}
        itemLabel={["name", "names"]}
        exportName={`Typed names - ${m.event.name}`}
        note="Musicians, singers and cover people typed in without a directory entry. Linking one updates every slot and shift that uses the name."
        empty={<EmptyState title="Every name is linked">Everyone on the line-ups and cover shifts is in the directory.</EmptyState>}
        rowActions={(x) => (m.can.edit && m.can.directory ? <RowAction label={`Link ${x.name} to the directory`} icon={<Link2 />} onClick={() => setLink(x)} /> : null)}
      />
      {link ? <LinkDialog m={m} name={link} onClose={() => setLink(null)} /> : null}
    </>
  );
}

function LinkDialog({ m, name, onClose }: { m: MusicResponse; name: UnlinkedName; onClose: () => void }) {
  const toast = useToast();
  const cache = useMusicCache(m.event.id);
  const [who, setWho] = useState<Picked | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!who?.personId) return;
    setBusy(true);
    try {
      const r = await api.events.linkName(m.event.id, name.name, who.personId);
      cache.reload();
      cache.patch((old) => ({ ...old, unlinked: r.unlinked }));
      toast.show(r.linked ? `${name.name} linked to ${who.name} in ${r.linked} ${r.linked === 1 ? "place" : "places"}` : `${who.name} is already in those slots, so the typed name stays`);
      onClose();
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
    setBusy(false);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      subtitle="Link to the directory"
      title={name.name}
      className="max-w-lg"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={busy} disabled={!who?.personId} disabledReason="Choose who it is first.">
            Link name
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-ink">
          “{name.name}” is used {name.uses} {name.uses === 1 ? "time" : "times"} in {m.event.name}. Choose who it is; every use then points to their directory entry.
        </p>
        <NamePicker id="ln-who" label="Who it is" value={who} onChange={setWho} directoryOnly canCreate={m.can.editDirectory} />
      </div>
    </Dialog>
  );
}
