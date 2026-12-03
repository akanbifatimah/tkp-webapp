import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarClock, Eye, Music, Pencil, Plus, Rows3, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { errText, LevelChip } from "./event-parts";
import { coverKey, musicKey, programmeKey, useCover } from "./event-queries";
import { civilDay, zoneDate, zoneDay, zoneEnd, zoneRange, zoneTime } from "./event-time";
import type { CoverGap, CoverResponse, CoverRole, CoverShift, PersonTag, Revealed } from "./event-types";
import { NamePicker, pickedOf, type Picked } from "./music-parts";

/**
 * Cover shifts (M10 step 3, PRD EV-10): a daily choir director and a duty
 * manager (or custom roles), each shift spanning whole slots. Shifts in one
 * role can't overlap; gaps are flagged. Slots read their cover from the
 * shifts, so editing a shift updates every slot in its range.
 */

export function CoverPage() {
  const { id } = useParams();
  const q = useCover(id);
  if (q.isError) return <ErrorBanner>{q.error.message}</ErrorBanner>;
  if (!q.data) return <Skeleton className="mt-6 h-150 w-full rounded-3xl" />;
  return <View c={q.data} />;
}

type Editing = { roleId: string; shift: CoverShift | null; from?: string; to?: string };
const TAG: Partial<Record<CoverRole["kind"], PersonTag>> = { choir_director: "choir_director", duty_manager: "duty_manager" };

function useCoverCache(eventId: string) {
  const qc = useQueryClient();
  return {
    set: (c: CoverResponse) => {
      qc.setQueryData(coverKey(eventId), c);
      // The programme's checks and slot panels show the cover too.
      void qc.invalidateQueries({ queryKey: programmeKey(eventId) });
      void qc.invalidateQueries({ queryKey: musicKey(eventId) });
      void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
    },
    reload: () => void qc.invalidateQueries({ queryKey: coverKey(eventId) }),
  };
}

function View({ c }: { c: CoverResponse }) {
  const navigate = useNavigate();
  const [editing, setEditing] = useState<Editing | null>(null);
  const gaps = c.gaps.length;
  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={fadeUp}>
        <Link to={`/events/${c.event.id}`} className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> {c.event.name}
        </Link>
      </motion.div>
      <PageHeader
        title="Cover Shifts"
        meta={`${c.shifts.length} shifts across ${c.roles.length} ${c.roles.length === 1 ? "role" : "roles"} · ${gaps ? `${gaps} ${gaps === 1 ? "gap" : "gaps"} to fill` : "every slot is covered"}.${c.can.edit ? "" : " You can look, not change."}`}
        actions={
          <>
            <Button variant="ghost" icon={<Rows3 className="size-4" />} onClick={() => void navigate(`/events/${c.event.id}/programme`)}>
              Programme
            </Button>
            <Button variant="ghost" icon={<Music className="size-4" />} onClick={() => void navigate(`/events/${c.event.id}/music`)}>
              Band Formation
            </Button>
          </>
        }
      />
      {!c.roles.length ? (
        <Card className="p-8">
          <EmptyState title="No cover roles yet">Add a daily choir director, a duty manager or your own roles in the event's setup, step 3.</EmptyState>
        </Card>
      ) : null}
      {c.roles.map((r) => (
        <motion.div key={r.id} variants={fadeUp}>
          <RoleSection c={c} role={r} onEdit={setEditing} />
        </motion.div>
      ))}
      {editing ? <ShiftDialog c={c} editing={editing} onClose={() => setEditing(null)} /> : null}
    </motion.div>
  );
}

