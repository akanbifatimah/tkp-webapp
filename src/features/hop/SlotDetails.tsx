import { Mail, Phone } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { DetailList, DetailSection } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { useHopMembers, useHopMutation } from "./hop-queries";
import { HOP_ROLE_LABEL, HOP_ROLES, type SlotPerson, type SlotView } from "./hop-types";
import { AnswerChip, errText, MemberSelect, MinisterChip, Notice, slotWhen, timeOrDash, useHop } from "./hop-ui";

/**
 * Everything about one slot (the View action): every person with their answer
 * and, where allowed, their contacts. After a decline, the director or a Duty
 * Manager names a replacement here (§26 "Declines").
 */
export function SlotDetails({ slot, onClose }: { slot: SlotView; onClose: () => void }) {
  const { event, has } = useHop();
  const tz = event.timeZone;
  const band = event.bands.find((b) => b.id === slot.bandId);
  const canReplace = has("hop.admin") || has("hop.approve");
  const label = (p: SlotPerson) => (p.positionId ? (event.positions.find((x) => x.id === p.positionId)?.label ?? "") : HOP_ROLE_LABEL[p.role]);
  const open = slot.lineup.filter((l) => l.state === "open").map((l) => event.positions.find((p) => p.id === l.positionId)?.label ?? "");
  return (
    <Dialog open onClose={onClose} title={slotWhen(slot, tz)} subtitle={band ? `${band.name} (${band.code})` : "No band"}>
      <div className="space-y-4">
        <DetailSection title="Minister">
          <DetailList
            items={[
              ["Status", <MinisterChip key="s" s={slot.ministerStatus} />],
              ["Actual start", timeOrDash(slot.actualStart, tz)],
              ["Actual end", timeOrDash(slot.actualEnd, tz)],
              ["Duty Manager's note", slot.liveNote],
            ]}
          />
        </DetailSection>
        {HOP_ROLES.map((role) => {
          const people = slot.people.filter((p) => p.role === role);
          if (!people.length && role !== "band") return null;
          return (
            <DetailSection key={role} title={HOP_ROLE_LABEL[role]}>
              <ul className="divide-y divide-line">
                {people.map((p) => (
                  <PersonRow key={p.assignmentId} p={p} label={label(p)} slot={slot} canReplace={canReplace} />
                ))}
              </ul>
              {role === "band" && open.length ? <p className="mt-2 text-sm font-bold text-warn">Open: {open.join(", ")}</p> : null}
              {role === "band" && !people.length && !open.length ? <p className="text-sm text-muted">Nobody.</p> : null}
            </DetailSection>
          );
        })}
        {slot.note ? (
          <DetailSection title="Note">
            <p className="text-sm text-ink">{slot.note}</p>
          </DetailSection>
        ) : null}
      </div>
    </Dialog>
  );
}

function PersonRow({ p, label, slot, canReplace }: { p: SlotPerson; label: string; slot: SlotView; canReplace: boolean }) {
  const replacing = canReplace && p.answer === "declined";
  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-ink">{p.name}</span>
          <span className="block text-xs font-semibold text-muted">{label}</span>
        </span>
        <AnswerChip a={p.answer} />
        {p.contact ? (
          <span className="flex gap-1">
            <a href={`tel:${p.contact.phone}`} className="grid size-8 place-items-center rounded-lg border border-line hover:bg-cream-50" aria-label={`Call ${p.name} on ${p.contact.phone}`} title={p.contact.phone}>
              <Phone className="size-4" aria-hidden />
            </a>
            <a href={`mailto:${p.contact.email}`} className="grid size-8 place-items-center rounded-lg border border-line hover:bg-cream-50" aria-label={`Email ${p.name} at ${p.contact.email}`} title={p.contact.email}>
              <Mail className="size-4" aria-hidden />
            </a>
          </span>
        ) : null}
      </div>
      {p.reason ? <p className="mt-1 text-sm text-muted">Reason: {p.reason}</p> : null}
      {replacing ? <ReplacePicker p={p} slot={slot} /> : null}
    </li>
  );
}

function ReplacePicker({ p, slot }: { p: SlotPerson; slot: SlotView }) {
  const { event } = useHop();
  const toast = useToast();
  const [who, setWho] = useState<string | null>(null);
  const members = useHopMembers(event.id, { role: p.role });
  const m = useHopMutation(() => api.hop.replace(event.id, slot.id, { assignmentId: p.assignmentId, memberId: who! }));
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-48 flex-1">
          <MemberSelect members={(members.data?.items ?? []).filter((x) => x.id !== p.memberId)} role={p.role} value={who} onChange={setWho} empty="Choose a replacement" />
        </div>
        <Button size="sm" disabled={!who} loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: () => toast.show("Replacement named and told.") })}>
          Replace
        </Button>
      </div>
      {m.error ? <Notice tone="crit">{errText(m.error)}</Notice> : null}
    </div>
  );
}
