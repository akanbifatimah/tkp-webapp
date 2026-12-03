import { ArrowDown, ArrowUp, Combine, Plus, Search, Split, Trash2, UserPlus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DetailList } from "@/components/ui/DataTable";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { Field, IconAction, inputClass, selectClass } from "@/features/admin/parts";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { CheckRow, errText, LevelChip } from "./event-parts";
import { usePeople } from "./event-queries";
import { zoneDay, zoneSlot } from "./event-time";
import {
  PARTICIPANT_ROLE_LABEL,
  SLOT_STATUS_LABEL,
  SLOT_TYPE_LABEL,
  type Check,
  type ParticipantInput,
  type ParticipantRole,
  type ProgrammeResponse,
  type ProgrammeSlot,
  type SlotPatch,
  type SlotStatus,
  type SlotType,
} from "./event-types";
import { BandChip } from "./music-parts";
import { PersonDialog } from "./PersonDialog";
import type { useSlotSaver } from "./programme-hooks";

/** One slot (EV-5, EV-6): its details, who's in it in order, and split or merge (EV-4). */
export function SlotDrawer({
  p,
  slot,
  onClose,
  saver,
}: {
  p: ProgrammeResponse;
  slot: ProgrammeSlot | null;
  onClose: () => void;
  saver: ReturnType<typeof useSlotSaver>;
}) {
  const tz = p.event.timeZone;
  const label = slot ? `${zoneDay(slot.startsAt, tz)}, ${zoneSlot(slot.startsAt, slot.endsAt, tz)}` : "";
  return (
    <Drawer open={!!slot} onClose={onClose} label={label || "Slot"}>
      {slot ? <Body key={`${slot.id}-${slot.version}`} p={p} slot={slot} label={label} saver={saver} onClose={onClose} /> : null}
    </Drawer>
  );
}

