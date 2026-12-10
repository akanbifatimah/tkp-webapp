import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { fromZoneLocal, toZoneLocal } from "@/features/events/event-time";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useHopMembers, useHopMutation } from "./hop-queries";
import type { HopRole, SlotInput, SlotView } from "./hop-types";
import { errText, fieldErr, MemberSelect, Notice, useHop } from "./hop-ui";

/** Add or edit one slot by hand. Choosing a band fills its default line-up where positions are empty. */
const pick = (s: SlotView, role: HopRole) => s.people.find((p) => p.role === role)?.memberId ?? null;

function startForm(s: SlotView | null, after: string): SlotInput {
  if (!s) return { startsAt: after, endsAt: new Date(Date.parse(after) + 3_600_000).toISOString(), ministerId: null, bandId: null, lineup: [], backupIds: [], choirDirectorId: null, dutyManagerId: null, protocolId: null, note: "" };
  return {
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    ministerId: pick(s, "minister"),
    bandId: s.bandId,
    lineup: s.lineup,
    backupIds: s.people.filter((p) => p.role === "backup").map((p) => p.memberId),
    choirDirectorId: pick(s, "choir_director"),
    dutyManagerId: pick(s, "duty_manager"),
    protocolId: pick(s, "protocol"),
    note: s.note,
  };
}

export function SlotEditor({ slot, after, onClose }: { slot: SlotView | null; after: string; onClose: () => void }) {
  const { event } = useHop();
  const tz = event.timeZone;
  const toast = useToast();
  const members = useHopMembers(event.id).data?.items ?? [];
  const [f, setF] = useState<SlotInput>(() => startForm(slot, after));
  const m = useHopMutation(() => (slot ? api.hop.updateSlot(event.id, slot.id, { ...f, rowVer: slot.rowVer }) : api.hop.createSlot(event.id, f)));
  const set = (p: Partial<SlotInput>) => setF((x) => ({ ...x, ...p }));
  const err = (k: string) => fieldErr(m.error, k);
  const positions = event.positions.filter((p) => p.active);
  const seat = (pid: string) => f.lineup.find((l) => l.positionId === pid);
  const setSeat = (pid: string, v: string) =>
    set({ lineup: [...f.lineup.filter((l) => l.positionId !== pid), v === "na" || v === "open" ? { positionId: pid, memberId: null, state: v } : { positionId: pid, memberId: v, state: "assigned" as const }] });
  const players = members.filter((x) => x.active && x.roles.includes("band"));
  const backups = members.filter((x) => x.active && x.roles.includes("backup"));
  const save = () => m.mutate(undefined, { onSuccess: () => { toast.show(slot ? "Slot saved. Publish to tell the people affected." : "Slot added."); onClose(); } });
  return (
    <Dialog
      open
      onClose={onClose}
      title={slot ? "Edit slot" : "Add a slot"}
      subtitle="Members aren't told until you publish."
      className="max-w-3xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={m.isPending}>{slot ? "Save slot" : "Add slot"}</Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts" htmlFor="se-start" error={err("startsAt")}>
            <input id="se-start" type="datetime-local" value={toZoneLocal(f.startsAt, tz)} onChange={(e) => e.target.value && set({ startsAt: fromZoneLocal(e.target.value, tz) })} className={inputClass(!!err("startsAt"))} />
          </Field>
          <Field label="Ends" htmlFor="se-end" error={err("endsAt")}>
            <input id="se-end" type="datetime-local" value={toZoneLocal(f.endsAt, tz)} onChange={(e) => e.target.value && set({ endsAt: fromZoneLocal(e.target.value, tz) })} className={inputClass(!!err("endsAt"))} />
          </Field>
          <Field label="Minister" htmlFor="se-min" error={err("ministerId")}>
            <MemberSelect id="se-min" members={members} role="minister" value={f.ministerId} onChange={(v) => set({ ministerId: v })} empty="Open (needs a minister)" invalid={!!err("ministerId")} />
          </Field>
          <Field label="Duty Manager" htmlFor="se-dm" error={err("dutyManagerId")}>
            <MemberSelect id="se-dm" members={members} role="duty_manager" value={f.dutyManagerId} onChange={(v) => set({ dutyManagerId: v })} invalid={!!err("dutyManagerId")} />
          </Field>
          <Field label="Protocol" htmlFor="se-pr" error={err("protocolId")}>
            <MemberSelect id="se-pr" members={members} role="protocol" value={f.protocolId} onChange={(v) => set({ protocolId: v })} invalid={!!err("protocolId")} />
          </Field>
          <Field label="Choir Director on duty" htmlFor="se-cd" error={err("choirDirectorId")}>
            <MemberSelect id="se-cd" members={members} role="choir_director" value={f.choirDirectorId} onChange={(v) => set({ choirDirectorId: v })} invalid={!!err("choirDirectorId")} />
          </Field>
        </div>
        <fieldset className="space-y-3">
          <legend className="text-sm font-bold text-ink">Band</legend>
          <select aria-label="Band" value={f.bandId ?? ""} onChange={(e) => set({ bandId: e.target.value || null })} className={cn(selectClass(!!f.bandId), "sm:w-72")}>
            <option value="">No band</option>
            {event.bands.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.code})</option>)}
          </select>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {positions.map((p) => {
              const l = seat(p.id);
              return (
                <Field key={p.id} label={p.label} htmlFor={`se-${p.key}`}>
                  <select id={`se-${p.key}`} value={l?.state === "assigned" ? (l.memberId ?? "open") : (l?.state ?? "na")} onChange={(e) => setSeat(p.id, e.target.value)} className={selectClass(l?.state === "assigned")}>
                    <option value="na">Not used (NA)</option>
                    <option value="open">Open (needs filling)</option>
                    {players.map((x) => <option key={x.id} value={x.id}>{x.shortName}{x.positionIds.includes(p.id) ? "" : " (other position)"}</option>)}
                  </select>
                </Field>
              );
            })}
          </div>
          {err("lineup") ? <p className="text-sm font-bold text-crit">{err("lineup")}</p> : null}
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-bold text-ink">Choir backup</legend>
          <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
            {backups.map((b) => {
              const on = f.backupIds.includes(b.id);
              return (
                <label key={b.id} className={cn("flex cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ring-1", on ? "bg-maroon-100 text-maroon-800 ring-maroon-200" : "bg-white text-ink ring-line")}>
                  <input type="checkbox" checked={on} onChange={() => set({ backupIds: on ? f.backupIds.filter((x) => x !== b.id) : [...f.backupIds, b.id] })} className="size-4 accent-maroon-700" />
                  {b.shortName}
                </label>
              );
            })}
          </div>
          {err("backupIds") ? <p className="mt-1 text-sm font-bold text-crit">{err("backupIds")}</p> : null}
        </fieldset>
        <Field label="Note (members see it)" htmlFor="se-note">
          <input id="se-note" value={f.note} onChange={(e) => set({ note: e.target.value })} className={inputClass()} maxLength={300} />
        </Field>
        {m.error && !(m.error as { fields?: object }).fields ? <Notice tone="crit">{errText(m.error)}</Notice> : null}
      </div>
    </Dialog>
  );
}
