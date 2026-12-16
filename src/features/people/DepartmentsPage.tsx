import { Building2, Eye, FileUp, Pencil, Plus, Power, PowerOff, Trash2, UserMinus, UserPlus } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { api } from "@/lib/api";
import { ROLE_LABEL } from "@/lib/permissions";
import { fieldError, useDepartment, useDepartments, usePeopleMutation, useUsersList } from "./people-queries";
import type { Department, DepartmentForm, DeptMember } from "./people-types";
import { downloadText } from "./parts";

/**
 * User Management › Departments (Management 360 PRD §2). Each department has a
 * Head (HOD) and a deputy, its staff, and the tasks, assets and incidents
 * filed under it. A department with records can be deactivated, not deleted.
 */
export function DepartmentsPage() {
  const list = useDepartments();
  const [editing, setEditing] = useState<Department | "new" | null>(null);
  const [viewing, setViewing] = useState<Department | null>(null);
  const [mapping, setMapping] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();
  const setActive = usePeopleMutation(({ id, on }: { id: string; on: boolean }) => api.people.setDepartmentActive(id, on));
  const del = usePeopleMutation((id: string) => api.people.deleteDepartment(id));
  const canEdit = list.data?.canEdit ?? false;

  const deactivate = async (d: Department) => {
    const ok = await confirm({
      title: `Deactivate ${d.name}?`,
      body: "It disappears from the department lists for new tasks and staff. Its records stay, and you can reactivate it at any time.",
      confirmLabel: "Deactivate department",
    });
    if (ok) setActive.mutate({ id: d.id, on: false }, { onSuccess: () => toast.show(`${d.name} deactivated`) });
  };
  const remove = async (d: Department) => {
    const ok = await confirm({ title: `Delete ${d.name}?`, body: "The department is removed for good. Its staff stay on TKP Hub without a department.", confirmLabel: "Delete department" });
    if (ok) del.mutate(d.id, { onSuccess: () => toast.show(`${d.name} deleted`) });
  };

  const columns: Column<Department>[] = [
    { id: "name", header: "Department", value: (d) => d.name, cell: (d) => <Link to={`/people/departments/${d.id}`} className="font-bold text-ink hover:text-maroon-700 hover:underline">{d.name}</Link> },
    { id: "hod", header: "Head (HOD)", value: (d) => d.hodName ?? "", cell: (d) => d.hodName ?? <span className="text-muted">Not chosen</span>, hideBelow: "md" },
    { id: "deputy", header: "Deputy", value: (d) => d.deputyName ?? "", cell: (d) => d.deputyName ?? <span className="text-muted">None</span>, hideBelow: "lg" },
    { id: "members", header: "Staff", value: (d) => d.memberCount, align: "right", className: "tabular" , cell: (d) => d.memberCount },
    { id: "status", header: "Status", value: (d) => d.status, cell: (d) => <Chip tone={d.status === "active" ? "ok" : "neutral"}>{d.status === "active" ? "Active" : "Inactive"}</Chip> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Departments"
        actions={
          canEdit ? (
            <>
              <Button variant="ghost" icon={<FileUp className="size-4" />} onClick={() => setMapping(true)}>
                Map staff from CSV
              </Button>
              <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
                New department
              </Button>
            </>
          ) : null
        }
      />
      {list.isError ? <ErrorBanner>{list.error.message}</ErrorBanner> : null}
      {!list.data ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <DataTable
          rows={list.data.items}
          columns={columns}
          rowKey={(d) => d.id}
          itemLabel={["department", "departments"]}
          searchPlaceholder="Search departments or HODs"
          exportName="tkp-departments"
          printTitle="Departments"
          numbered
          rowClassName={(d) => d.status === "inactive" && "text-muted"}
          empty={<EmptyState icon={<Building2 />} title="No departments yet" />}
          rowActions={(d) => (
            <>
              <RowAction label="View" icon={<Eye />} onClick={() => setViewing(d)} />
              <RowAction label="Open staff list" icon={<UserPlus />} to={`/people/departments/${d.id}`} />
              {canEdit ? (
                <>
                  <RowAction label="Edit" icon={<Pencil />} onClick={() => setEditing(d)} />
                  {d.status === "active" ? (
                    <RowAction label="Deactivate" icon={<PowerOff />} tone="danger" onClick={() => void deactivate(d)} />
                  ) : (
                    <RowAction label="Reactivate" icon={<Power />} onClick={() => setActive.mutate({ id: d.id, on: true }, { onSuccess: () => toast.show(`${d.name} is active again`) })} />
                  )}
                  <RowAction label="Delete" icon={<Trash2 />} tone="danger" onClick={() => void remove(d)} disabled={d.records > 0 || d.memberCount > 0} disabledReason="It has staff or records: deactivate it instead" />
                </>
              ) : null}
            </>
          )}
        />
      )}
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.name ?? ""}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["Description", viewing.description || "None"],
                ["Head (HOD)", viewing.hodName ?? "Not chosen"],
                ["Deputy", viewing.deputyName ?? "None"],
                ["Staff", String(viewing.memberCount)],
                ["Open tasks", String(viewing.openTasks)],
                ["Records filed here", String(viewing.records)],
                ["Status", viewing.status === "active" ? "Active" : "Inactive"],
              ]}
            />
          </div>
        ) : null}
      </Dialog>
      {editing ? <DepartmentDialog dept={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      {mapping ? <MapCsvDialog onClose={() => setMapping(false)} /> : null}
    </div>
  );
}

