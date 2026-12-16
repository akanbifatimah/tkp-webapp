import { Eye, FileDown, FileUp, MailPlus, UserPlus, UsersRound } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { api } from "@/lib/api";
import { errMessage, fieldError, useDepartments, useMembers, usePeopleMutation } from "./people-queries";
import { IMPORT_OUTCOME_LABEL, MEMBER_CSV_COLUMNS, REGISTRATION_LABEL, type ImportPreview, type ImportRow, type MemberForm, type MemberRow } from "./people-types";
import { CopyLink, RegistrationChip, dateOnly, downloadText } from "./parts";

/**
 * User Management › Members (Management 360 PRD §3). Admins add church members
 * one at a time or from a CSV. Members who haven't joined TKP Hub yet show as
 * "Not yet registered" until they accept an invitation.
 */
export function MembersPage() {
  const list = useMembers();
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [viewing, setViewing] = useState<MemberRow | null>(null);
  const confirm = useConfirm();
  const toast = useToast();
  const inviteAll = usePeopleMutation(() => api.people.inviteUnregistered());
  const waiting = (list.data?.items ?? []).filter((m) => m.registration === "not_invited" || m.registration === "expired").length;

  const columns: Column<MemberRow>[] = [
    {
      id: "name",
      header: "Name",
      value: (m) => m.fullName,
      cell: (m) => (
        <span className="min-w-0">
          <span className="block font-bold text-ink">{m.fullName}</span>
          <span className="block truncate text-xs text-muted">{m.email}</span>
        </span>
      ),
    },
    { id: "no", header: "Member no.", value: (m) => m.memberNo, cell: (m) => m.memberNo, hideBelow: "md", className: "tabular whitespace-nowrap" },
    { id: "dept", header: "Department", value: (m) => m.departmentName ?? "", cell: (m) => m.departmentName ?? <span className="text-muted">None</span>, hideBelow: "lg" },
    { id: "reg", header: "TKP Hub", value: (m) => REGISTRATION_LABEL[m.registration], cell: (m) => <RegistrationChip r={m.registration} /> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Members"
        actions={
          <>
            <Button
              variant="ghost"
              icon={<MailPlus className="size-4" />}
              disabled={!waiting}
              disabledReason="Everyone has been invited"
              loading={inviteAll.isPending}
              onClick={async () => {
                const ok = await confirm({
                  title: `Invite ${waiting} members to TKP Hub?`,
                  body: "Each gets an email with a link to join and choose a password. The links last 7 days.",
                  confirmLabel: `Send ${waiting} invitations`,
                  destructive: false,
                });
                if (ok) inviteAll.mutate(undefined, { onSuccess: (r) => toast.show(`${r.invited} invitations sent`) });
              }}
            >
              Invite unregistered ({waiting})
            </Button>
            <Button variant="ghost" icon={<FileUp className="size-4" />} onClick={() => setImporting(true)}>
              Import CSV
            </Button>
            <Button icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>
              Add member
            </Button>
          </>
        }
      />
      {list.isError ? <ErrorBanner>{list.error.message}</ErrorBanner> : null}
      {!list.data ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <DataTable
          rows={list.data.items}
          columns={columns}
          rowKey={(m) => m.id}
          itemLabel={["member", "members"]}
          searchPlaceholder="Search by name, email or member number"
          exportName="tkp-members"
          printTitle="TKP members"
          numbered
          empty={<EmptyState icon={<UsersRound />} title="No members yet">Add one, or import a CSV.</EmptyState>}
          rowActions={(m) => <RowAction label="View" icon={<Eye />} onClick={() => setViewing(m)} />}
        />
      )}
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.fullName ?? ""} meta={viewing ? <div className="mt-1.5"><RegistrationChip r={viewing.registration} /></div> : null}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["Member no.", viewing.memberNo],
                ["Email", viewing.email],
                ["Phone", viewing.phone || "None"],
                ["Membership date", viewing.membershipDate ? dateOnly(viewing.membershipDate) : "None"],
                ["Department", viewing.departmentName ?? "None"],
                ["Worker", viewing.worker ? "Yes, sees Management 360" : "No"],
                ["Notes", viewing.notes || "None"],
                ["Added", dateOnly(viewing.createdAt)],
              ]}
            />
          </div>
        ) : null}
      </Dialog>
      {adding ? <AddMemberDialog onClose={() => setAdding(false)} /> : null}
      {importing ? <ImportDialog onClose={() => setImporting(false)} /> : null}
    </div>
  );
}

