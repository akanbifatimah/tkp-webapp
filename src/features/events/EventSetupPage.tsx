import { ArrowLeft, ImageIcon, LayoutTemplate, Sparkles, X } from "lucide-react";
import { motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { ChoiceCards, errText, Panel, SetupStepper, useAutosave } from "./event-parts";
import { useCreateEvent, useEvent, useSaveBasics, useTemplates } from "./event-queries";
import { PLACE_LABEL, stepsFor, TIME_ZONES, type BasicsInput, type EventDetail, type EventType, type Place, type SetupStep, type TemplatesResponse } from "./event-types";
import { StepFooter, useRowVer } from "./setup-parts";
import { AudienceStep, DatesStep, ProgrammeStep, ReviewStep, SlotsStep, TeamsStep } from "./setup-steps";

/**
 * The create-event wizard (PRD EV-2): Basics, Dates and slots, Teams and
 * roles, Audience and sharing, Programme, Review. Every step saves itself
 * as a Draft; a standard event skips the Programme step.
 */

export function EventSetupPage() {
  const { id, step } = useParams();
  if (!id) return <NewEvent />;
  return <ExistingSetup id={id} step={Number(step) || 1} />;
}

function ExistingSetup({ id, step }: { id: string; step: number }) {
  const q = useEvent(id);
  if (q.isError) return <ErrorBanner>{q.error.message}</ErrorBanner>;
  if (!q.data) return <Skeleton className="mt-6 h-150 w-full rounded-3xl" />;
  const e = q.data;
  if (!e.can.edit) return <ErrorBanner>You can't change this event's setup. Ask its owner or Church Admin.</ErrorBanner>;
  const steps = stepsFor(e.type);
  if (!steps.some((s) => s.n === step)) return <Navigate to={`/events/${id}/setup/${steps[0]!.n}`} replace />;
  const n = step as SetupStep;
  const at = steps.findIndex((s) => s.n === n);
  const prev = steps[at - 1]?.n ?? null;
  const next = steps[at + 1]?.n ?? null;
  const body =
    n === 1 ? (
      <BasicsStep e={e} next={next} />
    ) : n === 2 ? (
      e.type === "programmed" ? (
        <SlotsStep e={e} prev={prev} next={next} />
      ) : (
        <DatesStep e={e} prev={prev} next={next} />
      )
    ) : n === 3 ? (
      <TeamsStep e={e} prev={prev} next={next} />
    ) : n === 4 ? (
      <AudienceStep e={e} prev={prev} next={next} />
    ) : n === 5 ? (
      <ProgrammeStep e={e} prev={prev} next={next} />
    ) : (
      <ReviewStep e={e} prev={prev} />
    );
  return (
    <SetupFrame title={e.name} back={{ to: `/events/${e.id}`, label: "Back to the event" }} stepper={<SetupStepper id={e.id} type={e.type} at={n} reached={e.setupStep} />}>
      <div key={`${e.id}-${n}`}>{body}</div>
    </SetupFrame>
  );
}

export function SetupFrame({ title, back, stepper, children }: { title: string; back: { to: string; label: string }; stepper: ReactNode; children: ReactNode }) {
  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={fadeUp}>
        <Link to={back.to} className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> {back.label}
        </Link>
      </motion.div>
      <PageHeader eyebrow="Events · Setup" title={title} tagline="Every step saves as a draft. Nothing is published until you publish it." />
      <motion.div variants={fadeUp} className="rounded-3xl border border-white bg-white p-4 shadow-card sm:p-5">
        {stepper}
      </motion.div>
      <motion.div variants={fadeUp}>{children}</motion.div>
    </motion.div>
  );
}

/* ============================================================ step 1: basics */

const NEW_SERIES = "__new";
type BasicsOptions = { departments: string[]; series: { id: string; name: string }[] };

const fromEvent = (e: EventDetail): BasicsInput => ({
  name: e.name,
  description: e.description,
  place: e.place,
  venue: e.venue,
  streamUrl: e.streamUrl,
  department: e.department,
  contact: e.contact ?? { name: "", email: "", phone: "" },
  timeZone: e.timeZone,
  seriesId: e.seriesId,
  newSeries: "",
  cover: e.cover,
});