function DepartmentDialog({ dept, onClose }: { dept: Department | null; onClose: () => void }) {
  const toast = useToast();
  const staff = useUsersList({});
  const [f, setF] = useState<DepartmentForm>({ name: dept?.name ?? "", description: dept?.description ?? "", hodId: dept?.hodId ?? null, deputyId: dept?.deputyId ?? null });
  const save = usePeopleMutation((b: DepartmentForm) => (dept ? api.people.updateDepartment(dept.id, { ...b, rowVer: dept.rowVer }) : api.people.createDepartment(b)), { toastErrors: true });
  const people = (staff.data?.items ?? []).filter((u) => u.status === "active");
  const err = (k: string) => fieldError(save.error, k);
  const pick = (id: string, k: "hodId" | "deputyId") => (
    <select id={id} value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value || null })} className={selectClass(!!f[k])}>
      <option value="">{k === "hodId" ? "Not chosen yet" : "None"}</option>
      {people.map((p) => (
        <option key={p.id} value={p.id}>
          {p.fullName}
        </option>
      ))}
    </select>
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title={dept ? `Edit ${dept.name}` : "New department"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate(f, { onSuccess: () => (toast.show(dept ? "Department saved" : `${f.name} created`), onClose()) })}>
            {dept ? "Save department" : "Create department"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 p-5 sm:p-6">
        <Field label="Name" htmlFor="d-name" error={err("name")}>
          <input id="d-name" data-autofocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputClass(!!err("name"))} />
        </Field>
        <Field label="Description (optional)" htmlFor="d-desc">
          <input id="d-desc" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={inputClass()} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Head of department" htmlFor="d-hod" error={err("hodId")} hint="They get the HOD role for this department.">
            {pick("d-hod", "hodId")}
          </Field>
          <Field label="Deputy" htmlFor="d-dep" error={err("deputyId")}>
            {pick("d-dep", "deputyId")}
          </Field>
        </div>
      </div>
    </Dialog>
  );
}

function MapCsvDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState<{ mapped: number; problems: string[] } | null>(null);
  const map = usePeopleMutation((text: string) => api.people.mapCsv(text));
  return (
    <Dialog
      open
      onClose={onClose}
      title="Map staff to departments"
      footer={
        <>
          <Button variant="ghost" onClick={() => downloadText("department-map-template.csv", "email,department\nname@example.com,Facilities\n")}>
            Download template
          </Button>
          <Button disabled={!csv.trim()} loading={map.isPending} onClick={() => map.mutate(csv, { onSuccess: (r) => (setResult(r), toast.show(`${r.mapped} people moved`)) })}>
            Map staff
          </Button>
        </>
      }
    >
      <div className="space-y-4 p-5 sm:p-6">
        <p className="text-sm text-muted">One row per person: their email, then the department's name. Each person's main department changes to the one in the file.</p>
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void file.text().then(setCsv);
          }}
          className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-maroon-700 file:px-3 file:py-2 file:text-sm file:font-bold file:text-cream-50"
        />
        <textarea value={csv} onChange={(e) => setCsv(e.target.value)} rows={5} placeholder={"email,department\nname@example.com,Facilities"} className="w-full rounded-xl border border-line bg-white p-3 font-mono text-xs" />
        {result ? (
          <Card className="space-y-1">
            <p className="text-sm font-bold text-ink">{result.mapped} people moved</p>
            {result.problems.map((p) => (
              <p key={p} className="text-xs font-semibold text-crit">{p}</p>
            ))}
          </Card>
        ) : null}
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------- detail page */

