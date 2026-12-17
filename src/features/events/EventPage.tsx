import { ArrowLeft, CalendarDays, Rows3, Check, Circle, Clock, LayoutTemplate, ListChecks, Music, Pencil, ShieldCheck, Trash2, Upload, Users, MailCheck, FileDown, Radio, ChartColumn } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { Tile } from "@/components/ui/Tile";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass } from "@/features/admin/parts";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { formatWhen } from "@/lib/time";
import { LiveNowStrip } from "./LiveNowStrip";
import { PublishPanel } from "./PublishPanel";
import { DayTable, errText, Panel, TypeChip, VisibilityChip, WhenRange } from "./event-parts";
import { useDeleteEvent, useEvent, useSaveTemplate } from "./event-queries";
import { spanLabel, zoneWhen } from "./event-time";
import { GRANT_LABEL, PLACE_LABEL, zoneLabel, type EventDetail } from "./event-types";

/** One event (M10 step 1): totals, the programme by day, readiness, the team and the history. */
export function EventPage() {
  const { id } = useParams();
  const q = useEvent(id);
  if (q.isError) return <ErrorBanner>{q.error.message}</ErrorBanner>;
  if (!q.data) return <Skeleton className="mt-6 h-150 w-full rounded-3xl" />;
  return <View e={q.data} />;
}

