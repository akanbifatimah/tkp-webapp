import { Ban, Eye, KeyRound, MailPlus, Pencil, Plus, Send, ShieldCheck, Trash2, UserCheck, UserPlus, Users, UserX, ArrowRightLeft } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { PERMISSION_LABEL, type Permission } from "@/lib/permissions";
import { formatStamp } from "@/lib/time";
import { errMessage, fieldError, useDepartments, usePeopleMutation, useRoleCards, useUsersList } from "./people-queries";
import { INVITE_DAYS, type PeopleUser, type PersonMatch, type RoleCard, type TemplateForm, type UserForm } from "./people-types";
import { AccountChip, CopyLink, InviteChip, PillTabs, RoleList, RolePicker, dateOnly, roleNames } from "./parts";

/**
 * User Management › Users (Management 360 PRD §1, PM sample screens). Staff,
 * pending invitations and role templates. Nobody signs up: an admin invites
 * them by email and they confirm within 7 days.
 */
export type UsersTab = "staff" | "invites" | "roles";

export function UsersPage({ tab }: { tab: UsersTab }) {
  const list = useUsersList({});
  const cards = useRoleCards();
  const [inviting, setInviting] = useState(false);
  const pending = list.data?.items.filter((u) => u.status === "invited").length ?? null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users"
        actions={
          <Button icon={<UserPlus className="size-4" />} onClick={() => setInviting(true)}>
            Invite someone
          </Button>
        }
      />
      <PillTabs
        label="Users"
        tabs={[
          { to: "/people/users", label: "Staff", end: true },
          { to: "/people/users/invites", label: "Pending invites", count: pending },
          { to: "/people/users/roles", label: "Roles & permissions" },
        ]}
      />
      {list.isError ? <ErrorBanner>{list.error.message}</ErrorBanner> : null}
      {tab === "roles" ? (
        <RolesTab cards={cards.data?.items} grantable={cards.data?.grantable ?? []} />
      ) : !list.data ? (
        <Card className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </Card>
      ) : tab === "invites" ? (
        <InvitesTab users={list.data.items.filter((u) => u.invite && u.status === "invited")} cards={cards.data?.items} />
      ) : (
        <StaffTab users={list.data.items.filter((u) => u.status !== "invited")} cards={cards.data?.items} canManageAdmins={list.data.canManageAdmins} />
      )}
      <UserDialog open={inviting} user={null} onClose={() => setInviting(false)} canManageAdmins={list.data?.canManageAdmins ?? false} />
    </div>
  );
}

/* ------------------------------------------------------------------ staff */