function Body({ p, slot, label, saver, onClose }: { p: ProgrammeResponse; slot: ProgrammeSlot; label: string; saver: ReturnType<typeof useSlotSaver>; onClose: () => void }) {
  const edit = p.can.edit;
  const toast = useToast();
  const confirm = useConfirm();
  const checks = p.checks.filter((c) => c.slotIds.includes(slot.id));
  const [d, setD] = useState<SlotPatch>({ title: slot.title, type: slot.type, status: slot.status, isPublic: slot.isPublic, publicNote: slot.publicNote, internalNote: slot.internalNote });
  const [people, setPeople] = useState<(ParticipantInput & { name: string })[]>(slot.participants.map((x) => ({ personId: x.personId, role: x.role, label: x.label, name: [x.title, x.name].filter(Boolean).join(" ") })));
  const [peopleErr, setPeopleErr] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const changed = (Object.keys(d) as (keyof SlotPatch)[]).filter((k) => d[k] !== slot[k]);
  const peopleChanged = JSON.stringify(people.map(({ name: _n, ...x }) => x)) !== JSON.stringify(slot.participants.map((x) => ({ personId: x.personId, role: x.role, label: x.label })));
  const next = p.slots.find((s) => s.startsAt === slot.endsAt) ?? null;

  const saveDetails = async () => {
    setBusy("details");
    const patch = Object.fromEntries(changed.map((k) => [k, d[k]])) as SlotPatch;
    if (await saver.patch(slot.id, patch, `${label} details`)) toast.show("Slot saved");
    setBusy(null);
  };
  const savePeople = async () => {
    setBusy("people");
    setPeopleErr({});
    try {
      if (
        await saver.setPeople(
          slot.id,
          people.map(({ name: _n, ...x }) => x),
        )
      )
        toast.show("People saved");
    } catch (e) {
      const f = (e as { fields?: Record<string, string[]> }).fields;
      if (f) setPeopleErr(f);
    }
    setBusy(null);
  };
  const move = (i: number, dir: -1 | 1) =>
    setPeople((l) => {
      const c = [...l];
      [c[i], c[i + dir]] = [c[i + dir]!, c[i]!];
      return c;
    });

  return (
    <div className="space-y-6 p-5 sm:p-6">
      <header>
        <p className="text-xs font-extrabold tracking-[0.18em] text-gold-600 uppercase">{p.event.name}</p>
        <h2 className="font-display text-2xl font-semibold text-maroon-950">{label}</h2>
        <p className="mt-1 flex flex-wrap gap-2">
          <Chip>{slot.minutes} minutes</Chip>
          {slot.level ? <LevelChip level={slot.level} /> : null}
        </p>
      </header>

      {checks.length ? <CheckList checks={checks} /> : null}

      <section className="space-y-4">
        <h3 className="font-display text-lg font-semibold text-maroon-800">Details</h3>
        <Field label="Title or theme" htmlFor="sd-title">
          <input id="sd-title" value={d.title ?? ""} onChange={(e) => setD({ ...d, title: e.target.value })} className={inputClass()} maxLength={80} disabled={!edit} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type" htmlFor="sd-type">
            <select id="sd-type" value={d.type} onChange={(e) => setD({ ...d, type: e.target.value as SlotType })} className={selectClass()} disabled={!edit}>
              {Object.entries(SLOT_TYPE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status" htmlFor="sd-status" hint={!slot.participants.length ? "Add who's in the slot to mark it Pencilled, Invited or Confirmed." : undefined}>
            <select id="sd-status" value={d.status} onChange={(e) => setD({ ...d, status: e.target.value as SlotStatus })} className={selectClass()} disabled={!edit}>
              {Object.entries(SLOT_STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <CheckRow checked={!!d.isPublic} onChange={(isPublic) => setD({ ...d, isPublic })} disabled={!edit} label="Show this slot in the public programme" />
        <Field label="Public note" htmlFor="sd-pub" hint="Shown with the slot in the app.">
          <input id="sd-pub" value={d.publicNote ?? ""} onChange={(e) => setD({ ...d, publicNote: e.target.value })} className={inputClass()} maxLength={300} disabled={!edit} />
        </Field>
        <Field label="Internal note" htmlFor="sd-int" hint="Staff only. Never public.">
          <textarea id="sd-int" value={d.internalNote ?? ""} onChange={(e) => setD({ ...d, internalNote: e.target.value })} rows={2} maxLength={500} className={cn(inputClass(), "h-auto py-2.5")} disabled={!edit} />
        </Field>
        {edit ? (
          <Button onClick={() => void saveDetails()} loading={busy === "details"} disabled={!changed.length} disabledReason="Nothing has changed.">
            Save details
          </Button>
        ) : null}
      </section>

      <section className="space-y-3">
        <h3 className="font-display text-lg font-semibold text-maroon-800">Who's in this slot</h3>
        {people.length ? (
          <ol className="space-y-2">
            {people.map((x, i) => (
              <li key={x.personId} className="rounded-2xl border border-line p-3">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 text-sm font-bold text-ink">
                    {i + 1}. {x.name}
                  </span>
                  {edit ? (
                    <>
                      <IconAction label={`Move ${x.name} up`} icon={<ArrowUp />} onClick={() => move(i, -1)} disabled={i === 0} />
                      <IconAction label={`Move ${x.name} down`} icon={<ArrowDown />} onClick={() => move(i, 1)} disabled={i === people.length - 1} />
                      <IconAction
                        label={`Remove ${x.name}`}
                        tone="crit"
                        icon={<Trash2 />}
                        onClick={async () => {
                          if (await confirm({ title: `Take ${x.name} out of this slot?`, body: `They come off ${label} when you save. They stay in the directory.`, confirmLabel: "Take out" }))
                            setPeople((l) => l.filter((_, j) => j !== i));
                        }}
                      />
                    </>
                  ) : null}
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
                  <label className="sr-only" htmlFor={`sd-role-${i}`}>
                    Role
                  </label>
                  <select id={`sd-role-${i}`} value={x.role} disabled={!edit} onChange={(e) => setPeople((l) => l.map((y, j) => (j === i ? { ...y, role: e.target.value as ParticipantRole } : y)))} className={selectClass()}>
                    {Object.entries(PARTICIPANT_ROLE_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <label className="sr-only" htmlFor={`sd-label-${i}`}>
                    Shown as
                  </label>
                  <input
                    id={`sd-label-${i}`}
                    value={x.label ?? ""}
                    disabled={!edit}
                    onChange={(e) => setPeople((l) => l.map((y, j) => (j === i ? { ...y, label: e.target.value || null } : y)))}
                    className={inputClass()}
                    placeholder={i === 0 ? "Shown as (optional), e.g. Min. A / Min. B" : "Shown as (optional)"}
                  />
                </div>
                {peopleErr[`participants.${i}`] ? (
                  <p className="mt-1.5 text-xs font-bold text-crit" role="alert">
                    {peopleErr[`participants.${i}`]![0]}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted">{slot.type === "prayer" ? "Open prayer: nobody needs to be named." : "Nobody yet."}</p>
        )}
        {peopleErr.participants ? (
          <p className="text-xs font-bold text-crit" role="alert">
            {peopleErr.participants[0]}
          </p>
        ) : null}
        {edit ? (
          <>
            <AddPerson onAdd={(id, name) => setPeople((l) => (l.some((y) => y.personId === id) ? l : [...l, { personId: id, role: l.length ? "co_minister" : "minister", label: null, name }]))} canCreate={p.can.editDirectory} />
            <Button onClick={() => void savePeople()} loading={busy === "people"} disabled={!peopleChanged} disabledReason="Nothing has changed.">
              Save people
            </Button>
          </>
        ) : null}
      </section>

      <MusicAndCover p={p} slot={slot} />

      {edit ? (
        <section className="space-y-3 border-t border-line pt-5">
          <h3 className="font-display text-lg font-semibold text-maroon-800">Change the slot's length</h3>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              icon={<Split className="size-4" />}
              loading={busy === "split"}
              disabled={slot.minutes < 30}
              disabledReason="A slot under 30 minutes can't be split."
              onClick={async () => {
                if (!(await confirm({ title: `Split ${label} in two?`, body: "The second half starts Open, with nobody in it. This slot keeps its people and details.", confirmLabel: "Split slot", destructive: false }))) return;
                setBusy("split");
                try {
                  saver.replace(await api.events.split(p.event.id, slot.id, slot.version));
                  toast.show("Slot split in two");
                  onClose();
                } catch (e) {
                  toast.show(errText(e), { tone: "crit" });
                }
                setBusy(null);
              }}
            >
              Split in two
            </Button>
            <Button
              variant="ghost"
              icon={<Combine className="size-4" />}
              loading={busy === "merge"}
              disabled={!next}
              disabledReason="There's no slot straight after this one."
              onClick={async () => {
                if (!next) return;
                const nl = `${zoneSlot(next.startsAt, next.endsAt, p.event.timeZone)}`;
                if (
                  !(await confirm({
                    title: `Merge with the ${nl} slot?`,
                    body: `They become one slot. The ${nl} slot's title, status and notes are dropped; its people${next.display ? ` (${next.display})` : ""} join this one.`,
                    confirmLabel: "Merge slots",
                  }))
                )
                  return;
                setBusy("merge");
                try {
                  saver.replace(await api.events.merge(p.event.id, slot.id, slot.version, next.version));
                  toast.show("Slots merged");
                  onClose();
                } catch (e) {
                  toast.show(errText(e), { tone: "crit" });
                }
                setBusy(null);
              }}
            >
              Merge with the next slot
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

/** M10 step 3: the band, line-up, backup singers and who's on cover. Changed on their own pages. */
function MusicAndCover({ p, slot }: { p: ProgrammeResponse; slot: ProgrammeSlot }) {
  const m = slot.music;
  return (
    <section className="space-y-3 border-t border-line pt-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex-1 font-display text-lg font-semibold text-maroon-800">Music and cover</h3>
        <Link to={`/events/${p.event.id}/music`} className="text-sm font-bold text-maroon-700 hover:underline">
          {p.can.music ? "Change the line-up" : "Band Formation"}
        </Link>
        <Link to={`/events/${p.event.id}/cover`} className="text-sm font-bold text-maroon-700 hover:underline">
          Cover Shifts
        </Link>
      </div>
      <DetailList
        items={[
          ["Band", m.band ? <BandChip band={m.band} /> : "No band"],
          ["Backup singers", m.backup.join(", ")],
          ...m.lineup.map((x): [string, string] => [x.position, x.text]),
          ...slot.cover.map((c): [string, ReactNode] => [c.role, c.name || <Chip tone="gold">Nobody on shift</Chip>]),
        ]}
      />
    </section>
  );
}

function AddPerson({ onAdd, canCreate }: { onAdd: (id: string, name: string) => void; canCreate: boolean }) {
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const r = usePeople({ q, tag: "", inactive: false }, q.trim().length >= 2);
  return (
    <div className="rounded-2xl bg-cream-100 p-3">
      <label className="relative block">
        <span className="sr-only">Find someone in the directory</span>
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find someone in the directory…" className={cn(inputClass(), "pl-10")} />
      </label>
      {q.trim().length >= 2 && r.data ? (
        <ul className="mt-2 space-y-1">
          {r.data.items.slice(0, 6).map((x) => {
            const name = [x.title, x.name].filter(Boolean).join(" ");
            return (
              <li key={x.id}>
                <button type="button" onClick={() => onAdd(x.id, name)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-white">
                  <Plus className="size-4 text-maroon-700" aria-hidden />
                  <span className="font-bold text-ink">{name}</span>
                  <span className="truncate text-muted">· {x.organisation}</span>
                </button>
              </li>
            );
          })}
          {!r.data.items.length ? <li className="px-3 py-2 text-sm text-muted">Nobody by that name.</li> : null}
        </ul>
      ) : null}
      {canCreate ? (
        <button type="button" onClick={() => setCreating(true)} className="mt-2 inline-flex items-center gap-1.5 px-1 text-sm font-bold text-maroon-700 hover:underline">
          <UserPlus className="size-4" aria-hidden /> Add someone new to the directory
        </button>
      ) : null}
      <PersonDialog open={creating} onClose={() => setCreating(false)} person={null} onSaved={(x) => onAdd(x.id, [x.title, x.name].filter(Boolean).join(" "))} />
    </div>
  );
}

export function CheckList({ checks }: { checks: Check[] }) {
  return (
    <ul className="space-y-2">
      {checks.map((c) => (
        <li key={c.id} className={cn("rounded-xl px-3 py-2 text-sm", c.level === "error" ? "bg-crit-soft text-crit" : c.level === "flag" ? "bg-gold-100 text-gold-800" : "bg-cream-200 text-muted")}>
          <LevelChip level={c.level} /> <span className="ml-1 font-semibold">{c.text}</span>
        </li>
      ))}
    </ul>
  );
}