export function DepartmentDetailPage() {
  const { id = "" } = useParams();
  const d = useDepartment(id);
  const confirm = useConfirm();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<DeptMember | null>(null);
  const remove = usePeopleMutation((uid: string) => api.people.removeFromDepartment(id, uid));

  if (d.isError) return <ErrorBanner>{d.error.message}</ErrorBanner>;
  if (!d.data) return <Skeleton className="h-96 w-full" />;
  const dept = d.data;

  const drop = async (m: DeptMember) => {
    const ok = await confirm({ title: `Remove ${m.fullName} from ${dept.name}?`, body: "They stay on TKP Hub. Their open tasks in this department stay with them until someone hands them over.", confirmLabel: "Remove from department" });
    if (ok) remove.mutate(m.id, { onSuccess: () => toast.show(`${m.fullName} removed`) });
  };

  const columns: Column<DeptMember>[] = [
    {
      id: "name",
      header: "Name",
      value: (m) => m.fullName,
      cell: (m) => (
        <span className="min-w-0">
          <span className="flex items-center gap-2 font-bold text-ink">
            {m.fullName}
            {m.isHod ? <Chip tone="maroon">HOD</Chip> : m.isDeputy ? <Chip tone="gold">Deputy</Chip> : null}
          </span>
          <span className="block truncate text-xs text-muted">{m.email}</span>
        </span>
      ),
    },
    { id: "job", header: "Job title", value: (m) => m.jobTitle ?? "", cell: (m) => m.jobTitle ?? <span className="text-muted">None</span>, hideBelow: "md" },
    { id: "primary", header: "Main department", value: (m) => (m.primary ? "Yes" : "Also helps here"), cell: (m) => (m.primary ? "Yes" : <span className="text-muted">Also helps here</span>), hideBelow: "lg" },
  ];

  return (
    <div className="space-y-5">
      <div>
        <Link to="/people/departments" className="text-sm font-bold text-maroon-700 hover:underline">
          ← All departments
        </Link>
      </div>
      <PageHeader
        title={dept.name}
        meta={<Chip tone={dept.status === "active" ? "ok" : "neutral"}>{dept.status === "active" ? "Active" : "Inactive"}</Chip>}
        actions={
          dept.canAddMembers ? (
            <Button icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)} disabled={dept.status !== "active"} disabledReason="Reactivate the department first">
              Add staff
            </Button>
          ) : null
        }
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-xs font-bold tracking-wide text-muted uppercase">Head (HOD)</p>
          <p className="mt-1 font-display text-lg font-bold text-ink">{dept.hodName ?? "Not chosen"}</p>
        </Card>
        <Card>
          <p className="text-xs font-bold tracking-wide text-muted uppercase">Deputy</p>
          <p className="mt-1 font-display text-lg font-bold text-ink">{dept.deputyName ?? "None"}</p>
        </Card>
        <Card>
          <p className="text-xs font-bold tracking-wide text-muted uppercase">Open tasks</p>
          <p className="mt-1 font-display text-lg font-bold text-ink tabular">{dept.openTasks}</p>
        </Card>
      </div>
      <DataTable
        title="Staff"
        rows={dept.members}
        columns={columns}
        rowKey={(m) => m.id}
        itemLabel={["person", "people"]}
        exportName={`${dept.name.toLowerCase().replace(/\s+/g, "-")}-staff`}
        printTitle={`${dept.name} staff`}
        numbered
        empty={<EmptyState icon={<UserPlus />} title="Nobody here yet">Add staff to this department.</EmptyState>}
        rowActions={(m) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(m)} />
            {dept.canAddMembers ? <RowAction label="Remove from department" icon={<UserMinus />} tone="danger" onClick={() => void drop(m)} disabled={m.isHod} disabledReason="Choose another HOD first" /> : null}
          </>
        )}
      />
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.fullName ?? ""}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["Email", viewing.email],
                ["Job title", viewing.jobTitle ?? "None"],
                ["Roles", viewing.roles.map((r) => ROLE_LABEL[r]).join(", ") || "None"],
                ["Main department", viewing.primary ? "Yes" : "No, also helps here"],
                ["Position", viewing.isHod ? "Head of department" : viewing.isDeputy ? "Deputy" : "Staff"],
              ]}
            />
          </div>
        ) : null}
      </Dialog>
      {adding ? <AddStaffDialog deptId={dept.id} deptName={dept.name} already={dept.members.map((m) => m.id)} onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

function AddStaffDialog({ deptId, deptName, already, onClose }: { deptId: string; deptName: string; already: string[]; onClose: () => void }) {
  const staff = useUsersList({});
  const toast = useToast();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [primary, setPrimary] = useState(true);
  const add = usePeopleMutation(() => api.people.addToDepartment(deptId, picked, primary));
  const people = (staff.data?.items ?? []).filter((u) => u.status !== "deactivated" && !already.includes(u.id) && `${u.fullName} ${u.email}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Add staff to ${deptName}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!picked.length} loading={add.isPending} onClick={() => add.mutate(undefined, { onSuccess: (r) => (toast.show(`${r.added} added to ${deptName}`), onClose()) })}>
            Add {picked.length || ""} {picked.length === 1 ? "person" : "people"}
          </Button>
        </>
      }
    >
      <div className="space-y-3 p-5 sm:p-6">
        <input data-autofocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search staff" className={inputClass()} />
        <div className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {people.length ? (
            people.map((p) => (
              <label key={p.id} className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-cream-50">
                <input type="checkbox" checked={picked.includes(p.id)} onChange={() => setPicked((x) => (x.includes(p.id) ? x.filter((y) => y !== p.id) : [...x, p.id]))} className="size-4 accent-maroon-700" />
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-ink">{p.fullName}</span>
                  <span className="block truncate text-xs text-muted">{p.departmentName ? `Now in ${p.departmentName}` : "No department yet"}</span>
                </span>
              </label>
            ))
          ) : (
            <p className="p-4 text-sm text-muted">Nobody else to add.</p>
          )}
        </div>
        <label className="flex items-center gap-2.5 text-sm text-ink">
          <input type="checkbox" checked={primary} onChange={(e) => setPrimary(e.target.checked)} className="size-4 accent-maroon-700" />
          Make this their main department
        </label>
      </div>
    </Dialog>
  );
}
