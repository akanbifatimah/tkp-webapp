import { Eye, FileUp, Link2, Mail, Pencil, Plus, ScrollText, Send, UserCheck, UserX } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { formatStamp } from "@/lib/time";
import { api } from "@/lib/api";
import { DeliveryLog } from "./DeliveryLog";
import { useHopMembers, useHopMutation } from "./hop-queries";
import { HOP_ROLE_LABEL, HOP_ROLES, INVITE_LABEL, type HopMemberRow, type InviteStatus } from "./hop-types";
import { errText, FilterSelect, InviteChip, roleList, useHop } from "./hop-ui";
import { ImportDialog } from "./ImportDialog";
import { MemberDialog, ResolveDialog } from "./MemberDialog";

type InviteResult = { memberId: string; status: InviteStatus; error: string | null; demoPassword?: string };

/**
 * The roster's people (brief steps 1 to 5): add one by one or import the People
 * CSV, then send invites. Imports never send invites. A phone-only match is
 * flagged for the director to resolve, never merged.
 */
export function MembersPage() {
  const { event } = useHop();
  const confirm = useConfirm();
  const toast = useToast();
  const [role, setRole] = useState("");
  const [invite, setInvite] = useState("");
  const [showAll, setShowAll] = useState(false);
  const q = useHopMembers(event.id, { role, invite, active: showAll ? false : undefined });
  const [view, setView] = useState<HopMemberRow | null>(null);
  const [edit, setEdit] = useState<HopMemberRow | "new" | null>(null);
  const [resolve, setResolve] = useState<HopMemberRow | null>(null);
  const [importing, setImporting] = useState(false);
  const [log, setLog] = useState(false);
  const [results, setResults] = useState<InviteResult[] | null>(null);
  const send = useHopMutation((b: { memberIds?: string[]; all?: boolean }) => api.hop.invite(event.id, b));
  const active = useHopMutation((v: { m: HopMemberRow; on: boolean }) => api.hop.setActive(event.id, v.m.id, v.on));
  if (q.isError) return <ErrorBanner>{errText(q.error)}</ErrorBanner>;
  if (!q.data) return <Skeleton className="h-100 w-full rounded-3xl" />;
  const rows = q.data.items;
  const notSent = rows.filter((m) => m.active && m.invite.status === "not_sent");
  const name = (id: string) => rows.find((m) => m.id === id)?.fullName ?? id;
  const doSend = async (b: { memberIds?: string[] }, who: string) => {
    const ok = await confirm({ title: `Send ${who}?`, body: "New people get an email with a temporary password they must change. Everyone else is told their place.", confirmLabel: "Send invites", destructive: false });
    if (ok) send.mutate(b, { onSuccess: (r) => setResults(r.results), onError: (e) => toast.show(errText(e), { tone: "crit" }) });
  };
  const onActive = async (m: HopMemberRow) => {
    if (m.active) {
      const ok = await confirm({ title: `Deactivate ${m.fullName}?`, body: "They lose access at once. Their future places become open and show as unfilled. Their hours stay.", confirmLabel: "Deactivate" });
      if (!ok) return;
    }
    active.mutate({ m, on: !m.active }, { onSuccess: (r) => toast.show(m.active ? `Deactivated. ${r.freedSlots} places are now open.` : "Reactivated."), onError: (e) => toast.show(errText(e), { tone: "crit" }) });
  };
  const columns: Column<HopMemberRow>[] = [
    { id: "name", header: "Name", value: (m) => m.fullName, cell: (m) => <span className="block leading-tight"><span className="block font-bold text-ink">{m.fullName}</span><span className="text-xs text-muted">{m.shortName}{m.active ? "" : " · deactivated"}</span></span> },
    { id: "roles", header: "Roles", value: (m) => roleList(m.roles), cell: (m) => roleList(m.roles) },
    { id: "invite", header: "Invite", value: (m) => INVITE_LABEL[m.invite.status], cell: (m) => <span className="flex flex-wrap gap-1"><InviteChip s={m.invite.status} />{m.flag ? <Chip tone="crit">Phone matches another account</Chip> : null}</span> },
    { id: "email", header: "Email", hideBelow: "lg", value: (m) => m.contact?.email ?? "", cell: (m) => m.contact?.email ?? "—" },
    { id: "phone", header: "Phone", hideBelow: "xl", value: (m) => m.contact?.phone ?? "", cell: (m) => m.contact?.phone ?? "—" },
    { id: "app", header: "App", hideBelow: "md", value: (m) => m.hasApp, cell: (m) => (m.hasApp ? "Yes" : "No") },
  ];
  return (
    <div className="space-y-4">
      <DataTable
        title="Members"
        rows={rows}
        columns={columns}
        rowKey={(m) => m.id}
        numbered
        itemLabel={["person", "people"]}
        searchPlaceholder="Search by name, email or phone"
        exportName={`${event.name} - members`}
        actions={
          <>
            <Button size="sm" variant="ghost" icon={<ScrollText />} onClick={() => setLog(true)}>Delivery log</Button>
            <Button size="sm" variant="ghost" icon={<FileUp />} onClick={() => setImporting(true)}>Import CSV</Button>
            <Button size="sm" variant="ghost" icon={<Send />} disabled={!notSent.length} disabledReason="Everyone has been invited" loading={send.isPending} onClick={() => void doSend({ memberIds: notSent.map((m) => m.id) }, `invites to ${notSent.length} people`)}>
              Send invites ({notSent.length})
            </Button>
            <Button size="sm" icon={<Plus />} onClick={() => setEdit("new")}>Add person</Button>
          </>
        }
        toolbar={
          <>
            <FilterSelect label="Role" value={role} onChange={setRole} options={[["", "Every role"], ...HOP_ROLES.map((r) => [r, HOP_ROLE_LABEL[r]] as [string, string])]} />
            <FilterSelect label="Invite" value={invite} onChange={setInvite} options={[["", "Any invite"], ...(Object.keys(INVITE_LABEL) as InviteStatus[]).map((k) => [k, INVITE_LABEL[k]] as [string, string])]} />
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="size-4 accent-maroon-700" /> Show deactivated
            </label>
          </>
        }
        rowActions={(m) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setView(m)} />
            <RowAction label="Edit" icon={<Pencil />} onClick={() => setEdit(m)} />
            {m.flag ? <RowAction label="Resolve the phone match" icon={<Link2 />} tone="primary" onClick={() => setResolve(m)} /> : null}
            <RowAction label={m.invite.status === "not_sent" ? "Send invite" : "Resend invite"} icon={<Mail />} disabled={!m.active} disabledReason="Deactivated" onClick={() => void doSend({ memberIds: [m.id] }, `an invite to ${m.fullName}`)} />
            <RowAction label={m.active ? "Deactivate" : "Reactivate"} icon={m.active ? <UserX /> : <UserCheck />} tone={m.active ? "danger" : "neutral"} onClick={() => void onActive(m)} />
          </>
        )}
        empty={<EmptyState title="Nobody yet">Add the Choir Director first, then import the People CSV.</EmptyState>}
      />
      {view ? (
        <Dialog open onClose={() => setView(null)} title={view.fullName} subtitle={roleList(view.roles)}>
          <DetailList
            items={[
              ["Short name", view.shortName],
              ["Email", view.contact?.email],
              ["Phone", view.contact?.phone],
              ["Positions", view.positionIds.map((p) => event.positions.find((x) => x.id === p)?.label ?? p).join(", ")],
              ["Invite", <InviteChip key="i" s={view.invite.status} />],
              ["Invite sent", view.invite.sentAt ? formatStamp(view.invite.sentAt) : null],
              ["Invite problem", view.invite.failReason],
              ["Account", view.userId ? "Linked" : "None (ministers don't need one)"],
              ["Has the app", view.hasApp ? "Yes" : "No"],
              ["Active", view.active ? "Yes" : "No"],
            ]}
          />
        </Dialog>
      ) : null}
      {edit ? <MemberDialog member={edit === "new" ? null : edit} onClose={() => setEdit(null)} /> : null}
      {resolve ? <ResolveDialog member={resolve} onClose={() => setResolve(null)} /> : null}
      {importing ? <ImportDialog onClose={() => setImporting(false)} /> : null}
      {log ? <DeliveryLog onClose={() => setLog(false)} /> : null}
      {results ? (
        <Dialog open onClose={() => setResults(null)} title="Invites sent" footer={<Button onClick={() => setResults(null)}>Done</Button>}>
          <ul className="divide-y divide-line text-sm">
            {results.map((r) => (
              <li key={r.memberId} className="flex flex-wrap items-center gap-2 py-2">
                <span className="flex-1 font-bold text-ink">{name(r.memberId)}</span>
                <InviteChip s={r.status} />
                {r.error ? <span className="w-full text-crit">{r.error}</span> : null}
                {r.demoPassword ? <span className="w-full text-muted">Demo only, the emailed temporary password: <code className="font-bold text-ink">{r.demoPassword}</code></span> : null}
              </li>
            ))}
          </ul>
        </Dialog>
      ) : null}
    </div>
  );
}
