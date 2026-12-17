import { Eye, Pencil, UserCheck, UserCog, UserPlus, UserX } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, selectClass } from "@/features/admin/parts";
import { fieldError, useUsersList } from "@/features/people/people-queries";
import type { SubAdmin } from "@/features/people/people-types";
import { dateOnly } from "@/features/people/parts";
import { api } from "@/lib/api";
import { MGT_MODULE_HINT, MGT_MODULES, MGT_MODULE_LABEL, type MgtModule } from "@/lib/permissions";
import { useMgtMutation, useSubAdmins } from "./mgt-queries";

/**
 * Sub-admins (Management 360 PRD §8.8). The TKP 360 Admin gives a worker one
 * or more modules (Burden Bearers, Pastoral Care, …); they see only those.
 */
export function SubAdminsPage() {
  const list = useSubAdmins();
  const [editing, setEditing] = useState<SubAdmin | "new" | null>(null);
  const [viewing, setViewing] = useState<SubAdmin | null>(null);
  const confirm = useConfirm();
  const toast = useToast();
  const setActive = useMgtMutation(({ id, active }: { id: string; active: boolean }) => api.mgt.updateSubadmin(id, { active }));

  const remove = async (s: SubAdmin) => {
    const ok = await confirm({ title: `Remove ${s.fullName}'s sub-admin access?`, body: "They lose these modules straight away. Their account and other roles stay.", confirmLabel: "Remove access" });
    if (ok) setActive.mutate({ id: s.id, active: false }, { onSuccess: () => toast.show(`${s.fullName} is no longer a sub-admin`) });
  };

  const columns: Column<SubAdmin>[] = [
    {
      id: "name",
      header: "Name",
      value: (s) => s.fullName,
      cell: (s) => (
        <span className="min-w-0">
          <span className="block font-bold text-ink">{s.fullName}</span>
          <span className="block truncate text-xs text-muted">{s.email}</span>
        </span>
      ),
    },
    {
      id: "mods",
      header: "Modules",
      value: (s) => s.modules.map((m) => MGT_MODULE_LABEL[m]).join(", "),
      cell: (s) => (
        <span className="flex flex-wrap gap-1">
          {s.modules.map((m) => (
            <Chip key={m} tone="maroon">
              {MGT_MODULE_LABEL[m]}
            </Chip>
          ))}
        </span>
      ),
    },
    { id: "since", header: "Since", value: (s) => s.since, cell: (s) => dateOnly(s.since), hideBelow: "lg", className: "whitespace-nowrap" },
    { id: "status", header: "Status", value: (s) => (s.active ? "Active" : "Removed"), cell: (s) => <Chip tone={s.active ? "ok" : "neutral"}>{s.active ? "Active" : "Removed"}</Chip> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sub-admins"
        actions={
          <Button icon={<UserPlus className="size-4" />} onClick={() => setEditing("new")}>
            Add sub-admin
          </Button>
        }
      />
      {list.isError ? <ErrorBanner>{list.error.message}</ErrorBanner> : null}
      {!list.data ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <DataTable
          rows={list.data.items}
          columns={columns}
          rowKey={(s) => s.id}
          itemLabel={["sub-admin", "sub-admins"]}
          exportName="tkp-360-sub-admins"
          printTitle="TKP 360 sub-admins"
          numbered
          rowClassName={(s) => !s.active && "text-muted"}
          empty={<EmptyState icon={<UserCog />} title="No sub-admins yet">Give a worker one or more modules.</EmptyState>}
          rowActions={(s) => (
            <>
              <RowAction label="View" icon={<Eye />} onClick={() => setViewing(s)} />
              <RowAction label="Change modules" icon={<Pencil />} onClick={() => setEditing(s)} disabled={!s.active} disabledReason="Give access again first" />
              {s.active ? (
                <RowAction label="Remove access" icon={<UserX />} tone="danger" onClick={() => void remove(s)} />
              ) : (
                <RowAction label="Give access again" icon={<UserCheck />} onClick={() => setActive.mutate({ id: s.id, active: true }, { onSuccess: () => toast.show(`${s.fullName} is a sub-admin again`) })} />
              )}
            </>
          )}
        />
      )}
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.fullName ?? ""}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["Email", viewing.email],
                ["Modules", viewing.modules.map((m) => MGT_MODULE_LABEL[m]).join(", ") || "None"],
                ["Status", viewing.active ? "Active" : "Removed"],
                ["Since", dateOnly(viewing.since)],
                ["Added by", viewing.addedBy ?? "Unknown"],
              ]}
            />
          </div>
        ) : null}
      </Dialog>
      {editing ? <SubAdminDialog sub={editing === "new" ? null : editing} taken={(list.data?.items ?? []).map((s) => s.id)} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function SubAdminDialog({ sub, taken, onClose }: { sub: SubAdmin | null; taken: string[]; onClose: () => void }) {
  const toast = useToast();
  const users = useUsersList({});
  const [personId, setPersonId] = useState(sub?.id ?? "");
  const [modules, setModules] = useState<MgtModule[]>(sub?.modules ?? []);
  const save = useMgtMutation(() => (sub ? api.mgt.updateSubadmin(sub.id, { modules }) : api.mgt.addSubadmin(personId, modules)));
  const err = (k: string) => fieldError(save.error, k);
  const people = (users.data?.items ?? []).filter((u) => u.status === "active" && !taken.includes(u.id));
  return (
    <Dialog
      open
      onClose={onClose}
      title={sub ? `${sub.fullName}'s modules` : "Add a sub-admin"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast.show(sub ? "Modules saved" : "Sub-admin added. They've been told."), onClose()) })}>
            {sub ? "Save modules" : "Add sub-admin"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 p-5 sm:p-6">
        {!sub ? (
          <Field label="Person" htmlFor="sa-person" error={err("personId")}>
            <select id="sa-person" data-autofocus value={personId} onChange={(e) => setPersonId(e.target.value)} className={selectClass(!!personId)}>
              <option value="">Choose someone on TKP Hub</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                  {p.departmentName ? ` (${p.departmentName})` : ""}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <fieldset>
          <legend className="mb-1.5 text-sm font-bold text-ink">Modules they can use</legend>
          {err("modules") ? <p className="mb-1.5 text-xs font-bold text-crit">{err("modules")}</p> : null}
          <div className="divide-y divide-line rounded-xl border border-line">
            {MGT_MODULES.map((m) => (
              <label key={m} className="flex cursor-pointer items-start gap-3 px-3.5 py-2.5 text-sm text-ink hover:bg-cream-50">
                <input type="checkbox" checked={modules.includes(m)} onChange={() => setModules((x) => (x.includes(m) ? x.filter((y) => y !== m) : [...x, m]))} className="mt-0.5 size-4 accent-maroon-700" />
                <span>
                  <span className="block font-semibold">{MGT_MODULE_LABEL[m]}</span>
                  <span className="block text-xs text-muted">{MGT_MODULE_HINT[m]}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    </Dialog>
  );
}