const blank: MemberForm = { firstName: "", lastName: "", email: "", phone: "", membershipDate: "", departmentId: null, notes: "", sendInvite: true };

function AddMemberDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const depts = useDepartments();
  const [f, setF] = useState<MemberForm>(blank);
  const [done, setDone] = useState<{ name: string; no: string; link?: string } | null>(null);
  const save = usePeopleMutation((b: MemberForm) => api.people.createMember(b), { toastErrors: true });
  const set = <K extends keyof MemberForm>(k: K, v: MemberForm[K]) => setF((p) => ({ ...p, [k]: v }));
  const err = (k: string) => fieldError(save.error, k);

  if (done)
    return (
      <Dialog open onClose={onClose} title={`${done.name} added`} footer={<Button data-autofocus onClick={onClose}>Done</Button>}>
        <div className="space-y-3 p-5 sm:p-6">
          <p className="text-sm text-ink">
            Their member number is <b>{done.no}</b>.
          </p>
          {done.link ? (
            <>
              <p className="text-sm text-ink">They have an email inviting them to join TKP Hub.</p>
              <p className="text-xs font-bold tracking-wide text-muted uppercase">Demo: the link in the email</p>
              <CopyLink link={done.link} />
            </>
          ) : (
            <p className="text-sm text-muted">They show as Not yet registered until you invite them.</p>
          )}
        </div>
      </Dialog>
    );

  return (
    <Dialog
      open
      onClose={onClose}
      title="Add member"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate(f, { onSuccess: (r) => (toast.show(`${r.member.fullName} added`), setDone({ name: r.member.fullName, no: r.member.memberNo, link: r.demoLink })) })}>
            Add member
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="First name" htmlFor="m-first" error={err("firstName")}>
          <input id="m-first" data-autofocus value={f.firstName} onChange={(e) => set("firstName", e.target.value)} className={inputClass(!!err("firstName"))} />
        </Field>
        <Field label="Last name" htmlFor="m-last" error={err("lastName")}>
          <input id="m-last" value={f.lastName} onChange={(e) => set("lastName", e.target.value)} className={inputClass(!!err("lastName"))} />
        </Field>
        <Field label="Email" htmlFor="m-email" error={err("email")}>
          <input id="m-email" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} className={inputClass(!!err("email"))} />
        </Field>
        <Field label="Phone (optional)" htmlFor="m-phone">
          <input id="m-phone" value={f.phone} onChange={(e) => set("phone", e.target.value)} className={inputClass()} />
        </Field>
        <Field label="Membership date (optional)" htmlFor="m-date">
          <input id="m-date" type="date" value={f.membershipDate} onChange={(e) => set("membershipDate", e.target.value)} className={inputClass()} />
        </Field>
        <Field label="Department (optional)" htmlFor="m-dept">
          <select id="m-dept" value={f.departmentId ?? ""} onChange={(e) => set("departmentId", e.target.value || null)} className={selectClass(!!f.departmentId)}>
            <option value="">None</option>
            {(depts.data?.items ?? [])
              .filter((d) => d.status === "active")
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Notes (optional)" htmlFor="m-notes" className="sm:col-span-2">
          <textarea id="m-notes" value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} className="w-full rounded-xl border border-line bg-white p-3 text-sm" />
        </Field>
        <label className="flex items-center gap-2.5 text-sm text-ink sm:col-span-2">
          <input type="checkbox" checked={f.sendInvite} onChange={(e) => set("sendInvite", e.target.checked)} className="size-4 accent-maroon-700" />
          Email them an invitation to join TKP Hub
        </label>
      </div>
    </Dialog>
  );
}

