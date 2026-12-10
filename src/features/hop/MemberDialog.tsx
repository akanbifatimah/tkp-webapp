import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass } from "@/features/admin/parts";
import { api, type HopMemberInput } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useHopMutation } from "./hop-queries";
import { HOP_ROLE_LABEL, HOP_ROLES, type HopMemberRow, type HopRole, type Match } from "./hop-types";
import { errText, fieldErr, Notice, useHop } from "./hop-ui";

const MATCH_TEXT: Record<Match, string> = {
  new: "A new account was made. Send the invite to give them a temporary password.",
  existing_user: "They already had a TKP Hub account, so it was linked.",
  phone_conflict: "Their phone matches another account. Resolve it from the list before inviting them.",
};

function Chips<T extends string>({ legend, all, label, value, onChange }: { legend: string; all: readonly T[]; label: (x: T) => string; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-bold text-ink">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {all.map((x) => {
          const on = value.includes(x);
          return (
            <label key={x} className={cn("flex cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ring-1", on ? "bg-maroon-100 text-maroon-800 ring-maroon-200" : "bg-white text-ink ring-line")}>
              <input type="checkbox" checked={on} onChange={() => onChange(on ? value.filter((y) => y !== x) : [...value, x])} className="size-4 accent-maroon-700" />
              {label(x)}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Add or edit a person. Matching runs by email, then phone (a phone-only match is flagged, never merged). */
export function MemberDialog({ member, onClose }: { member: HopMemberRow | null; onClose: () => void }) {
  const { event } = useHop();
  const toast = useToast();
  const [f, setF] = useState<HopMemberInput>(() => ({
    shortName: member?.shortName ?? "",
    fullName: member?.fullName ?? "",
    email: member?.contact?.email ?? "",
    phone: member?.contact?.phone ?? "",
    roles: member?.roles ?? [],
    positionIds: member?.positionIds ?? [],
  }));
  const m = useHopMutation(() => (member ? api.hop.updateMember(event.id, member.id, { ...f, rowVer: member.rowVer }) : api.hop.addMember(event.id, f)));
  const err = (k: string) => fieldErr(m.error, k);
  const set = (p: Partial<HopMemberInput>) => setF((x) => ({ ...x, ...p }));
  const positions = event.positions.filter((p) => p.active);
  const save = () =>
    m.mutate(undefined, {
      onSuccess: (r) => {
        toast.show(r.match ? MATCH_TEXT[r.match] : "Saved.", { ms: 6000 });
        onClose();
      },
    });
  const text = (k: keyof HopMemberInput, label: string, type = "text") => (
    <Field label={label} htmlFor={`md-${k}`} error={err(k)}>
      <input id={`md-${k}`} type={type} value={f[k] as string} onChange={(e) => set({ [k]: e.target.value })} className={inputClass(!!err(k))} />
    </Field>
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title={member ? `Edit ${member.fullName}` : "Add a person"}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={m.isPending}>{member ? "Save" : "Add person"}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {text("fullName", "Full name")}
          {text("shortName", "Short name (as on the schedule)")}
          {text("email", "Email", "email")}
          {text("phone", "Phone", "tel")}
        </div>
        <Chips<HopRole> legend="Roles" all={HOP_ROLES} label={(r) => HOP_ROLE_LABEL[r]} value={f.roles} onChange={(roles) => set({ roles })} />
        {err("roles") ? <p className="text-xs font-bold text-crit">{err("roles")}</p> : null}
        {f.roles.includes("band") ? <Chips legend="Positions they play" all={positions.map((p) => p.id)} label={(id) => positions.find((p) => p.id === id)?.label ?? id} value={f.positionIds} onChange={(positionIds) => set({ positionIds })} /> : null}
        {err("positionIds") ? <p className="text-xs font-bold text-crit">{err("positionIds")}</p> : null}
        {m.error && !err("fullName") && !err("shortName") && !err("email") && !err("phone") && !err("roles") ? <Notice tone="crit">{errText(m.error)}</Notice> : null}
      </div>
    </Dialog>
  );
}

/** A phone-only match: link the existing account, or give them their own. */
export function ResolveDialog({ member, onClose }: { member: HopMemberRow; onClose: () => void }) {
  const { event } = useHop();
  const toast = useToast();
  const m = useHopMutation((b: { action: "use_existing"; userId: string } | { action: "new_account" }) => api.hop.resolve(event.id, member.id, b));
  const done = { onSuccess: () => { toast.show("Resolved."); onClose(); } };
  return (
    <Dialog open onClose={onClose} title={`Resolve ${member.fullName}`} subtitle={`Their phone, ${member.contact?.phone ?? ""}, is already on another account. Is it the same person?`}>
      <div className="space-y-3">
        {member.conflictWith.map((c) => (
          <Button key={c.userId} variant="ghost" className="w-full justify-start" loading={m.isPending && m.variables?.action === "use_existing"} onClick={() => m.mutate({ action: "use_existing", userId: c.userId }, done)}>
            Yes, it&apos;s {c.name}: use that account
          </Button>
        ))}
        <Button variant="ghost" className="w-full justify-start" loading={m.isPending && m.variables?.action === "new_account"} onClick={() => m.mutate({ action: "new_account" }, done)}>
          No, give {member.shortName} their own account
        </Button>
        {!member.conflictWith.length ? <p className="text-sm text-muted">The matching number belongs to someone else on this roster, not to an account.</p> : null}
        {m.error ? <Notice tone="crit">{errText(m.error)}</Notice> : null}
      </div>
    </Dialog>
  );
}
