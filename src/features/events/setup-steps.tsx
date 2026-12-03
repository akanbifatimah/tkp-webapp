import { ArrowDown, ArrowUp, Check, Circle, Eye, EyeOff, Plus, Trash2, UserPlus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { Field, IconAction, inputClass, selectClass } from "@/features/admin/parts";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { serviceDateShort } from "@/lib/time";
import { CopyEditionPanel } from "./CopyEdition";
import { TemplateDialog } from "./EventPage";
import { CheckRow, ChoiceCards, DayTable, errText, Panel, useAutosave, WhenRange } from "./event-parts";
import {
  useAddGrant,
  useCreateEventService,
  useFinishSetup,
  useGenerateSlots,
  useRemoveGrant,
  useSaveAudience,
  useSaveDates,
  useSaveProgramme,
  useSaveRoles,
} from "./event-queries";
import { fromZoneLocal, spanLabel, toZoneLocal, zoneWhen } from "./event-time";
import {
  CHANNEL_LABEL,
  GRANT_LABEL,
  GRANT_ROLES,
  GRANT_SUMMARY,
  PLACE_LABEL,
  REMINDER_CHOICES,
  reminderLabel,
  zoneLabel,
  type Channel,
  type CoverRole,
  type CoverRoleKind,
  type EventDetail,
  type GrantRole,
  type MusicPosition,
  type ProgrammeInput,
  type SetupStep,
  type SharingSettings,
} from "./event-types";
import { StepFooter, useRowVer } from "./setup-parts";

type StepProps = { e: EventDetail; prev: SetupStep | null; next?: SetupStep | null };

const useGo = (e: EventDetail) => {
  const navigate = useNavigate();
  return (n: SetupStep | null) => (n ? void navigate(`/events/${e.id}/setup/${n}`) : undefined);
};
const safeLocal = (local: string, tz: string) => {
  try {
    return local ? fromZoneLocal(local, tz) : null;
  } catch {
    return null;
  }
};

/* ============================================================ step 2: standard dates */

export function DatesStep({ e, prev, next }: StepProps) {
  const go = useGo(e);
  const save = useSaveDates();
  const rowVer = useRowVer(e.id);
  const [from, setFrom] = useState(e.startsAt ? toZoneLocal(e.startsAt, e.timeZone) : "");
  const [to, setTo] = useState(e.endsAt ? toZoneLocal(e.endsAt, e.timeZone) : "");
  const s = safeLocal(from, e.timeZone);
  const en = safeLocal(to, e.timeZone);
  const auto = useAutosave({ s, en }, (x) => save.mutateAsync({ id: e.id, body: { startsAt: x.s!, endsAt: x.en!, rowVer: rowVer() } }), { enabled: !!s && !!en });
  return (
    <Panel title="2. Dates" hint={`In ${zoneLabel(e.timeZone).toLowerCase()}.`}>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Starts" htmlFor="ev-from" error={auto.fieldError("startsAt")}>
          <input id="ev-from" type="datetime-local" value={from} onChange={(x) => setFrom(x.target.value)} className={inputClass(!!auto.fieldError("startsAt"))} />
        </Field>
        <Field label="Ends" htmlFor="ev-to" error={auto.fieldError("endsAt")}>
          <input id="ev-to" type="datetime-local" value={to} min={from || undefined} onChange={(x) => setTo(x.target.value)} className={inputClass(!!auto.fieldError("endsAt"))} />
        </Field>
      </div>
      <div className="mt-6">
        <StepFooter state={auto.state} onBack={() => go(prev)} onNext={async () => (await auto.flush()) && go(next ?? null)} />
      </div>
    </Panel>
  );
}

/* ============================================================ step 2: slots (EV-4) */

const LENGTHS = [30, 45, 60, 90, 120, 180];

export function SlotsStep({ e, prev, next }: StepProps) {
  const go = useGo(e);
  const confirm = useConfirm();
  const toast = useToast();
  const gen = useGenerateSlots();
  const [start, setStart] = useState(e.startsAt ? toZoneLocal(e.startsAt, e.timeZone) : "");
  const [minutes, setMinutes] = useState(e.slotMinutes || 60);
  const [mode, setMode] = useState<"count" | "until">("count");
  const [count, setCount] = useState(String(e.slots || (e.slotMinutes === 60 && e.positions.length === 8 ? 168 : 24)));
  const [until, setUntil] = useState(e.endsAt ? toZoneLocal(e.endsAt, e.timeZone) : "");
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const first = safeLocal(start, e.timeZone);
  const end = safeLocal(until, e.timeZone);
  const n = mode === "count" ? Math.max(0, Math.floor(Number(count) || 0)) : first && end ? Math.floor((Date.parse(end) - Date.parse(first)) / (minutes * 60000)) : 0;
  const last = first && n > 0 ? new Date(Date.parse(first) + n * minutes * 60000).toISOString() : null;
  const err = (k: string) => fields[k]?.[0];

  const run = async () => {
    setFields({});
    if (e.slots) {
      const ok = await confirm({
        title: `Replace the ${e.slots} slots?`,
        body: `The programme is rebuilt as ${n} new ${n === 1 ? "slot" : "slots"}. Titles, types, statuses, notes, people, line-ups and cover shifts on the current slots are lost.`,
        confirmLabel: "Replace slots",
      });
      if (!ok) return;
    }
    gen.mutate(
      { id: e.id, body: { firstStart: first ?? "", slotMinutes: minutes, count: mode === "count" ? Number(count) : null, until: mode === "until" ? (end ?? "") : null, replace: !!e.slots, rowVer: e.rowVer } },
      {
        onSuccess: (r) => toast.show(`${r.slots} slots ready`),
        onError: (x) => (x instanceof ApiError && x.fields ? setFields(x.fields) : toast.show(errText(x), { tone: "crit" })),
      },
    );
  };

  return (
    <div className="space-y-6">
      <Panel title="2. Dates and slots" hint={`Slots are stored in UTC and shown in ${zoneLabel(e.timeZone).toLowerCase()}. Slots can't overlap; gaps are allowed and flagged.`}>
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          <Field label="First slot starts" htmlFor="sl-start" error={err("firstStart")}>
            <input id="sl-start" type="datetime-local" value={start} onChange={(x) => setStart(x.target.value)} className={inputClass(!!err("firstStart"))} />
          </Field>
          <Field label="Slot length" htmlFor="sl-len" error={err("slotMinutes")}>
            <select id="sl-len" value={minutes} onChange={(x) => setMinutes(Number(x.target.value))} className={selectClass()}>
              {LENGTHS.map((m) => (
                <option key={m} value={m}>
                  {m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : `${m / 60} hours`}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Stop after" htmlFor="sl-mode">
            <select id="sl-mode" value={mode} onChange={(x) => setMode(x.target.value as "count" | "until")} className={selectClass()}>
              <option value="count">A number of slots</option>
              <option value="until">An end time</option>
            </select>
          </Field>
          {mode === "count" ? (
            <Field label="Number of slots" htmlFor="sl-count" error={err("count")}>
              <input id="sl-count" type="number" min={1} max={1000} value={count} onChange={(x) => setCount(x.target.value)} className={inputClass(!!err("count"))} />
            </Field>
          ) : (
            <Field label="Last slot ends by" htmlFor="sl-until" error={err("until") ?? err("count")}>
              <input id="sl-until" type="datetime-local" value={until} min={start || undefined} onChange={(x) => setUntil(x.target.value)} className={inputClass(!!err("until"))} />
            </Field>
          )}
        </div>
        <div className="mt-5 flex flex-col gap-3 rounded-2xl bg-cream-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink" aria-live="polite">
            {first && last ? (
              <>
                <span className="font-bold">
                  {n} {n === 1 ? "slot" : "slots"}
                </span>{" "}
                from {zoneWhen(first, e.timeZone)} to {zoneWhen(last, e.timeZone)} <span className="text-muted">({spanLabel(first, last)})</span>
              </>
            ) : (
              <span className="text-muted">Choose when the first slot starts.</span>
            )}
          </p>
          <Button onClick={() => void run()} loading={gen.isPending} disabled={!first || n < 1} disabledReason="Choose when the first slot starts, and how many slots.">
            {e.slots ? `Replace with ${n} slots` : `Generate ${n} ${n === 1 ? "slot" : "slots"}`}
          </Button>
        </div>
      </Panel>
      {!e.everPublished ? <CopyEditionPanel e={e} /> : null}
      <Panel title="The programme" hint={e.slots ? <WhenRange from={e.startsAt} to={e.endsAt} tz={e.timeZone} /> : "Generate the slots to see the days."}>
        <DayTable days={e.days} tz={e.timeZone} compact />
        <div className="mt-6">
          <StepFooter onBack={() => go(prev)} onNext={() => go(next ?? null)} nextDisabled={!e.slots} disabledReason="Generate the slots first." />
        </div>
      </Panel>
    </div>
  );
}

/* ============================================================ step 3: teams and roles (EV-8, EV-10, EV-33) */

export function TeamsStep({ e, prev, next }: StepProps) {
  const go = useGo(e);
  const save = useSaveRoles();
  const rowVer = useRowVer(e.id);
  const confirm = useConfirm();
  const [positions, setPositions] = useState<MusicPosition[]>(e.positions);
  const [roles, setRoles] = useState<CoverRole[]>(e.coverRoles);
  const auto = useAutosave({ positions, roles }, (x) => save.mutateAsync({ id: e.id, body: { positions: x.positions, coverRoles: x.roles, rowVer: rowVer() } }), {
    enabled: e.type === "programmed",
  });
  const move = (i: number, d: -1 | 1) =>
    setPositions((p) => {
      const c = [...p];
      [c[i], c[i + d]] = [c[i + d]!, c[i]!];
      return c;
    });
  return (
    <div className="space-y-6">
      <TeamPanel e={e} />
      {e.type === "programmed" ? (
        <>
          <Panel
            title="Music positions"
            hint="The band line-up for every slot (168 Hours of Praise has eight). Hide a position you don't need; it's never deleted."
            actions={
              <Button variant="ghost" size="sm" icon={<Plus className="size-4" />} onClick={() => setPositions((p) => [...p, { id: "", label: "", hidden: false }])} disabled={positions.length >= 20}>
                Add a position
              </Button>
            }
          >
            {auto.state.fields.positions ? (
              <p className="mb-3 text-xs font-bold text-crit" role="alert">
                {auto.state.fields.positions[0]}
              </p>
            ) : null}
            <ol className="space-y-2">
              {positions.map((p, i) => (
                <li key={p.id || `new-${i}`} className={cn("flex items-start gap-2", p.hidden && "opacity-60")}>
                  <span className="mt-3 w-6 text-right text-xs font-bold text-muted tabular-nums">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <label className="sr-only" htmlFor={`pos-${i}`}>
                      Position {i + 1}
                    </label>
                    <input
                      id={`pos-${i}`}
                      value={p.label}
                      maxLength={40}
                      onChange={(x) => setPositions((all) => all.map((y, j) => (j === i ? { ...y, label: x.target.value } : y)))}
                      className={inputClass(!!auto.fieldError(`positions.${i}`))}
                      placeholder="Piano 1"
                    />
                    {auto.fieldError(`positions.${i}`) ? (
                      <p className="mt-1 text-xs font-bold text-crit" role="alert">
                        {auto.fieldError(`positions.${i}`)}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1 pt-1">
                    <IconAction label={`Move ${p.label || "position"} up`} onClick={() => move(i, -1)} disabled={i === 0} icon={<ArrowUp className="size-4" />} />
                    <IconAction label={`Move ${p.label || "position"} down`} onClick={() => move(i, 1)} disabled={i === positions.length - 1} icon={<ArrowDown className="size-4" />} />
                    {p.id ? (
                      <IconAction label={p.hidden ? `Show ${p.label}` : `Hide ${p.label}`} onClick={() => setPositions((all) => all.map((y, j) => (j === i ? { ...y, hidden: !y.hidden } : y)))} icon={p.hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />} />
                    ) : (
                      <IconAction label="Remove this new position" onClick={() => setPositions((all) => all.filter((_, j) => j !== i))} icon={<Trash2 className="size-4" />} />
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
          <Panel
            title="Cover roles"
            hint="People who cover a stretch of slots, such as the daily choir director and the duty manager. Their shifts come with the programme grid."
            actions={
              <Button variant="ghost" size="sm" icon={<Plus className="size-4" />} onClick={() => setRoles((r) => [...r, { id: "", label: "", kind: "custom" }])} disabled={roles.length >= 6}>
                Add a cover role
              </Button>
            }
          >
            <ul className="space-y-2">
              {roles.map((r, i) => (
                <li key={r.id || `new-${i}`} className="flex flex-col gap-2 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <label className="sr-only" htmlFor={`cov-${i}`}>
                      Cover role {i + 1}
                    </label>
                    <input
                      id={`cov-${i}`}
                      value={r.label}
                      maxLength={40}
                      onChange={(x) => setRoles((all) => all.map((y, j) => (j === i ? { ...y, label: x.target.value } : y)))}
                      className={inputClass(!!auto.fieldError(`coverRoles.${i}`))}
                      placeholder="Usher lead"
                    />
                    {auto.fieldError(`coverRoles.${i}`) ? (
                      <p className="mt-1 text-xs font-bold text-crit" role="alert">
                        {auto.fieldError(`coverRoles.${i}`)}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="sr-only" htmlFor={`covk-${i}`}>
                      Kind
                    </label>
                    <select
                      id={`covk-${i}`}
                      value={r.kind}
                      onChange={(x) => setRoles((all) => all.map((y, j) => (j === i ? { ...y, kind: x.target.value as CoverRoleKind } : y)))}
                      className={cn(selectClass(), "sm:w-48")}
                    >
                      <option value="choir_director">Choir director</option>
                      <option value="duty_manager">Duty manager</option>
                      <option value="custom">Other</option>
                    </select>
                    <IconAction
                      label={`Remove ${r.label || "this role"}`}
                      onClick={async () => {
                        if (r.id && !(await confirm({ title: `Remove the ${r.label} role?`, body: "It comes off this event's cover roles. You can add it again later.", confirmLabel: "Remove role" }))) return;
                        setRoles((all) => all.filter((_, j) => j !== i));
                      }} tone="crit" icon={<Trash2 className="size-4" />} />
                  </div>
                </li>
              ))}
              {!roles.length ? <li className="text-sm text-muted">No cover roles.</li> : null}
            </ul>
          </Panel>
        </>
      ) : null}
      <div className="rounded-3xl border border-white bg-white px-5 pb-5 shadow-card sm:px-6">
        <StepFooter state={e.type === "programmed" ? auto.state : undefined} onBack={() => go(prev)} onNext={async () => (await auto.flush()) && go(next ?? null)} />
      </div>
    </div>
  );
}

/** EV-33, A-3: roles on this event only, some until a time. */
function TeamPanel({ e }: { e: EventDetail }) {
  const add = useAddGrant();
  const remove = useRemoveGrant();
  const confirm = useConfirm();
  const toast = useToast();
  const [staffId, setStaffId] = useState("");
  const [role, setRole] = useState<GrantRole>(e.can.grantOwner ? "programme" : "programme");
  const [until, setUntil] = useState("");
  const [contacts, setContacts] = useState(false);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const grants = e.grants ?? [];
  const submit = () => {
    setFields({});
    add.mutate(
      { id: e.id, body: { staffId, role, contacts, expiresAt: until ? safeLocal(until, e.timeZone) : null, rowVer: e.rowVer } },
      {
        onSuccess: () => {
          toast.show(`${e.options.staff.find((s) => s.id === staffId)?.name ?? "They"} added as ${GRANT_LABEL[role]}`);
          setStaffId("");
          setUntil("");
          setContacts(false);
        },
        onError: (x) => (x instanceof ApiError && x.fields ? setFields(x.fields) : toast.show(errText(x), { tone: "crit" })),
      },
    );
  };
  return (
    <Panel title="3. Event team" hint="Roles on this event only. A duty manager's access ends when their shifts do.">
      {grants.length ? (
        <ul className="mb-5 divide-y divide-line rounded-2xl border border-line">
          {grants.map((g) => (
            <li key={g.id} className={cn("flex flex-wrap items-center gap-3 px-4 py-3", g.expired && "opacity-60")}>
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-sm font-bold text-ink">
                  {g.name} <span className="font-semibold text-muted">· {GRANT_LABEL[g.role]}</span>
                </p>
                <p className="text-xs text-muted">
                  {g.expired ? "Access ended" : g.expiresAt ? `Until ${zoneWhen(g.expiresAt, e.timeZone)}` : "No end date"} · Added by {g.grantedBy}
                </p>
              </div>
              {g.contacts ? <Chip tone="gold">Sees phone numbers and emails</Chip> : null}
              {g.role !== "owner" || e.can.grantOwner ? (
                <IconAction
                  label={`Remove ${g.name}`}
                  onClick={async () => {
                    const ok = await confirm({
                      title: `Remove ${g.name} from ${e.name}?`,
                      body: `They lose the ${GRANT_LABEL[g.role]} role on this event straight away. Their other roles in TKP Hub don't change.`,
                      confirmLabel: "Remove from team",
                    });
                    if (ok) remove.mutate({ id: e.id, grantId: g.id, rowVer: e.rowVer }, { onSuccess: () => toast.show(`${g.name} removed`), onError: (x) => toast.show(errText(x), { tone: "crit" }) });
                  }} tone="crit" icon={<Trash2 className="size-4" />} />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-5 rounded-2xl bg-cream-100 p-4 text-sm text-ink">Nobody is on the team yet. Every event needs an owner.</p>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[1.2fr_1fr_1fr_auto] xl:items-start">
        <Field label="Person" htmlFor="gr-who" error={fields.staffId?.[0]}>
          <select id="gr-who" value={staffId} onChange={(x) => setStaffId(x.target.value)} className={selectClass(!!staffId)}>
            <option value="">Choose someone…</option>
            {e.options.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.roles})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Role on this event" htmlFor="gr-role" error={fields.role?.[0]} hint={GRANT_SUMMARY[role]}>
          <select id="gr-role" value={role} onChange={(x) => setRole(x.target.value as GrantRole)} className={selectClass()}>
            {GRANT_ROLES.filter((r) => r !== "owner" || e.can.grantOwner).map((r) => (
              <option key={r} value={r}>
                {GRANT_LABEL[r]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={role === "duty" ? "Access ends" : "Access ends (optional)"} htmlFor="gr-until" error={fields.expiresAt?.[0]} hint={role === "duty" ? "After their last shift, plus a little time." : undefined}>
          <input id="gr-until" type="datetime-local" value={until} onChange={(x) => setUntil(x.target.value)} className={inputClass(!!fields.expiresAt)} />
        </Field>
        <div className="xl:pt-6.5">
          <Button icon={<UserPlus className="size-4" />} onClick={submit} loading={add.isPending} disabled={!staffId} disabledReason="Choose someone first.">
            Add to team
          </Button>
        </div>
      </div>
      <div className="mt-4">
        <CheckRow checked={contacts} onChange={setContacts} label="Can see phone numbers and emails" hint="Every time they reveal one, it's written to the access log." />
      </div>
    </Panel>
  );
}

/* ============================================================ step 4: audience and sharing (EV-15, EV-16, EV-36) */

export function AudienceStep({ e, prev, next }: StepProps) {
  const go = useGo(e);
  const save = useSaveAudience();
  const mkService = useCreateEventService();
  const toast = useToast();
  const rowVer = useRowVer(e.id);
  const [sharing, setSharing] = useState<SharingSettings>(e.sharing);
  const [serviceId, setServiceId] = useState<string | null>(e.service?.id ?? null);
  const auto = useAutosave({ sharing, serviceId }, (x) => save.mutateAsync({ id: e.id, body: { ...x, rowVer: rowVer() } }));
  const set = (p: Partial<SharingSettings>) => setSharing((s) => ({ ...s, ...p }));
  const linked = e.options.services.find((s) => s.id === serviceId) ?? null;
  return (
    <div className="space-y-6">
      <Panel title="4. Audience and sharing" hint="Who sees it once it's published. Publishing itself comes later, from the event page.">
        <div className="space-y-5">
          <ChoiceCards<"internal" | "public">
            name="ev-aud"
            value={sharing.audience}
            onChange={(audience) => set({ audience, approvalRequired: audience === "public" ? true : sharing.approvalRequired })}
            options={[
              { id: "internal", label: "Internal", hint: "Staff in TKP Hub only." },
              { id: "public", label: "Public", hint: "The app, the website and the public programme." },
            ]}
          />
          {sharing.audience === "public" ? (
            <CheckRow
              checked={sharing.approvalRequired}
              onChange={(approvalRequired) => set({ approvalRequired })}
              disabled={!e.can.approval}
              label="Church Admin approves before it goes public"
              hint={e.can.approval ? "On by default for public events." : "Church Admin approves public events. Only Church Admin can turn this off."}
            />
          ) : null}
          {auto.fieldError("approvalRequired") ? (
            <p className="text-xs font-bold text-crit" role="alert">
              {auto.fieldError("approvalRequired")}
            </p>
          ) : null}
        </div>
      </Panel>
      {e.type === "programmed" ? (
        <Panel title="The public programme" hint="Phone numbers, emails, internal notes and honorarium are never public. Youth choirs show a group name only.">
          <div className="space-y-4">
            <CheckRow checked={sharing.namesAfterConfirmed} onChange={(namesAfterConfirmed) => set({ namesAfterConfirmed })} label="Show a minister's name only once they've confirmed" hint="Until then the slot shows its time and title." />
            <CheckRow checked={sharing.showBand} onChange={(showBand) => set({ showBand })} label="Show band members' names" hint="Off by default." />
            <CheckRow checked={sharing.showBackup} onChange={(showBackup) => set({ showBackup })} label="Show backup singers' names" hint="Off by default." />
          </div>
        </Panel>
      ) : null}
      <Panel title="Guest form and QR codes" hint="A linked service shows on the guest form while the event runs, can use the short form, and can be a QR code destination.">
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <Field label="Service" htmlFor="ev-svc" error={auto.fieldError("serviceId")} hint={linked?.startsOn ? `On the guest form ${serviceDateShort(linked.startsOn)}${linked.endsOn && linked.endsOn !== linked.startsOn ? ` – ${serviceDateShort(linked.endsOn)}` : ""}.` : undefined}>
            <select id="ev-svc" value={serviceId ?? ""} onChange={(x) => setServiceId(x.target.value || null)} className={selectClass(!!serviceId)}>
              <option value="">{e.type === "programmed" ? "Choose a service…" : "Not on the guest form"}</option>
              {e.options.services.map((s) => (
                <option key={s.id} value={s.id} disabled={!!s.linkedTo}>
                  {s.name}
                  {s.linkedTo ? ` (linked to ${s.linkedTo})` : ""}
                </option>
              ))}
            </select>
          </Field>
          {!serviceId ? (
            <Button
              variant="ghost"
              icon={<Plus className="size-4" />}
              loading={mkService.isPending}
              disabled={!e.startsAt}
              disabledReason={e.type === "programmed" ? "Generate the slots first, so the service has dates." : "Add the dates first."}
              onClick={async () => {
                if (!(await auto.flush())) return;
                mkService.mutate(
                  { id: e.id, rowVer: rowVer() },
                  {
                    onSuccess: (r) => {
                      setServiceId(r.service?.id ?? null);
                      toast.show(`${r.service?.name ?? "The"} service added to the guest form`);
                    },
                    onError: (x) => toast.show(errText(x), { tone: "crit" }),
                  },
                );
              }}
            >
              Create a service for it
            </Button>
          ) : null}
        </div>
        <div className="mt-6">
          <StepFooter state={auto.state} onBack={() => go(prev)} onNext={async () => (await auto.flush()) && go(next ?? null)} />
        </div>
      </Panel>
    </div>
  );
}

/* ============================================================ step 5: programme (EV-13, EV-14) */

export function ProgrammeStep({ e, prev, next }: StepProps) {
  const go = useGo(e);
  const save = useSaveProgramme();
  const rowVer = useRowVer(e.id);
  const [v, setV] = useState<ProgrammeInput>({ rules: e.rules, confirmations: e.confirmations });
  const ints = Number.isInteger(v.rules.consecutiveLimit) && Number.isInteger(v.rules.unconfirmedDays) && Number.isInteger(v.confirmations.askDays);
  const auto = useAutosave(v, (x) => save.mutateAsync({ id: e.id, body: { ...x, rowVer: rowVer() } }), { enabled: ints });
  const num = (s: string) => (s === "" ? Number.NaN : Number(s));
  const c = v.confirmations;
  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const numberField = (id: string, label: string, value: number, onChange: (n: number) => void, err: string, hint: string, max: number) => (
    <Field label={label} htmlFor={id} error={auto.fieldError(err) ?? (Number.isInteger(value) ? undefined : "Enter a whole number.")} hint={hint}>
      <input id={id} type="number" min={1} max={max} value={Number.isNaN(value) ? "" : value} onChange={(x) => onChange(num(x.target.value))} className={cn(inputClass(!!auto.fieldError(err)), "w-32")} />
    </Field>
  );
  return (
    <div className="space-y-6">
      <Panel title="5. Programme" hint="The checks run on the programme grid, and feed the readiness checklist.">
        <div className="grid gap-5 md:grid-cols-2">
          {numberField("pr-run", "Flag a person in more slots in a row than", v.rules.consecutiveLimit, (n) => setV((x) => ({ ...x, rules: { ...x.rules, consecutiveLimit: n } })), "consecutiveLimit", "Default 3. Someone in overlapping slots is always an error.", 24)}
          {numberField("pr-unc", "Flag a minister who hasn't confirmed after (days)", v.rules.unconfirmedDays, (n) => setV((x) => ({ ...x, rules: { ...x.rules, unconfirmedDays: n } })), "unconfirmedDays", "Counted from when they were asked.", 60)}
        </div>
      </Panel>
      <Panel title="Asking ministers to confirm" hint="Only to people who agreed to that channel; anyone who opted out isn't contacted.">
        <div className="space-y-5">
          {numberField("pr-ask", "Ask this many days before their slot", c.askDays, (n) => setV((x) => ({ ...x, confirmations: { ...x.confirmations, askDays: n } })), "askDays", "Default 21.", 90)}
          <fieldset>
            <legend className="mb-2 text-sm font-bold text-ink">Reminders</legend>
            <div className="flex flex-wrap gap-x-6 gap-y-3">
              {REMINDER_CHOICES.map((h) => (
                <CheckRow key={h} checked={c.reminderHours.includes(h)} onChange={() => setV((x) => ({ ...x, confirmations: { ...x.confirmations, reminderHours: toggle(x.confirmations.reminderHours, h) } }))} label={reminderLabel(h)} />
              ))}
            </div>
            {auto.fieldError("reminderHours") ? (
              <p className="mt-2 text-xs font-bold text-crit" role="alert">
                {auto.fieldError("reminderHours")}
              </p>
            ) : null}
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-bold text-ink">Ways to ask</legend>
            <div className="space-y-3">
              {(Object.keys(CHANNEL_LABEL) as Channel[]).map((ch) => (
                <CheckRow
                  key={ch}
                  checked={c.channels.includes(ch)}
                  onChange={() => setV((x) => ({ ...x, confirmations: { ...x.confirmations, channels: toggle(x.confirmations.channels, ch) } }))}
                  label={CHANNEL_LABEL[ch]}
                  hint={ch === "email" ? "Sent automatically, with a link to confirm or say they can't make it. No sign-in needed." : "A prepared message the coordinator sends from their phone. Never sent automatically."}
                />
              ))}
            </div>
            {auto.fieldError("channels") ? (
              <p className="mt-2 text-xs font-bold text-crit" role="alert">
                {auto.fieldError("channels")}
              </p>
            ) : null}
          </fieldset>
        </div>
        <div className="mt-6">
          <StepFooter state={auto.state} onBack={() => go(prev)} onNext={async () => (await auto.flush()) && go(next ?? null)} nextDisabled={!ints} disabledReason="Fix the highlighted numbers first." />
        </div>
      </Panel>
    </div>
  );
}

/* ============================================================ step 6: review */

export function ReviewStep({ e, prev }: StepProps) {
  const go = useGo(e);
  const navigate = useNavigate();
  const finish = useFinishSetup();
  const toast = useToast();
  const [tpl, setTpl] = useState(false);
  const team = (e.grants ?? []).filter((g) => !g.expired);
  const left = e.readiness.filter((r) => !r.done && r.id !== "setup");
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title="6. Review" hint="Check each part. Edit any of it now or later.">
          <dl className="divide-y divide-line">
            <Row label="Basics" step={1} e={e}>
              {e.name} · {e.department} · {PLACE_LABEL[e.place]}
              {e.venue ? `, ${e.venue}` : ""}
              {e.contact?.name ? ` · Contact: ${e.contact.name}` : ""}
            </Row>
            <Row label={e.type === "programmed" ? "Dates and slots" : "Dates"} step={2} e={e}>
              <WhenRange from={e.startsAt} to={e.endsAt} tz={e.timeZone} />
              {e.type === "programmed" && e.slots ? ` · ${e.slots} slots of ${e.slotMinutes} minutes over ${e.days.length} days` : ""}
            </Row>
            <Row label="Teams and roles" step={3} e={e}>
              {team.length ? team.map((g) => `${g.name} (${GRANT_LABEL[g.role]})`).join(", ") : "Nobody yet"}
              {e.type === "programmed" ? ` · ${e.positions.filter((p) => !p.hidden).length} music positions · ${e.coverRoles.map((r) => r.label).join(", ") || "No cover roles"}` : ""}
            </Row>
            <Row label="Audience and sharing" step={4} e={e}>
              {e.sharing.audience === "public" ? `Public${e.sharing.approvalRequired ? ", after Church Admin approves" : ""}` : "Internal (staff only)"}
              {e.service ? ` · ${e.service.name} service` : " · No service linked"}
            </Row>
            {e.type === "programmed" ? (
              <Row label="Programme" step={5} e={e}>
                Ask {e.confirmations.askDays} days before; reminders {e.confirmations.reminderHours.map(reminderLabel).join(", ") || "none"}; by {e.confirmations.channels.map((x) => CHANNEL_LABEL[x]).join(", ")}. Flag more than {e.rules.consecutiveLimit} slots in a row.
              </Row>
            ) : null}
          </dl>
        </Panel>
        <Panel title="Ready to publish" hint="Publishing waits until every item is done.">
          <ul className="space-y-2.5">
            {e.readiness.map((r) => (
              <li key={r.id} className="flex items-start gap-2.5 text-sm">
                {r.done ? <Check className="mt-0.5 size-4 shrink-0 text-ok" aria-label="Done" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted" aria-label="To do" />}
                <span className={cn("flex-1", !r.done && "font-bold")}>{r.label}</span>
                {!r.done && r.step !== 6 ? (
                  <Link to={`/events/${e.id}/setup/${r.step}`} className="text-xs font-bold text-maroon-700 hover:underline">
                    Fix
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <Panel title={left.length ? `${left.length} ${left.length === 1 ? "item" : "items"} still to do before publishing` : "Everything's in place"} hint="Finishing keeps it as a draft. You can come back to any step.">
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Button variant="ghost" onClick={() => go(prev)}>
            Back
          </Button>
          <div className="flex flex-col gap-2 sm:flex-row">
            {e.can.template ? (
              <Button variant="ghost" onClick={() => setTpl(true)}>
                Save as template
              </Button>
            ) : null}
            <Button
              loading={finish.isPending}
              onClick={() =>
                finish.mutate(
                  { id: e.id, rowVer: e.rowVer },
                  {
                    onSuccess: () => {
                      toast.show(`${e.name} is set up. It stays a draft until it's published.`);
                      void navigate(`/events/${e.id}`);
                    },
                    onError: (x) => toast.show(errText(x), { tone: "crit" }),
                  },
                )
              }
            >
              {e.setupDone ? "Done" : "Finish setup"}
            </Button>
          </div>
        </div>
      </Panel>
      <TemplateDialog e={e} open={tpl} onClose={() => setTpl(false)} />
    </div>
  );
}

function Row({ label, step, e, children }: { label: string; step: SetupStep; e: EventDetail; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:gap-4">
      <dt className="w-44 shrink-0 text-sm font-bold text-ink">{label}</dt>
      <dd className="flex-1 text-sm text-ink">{children}</dd>
      <dd>
        <Link to={`/events/${e.id}/setup/${step}`} className="text-xs font-bold text-maroon-700 hover:underline">
          Edit
        </Link>
      </dd>
    </div>
  );
}