const OUTCOME_TONE = { create: "ok", duplicate_file: "warn", duplicate_system: "neutral", error: "crit" } as const;

function ImportDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [previewErr, setPreviewErr] = useState<string | null>(null);
  const [sendInvites, setSendInvites] = useState(true);
  const [busy, setBusy] = useState(false);
  const run = usePeopleMutation(() => api.people.importMembers(csv, sendInvites));

  const check = async (text: string) => {
    setCsv(text);
    setPreviewErr(null);
    setPreview(null);
    if (!text.trim()) return;
    setBusy(true);
    try {
      setPreview(await api.people.previewMembers(text));
    } catch (e) {
      setPreviewErr(errMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<ImportRow>[] = [
    { id: "row", header: "Row", value: (r) => r.row, cell: (r) => r.row, className: "tabular" },
    { id: "name", header: "Name", value: (r) => `${r.firstName} ${r.lastName}`, cell: (r) => <span className="font-bold">{`${r.firstName} ${r.lastName}`.trim() || "(blank)"}</span> },
    { id: "email", header: "Email", value: (r) => r.email, cell: (r) => r.email, hideBelow: "md" },
    {
      id: "outcome",
      header: "Result",
      value: (r) => IMPORT_OUTCOME_LABEL[r.outcome],
      cell: (r) => (
        <span className="space-y-0.5">
          <Chip tone={OUTCOME_TONE[r.outcome]}>{IMPORT_OUTCOME_LABEL[r.outcome]}</Chip>
          {r.message ? <span className="block text-xs text-muted">{r.message}</span> : null}
        </span>
      ),
    },
  ];

  const adding = preview?.counts.create ?? 0;
  return (
    <Dialog
      open
      onClose={onClose}
      title="Import members from a CSV"
      className="max-w-3xl"
      footer={
        <>
          <Button variant="ghost" icon={<FileDown className="size-4" />} onClick={() => downloadText("tkp-members-template.csv", `${MEMBER_CSV_COLUMNS.join(",")}\nAda,Lovelace,ada@example.com,+1 312 555 0100,2024-05-12,Ushering\n`)}>
            Download template
          </Button>
          <Button
            disabled={!adding}
            disabledReason="Choose a file with at least one new member"
            loading={run.isPending}
            onClick={() => run.mutate(undefined, { onSuccess: (r) => (toast.show(`${r.created} members added${r.invited ? `, ${r.invited} invited` : ""}`), onClose()) })}
          >
            Add {adding} {adding === 1 ? "member" : "members"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 p-5 sm:p-6">
        <p className="text-sm text-muted">Use the template. We check every row first: nothing is added until you press Add. People already on TKP Hub, and repeats in the file, are skipped.</p>
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void file.text().then(check);
          }}
          className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-maroon-700 file:px-3 file:py-2 file:text-sm file:font-bold file:text-cream-50"
        />
        {busy ? <Skeleton className="h-24 w-full" /> : null}
        {previewErr ? <ErrorBanner>{previewErr}</ErrorBanner> : null}
        {preview ? (
          <>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(preview.counts) as (keyof typeof preview.counts)[]).map((k) => (
                <Chip key={k} tone={OUTCOME_TONE[k]}>
                  {IMPORT_OUTCOME_LABEL[k]}: {preview.counts[k]}
                </Chip>
              ))}
            </div>
            <DataTable rows={preview.rows} columns={columns} rowKey={(r) => r.row} itemLabel={["row", "rows"]} bare print={false} defaultPageSize={10} />
            <label className="flex items-center gap-2.5 text-sm text-ink">
              <input type="checkbox" checked={sendInvites} onChange={(e) => setSendInvites(e.target.checked)} className="size-4 accent-maroon-700" />
              Email each new member an invitation to join TKP Hub
            </label>
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