function StaffTab({ users, cards, canManageAdmins }: { users: PeopleUser[]; cards: RoleCard[] | undefined; canManageAdmins: boolean }) {
  const [viewing, setViewing] = useState<PeopleUser | null>(null);
  const [editing, setEditing] = useState<PeopleUser | null>(null);
  const [moving, setMoving] = useState<PeopleUser | null>(null);
  const a = useUserActions();

  const columns: Column<PeopleUser>[] = [
    {
      id: "name",
      header: "Name",
      value: (u) => u.fullName,
      cell: (u) => (
        <span className="min-w-0">
          <span className={cn("block font-bold", u.status === "deactivated" ? "text-muted" : "text-ink")}>{u.fullName}</span>
          <span className="block truncate text-xs text-muted">{u.email}</span>
        </span>
      ),
    },
    { id: "role", header: "Role", value: (u) => roleNames(u, cards).join(", "), cell: (u) => <RoleList u={u} cards={cards} />, hideBelow: "md" },
    { id: "dept", header: "Department", value: (u) => u.departmentName ?? "", cell: (u) => u.departmentName ?? <span className="text-muted">None</span>, hideBelow: "lg" },
    { id: "status", header: "Status", value: (u) => u.status, cell: (u) => <AccountChip status={u.status} /> },
    { id: "last", header: "Last sign-in", value: (u) => u.lastSignInAt ?? "", cell: (u) => (u.lastSignInAt ? formatStamp(u.lastSignInAt) : "Never"), hideBelow: "xl", className: "text-xs whitespace-nowrap text-muted" },
  ];

  return (
    <>
      <DataTable
        rows={users}
        columns={columns}
        rowKey={(u) => u.id}
        itemLabel={["person", "people"]}
        searchPlaceholder="Search by name, email or department"
        exportName="tkp-staff"
        printTitle="TKP Hub staff"
        numbered
        rowClassName={(u) => u.status === "deactivated" && "text-muted"}
        empty={<EmptyState icon={<Users />} title="No staff yet">Invite someone to get started.</EmptyState>}
        rowActions={(u) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(u)} />
            <RowAction label="Edit" icon={<Pencil />} onClick={() => setEditing(u)} disabled={!u.canEdit} disabledReason="Only the Super Admin can change an admin" />
            <RowAction label="Send a password reset link" icon={<KeyRound />} onClick={() => a.resetLink(u)} disabled={!u.canEdit || u.status !== "active"} disabledReason="Only for active accounts you can change" />
            {u.openTasks ? <RowAction label={`Hand over ${u.openTasks} open tasks`} icon={<ArrowRightLeft />} onClick={() => setMoving(u)} /> : null}
            {u.status === "deactivated" ? (
              <RowAction label="Reactivate" icon={<UserCheck />} onClick={() => a.reactivate(u)} disabled={!u.canEdit} />
            ) : (
              <RowAction label="Deactivate" icon={<UserX />} tone="danger" onClick={() => a.deactivate(u)} disabled={!u.canEdit} disabledReason="Only the Super Admin can change an admin" />
            )}
          </>
        )}
      />
      <UserView user={viewing} cards={cards} onClose={() => setViewing(null)} onEdit={(u) => (setViewing(null), setEditing(u))} />
      <UserDialog open={!!editing} user={editing} onClose={() => setEditing(null)} canManageAdmins={canManageAdmins} />
      <ReassignDialog user={moving} onClose={() => setMoving(null)} />
    </>
  );
}

function UserView({ user, cards, onClose, onEdit }: { user: PeopleUser | null; cards: RoleCard[] | undefined; onClose: () => void; onEdit: (u: PeopleUser) => void }) {
  return (
    <Dialog
      open={!!user}
      onClose={onClose}
      title={user?.fullName ?? ""}
      meta={user ? <div className="mt-1.5"><AccountChip status={user.status} /></div> : null}
      footer={user?.canEdit ? <Button icon={<Pencil className="size-4" />} onClick={() => onEdit(user)}>Edit</Button> : null}
    >
      {user ? (
        <div className="p-5 sm:p-6">
          <DetailList
            items={[
              ["Email", user.email],
              ["Phone", user.phone || "None"],
              ["Roles", roleNames(user, cards).join(", ") || "None"],
              ["Department", user.departmentName ?? "None"],
              ["Job title", user.jobTitle || "None"],
              ["Start date", user.startDate ? dateOnly(user.startDate) : "None"],
              ["TKP 360 modules", user.mgtModules.length ? user.mgtModules.join(", ") : "None"],
              ["Open tasks", String(user.openTasks)],
              ["Invitation", user.invite ? `${user.invite.status}, sent ${formatStamp(user.invite.sentAt)}` : "None"],
              ["Last sign-in", user.lastSignInAt ? formatStamp(user.lastSignInAt) : "Never"],
              ["Added", formatStamp(user.createdAt)],
            ]}
          />
        </div>
      ) : null}
    </Dialog>
  );
}