function RoleSection({ c, role, onEdit }: { c: CoverResponse; role: CoverRole; onEdit: (e: Editing) => void }) {
  const tz = c.event.timeZone;
  const toast = useToast();
  const confirm = useConfirm();
  const cache = useCoverCache(c.event.id);
  const [shown, setShown] = useState<Record<string, Revealed>>({});
  const shifts = c.shifts.filter((s) => s.roleId === role.id);
  const gaps = c.gaps.filter((g) => g.roleId === role.id);
  const lower = role.label.toLowerCase();

  /** "Apply to the rest of the day": run to the end of the day, or up to the next shift in this role. */
  const dayEnd = (s: CoverShift) => {
    const day = zoneDate(s.startsAt, tz);
    const last = c.slots.filter((x) => zoneDate(x.startsAt, tz) === day).at(-1)?.endsAt ?? s.endsAt;
    const next = shifts.find((x) => x.id !== s.id && x.startsAt >= s.endsAt)?.startsAt;
    return next && next < last ? next : last;
  };

  const extend = async (s: CoverShift) => {
    const to = dayEnd(s);
    try {
      const r = await api.events.editShift(c.event.id, s.id, { roleId: s.roleId, personId: s.personId, freeText: s.freeText, phone: "", startsAt: s.startsAt, endsAt: to, version: s.version, keepPhone: true });
      cache.set(r.cover);
      toast.show(`${s.name}'s shift now runs to ${zoneEnd(to, tz)}`);
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
      cache.reload();
    }
  };
  const remove = async (s: CoverShift) => {
    if (!(await confirm({ title: `Delete ${s.name}'s shift?`, body: `Nobody is on ${lower} cover ${zoneRange(s.startsAt, s.endsAt, tz)} until you add another shift. The ${s.slots} ${s.slots === 1 ? "slot shows" : "slots show"} a gap.`, confirmLabel: "Delete shift" }))) return;
    try {
      cache.set((await api.events.removeShift(c.event.id, s.id, s.version)).cover);
      toast.show("Shift deleted");
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
      cache.reload();
    }
  };
  const reveal = async (s: CoverShift) => {
    try {
      const v = await api.events.revealShift(c.event.id, s.id);
      setShown((x) => ({ ...x, [s.id]: v }));
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
  };

  const columns: Column<CoverShift>[] = [
    { id: "when", header: "Shift", value: (s) => s.startsAt, exportValue: (s) => zoneRange(s.startsAt, s.endsAt, tz), searchable: false, className: "text-sm font-bold text-ink", cell: (s) => zoneRange(s.startsAt, s.endsAt, tz) },
    {
      id: "who",
      header: "Who",
      value: (s) => s.name,
      cell: (s) => (
        <span className="leading-tight">
          <span className="block font-bold text-ink">{s.name}</span>
          {!s.personId ? <span className="block text-xs text-muted">Typed name, not in the directory yet</span> : null}
        </span>
      ),
    },
    {
      id: "phone",
      header: "Phone",
      hideBelow: "md",
      sortable: false,
      searchable: false,
      exportValue: false,
      className: "whitespace-nowrap text-sm",
      cell: (s) => (shown[s.id] ? (shown[s.id]!.phone ?? "No phone") : s.hasPhone ? `${s.phone}${s.phoneFromDirectory ? " (directory)" : ""}` : <Chip tone="gold">No phone yet</Chip>),
    },
    { id: "slots", header: "Slots", align: "right", hideBelow: "sm", value: (s) => s.slots, searchable: false, className: "tabular-nums", cell: (s) => s.slots },
  ];

  return (
    <div className="space-y-3">
      <Card className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-xl font-semibold text-maroon-800">{role.label}</h2>
          {gaps.length ? <LevelChip level="flag" n={gaps.length} /> : <Chip tone="ok">Every slot covered</Chip>}
          {c.can.edit ? (
            <Button size="sm" className="ml-auto" icon={<Plus className="size-4" />} onClick={() => onEdit({ roleId: role.id, shift: null })}>
              Add shift
            </Button>
          ) : null}
        </div>
        <Coverage c={c} role={role} />
        {gaps.length ? (
          <ul className="space-y-1.5">
            {gaps.map((g) => (
              <GapRow key={g.slotIds[0]} g={g} tz={tz} lower={lower} canEdit={c.can.edit} onFill={() => onEdit({ roleId: role.id, shift: null, from: g.startsAt, to: g.endsAt })} />
            ))}
          </ul>
        ) : null}
      </Card>
      <DataTable
        rows={shifts}
        columns={columns}
        rowKey={(s) => s.id}
        itemLabel={["shift", "shifts"]}
        exportName={`${role.label} shifts - ${c.event.name}`}
        printTitle={`${role.label} shifts · ${c.event.name}`}
        searchPlaceholder="Search by name"
        note={c.can.contacts ? "Revealing a phone number is written to the access log." : "Phone numbers are hidden. The event owner can give you access."}
        empty={<EmptyState title={`No ${lower} shifts yet`}>{c.can.edit ? "Add a shift to cover the first slots." : "The programme coordinator adds the shifts."}</EmptyState>}
        rowActions={(s) => {
          const to = dayEnd(s);
          return (
            <>
              {c.can.contacts && s.hasPhone && !shown[s.id] ? <RowAction label={`Reveal ${s.name}'s phone number`} icon={<Eye />} onClick={() => void reveal(s)} /> : null}
              {c.can.edit ? (
                <>
                  <RowAction label={`Edit ${s.name}'s shift`} icon={<Pencil />} onClick={() => onEdit({ roleId: role.id, shift: s })} />
                  <RowAction
                    label={`Extend ${s.name}'s shift to the end of the day (${zoneEnd(to, tz)})`}
                    icon={<CalendarClock />}
                    onClick={() => void extend(s)}
                    disabled={to <= s.endsAt}
                    disabledReason="Already runs to the end of the day, or up to the next shift."
                  />
                  <RowAction label={`Delete ${s.name}'s shift`} icon={<Trash2 />} tone="danger" onClick={() => void remove(s)} />
                </>
              ) : null}
            </>
          );
        }}
      />
    </div>
  );
}

function GapRow({ g, tz, lower, canEdit, onFill }: { g: CoverGap; tz: string; lower: string; canEdit: boolean; onFill: () => void }) {
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-xl bg-gold-100 px-3 py-2 text-sm text-gold-800">
      <LevelChip level="flag" />
      <span className="flex-1 font-semibold">
        Nobody on {lower} cover {zoneRange(g.startsAt, g.endsAt, tz)} ({g.slotIds.length} {g.slotIds.length === 1 ? "slot" : "slots"}).
      </span>
      {canEdit ? (
        <button type="button" onClick={onFill} className="text-xs font-bold text-maroon-700 hover:underline">
          Add a shift for this gap
        </button>
      ) : null}
    </li>
  );
}

