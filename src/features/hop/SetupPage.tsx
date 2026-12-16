import { Copy, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Chip } from "@/components/ui/Chip";
import { Card } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { CheckRow } from "@/features/events/event-parts";
import { Field, inputClass } from "@/features/admin/parts";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { StartYear } from "./HopLayout";
import { useHopMutation } from "./hop-queries";
import { shownInApp, type DeliveryKind, type HopSettings } from "./hop-types";
import { errText, Notice, useHop } from "./hop-ui";
import { BandsCard, PositionsCard } from "./setup-parts";

const MESSAGES: [DeliveryKind, string][] = [
  ["invite", "Invite"],
  ["published", "Schedule published"],
  ["changed", "Schedule changed"],
  ["reminder", "Reminder before a duty"],
  ["call_prompt", "Call the next minister"],
];
const list = (v: number[]) => v.join(", ");
const parse = (s: string) => s.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);

/**
 * Setup (brief: "positions, bands, dates and reminder times are data, so
 * changing them needs no app release"). Also the message wording and copying a year.
 */
export function SetupPage() {
  const { event, canCreate } = useHop();
  const toast = useToast();
  const s = event.settings;
  const [f, setF] = useState({ name: event.name, reminders: list(s.memberReminders), prompts: list(s.callPrompts), opens: String(s.clockInOpens), days: String(s.tempPasswordDays), messages: { ...s.messages } });
  const [copy, setCopy] = useState(false);
  const [start, setStart] = useState(false);
  const save = useHopMutation(() => {
    const settings: Partial<HopSettings> = { memberReminders: parse(f.reminders), callPrompts: parse(f.prompts), clockInOpens: Number(f.opens), tempPasswordDays: Number(f.days), messages: f.messages };
    return api.hop.update(event.id, { name: f.name, settings, rowVer: event.rowVer });
  });
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Card className="space-y-4 p-5">
        <h2 className="font-display text-xl font-semibold text-maroon-900">The year and its timings</h2>
        <Field label="Name" htmlFor="st-name"><input id="st-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputClass()} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Reminders before a duty (minutes)" htmlFor="st-rem" hint="1440 is a day; 120 is two hours."><input id="st-rem" value={f.reminders} onChange={(e) => setF({ ...f, reminders: e.target.value })} className={inputClass()} /></Field>
          <Field label="Call prompts before a slot (minutes)" htmlFor="st-pr" hint="To the Duty Manager and Protocol."><input id="st-pr" value={f.prompts} onChange={(e) => setF({ ...f, prompts: e.target.value })} className={inputClass()} /></Field>
          <Field label="Clock-in opens (minutes before)" htmlFor="st-op"><input id="st-op" type="number" min={0} value={f.opens} onChange={(e) => setF({ ...f, opens: e.target.value })} className={inputClass()} /></Field>
          <Field label="Temporary passwords last (days)" htmlFor="st-days"><input id="st-days" type="number" min={1} value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} className={inputClass()} /></Field>
        </div>
        <h3 className="pt-2 font-display text-base font-semibold text-maroon-900">Message wording</h3>
        <p className="text-sm text-muted">Leave blank for the standard wording. You can use {"{name}"}, {"{event}"}, {"{times}"} and {"{link}"}.</p>
        {MESSAGES.map(([k, label]) => (
          <Field key={k} label={label} htmlFor={`st-m-${k}`}>
            <textarea id={`st-m-${k}`} rows={2} value={f.messages[k] ?? ""} onChange={(e) => setF({ ...f, messages: { ...f.messages, [k]: e.target.value } })} className={cn(inputClass(), "h-auto py-2")} />
          </Field>
        ))}
        {save.error ? <Notice tone="crit">{errText(save.error)}</Notice> : null}
        <Button loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => toast.show("Saved.") })}>Save</Button>
      </Card>
      <div className="space-y-5">
        {canCreate ? <InAppCard /> : null}
        <PositionsCard />
        <BandsCard />
        <Card className="space-y-3 p-5">
          <h2 className="font-display text-xl font-semibold text-maroon-900">Next year</h2>
          <p className="text-sm text-muted">Copy this year&apos;s positions, bands, members and settings into a new draft. Answers and hours are never copied.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" icon={<Copy />} onClick={() => setCopy(true)}>Copy to a new year</Button>
            {canCreate ? <Button variant="ghost" icon={<Plus />} onClick={() => setStart(true)}>Start an empty year</Button> : null}
          </div>
        </Card>
      </div>
      {copy ? <CopyYear onClose={() => setCopy(false)} /> : null}
      {start ? (
        <Dialog open onClose={() => setStart(false)} title="Start an empty year">
          <StartYear onDone={() => { setStart(false); toast.show("Started. Choose it from the year menu."); }} />
        </Dialog>
      ) : null}
    </div>
  );
}