/** Dangerous actions ask first (standing UI rule). */
function useUserActions() {
  const confirm = useConfirm();
  const toast = useToast();
  const setActive = usePeopleMutation(({ id, on }: { id: string; on: boolean }) => (on ? api.people.reactivate(id) : api.people.deactivate(id)));
  const reset = usePeopleMutation((id: string) => api.people.resetLink(id));
  const resend = usePeopleMutation((id: string) => api.people.resend(id));
  const revoke = usePeopleMutation((id: string) => api.people.revoke(id));
  return {
    async deactivate(u: PeopleUser) {
      const ok = await confirm({
        title: `Deactivate ${u.fullName}?`,
        body: `They are signed out straight away and can't sign in until someone reactivates them.${u.openTasks ? ` They still have ${u.openTasks} open tasks: hand them over to someone first.` : ""}`,
        confirmLabel: "Deactivate",
      });
      if (ok) setActive.mutate({ id: u.id, on: false }, { onSuccess: () => toast.show(`${u.fullName} deactivated`) });
    },
    reactivate(u: PeopleUser) {
      setActive.mutate({ id: u.id, on: true }, { onSuccess: () => toast.show(`${u.fullName} can sign in again`) });
    },
    resetLink(u: PeopleUser) {
      reset.mutate(u.id, { onSuccess: (r) => toast.show(`Password reset link sent to ${r.sentTo}`) });
    },
    resend(u: PeopleUser, onLink: (link: string | undefined) => void) {
      resend.mutate(u.id, {
        onSuccess: (r) => {
          toast.show(`New invitation sent to ${u.email}`);
          onLink(r.demoLink);
        },
      });
    },
    async revoke(u: PeopleUser) {
      const ok = await confirm({
        title: `Revoke ${u.fullName}'s invitation?`,
        body: "The link in their email stops working at once. You can invite them again later.",
        confirmLabel: "Revoke invitation",
      });
      if (ok) revoke.mutate(u.id, { onSuccess: () => toast.show("Invitation revoked") });
    },
  };
}

