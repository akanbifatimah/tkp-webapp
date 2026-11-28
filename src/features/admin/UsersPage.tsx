import { Eye, KeyRound, LogOut, Pencil, UserCheck, UserPlus, UserX, Users } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/auth";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { stagger } from "@/lib/motion";
import { ROLES, ROLE_LABEL, type Role } from "@/lib/permissions";
import { formatStamp } from "@/lib/time";
import { IconAction, Initials, RoleChips, STATUS, StatusChip, TEAM_NAME, selectClass } from "./parts";
import { useResetPassword, useSetActive, useSignOutEverywhere, useUsers } from "./queries";
import { TempPasswordDialog, UserDialog } from "./UserDialog";
import type { AdminUser, TempPasswordResponse, UserStatus } from "./types";

/**
 * Admin › Users (PRD SA-1, SA-3). The Tech Admin adds people, changes their
 * roles and follow-up team, deactivates them and resets passwords. Every
 * change is audited with old and new values.
 */
const PAGE_SIZE = 25;
type StatusFilter = UserStatus | "all";

export function UsersPage() {
  const [q, setQ] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const users = useUsers({ q, role, status, page, pageSize });
  const d = users.data;

  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [viewing, setViewing] = useState<AdminUser | null>(null);
  const [adding, setAdding] = useState(false);
  const [temp, setTemp] = useState<{ result: TempPasswordResponse; reason: "created" | "reset" } | null>(null);
  const actions = useUserActions((result) => setTemp({ result, reason: "reset" }));

  const filter = (fn: () => void) => {
    fn();
    setPage(1);
  };
  const count = (s: StatusFilter) => (d ? (s === "all" ? d.counts.active + d.counts.temporary + d.counts.deactivated : d.counts[s]) : null);

  const columns: Column<AdminUser>[] = [
    {
      id: "person",
      header: "Person",
      cell: (u) => (
        <span className="flex items-center gap-3">
          <Initials name={u.fullName} muted={u.status === "deactivated"} />
          <span className="min-w-0">
            <span className={cn("block font-bold", u.status === "deactivated" ? "text-muted" : "text-ink")}>{u.fullName}</span>
            <span className="block truncate text-xs text-muted">{u.email}</span>
          </span>
        </span>
      ),
    },
    { id: "roles", header: "Roles", hideBelow: "md", cell: (u) => <RoleChips roles={u.roles} /> },
    {
      id: "team",
      header: "Follow-up team",
      hideBelow: "lg",
      className: "font-semibold whitespace-nowrap",
      cell: (u) => (u.connectTeam ? TEAM_NAME[u.connectTeam] : <span className="text-muted">None</span>),
    },
    { id: "status", header: "Status", cell: (u) => <StatusChip status={u.status} /> },
    {
      id: "last",
      header: "Last sign-in",
      hideBelow: "xl",
      className: "text-xs font-semibold whitespace-nowrap text-muted tabular",
      cell: (u) => (u.lastSignInAt ? formatStamp(u.lastSignInAt) : "Never"),
    },
  ];

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <PageHeader
        title="Users"
        actions={
          <Button icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>
            Add user
          </Button>
        }
      />

      {users.isError ? <ErrorBanner>{users.error.message}</ErrorBanner> : null}

      {!d ? (
        <Card className="space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </Card>
      ) : (
        <DataTable
          rows={d.items}
          columns={columns}
          rowKey={(u) => u.id}
          itemLabel={["person", "people"]}
          searchPlaceholder="Search by name or email"
          query={q}
          onQueryChange={(v) => filter(() => setQ(v))}
          server={{ page: d.page, pageSize: d.pageSize, total: d.total, onPage: setPage, onPageSize: setPageSize, maxPageSize: 100 }}
          defaultPageSize={PAGE_SIZE}
          pageSizes={[10, 25, 50]}
          rowClassName={(u) => u.status === "deactivated" && "text-muted"}
          toolbar={
            <>
              <label className="block">
                <span className="sr-only">Role</span>
                <select value={role} onChange={(e) => filter(() => setRole(e.target.value as Role | ""))} className={cn(selectClass(!!role), "h-10 w-auto")}>
                  <option value="">Every role</option>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="sr-only">Status</span>
                <select value={status} onChange={(e) => filter(() => setStatus(e.target.value as StatusFilter))} className={cn(selectClass(status !== "all"), "h-10 w-auto")}>
                  {(["all", "active", "temporary", "deactivated"] as StatusFilter[]).map((s) => (
                    <option key={s} value={s}>
                      {s === "all" ? "Everyone" : STATUS[s].label}
                      {count(s) !== null ? ` (${count(s)})` : ""}
                    </option>
                  ))}
                </select>
              </label>
            </>
          }
          empty={
            <EmptyState icon={<Users />} title="Nobody matches">
              Try another name, role or status.
            </EmptyState>
          }
          rowActions={(u) => <RowActions u={u} onView={() => setViewing(u)} onEdit={() => setEditing(u)} actions={actions} />}
        />
      )}

      <Dialog
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing?.fullName ?? ""}
        meta={viewing ? <div className="mt-1.5"><StatusChip status={viewing.status} /></div> : null}
        footer={
          viewing ? (
            <Button
              icon={<Pencil className="size-4" />}
              onClick={() => {
                setEditing(viewing);
                setViewing(null);
              }}
            >
              Change
            </Button>
          ) : null
        }
      >
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["Email", viewing.email],
                ["Phone", viewing.phone],
                ["Roles", viewing.roles.map((r) => ROLE_LABEL[r]).join(", ")],
                ["Follow-up team", viewing.connectTeam ? TEAM_NAME[viewing.connectTeam] : "None"],
                ["Status", STATUS[viewing.status].label],
                ["Last sign-in", viewing.lastSignInAt ? formatStamp(viewing.lastSignInAt) : "Never"],
                ["Added", formatStamp(viewing.createdAt)],
              ]}
            />
          </div>
        ) : null}
      </Dialog>

      <UserDialog
        open={adding || !!editing}
        user={editing}
        onClose={() => {
          setAdding(false);
          setEditing(null);
        }}
        onCreated={(result) => {
          setAdding(false);
          setTemp({ result, reason: "created" });
        }}
      />
      <TempPasswordDialog result={temp?.result ?? null} reason={temp?.reason ?? "created"} onClose={() => setTemp(null)} />
    </motion.div>
  );
}