/**
 * The Super Admin's switch for the app (team feedback, Dec 2026): what happens to
 * 168 on members' phones once December is over. Saves on its own.
 */
function InAppCard() {
  const { event, at } = useHop();
  const toast = useToast();
  const m = useHopMutation((settings: Partial<HopSettings>) => api.hop.update(event.id, { settings, rowVer: event.rowVer }));
  const show = event.settings.showInApp ?? true;
  const auto = event.settings.hideAfterEnd ?? true;
  const shown = shownInApp(event, at ? Date.parse(at) : Date.now());
  const set = (settings: Partial<HopSettings>, done: string) => m.mutate(settings, { onSuccess: () => toast.show(done) });
  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold text-maroon-900">In the app</h2>
        <Chip tone={shown ? "ok" : "neutral"}>{shown ? "Showing now" : "Hidden now"}</Chip>
      </div>
      <CheckRow
        checked={show}
        disabled={m.isPending}
        onChange={(v) => set({ showInApp: v }, v ? "168 shows in the app again." : "168 is hidden in the app.")}
        label="Show 168 Hours of Praise in the app"
        hint="The card on Home and the menu entry. Turn it off to hide it from everyone, roster members included."
      />
      <CheckRow
        checked={auto}
        disabled={m.isPending || !show}
        onChange={(v) => set({ hideAfterEnd: v }, v ? "168 will hide itself after the event." : "168 will stay in the app after the event.")}
        label="Hide it automatically when the event ends"
        hint={`After ${new Date(event.endsAt).toLocaleString(undefined, { timeZone: event.timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}, church time.`}
      />
      {m.error ? <Notice tone="crit">{errText(m.error)}</Notice> : null}
    </Card>
  );
}

function CopyYear({ onClose }: { onClose: () => void }) {
  const { event } = useHop();
  const toast = useToast();
  const [f, setF] = useState({ year: event.year + 1, startsLocal: `${event.year + 1}-12-24T19:00`, withSlots: false });
  const m = useHopMutation(() => api.hop.duplicate(event.id, f));
  return (
    <Dialog
      open
      onClose={onClose}
      title="Copy to a new year"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: (r) => { toast.show(`${r.name} created as a draft. Choose it from the year menu.`); onClose(); } })}>Copy</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Year" htmlFor="cy-y"><input id="cy-y" type="number" value={f.year} onChange={(e) => setF({ ...f, year: Number(e.target.value) })} className={inputClass()} /></Field>
          <Field label="Starts (church time)" htmlFor="cy-s"><input id="cy-s" type="datetime-local" value={f.startsLocal} onChange={(e) => setF({ ...f, startsLocal: e.target.value })} className={inputClass()} /></Field>
        </div>
        <CheckRow checked={f.withSlots} onChange={(v) => setF({ ...f, withSlots: v })} label="Copy the slots too" hint="Moved to the new dates, with every answer reset." />
        {m.error ? <Notice tone="crit">{errText(m.error)}</Notice> : null}
      </div>
    </Dialog>
  );
}