function View({ e }: { e: EventDetail }) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const toast = useToast();
  const del = useDeleteEvent();
  const [tplOpen, setTplOpen] = useState(false);
  const team = e.grants?.filter((g) => !g.expired) ?? [];
  const nextStep = e.setupDone ? 1 : e.setupStep;

  const remove = async () => {
    const ok = await confirm({
      title: `Delete ${e.name}?`,
      body: `The draft${e.slots ? `, its ${e.slots} slots` : ""} and its team are deleted for good. It was never published, so nobody outside the team has seen it.`,
      confirmLabel: "Delete draft",
    });
    if (!ok) return;
    del.mutate(
      { id: e.id, rowVer: e.rowVer },
      {
        onSuccess: () => {
          toast.show(`${e.name} deleted`);
          void navigate("/events");
        },
        onError: (err) => toast.show(errText(err), { tone: "crit" }),
      },
    );
  };

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={fadeUp}>
        <Link to="/events" className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> All events
        </Link>
      </motion.div>
      <PageHeader meta={<>{e.series ? <>{e.series}{e.edition ? ` · ${e.edition}` : ""}<span aria-hidden> · </span></> : null}<WhenRange from={e.startsAt} to={e.endsAt} tz={e.timeZone} /></>}
        title={e.name}
        actions={
          <>
            {e.can.edit ? (
              <Button icon={<Pencil className="size-4" />} onClick={() => void navigate(`/events/${e.id}/setup/${nextStep}`)}>
                {e.setupDone ? "Edit setup" : "Continue setup"}
              </Button>
            ) : null}
            {e.can.template ? (
              <Button variant="ghost" icon={<LayoutTemplate className="size-4" />} onClick={() => setTplOpen(true)}>
                Save as template
              </Button>
            ) : null}
            {e.can.delete ? (
              <Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => void remove()} loading={del.isPending}>
                Delete draft
              </Button>
            ) : null}
          </>
        }
      />
      {e.type === "programmed" ? <LiveNowStrip eventId={e.id} timeZone={e.timeZone} canLive={e.can.live} /> : null}
      <motion.div variants={fadeUp} className="flex flex-wrap gap-2">
        <VisibilityChip v={e.visibility} />
        <TypeChip t={e.type} />
        <Chip>{e.department}</Chip>
        <Chip>{zoneLabel(e.timeZone)}</Chip>
        {e.summaryOnly ? <Chip tone="phase">Totals only</Chip> : null}
      </motion.div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {e.type === "programmed" ? (
          <Tile label="Slots" value={e.slots} icon={<Clock />} accent="maroon" hint={e.slots ? `${e.slotMinutes} minutes each${e.gaps ? ` · ${e.gaps} gaps` : ""}` : "Generate them in setup"} />
        ) : (
          <Tile label="Hours" value={e.startsAt && e.endsAt ? Math.round((Date.parse(e.endsAt) - Date.parse(e.startsAt)) / 3_600_000) : 0} icon={<Clock />} accent="maroon" hint={e.startsAt && e.endsAt ? spanLabel(e.startsAt, e.endsAt) : "No dates yet"} />
        )}
        <Tile label="Calendar days" value={e.type === "programmed" ? e.days.length : e.startsAt ? 1 : 0} icon={<CalendarDays />} accent="gold" hint={e.startsAt ? `From ${zoneWhen(e.startsAt, e.timeZone)}` : "No dates yet"} />
        <Tile label="Event team" value={e.teamCount} icon={<Users />} accent="teal" hint={e.grants ? (team.some((g) => g.role === "owner") ? "With an owner" : "No owner yet") : "Names aren't shown with totals-only access"} />
        <Tile
          label="Ready to publish"
          value={e.readiness.filter((r) => r.done).length}
          format={(n) => `${n}/${e.readiness.length}`}
          icon={<ListChecks />}
          accent="blue"
          hint={e.readiness.every((r) => r.done) ? "Everything's in place" : `${e.readiness.filter((r) => !r.done).length} still to do`}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          {e.type === "programmed" ? (
            <motion.div variants={fadeUp}>
              <Panel
                title="Programme by day"
                hint={`${e.slots} slots in ${zoneLabel(e.timeZone).toLowerCase()}.`}
                actions={
                  e.slots && !e.summaryOnly ? (
                    <>
                      <Button size="sm" icon={<Rows3 className="size-4" />} onClick={() => void navigate(`/events/${e.id}/programme`)}>
                        Open the programme
                      </Button>
                      <Button size="sm" variant="ghost" icon={<Music className="size-4" />} onClick={() => void navigate(`/events/${e.id}/music`)}>
                        Band Formation
                      </Button>
                      <Button size="sm" variant="ghost" icon={<ShieldCheck className="size-4" />} onClick={() => void navigate(`/events/${e.id}/cover`)}>
                        Cover Shifts
                      </Button>
                      <Button size="sm" variant="ghost" icon={<Upload className="size-4" />} onClick={() => void navigate(`/events/${e.id}/import`)}>
                        Import
                      </Button>
                      <Button size="sm" variant="ghost" icon={<MailCheck className="size-4" />} onClick={() => void navigate(`/events/${e.id}/confirmations`)}>
                        Confirmations
                      </Button>
                      <Button size="sm" variant="ghost" icon={<FileDown className="size-4" />} onClick={() => void navigate(`/events/${e.id}/exports`)}>
                        Exports
                      </Button>
                      {e.can.live ? (
                        <Button size="sm" variant="ghost" icon={<Radio className="size-4" />} onClick={() => void navigate(`/events/${e.id}/live`)}>
                          Live view
                        </Button>
                      ) : null}
                      <Button size="sm" variant="ghost" icon={<ChartColumn className="size-4" />} onClick={() => void navigate(`/events/${e.id}/summary`)}>
                        Summary
                      </Button>
                    </>
                  ) : e.slots ? (
                    <Button size="sm" icon={<ChartColumn className="size-4" />} onClick={() => void navigate(`/events/${e.id}/summary`)}>
                      Leadership summary
                    </Button>
                  ) : null
                }
              >
                <DayTable days={e.days} tz={e.timeZone} />
              </Panel>
            </motion.div>
          ) : null}
          {!e.summaryOnly ? (
            <motion.div variants={fadeUp}>
              <Panel title="Details">
                <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                  <Item label="Where">
                    {PLACE_LABEL[e.place]}
                    {e.venue ? ` · ${e.venue}` : ""}
                  </Item>
                  <Item label="Stream link">{e.streamUrl || "None"}</Item>
                  <Item label="Contact">{e.contact?.name ? [e.contact.name, e.contact.email, e.contact.phone].filter(Boolean).join(" · ") : "Not added yet"}</Item>
                  <Item label="Who it's for">{e.sharing.audience === "public" ? `The public${e.sharing.approvalRequired ? ", after Church Admin approves" : ""}` : "Staff only (internal)"}</Item>
                  <Item label="Guest form and QR codes">{e.service ? `${e.service.name} service` : "Not linked to a service"}</Item>
                  <Item label="Created">
                    {e.createdBy} · {formatWhen(e.createdAt)}
                  </Item>
                  {e.description ? (
                    <Item label="Description" wide>
                      {e.description}
                    </Item>
                  ) : null}
                </dl>
              </Panel>
            </motion.div>
          ) : null}
          {e.history.length ? (
            <motion.div variants={fadeUp}>
              <Panel title="History">
                <ol className="space-y-3">
                  {e.history.map((h, i) => (
                    <li key={i} className="flex gap-3 text-sm">
                      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-gold-500" aria-hidden />
                      <span>
                        <span className="font-bold text-ink">{h.action}</span>
                        {h.note ? <span className="text-muted"> · {h.note}</span> : null}
                        <span className="block text-xs text-muted">
                          {h.by} · {formatWhen(h.at)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
              </Panel>
            </motion.div>
          ) : null}
        </div>

        <div className="space-y-6">
          {!e.summaryOnly ? (
            <motion.div variants={fadeUp}>
              <PublishPanel e={e} />
            </motion.div>
          ) : null}
          <motion.div variants={fadeUp}>
            <Panel title="Ready to publish" hint="Publishing waits until every item is done.">
              <ul className="space-y-2.5">
                {e.readiness.map((r) => (
                  <li key={r.id} className="flex items-start gap-2.5 text-sm">
                    {r.done ? <Check className="mt-0.5 size-4 shrink-0 text-ok" aria-label="Done" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted" aria-label="To do" />}
                    <span className={cn("flex-1", r.done ? "text-ink" : "font-bold text-ink")}>{r.label}</span>
                    {!r.done && e.can.edit ? (
                      <Link to={`/events/${e.id}/setup/${r.step}`} className="text-xs font-bold text-maroon-700 hover:underline">
                        Fix
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Panel>
          </motion.div>
          {e.grants ? (
            <motion.div variants={fadeUp}>
              <Panel title="Event team" hint="Roles on this event only.">
                {e.grants.length ? (
                  <ul className="space-y-3">
                    {e.grants.map((g) => (
                      <li key={g.id} className={cn("text-sm", g.expired && "opacity-60")}>
                        <span className="font-bold text-ink">{g.name}</span> <span className="text-muted">· {GRANT_LABEL[g.role]}</span>
                        <span className="block text-xs text-muted">
                          {g.expired ? "Access ended" : g.expiresAt ? `Until ${zoneWhen(g.expiresAt, e.timeZone)}` : "No end date"}
                          {g.contacts ? " · Can see phone numbers and emails" : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted">Nobody yet. Add an event owner in setup.</p>
                )}
              </Panel>
            </motion.div>
          ) : null}
        </div>
      </div>
      <TemplateDialog e={e} open={tplOpen} onClose={() => setTplOpen(false)} />
    </motion.div>
  );
}

function Item({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-xs font-extrabold tracking-wider text-muted uppercase">{label}</dt>
      <dd className="mt-0.5 wrap-break-word text-ink">{children}</dd>
    </div>
  );
}

/** EV-3: Church Admin saves any event as a template (slot pattern, positions, cover roles, settings; never people). */
export function TemplateDialog({ e, open, onClose }: { e: EventDetail; open: boolean; onClose: () => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useSaveTemplate();
  const toast = useToast();
  const end = () => {
    setName("");
    setError(null);
    onClose();
  };
  const submit = () =>
    save.mutate(
      { id: e.id, name: name.trim() },
      {
        onSuccess: (r) => {
          toast.show(`Saved as the template “${r.template.name}”`);
          end();
        },
        onError: (err) => setError(err instanceof ApiError && err.fields ? (Object.values(err.fields)[0]?.[0] ?? err.message) : errText(err)),
      },
    );
  return (
    <Dialog
      open={open}
      onClose={end}
      subtitle="Save as template"
      title={e.name}
      className="max-w-lg"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={end} data-autofocus>
            Cancel
          </Button>
          <Button onClick={submit} loading={save.isPending}>
            Save template
          </Button>
        </div>
      }
    >
      <p className="mb-4 text-sm text-muted">
        {e.type === "programmed"
          ? `New events can start from its ${e.slots} slots (their types and titles), its music positions, cover roles and settings. People, notes and statuses are never copied.`
          : "New events can start from its settings. People and notes are never copied."}
      </p>
      <Field label="Template name" htmlFor="tpl-name" error={error ?? undefined}>
        <input id="tpl-name" value={name} onChange={(x) => setName(x.target.value)} className={inputClass(!!error)} placeholder="Power Night" maxLength={60} />
      </Field>
    </Dialog>
  );
}