/* ----------------------------------------------------------------- row actions */

type Actions = ReturnType<typeof useUserActions>;

/** Each dangerous action asks first, in plain words (standing UI rule). */
function useUserActions(onReset: (r: TempPasswordResponse) => void) {
  const confirm = useConfirm();
  const toast = useToast();
  const setActive = useSetActive();
  const reset = useResetPassword();
  const signOut = useSignOutEverywhere();
  const fail = (e: unknown) => toast.show(e instanceof ApiError ? e.message : "Something went wrong. Please try again.", { tone: "crit", ms: 6000 });

  return {
    busy: setActive.isPending || reset.isPending || signOut.isPending,
    async deactivate(u: AdminUser) {
      const ok = await confirm({
        title: `Deactivate ${u.fullName}?`,
        body: (
          <>
            They are signed out straight away and cannot sign in until someone reactivates them. Their logs and guest assignments stay as they are, so
            reassign their guests in the work queue.
          </>
        ),
        confirmLabel: "Deactivate",
      });
      if (!ok) return;
      try {
        await setActive.mutateAsync({ id: u.id, active: false });
        toast.show(`${u.fullName} deactivated`);
      } catch (e) {
        fail(e);
      }
    },
    async reactivate(u: AdminUser) {
      try {
        await setActive.mutateAsync({ id: u.id, active: true });
        toast.show(`${u.fullName} can sign in again`);
      } catch (e) {
        fail(e);
      }
    },
    async resetPassword(u: AdminUser) {
      const ok = await confirm({
        title: `Reset ${u.fullName}'s password?`,
        body: "Their current password stops working at once and they are signed out everywhere. You will get a one-time password to give them.",
        confirmLabel: "Reset password",
      });
      if (!ok) return;
      try {
        onReset(await reset.mutateAsync(u.id));
      } catch (e) {
        fail(e);
      }
    },
    async signOutEverywhere(u: AdminUser) {
      const ok = await confirm({
        title: `Sign ${u.fullName} out everywhere?`,
        body: "Every browser and phone where they are signed in is signed out at its next step. Their password stays the same. Use this for a lost phone or a shared computer.",
        confirmLabel: "Sign out everywhere",
      });
      if (!ok) return;
      try {
        await signOut.mutateAsync(u.id);
        toast.show(`${u.fullName} signed out everywhere`);
      } catch (e) {
        fail(e);
      }
    },
  };
}

function RowActions({ u, onView, onEdit, actions }: { u: AdminUser; onView: () => void; onEdit: () => void; actions: Actions }) {
  const { member } = useAuth();
  const self = member?.id === u.id;
  const off = u.status === "deactivated";
  return (
    <span className="flex items-center justify-end gap-1">
      <IconAction label="View" onClick={onView} icon={<Eye />} />
      <IconAction label="Change" onClick={onEdit} icon={<Pencil />} />
      <IconAction
        label="Reset password"
        onClick={() => void actions.resetPassword(u)}
        icon={<KeyRound />}
        disabled={self || off || actions.busy}
        reason={self ? "Use Change password for your own account" : off ? "Reactivate them first" : undefined}
      />
      <IconAction
        label="Sign out everywhere"
        onClick={() => void actions.signOutEverywhere(u)}
        icon={<LogOut />}
        disabled={off || actions.busy}
        reason={off ? "Deactivated people are already signed out" : undefined}
      />
      {off ? (
        <IconAction label="Reactivate" onClick={() => void actions.reactivate(u)} icon={<UserCheck />} disabled={actions.busy} tone="ok" />
      ) : (
        <IconAction
          label="Deactivate"
          onClick={() => void actions.deactivate(u)}
          icon={<UserX />}
          disabled={self || actions.busy}
          reason={self ? "You cannot deactivate your own account" : undefined}
          tone="crit"
        />
      )}
    </span>
  );
}