function ReassignDialog({ user, onClose }: { user: PeopleUser | null; onClose: () => void }) {
  const list = useUsersList({});
  const toast = useToast();
  const [to, setTo] = useState("");
  const move = usePeopleMutation(({ id, toId }: { id: string; toId: string }) => api.people.reassign(id, toId));
  const people = (list.data?.items ?? []).filter((u) => u.status === "active" && u.id !== user?.id);
  return (
    <Dialog
      open={!!user}
      onClose={onClose}
      title={`Hand over ${user?.fullName ?? ""}'s tasks`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            disabled={!to}
            loading={move.isPending}
            onClick={() =>
              user &&
              move.mutate(
                { id: user.id, toId: to },
                { onSuccess: (r) => (toast.show(`${r.moved} tasks handed over`), setTo(""), onClose()) },
              )
            }
          >
            Hand over tasks
          </Button>
        </>
      }
    >
      <div className="p-5 sm:p-6">
        <Field label="Give their open tasks to" htmlFor="reassign-to">
          <select id="reassign-to" value={to} onChange={(e) => setTo(e.target.value)} className={selectClass(!!to)}>
            <option value="">Choose someone</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
                {p.departmentName ? ` (${p.departmentName})` : ""}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- invites */

function InvitesTab({ users, cards }: { users: PeopleUser[]; cards: RoleCard[] | undefined }) {
  const a = useUserActions();
  const [link, setLink] = useState<{ name: string; link: string } | null>(null);
  const columns: Column<PeopleUser>[] = [
    {
      id: "name",
      header: "Name",
      value: (u) => u.fullName,
      cell: (u) => (
        <span className="min-w-0">
          <span className="block font-bold text-ink">{u.fullName}</span>
          <span className="block truncate text-xs text-muted">{u.email}</span>
        </span>
      ),
    },
    { id: "role", header: "Role", value: (u) => roleNames(u, cards).join(", "), cell: (u) => <RoleList u={u} cards={cards} />, hideBelow: "md" },
    { id: "sent", header: "Sent", value: (u) => u.invite?.sentAt ?? "", cell: (u) => (u.invite ? formatStamp(u.invite.sentAt) : ""), hideBelow: "lg", className: "text-xs whitespace-nowrap" },
    { id: "expires", header: "Expires", value: (u) => u.invite?.expiresAt ?? "", cell: (u) => (u.invite ? formatStamp(u.invite.expiresAt) : ""), hideBelow: "lg", className: "text-xs whitespace-nowrap" },
    { id: "status", header: "Status", value: (u) => u.invite?.status ?? "", cell: (u) => (u.invite ? <InviteChip status={u.invite.status} /> : null) },
  ];
  return (
    <>
      <DataTable
        rows={users}
        columns={columns}
        rowKey={(u) => u.id}
        itemLabel={["invitation", "invitations"]}
        searchPlaceholder="Search by name or email"
        exportName="tkp-pending-invites"
        printTitle="Pending invitations"
        numbered
        note={`Invitation links last ${INVITE_DAYS} days. Resend one to start a fresh ${INVITE_DAYS} days.`}
        empty={<EmptyState icon={<MailPlus />} title="No pending invitations">Everyone you invited has joined.</EmptyState>}
        rowActions={(u) => (
          <>
            <RowAction label="Resend invitation" icon={<Send />} onClick={() => a.resend(u, (l) => l && setLink({ name: u.fullName, link: l }))} disabled={!u.canEdit} />
            <RowAction label="Revoke invitation" icon={<Ban />} tone="danger" onClick={() => a.revoke(u)} disabled={!u.canEdit || u.invite?.status === "revoked"} disabledReason="Already revoked" />
          </>
        )}
      />
      <InviteSent sent={link} onClose={() => setLink(null)} />
    </>
  );
}

function InviteSent({ sent, onClose }: { sent: { name: string; link: string } | null; onClose: () => void }) {
  return (
    <Dialog open={!!sent} onClose={onClose} title="Invitation sent" footer={<Button data-autofocus onClick={onClose}>Done</Button>}>
      <div className="space-y-3 p-5 sm:p-6">
        <p className="text-sm text-ink">
          {sent?.name} has an email with a link to confirm their account and choose a password. The link lasts {INVITE_DAYS} days.
        </p>
        <p className="text-xs font-bold tracking-wide text-muted uppercase">Demo: the link in the email</p>
        {sent ? <CopyLink link={sent.link} /> : null}
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------ invite / edit */

const blank: UserForm = { firstName: "", lastName: "", email: "", phone: "", roles: [], templateIds: [], departmentId: null, jobTitle: "", startDate: "" };

const fromUser = (u: PeopleUser): UserForm => ({
  firstName: u.firstName,
  lastName: u.lastName,
  email: u.email,
  phone: u.phone ?? "",
  roles: u.roles,
  templateIds: u.templateIds,
  departmentId: u.departmentId,
  jobTitle: u.jobTitle ?? "",
  startDate: u.startDate ?? "",
});

/**
 * §1: email first. If someone on TKP Hub already has that email (or phone),
 * the admin uses that person rather than making a duplicate.
 */
function UserDialog({ open, user, onClose, canManageAdmins }: { open: boolean; user: PeopleUser | null; onClose: () => void; canManageAdmins: boolean }) {
  return open ? <UserDialogBody key={user?.id ?? "new"} user={user} onClose={onClose} canManageAdmins={canManageAdmins} /> : null;
}

function UserDialogBody({ user, onClose, canManageAdmins }: { user: PeopleUser | null; onClose: () => void; canManageAdmins: boolean }) {
  const cards = useRoleCards();
  const depts = useDepartments();
  const toast = useToast();
  const [f, setF] = useState<UserForm>(user ? fromUser(user) : blank);
  const [step, setStep] = useState<"email" | "details">(user ? "details" : "email");
  const [match, setMatch] = useState<PersonMatch | null>(null);
  const [existingId, setExistingId] = useState<string | null>(null);
  const [checkErr, setCheckErr] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [sent, setSent] = useState<{ name: string; link: string } | null>(null);
  const save = usePeopleMutation((body: UserForm) => (user ? api.people.update(user.id, { ...body, rowVer: user.rowVer }) : api.people.invite({ ...body, ...(existingId ? { existingId } : {}) })), { toastErrors: true });
  const set = <K extends keyof UserForm>(k: K, v: UserForm[K]) => setF((p) => ({ ...p, [k]: v }));
  const err = (k: string) => fieldError(save.error, k);

  const check = async () => {
    setCheckErr(null);
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) return setCheckErr("Enter a valid email address");
    setChecking(true);
    try {
      const r = await api.people.check({ email: f.email.trim(), phone: f.phone.trim() || undefined });
      if (r.match && r.match.kind === "staff" && r.match.status !== "deactivated" && r.match.by === "email") {
        setCheckErr(`${r.match.fullName} already has a TKP Hub account with this email. Find them on the Staff tab.`);
      } else if (r.match) setMatch(r.match);
      else setStep("details");
    } catch (e) {
      setCheckErr(errMessage(e));
    } finally {
      setChecking(false);
    }
  };

  const pickExisting = (m: PersonMatch) => {
    const [first, ...rest] = m.fullName.split(" ");
    setExistingId(m.id);
    setF((p) => ({ ...p, email: m.email, phone: m.phone ?? p.phone, firstName: first ?? "", lastName: rest.join(" ") }));
    setMatch(null);
    setStep("details");
  };

  const submit = () =>
    save.mutate(f, {
      onSuccess: (r) => {
        if (user) {
          toast.show("Changes saved");
          onClose();
        } else {
          const res = r as Awaited<ReturnType<typeof api.people.invite>>;
          if (res.demoLink) setSent({ name: res.user.fullName, link: res.demoLink });
          else (toast.show(`Invitation sent to ${res.user.email}`), onClose());
        }
      },
    });

  if (sent) return <InviteSent sent={sent} onClose={onClose} />;

  return (
    <Dialog
      open
      onClose={onClose}
      title={user ? `Edit ${user.fullName}` : "Invite to the admin team"}
      footer={
        step === "email" ? (
          <>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            {match ? null : (
              <Button loading={checking} onClick={() => void check()}>
                Continue
              </Button>
            )}
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button loading={save.isPending} icon={user ? undefined : <Send className="size-4" />} onClick={submit}>
              {user ? "Save changes" : "Send invitation"}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4 p-5 sm:p-6">
        {step === "email" ? (
          <>
            <p className="text-sm text-muted">They get an email with a link to confirm their account and choose a password. The link lasts {INVITE_DAYS} days.</p>
            <Field label="Email address" htmlFor="inv-email" error={checkErr ?? undefined}>
              <input id="inv-email" type="email" autoFocus data-autofocus value={f.email} onChange={(e) => (set("email", e.target.value), setMatch(null))} onKeyDown={(e) => e.key === "Enter" && void check()} className={inputClass(!!checkErr)} placeholder="name@example.com" />
            </Field>
            <Field label="Phone (optional)" htmlFor="inv-phone" hint="We check this too, so nobody is added twice.">
              <input id="inv-phone" value={f.phone} onChange={(e) => set("phone", e.target.value)} className={inputClass()} />
            </Field>
            {match ? (
              <Card className="space-y-3 border-gold-300 bg-gold-100/40">
                <p className="text-sm text-ink">
                  <b>{match.fullName}</b> is already on TKP Hub as a {match.kind === "member" ? "member" : "deactivated staff member"} with this {match.by}.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => pickExisting(match)}>
                    Use {match.fullName.split(" ")[0]}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => (setMatch(null), set("email", ""))}>
                    Use another email
                  </Button>
                </div>
              </Card>
            ) : null}
          </>
        ) : (
          <>
            {existingId ? <Chip tone="gold">Adding an existing person: their record stays as it is</Chip> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name" htmlFor="u-first" error={err("firstName")}>
                <input id="u-first" value={f.firstName} onChange={(e) => set("firstName", e.target.value)} className={inputClass(!!err("firstName"))} />
              </Field>
              <Field label="Last name" htmlFor="u-last" error={err("lastName")}>
                <input id="u-last" value={f.lastName} onChange={(e) => set("lastName", e.target.value)} className={inputClass(!!err("lastName"))} />
              </Field>
              <Field label="Email" htmlFor="u-email" error={err("email")}>
                <input id="u-email" type="email" value={f.email} disabled={!user} onChange={(e) => set("email", e.target.value)} className={inputClass(!!err("email"))} />
              </Field>
              <Field label="Phone" htmlFor="u-phone">
                <input id="u-phone" value={f.phone} onChange={(e) => set("phone", e.target.value)} className={inputClass()} />
              </Field>
              <Field label="Department" htmlFor="u-dept" error={err("departmentId")}>
                <select id="u-dept" value={f.departmentId ?? ""} onChange={(e) => set("departmentId", e.target.value || null)} className={selectClass(!!f.departmentId)}>
                  <option value="">None</option>
                  {(depts.data?.items ?? [])
                    .filter((d) => d.status === "active" || d.id === f.departmentId)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Job title (optional)" htmlFor="u-job">
                <input id="u-job" value={f.jobTitle} onChange={(e) => set("jobTitle", e.target.value)} className={inputClass()} />
              </Field>
              <Field label="Start date (optional)" htmlFor="u-start">
                <input id="u-start" type="date" value={f.startDate} onChange={(e) => set("startDate", e.target.value)} className={inputClass()} />
              </Field>
            </div>
            <Field label="Role" error={err("roles")} hint="Tick one or more. Admin roles can only be given by the Super Admin.">
              {cards.data ? (
                <RolePicker cards={cards.data.items} roles={f.roles} templateIds={f.templateIds} onChange={(roles, templateIds) => setF((p) => ({ ...p, roles, templateIds }))} canGiveAdmin={canManageAdmins} invalid={!!err("roles")} />
              ) : (
                <Skeleton className="h-40 w-full" />
              )}
            </Field>
          </>
        )}
      </div>
    </Dialog>
  );
}

/* -------------------------------------------------------- roles & templates */

function RolesTab({ cards, grantable }: { cards: RoleCard[] | undefined; grantable: Permission[] }) {
  const [editing, setEditing] = useState<RoleCard | "new" | null>(null);
  const [viewing, setViewing] = useState<RoleCard | null>(null);
  const confirm = useConfirm();
  const toast = useToast();
  const del = usePeopleMutation((id: string) => api.people.deleteRole(id));
  if (!cards) return <Skeleton className="h-64 w-full" />;
  const custom = cards.filter((c) => !c.builtIn);
  const builtIn = cards.filter((c) => c.builtIn);

  const remove = async (c: RoleCard) => {
    const ok = await confirm({
      title: `Delete the ${c.name} role?`,
      body: c.userCount ? `${c.userCount} people have this role. They lose its permissions straight away; their other roles stay.` : "Nobody has this role yet.",
      confirmLabel: "Delete role",
    });
    if (ok) del.mutate(c.id, { onSuccess: () => toast.show(`${c.name} deleted`) });
  };

  const card = (c: RoleCard) => (
    <Card key={c.id} className="flex h-full flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-maroon-100 text-maroon-700">
          <ShieldCheck className="size-5" />
        </span>
        <Chip>{c.userCount} {c.userCount === 1 ? "user" : "users"}</Chip>
      </div>
      <div className="flex-1">
        <h3 className="font-display text-base font-bold text-ink">{c.name}</h3>
        <p className="mt-1 text-sm text-muted">{c.description}</p>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
        <span className="text-xs font-bold text-muted">{c.permissions.length} permissions</span>
        <span className="flex gap-1.5">
          <RowAction label="View permissions" icon={<Eye />} onClick={() => setViewing(c)} />
          {!c.builtIn ? (
            <>
              <RowAction label="Edit role" icon={<Pencil />} onClick={() => setEditing(c)} />
              <RowAction label="Delete role" icon={<Trash2 />} tone="danger" onClick={() => void remove(c)} />
            </>
          ) : null}
        </span>
      </div>
    </Card>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">Built-in roles come with TKP Hub. Make your own role templates for People, Management 360 and Giving.</p>
        <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
          New role template
        </Button>
      </div>
      {custom.length ? (
        <div className="space-y-3">
          <h2 className="font-display text-lg font-bold text-ink">Your role templates</h2>
          <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-3">{custom.map(card)}</div>
        </div>
      ) : null}
      <div className="space-y-3">
        <h2 className="font-display text-lg font-bold text-ink">Built-in roles</h2>
        <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-3">{builtIn.map(card)}</div>
      </div>
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.name ?? ""}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <PermissionGroups permissions={viewing.permissions} />
          </div>
        ) : null}
      </Dialog>
      {editing ? <TemplateDialog card={editing === "new" ? null : editing} grantable={grantable} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function groupByArea(perms: readonly Permission[]) {
  const map = new Map<string, Permission[]>();
  for (const p of perms) {
    const area = PERMISSION_LABEL[p].area;
    map.set(area, [...(map.get(area) ?? []), p]);
  }
  return [...map.entries()];
}

function PermissionGroups({ permissions }: { permissions: Permission[] }) {
  return (
    <div className="space-y-4">
      {groupByArea(permissions).map(([area, ps]) => (
        <div key={area}>
          <h3 className="mb-1.5 text-xs font-bold tracking-wide text-muted uppercase">{area}</h3>
          <ul className="space-y-1 text-sm text-ink">
            {ps.map((p) => (
              <li key={p} className="flex gap-2">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-maroon-600" />
                {PERMISSION_LABEL[p].label}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function TemplateDialog({ card, grantable, onClose }: { card: RoleCard | null; grantable: Permission[]; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<TemplateForm>({ name: card?.name ?? "", description: card?.description ?? "", permissions: card?.permissions ?? [] });
  const save = usePeopleMutation((b: TemplateForm) => (card ? api.people.updateRole(card.id, b) : api.people.createRole(b)), { toastErrors: true });
  const groups = useMemo(() => groupByArea(grantable), [grantable]);
  const toggle = (p: Permission) => setF((x) => ({ ...x, permissions: x.permissions.includes(p) ? x.permissions.filter((y) => y !== p) : [...x.permissions, p] }));
  const err = (k: string) => fieldError(save.error, k);
  return (
    <Dialog
      open
      onClose={onClose}
      title={card ? `Edit ${card.name}` : "New role template"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate(f, { onSuccess: () => (toast.show(card ? "Role saved" : `${f.name} created`), onClose()) })}>
            {card ? "Save role" : "Create role"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 p-5 sm:p-6">
        <Field label="Role name" htmlFor="t-name" error={err("name")}>
          <input id="t-name" data-autofocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputClass(!!err("name"))} placeholder="e.g. Welfare Coordinator" />
        </Field>
        <Field label="What this role is for" htmlFor="t-desc">
          <input id="t-desc" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={inputClass()} />
        </Field>
        <div>
          <p className="mb-1.5 text-sm font-bold text-ink">Permissions</p>
          {err("permissions") ? <p className="mb-2 text-xs font-bold text-crit" role="alert">{err("permissions")}</p> : null}
          <div className="space-y-4 rounded-xl border border-line p-4">
            {groups.map(([area, ps]) => {
              const all = ps.every((p) => f.permissions.includes(p));
              return (
                <fieldset key={area}>
                  <legend className="mb-1.5 flex w-full items-center justify-between">
                    <span className="text-xs font-bold tracking-wide text-muted uppercase">{area}</span>
                    <button
                      type="button"
                      className="text-xs font-bold text-maroon-700 hover:underline"
                      onClick={() => setF((x) => ({ ...x, permissions: all ? x.permissions.filter((p) => !ps.includes(p)) : [...new Set([...x.permissions, ...ps])] }))}
                    >
                      {all ? "Clear all" : "Tick all"}
                    </button>
                  </legend>
                  <div className="space-y-1">
                    {ps.map((p) => (
                      <label key={p} className="flex items-start gap-2.5 rounded-lg px-1 py-1 text-sm text-ink hover:bg-cream-50">
                        <input type="checkbox" checked={f.permissions.includes(p)} onChange={() => toggle(p)} className="mt-0.5 size-4 accent-maroon-700" />
                        {PERMISSION_LABEL[p].label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