function BasicsFields({
  v,
  set,
  options,
  error,
}: {
  v: BasicsInput;
  set: (patch: Partial<BasicsInput>) => void;
  options: BasicsOptions;
  error: (k: string) => string | undefined;
}) {
  const [newSeries, setNewSeries] = useState(!v.seriesId && !!v.newSeries);
  const seriesValue = v.seriesId ?? (newSeries ? NEW_SERIES : "");
  const contact = (patch: Partial<BasicsInput["contact"]>) => set({ contact: { ...v.contact, ...patch } });
  return (
    <div className="space-y-5">
      <Field label="Event name" htmlFor="ev-name" error={error("name")}>
        <input id="ev-name" value={v.name} onChange={(e) => set({ name: e.target.value })} className={inputClass(!!error("name"))} maxLength={80} placeholder="168 Hours of Praise 2027" />
      </Field>
      <Field label="Description" htmlFor="ev-desc" error={error("description")} hint="Shown on the event page in the app when it's published.">
        <textarea
          id="ev-desc"
          value={v.description}
          onChange={(e) => set({ description: e.target.value })}
          rows={3}
          maxLength={1500}
          className={cn(inputClass(!!error("description")), "h-auto py-2.5")}
        />
      </Field>
      <div>
        <p className="mb-1.5 text-sm font-bold text-ink">Where</p>
        <ChoiceCards<Place>
          name="ev-place"
          value={v.place}
          onChange={(place) => set({ place })}
          options={(Object.keys(PLACE_LABEL) as Place[]).map((id) => ({ id, label: PLACE_LABEL[id] }))}
        />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        {v.place !== "online" ? (
          <Field label="Venue" htmlFor="ev-venue" error={error("venue")}>
            <input id="ev-venue" value={v.venue} onChange={(e) => set({ venue: e.target.value })} className={inputClass(!!error("venue"))} placeholder="TKP main auditorium, Katy" maxLength={120} />
          </Field>
        ) : null}
        {v.place !== "in_person" ? (
          <Field label="Stream link" htmlFor="ev-stream" error={error("streamUrl")}>
            <input id="ev-stream" type="url" value={v.streamUrl} onChange={(e) => set({ streamUrl: e.target.value })} className={inputClass(!!error("streamUrl"))} placeholder="https://" />
          </Field>
        ) : null}
        <Field label="Owning department" htmlFor="ev-dept" error={error("department")} hint={options.departments.length === 1 ? "You run your own department's events." : undefined}>
          <select id="ev-dept" value={v.department} onChange={(e) => set({ department: e.target.value })} className={selectClass()} disabled={options.departments.length === 1}>
            {!options.departments.includes(v.department) ? <option value={v.department}>{v.department || "Choose…"}</option> : null}
            {options.departments.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </Field>
        <Field label="Time zone" htmlFor="ev-tz" error={error("timeZone")} hint="Slots keep their times if you change this; only the labels move.">
          <select id="ev-tz" value={v.timeZone} onChange={(e) => set({ timeZone: e.target.value })} className={selectClass()}>
            {TIME_ZONES.map((z) => (
              <option key={z.id} value={z.id}>
                {z.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Series" htmlFor="ev-series" error={error("seriesId")} hint="A series has one edition a year, such as 168 Hours of Praise 2026.">
          <select
            id="ev-series"
            value={seriesValue}
            onChange={(e) => {
              const x = e.target.value;
              setNewSeries(x === NEW_SERIES);
              set({ seriesId: x && x !== NEW_SERIES ? x : null, newSeries: x === NEW_SERIES ? v.newSeries : "" });
            }}
            className={selectClass(!!seriesValue)}
          >
            <option value="">Not part of a series</option>
            {options.series.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value={NEW_SERIES}>Start a new series…</option>
          </select>
        </Field>
        {seriesValue === NEW_SERIES ? (
          <Field label="New series name" htmlFor="ev-newseries" error={error("newSeries")}>
            <input id="ev-newseries" value={v.newSeries} onChange={(e) => set({ newSeries: e.target.value })} className={inputClass(!!error("newSeries"))} maxLength={60} placeholder="Power Night" />
          </Field>
        ) : null}
      </div>
      <fieldset className="rounded-2xl border border-line p-4">
        <legend className="px-1 text-sm font-bold text-ink">Who to contact</legend>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Name or team" htmlFor="ev-cname" error={error("contact.name")}>
            <input id="ev-cname" value={v.contact.name} onChange={(e) => contact({ name: e.target.value })} className={inputClass(!!error("contact.name"))} maxLength={80} />
          </Field>
          <Field label="Email" htmlFor="ev-cemail" error={error("contact.email")}>
            <input id="ev-cemail" type="email" value={v.contact.email} onChange={(e) => contact({ email: e.target.value })} className={inputClass(!!error("contact.email"))} />
          </Field>
          <Field label="Phone" htmlFor="ev-cphone" error={error("contact.phone")}>
            <input id="ev-cphone" type="tel" value={v.contact.phone} onChange={(e) => contact({ phone: e.target.value })} className={inputClass(!!error("contact.phone"))} placeholder="(281) 555-0100" />
          </Field>
        </div>
      </fieldset>
      <div>
        <p className="mb-1.5 text-sm font-bold text-ink">Cover image</p>
        {v.cover ? (
          <p className="flex items-center gap-2 text-sm">
            <ImageIcon className="size-4 text-muted" aria-hidden />
            <span className="font-semibold">{v.cover}</span>
            <button type="button" onClick={() => set({ cover: null })} className="inline-flex items-center gap-1 text-xs font-bold text-maroon-700 hover:underline">
              <X className="size-3.5" aria-hidden /> Remove
            </button>
          </p>
        ) : (
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line px-4 py-2.5 text-sm font-bold text-maroon-700 hover:border-maroon-200 has-focus-visible:ring-4 has-focus-visible:ring-maroon-600/15">
            <ImageIcon className="size-4" aria-hidden /> Choose an image
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => set({ cover: e.target.files?.[0]?.name ?? null })} />
          </label>
        )}
      </div>
    </div>
  );
}

function BasicsStep({ e, next }: { e: EventDetail; next: SetupStep | null }) {
  const navigate = useNavigate();
  const [v, setV] = useState<BasicsInput>(() => fromEvent(e));
  const save = useSaveBasics();
  const rowVer = useRowVer(e.id);
  const auto = useAutosave(v, (x) => save.mutateAsync({ id: e.id, body: { ...x, rowVer: rowVer() } }), { enabled: v.name.trim().length >= 3 });
  const error = (k: string) => auto.fieldError(k) ?? (k === "name" && v.name.trim().length < 3 ? "Give the event a name (3 characters or more)." : undefined);
  return (
    <Panel title="1. Basics" hint="What it is, where it happens and who to contact.">
      <BasicsFields v={v} set={(p) => setV((x) => ({ ...x, ...p }))} options={{ departments: e.options.departments, series: e.options.series }} error={error} />
      <div className="mt-6">
        <StepFooter
          state={auto.state}
          onNext={async () => {
            if (await auto.flush()) void navigate(`/events/${e.id}/setup/${next}`);
          }}
          nextDisabled={v.name.trim().length < 3}
          disabledReason="Give the event a name first."
        />
      </div>
    </Panel>
  );
}

/* ============================================================ new event */

const BLANK_PROGRAMMED = "__programmed";
const BLANK_STANDARD = "__standard";

function NewEvent() {
  const t = useTemplates();
  if (t.isError) return <ErrorBanner>{t.error.message}</ErrorBanner>;
  if (!t.data) return <Skeleton className="mt-6 h-150 w-full rounded-3xl" />;
  return <NewEventForm opts={t.data} />;
}

const HOP = "tpl-168";
/** The 168HOP template suggests its series, the Music department and both places. */
const hopDefaults = (opts: TemplatesResponse): Partial<BasicsInput> => ({
  seriesId: opts.series.find((s) => s.name === "168 Hours of Praise")?.id ?? null,
  department: opts.departments.includes("Music") ? "Music" : (opts.departments[0] ?? ""),
  place: "both",
});

function NewEventForm({ opts }: { opts: TemplatesResponse }) {
  const navigate = useNavigate();
  const toast = useToast();
  const create = useCreateEvent();
  const hasHop = opts.items.some((x) => x.id === HOP);
  const [pick, setPick] = useState<string>(hasHop ? HOP : BLANK_PROGRAMMED);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [v, setV] = useState<BasicsInput>(() => ({
    name: "",
    description: "",
    place: "in_person",
    venue: "",
    streamUrl: "",
    department: opts.departments[0] ?? "",
    contact: { name: "", email: "", phone: "" },
    timeZone: "America/Chicago",
    seriesId: null,
    newSeries: "",
    cover: null,
    ...(hasHop ? hopDefaults(opts) : {}),
  }));
  const dept = v.department || opts.departments[0] || "";
  const tpl = opts.items.find((x) => x.id === pick) ?? null;
  const type: EventType = tpl?.type ?? (pick === BLANK_STANDARD ? "standard" : "programmed");

  const choose = (id: string) => {
    setPick(id);
    // The 168HOP template suggests its series, department and place.
    if (id === HOP) setV((x) => ({ ...x, ...hopDefaults(opts), seriesId: x.seriesId ?? hopDefaults(opts).seriesId ?? null }));
  };

  const submit = () => {
    setFields({});
    create.mutate(
      { ...v, department: dept, type, templateId: tpl?.id ?? null },
      {
        onSuccess: (e) => {
          toast.show(`${e.name} saved as a draft`);
          void navigate(`/events/${e.id}/setup/2`, { replace: true });
        },
        onError: (err) => {
          if (err instanceof ApiError && err.fields) setFields(err.fields);
          else toast.show(errText(err), { tone: "crit" });
        },
      },
    );
  };

  const cards = [
    ...opts.items.map((x) => ({ id: x.id, title: x.name, text: x.description, badge: x.builtIn ? "Template" : `Saved by ${x.createdBy ?? "TKP Hub"}` })),
    { id: BLANK_PROGRAMMED, title: "Blank programmed event", text: "A programme of slots you build yourself, like a conference or Power Night.", badge: "Blank" },
    { id: BLANK_STANDARD, title: "Standard event", text: "One start and end, like a service or a social. No slots.", badge: "Blank" },
  ];

  return (
    <SetupFrame title="New event" back={{ to: "/events", label: "All events" }} stepper={<SetupStepper id={null} type={type} at={1} reached={1} />}>
      <div className="space-y-6">
        <Panel title="Start from" hint="A template fills in the slots, music positions, cover roles and settings. You can change any of it.">
          <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Start from">
            {cards.map((c) => (
              <label
                key={c.id}
                className={cn(
                  "flex cursor-pointer flex-col gap-1.5 rounded-2xl border p-4 transition-colors has-focus-visible:ring-4 has-focus-visible:ring-maroon-600/15",
                  pick === c.id ? "border-maroon-600 bg-maroon-100/40" : "border-line bg-white hover:border-maroon-200",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-bold text-ink">
                    <input type="radio" name="ev-start" checked={pick === c.id} onChange={() => choose(c.id)} className="accent-maroon-700" />
                    {c.title}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-gold-800">
                    {c.badge === "Template" ? <Sparkles className="size-3.5" aria-hidden /> : c.badge === "Blank" ? null : <LayoutTemplate className="size-3.5" aria-hidden />}
                    {c.badge}
                  </span>
                </span>
                <span className="text-sm text-muted">{c.text}</span>
              </label>
            ))}
          </div>
        </Panel>
        <Panel title="1. Basics" hint="What it is, where it happens and who to contact.">
          <BasicsFields v={{ ...v, department: dept }} set={(p) => setV((x) => ({ ...x, ...p }))} options={opts} error={(k) => fields[k]?.[0]} />
          <div className="mt-6">
            <StepFooter onBack={() => void navigate("/events")} onNext={submit} busy={create.isPending} nextLabel="Save draft and continue" />
          </div>
        </Panel>
      </div>
    </SetupFrame>
  );
}