/** Days by hours: who's on cover each hour, and the gaps (with a word and a mark, not colour alone). */
function Coverage({ c, role }: { c: CoverResponse; role: CoverRole }) {
  const tz = c.event.timeZone;
  const shifts = c.shifts.filter((s) => s.roleId === role.id);
  const hours = Array.from({ length: 24 }, (_, h) => h);
  const at = new Map<string, { id: string; startsAt: string; endsAt: string }>();
  for (const s of c.slots) at.set(`${zoneDate(s.startsAt, tz)}|${Number(zoneHour(s.startsAt, tz))}`, s);
  const initials = (n: string) =>
    n
      .replace(/^(Bro|Sis|Deacon|Deaconess|Pastor|Minister|Dr|Rev)\.?\s+/i, "")
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-1 text-xs">
        <caption className="sr-only">{role.label} cover by hour</caption>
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
          </tr>
        </thead>
        <tbody>
          {c.days.map((d) => (
            <tr key={d.date}>
              <th scope="row" className="pr-2 text-left font-bold whitespace-nowrap text-ink">
                {civilDay(d.date)}
              </th>
              {hours.map((h) => {
                const s = at.get(`${d.date}|${h}`);
                if (!s)
                  return (
                    <td key={h} className="p-0">
                      <span className="block size-7 rounded-md bg-cream-100" aria-hidden />
                    </td>
                  );
                const sh = shifts.find((x) => x.startsAt <= s.startsAt && x.endsAt >= s.endsAt);
                const text = `${zoneDay(s.startsAt, tz)}, ${zoneTime(s.startsAt, tz)}: ${sh ? sh.name : "nobody on cover"}`;
                return (
                  <td key={h} className="p-0">
                    <span
                      title={text}
                      aria-label={text}
                      role="img"
                      className={cn("grid size-7 place-items-center rounded-md border text-[10px] font-extrabold", sh ? "border-ok/30 bg-ok-soft text-ok" : "border-gold-300 bg-gold-100 text-gold-800")}
                    >
                      {sh ? initials(sh.name) : "!"}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted">Each square is an hour, with the initials of who's on cover. “!” means nobody is on shift.</p>
    </div>
  );
}

const zoneHour = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(new Date(iso));

/* ============================================================ add or change a shift */

function ShiftDialog({ c, editing, onClose }: { c: CoverResponse; editing: Editing; onClose: () => void }) {
  const tz = c.event.timeZone;
  const toast = useToast();
  const cache = useCoverCache(c.event.id);
  const role = c.roles.find((r) => r.id === editing.roleId)!;
  const s = editing.shift;
  const [who, setWho] = useState<Picked | null>(s ? pickedOf(s) : null);
  const [phone, setPhone] = useState("");
  const [from, setFrom] = useState(s?.startsAt ?? editing.from ?? c.slots[0]?.startsAt ?? "");
  const [to, setTo] = useState(s?.endsAt ?? editing.to ?? c.slots[0]?.endsAt ?? "");
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const err = (k: string) => fields[k]?.[0];
  const ends = c.slots.filter((x) => x.endsAt > from);
  const samePerson = !!s && !!who && who.personId === s.personId && who.freeText === s.freeText;
  // An end at midnight belongs to the day before ("Thu, Dec 24 · midnight").
  const label = (iso: string, end = false) => (end ? `${zoneDay(new Date(Date.parse(iso) - 1), tz)} · ${zoneEnd(iso, tz)}` : `${zoneDay(iso, tz)} · ${zoneTime(iso, tz)}`);

  const submit = async () => {
    if (!who) {
      setFields({ person: ["Choose someone from the directory or type a name."] });
      return;
    }
    setBusy(true);
    setFields({});
    const body = { roleId: role.id, personId: who.personId, freeText: who.freeText, phone, startsAt: from, endsAt: to };
    try {
      const r = s ? await api.events.editShift(c.event.id, s.id, { ...body, version: s.version, keepPhone: !phone && samePerson }) : await api.events.addShift(c.event.id, body);
      cache.set(r.cover);
      toast.show(`${s ? "Shift saved" : "Shift added"}${r.assumedUs ? ". The phone number was saved as a US number" : ""}`);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.fields) setFields(e.fields);
      else toast.show(errText(e), { tone: "crit" });
      if (e instanceof ApiError && e.status === 409) cache.reload();
    }
    setBusy(false);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      subtitle={c.event.name}
      title={s ? `Edit ${role.label.toLowerCase()} shift` : `New ${role.label.toLowerCase()} shift`}
      className="max-w-xl"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={busy}>
            {s ? "Save shift" : "Add shift"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="Who" htmlFor="sh-who" error={err("person")}>
          <NamePicker id="sh-who" label="Who" value={who} onChange={setWho} tag={TAG[role.kind]} canCreate={c.can.editDirectory} invalid={!!err("person")} />
        </Field>
        <Field
          label="Phone for this shift"
          htmlFor="sh-phone"
          error={err("phone")}
          hint={
            s && samePerson && s.hasPhone
              ? `Saved as ${s.phone}${s.phoneFromDirectory ? " from the directory" : ""}. Leave blank to keep it.`
              : who?.personId
                ? "Leave blank to use their directory number."
                : "Ten digits are taken as a US number. Start with + for other countries."
          }
        >
          <input id="sh-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass(!!err("phone"))} autoComplete="off" placeholder="(281) 555-0100" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts with the slot at" htmlFor="sh-from" error={err("startsAt")}>
            <select
              id="sh-from"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                if (to <= e.target.value) setTo(c.slots.find((x) => x.startsAt === e.target.value)?.endsAt ?? to);
              }}
              className={selectClass()}
            >
              {c.slots.map((x) => (
                <option key={x.id} value={x.startsAt}>
                  {label(x.startsAt)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Ends at" htmlFor="sh-to" error={err("endsAt")}>
            <select id="sh-to" value={to} onChange={(e) => setTo(e.target.value)} className={selectClass()}>
              {ends.map((x) => (
                <option key={x.id} value={x.endsAt}>
                  {label(x.endsAt, true)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <p className="text-xs text-muted">
          {c.slots.filter((x) => x.startsAt >= from && x.endsAt <= to).length} slots, {zoneRange(from, to, tz)}. Shifts in one role can't overlap.
        </p>
      </div>
    </Dialog>
  );
}
