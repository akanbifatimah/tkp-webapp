import { AlertTriangle, ArrowRightLeft, Check, ClipboardCheck, Eye, Plus, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { useAuth } from "@/features/auth/auth";
import { fieldError, useDepartments } from "@/features/people/people-queries";
import { dateOnly } from "@/features/people/parts";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatStamp } from "@/lib/time";
import { useAssets, useAudits, useMgtMutation, useTransfers } from "./mgt-queries";
import { CHECK_LABEL, TRANSFER_STATUS_LABEL, type Asset, type AssetAudit, type AuditCheck, type CheckResult, type Transfer, type TransferForm, type TransferStatus } from "./mgt-types";
import { textareaClass, PlaceSelect } from "./parts";
import type { ScheduledCheck } from "./tracker-types";

/**
 * Asset Register, §8.3: moving an asset to another department or place (the
 * receiving HOD or an assets admin approves), and the yearly asset check with
 * its deadline on the TKP 360 calendar.
 */

/* --------------------------------------------------------------- transfers */

const TRANSFER_TONE: Record<TransferStatus, ChipTone> = { pending: "warn", approved: "ok", rejected: "neutral" };
const TransferChip = ({ s }: { s: TransferStatus }) => <Chip tone={TRANSFER_TONE[s]}>{TRANSFER_STATUS_LABEL[s]}</Chip>;

export function TransferDialog({ asset, assets, onClose }: { asset: Asset | null; assets: Asset[]; onClose: () => void }) {
  const toast = useToast();
  const depts = useDepartments();
  const [f, setF] = useState<TransferForm>({ assetId: asset?.id ?? "", toDepartmentId: asset?.departmentId ?? null, toLocation: "", reason: "" });
  const save = useMgtMutation((b: TransferForm) => api.mgt.requestTransfer(b));
  const err = (k: string) => fieldError(save.error, k);
  const picked = assets.find((a) => a.id === f.assetId);
  return (
    <Dialog
      open
      onClose={onClose}
      title={asset ? `Move ${asset.name}` : "Move an asset"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate(f, { onSuccess: (t) => (toast.show(`${t.ref} sent for approval`), onClose()) })}>
            Ask to move it
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        {!asset ? (
          <Field label="Asset" htmlFor="tr-asset" error={err("assetId")} className="sm:col-span-2">
            <select id="tr-asset" data-autofocus value={f.assetId} onChange={(e) => setF({ ...f, assetId: e.target.value })} className={selectClass(!!f.assetId)}>
              <option value="">Choose</option>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.tag} · {a.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <>{err("assetId") ? <p className="text-sm font-bold text-crit sm:col-span-2">{err("assetId")}</p> : null}</>
        )}
        {picked ? (
          <p className="rounded-xl bg-cream-50 px-3.5 py-2.5 text-sm text-ink sm:col-span-2">
            Now at <b>{picked.location}</b>
            {picked.departmentName ? `, ${picked.departmentName}` : ""}.
          </p>
        ) : null}
        <Field label="To department" htmlFor="tr-dept" error={err("toDepartmentId")}>
          <select id="tr-dept" value={f.toDepartmentId ?? ""} onChange={(e) => setF({ ...f, toDepartmentId: e.target.value || null })} className={selectClass(!!f.toDepartmentId)}>
            <option value="">None</option>
            {(depts.data?.items ?? []).filter((d) => d.status === "active").map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="To where" htmlFor="tr-loc" error={err("toLocation")} className="sm:col-span-2">
          <PlaceSelect id="tr-loc" value={f.toLocation} onChange={(v) => setF({ ...f, toLocation: v })} />
        </Field>
        <Field label="Why is it moving?" htmlFor="tr-why" error={err("reason")} className="sm:col-span-2" hint="The receiving HOD or an assets admin approves it.">
          <textarea id="tr-why" rows={3} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} className={textareaClass} />
        </Field>
      </div>
    </Dialog>
  );
}

export function TransfersTab() {
  const list = useTransfers();
  const assets = useAssets();
  const toast = useToast();
  const [viewing, setViewing] = useState<Transfer | null>(null);
  const [turning, setTurning] = useState<Transfer | null>(null);
  const [asking, setAsking] = useState(false);
  const approve = useMgtMutation((t: Transfer) => api.mgt.decideTransfer(t.id, true, ""));
  if (list.isError) return <ErrorBanner>{list.error.message}</ErrorBanner>;
  if (!list.data) return <Skeleton className="h-64 w-full" />;
  const columns: Column<Transfer>[] = [
    { id: "ref", header: "Ref", value: (t) => t.ref, cell: (t) => t.ref, className: "tabular whitespace-nowrap", hideBelow: "lg" },
    {
      id: "asset",
      header: "Asset",
      value: (t) => t.assetName,
      cell: (t) => (
        <span className="min-w-0">
          <span className="block font-bold text-ink">{t.assetName}</span>
          <span className="block text-xs text-muted">{t.assetTag}</span>
        </span>
      ),
    },
    { id: "move", header: "Move", value: (t) => `${t.fromLocation} → ${t.toLocation}`, cell: (t) => <span className="text-sm">{t.fromDepartment ?? t.fromLocation} → <b>{t.toDepartment ?? t.toLocation}</b></span>, hideBelow: "md" },
    { id: "by", header: "Asked by", value: (t) => t.requestedBy, cell: (t) => t.requestedBy, hideBelow: "lg" },
    { id: "date", header: "Asked", value: (t) => t.requestedAt, cell: (t) => dateOnly(t.requestedAt), hideBelow: "xl", className: "whitespace-nowrap" },
    { id: "status", header: "Status", value: (t) => TRANSFER_STATUS_LABEL[t.status], cell: (t) => <TransferChip s={t.status} /> },
  ];
  return (
    <>
      <DataTable
        rows={list.data.items}
        columns={columns}
        rowKey={(t) => t.id}
        itemLabel={["transfer", "transfers"]}
        exportName="asset-transfers"
        printTitle="Asset transfers"
        numbered
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setAsking(true)} disabled={!assets.data?.items.length} disabledReason="No assets you can move">Move an asset</Button>}
        empty={<EmptyState icon={<ArrowRightLeft />} title="No transfers yet" />}
        rowActions={(t) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(t)} />
            {t.canDecide ? (
              <>
                <RowAction label="Approve" icon={<Check />} tone="primary" onClick={() => approve.mutate(t, { onSuccess: () => toast.show(`${t.assetName} is now at ${t.toLocation}`) })} />
                <RowAction label="Turn down" icon={<X />} tone="danger" onClick={() => setTurning(t)} />
              </>
            ) : null}
          </>
        )}
      />
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing ? `${viewing.ref} · ${viewing.assetName}` : ""} meta={viewing ? <div className="mt-1.5"><TransferChip s={viewing.status} /></div> : null}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["Asset", `${viewing.assetTag} · ${viewing.assetName}`],
                ["From", `${viewing.fromLocation}${viewing.fromDepartment ? `, ${viewing.fromDepartment}` : ""}`],
                ["To", `${viewing.toLocation}${viewing.toDepartment ? `, ${viewing.toDepartment}` : ""}`],
                ["Why", viewing.reason],
                ["Asked by", `${viewing.requestedBy}, ${formatStamp(viewing.requestedAt)}`],
                ["Decided by", viewing.decidedBy ? `${viewing.decidedBy}, ${formatStamp(viewing.decidedAt!)}` : "Not yet"],
                ["Note", viewing.decisionNote ?? "None"],
              ]}
            />
          </div>
        ) : null}
      </Dialog>
      {turning ? <TurnDownDialog t={turning} onClose={() => setTurning(null)} /> : null}
      {asking && assets.data ? <TransferDialog asset={null} assets={assets.data.items} onClose={() => setAsking(false)} /> : null}
    </>
  );
}

function TurnDownDialog({ t, onClose }: { t: Transfer; onClose: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const save = useMgtMutation(() => api.mgt.decideTransfer(t.id, false, note));
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Turn down moving ${t.assetName}?`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={note.trim().length < 3} loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast.show("Transfer turned down. They've been told."), onClose()) })}>
            Turn down transfer
          </Button>
        </>
      }
    >
      <div className="p-5 sm:p-6">
        <Field label="Why?" htmlFor="tr-no" hint={`${t.requestedBy} sees this.`}>
          <textarea id="tr-no" data-autofocus rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={textareaClass} />
        </Field>
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------- asset check */

const CHECK_TONE: Record<CheckResult, ChipTone> = { found: "ok", damaged: "warn", missing: "crit", other: "gold" };

export function AuditTab() {
  const audits = useAudits();
  const { has } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const [starting, setStarting] = useState<ScheduledCheck | boolean>(false);
  const [checking, setChecking] = useState<{ audit: AssetAudit; row: AuditCheck } | null>(null);
  const [viewingPast, setViewingPast] = useState<AssetAudit | null>(null);
  const quickFound = useMgtMutation(({ id, assetId }: { id: string; assetId: string }) => api.mgt.checkAsset(id, { assetId, result: "found", note: "" }));
  const close = useMgtMutation((id: string) => api.mgt.closeAudit(id));
  if (audits.isError) return <ErrorBanner>{audits.error.message}</ErrorBanner>;
  if (!audits.data) return <Skeleton className="h-64 w-full" />;
  const { current, past, canRun, scheduled } = audits.data;

  const finish = async (a: AssetAudit) => {
    const left = a.total - a.done;
    const ok = await confirm({
      title: `Close ${a.name}?`,
      body: left ? `${left} assets haven't been checked. They stay unchecked in this record for good.` : "Every asset has been checked. The check is saved to the history and its deadline comes off the calendar.",
      confirmLabel: "Close asset check",
    });
    if (ok) close.mutate(a.id, { onSuccess: () => toast.show("Asset check closed") });
  };

  const columns = (live: boolean): Column<AuditCheck>[] => [
    { id: "tag", header: "Tag", value: (c) => c.tag, cell: (c) => c.tag, className: "tabular whitespace-nowrap" },
    { id: "name", header: "Asset", value: (c) => c.name, cell: (c) => <span className="font-bold text-ink">{c.name}</span> },
    { id: "where", header: "Recorded at", value: (c) => c.location, cell: (c) => c.location, hideBelow: "md" },
    { id: "result", header: "Result", value: (c) => (c.result ? CHECK_LABEL[c.result] : "Not checked"), cell: (c) => (c.result ? <Chip tone={CHECK_TONE[c.result]}>{CHECK_LABEL[c.result]}</Chip> : <Chip>Not checked</Chip>) },
    { id: "by", header: "Checked by", value: (c) => c.checkedBy ?? "", cell: (c) => c.checkedBy ?? "", hideBelow: "lg" },
    ...(live ? [] : [{ id: "note", header: "Note", value: (c: AuditCheck) => c.note, cell: (c: AuditCheck) => c.note, hideBelow: "xl" as const }]),
  ];

  return (
    <div className="space-y-5">
      {current ? (
        <>
          <Card className={cn("space-y-3", current.overdue && "border-crit/40 bg-crit-soft")}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-ink">{current.name}</h2>
                <p className={cn("text-sm", current.overdue ? "font-bold text-crit" : "text-muted")}>
                  {current.overdue ? (
                    <span className="inline-flex items-center gap-1.5">
                      <AlertTriangle className="size-4" /> Overdue: the deadline was {dateOnly(current.deadline)}
                    </span>
                  ) : (
                    <>
                      Due {dateOnly(current.deadline)} · {current.daysLeft === 0 ? "today" : `${current.daysLeft} days left`}
                      {has("mgt.calendar") ? (
                        <>
                          {" · "}
                          <Link to="/mgt/calendar" className="font-bold text-maroon-700 hover:underline">
                            See it on the TKP 360 Calendar
                          </Link>
                        </>
                      ) : null}
                    </>
                  )}
                </p>
              </div>
              {canRun ? (
                <Button variant="ghost" onClick={() => void finish(current)} loading={close.isPending}>
                  Close asset check
                </Button>
              ) : null}
            </div>
            <div>
              <div className="h-2.5 overflow-hidden rounded-full bg-cream-200" role="progressbar" aria-valuemin={0} aria-valuemax={current.total} aria-valuenow={current.done} aria-label="Assets checked">
                <div className="h-full rounded-full bg-maroon-700" style={{ width: `${current.total ? (current.done / current.total) * 100 : 0}%` }} />
              </div>
              <p className="mt-1.5 text-xs font-bold text-muted tabular">
                {current.done} of {current.total} checked · {current.checks.filter((c) => c.result === "damaged").length} damaged · {current.checks.filter((c) => c.result === "missing").length} missing
              </p>
            </div>
          </Card>
          <DataTable
            rows={current.checks}
            columns={columns(true)}
            rowKey={(c) => c.assetId}
            itemLabel={["asset", "assets"]}
            exportName="asset-check"
            printTitle={current.name}
            numbered
            rowActions={(c) =>
              canRun ? (
                <>
                  <RowAction label="Found, as recorded" icon={<Check />} tone="primary" onClick={() => quickFound.mutate({ id: current.id, assetId: c.assetId }, { onSuccess: () => toast.show(`${c.name} checked`) })} />
                  <RowAction label="Record a problem or change the result" icon={<ClipboardCheck />} onClick={() => setChecking({ audit: current, row: c })} />
                </>
              ) : null
            }
          />
        </>
      ) : (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">No asset check running</h2>
            <p className="text-sm text-muted">Start one to check every asset by a deadline. It goes on the TKP 360 calendar with reminders.</p>
          </div>
          {canRun ? (
            <Button icon={<ClipboardCheck className="size-4" />} onClick={() => setStarting(true)}>
              Start an asset check
            </Button>
          ) : null}
        </Card>
      )}
      {scheduled.length ? (
        <div className="space-y-2">
          <h2 className="font-display text-lg font-bold text-ink">Scheduled checks</h2>
          <DataTable
            rows={scheduled}
            columns={[
              { id: "due", header: "Due", value: (s) => s.due, cell: (s) => <span className={cn("whitespace-nowrap", s.due < new Date().toISOString().slice(0, 10) && "font-bold text-crit")}>{dateOnly(s.due)}</span> },
              { id: "name", header: "Check", value: (s) => s.name, cell: (s) => <span className="font-bold text-ink">{s.name}</span> },
              { id: "team", header: "Responsible team", value: (s) => s.team, cell: (s) => s.team, hideBelow: "md" },
            ]}
            rowKey={(s) => s.id}
            itemLabel={["scheduled check", "scheduled checks"]}
            exportName="tkp-scheduled-asset-checks"
            printTitle="Scheduled asset checks"
            numbered
            initialSort={{ id: "due", dir: "asc" }}
            rowActions={(s) => (canRun && !current ? <RowAction label="Start this check" icon={<ClipboardCheck />} onClick={() => setStarting(s)} /> : null)}
          />
        </div>
      ) : null}
      {past.length ? (
        <div className="space-y-2">
          <h2 className="font-display text-lg font-bold text-ink">Past checks</h2>
          <DataTable
            rows={past}
            columns={[
              { id: "name", header: "Check", value: (a) => a.name, cell: (a) => <span className="font-bold text-ink">{a.name}</span> },
              { id: "deadline", header: "Deadline", value: (a) => a.deadline, cell: (a) => dateOnly(a.deadline) },
              { id: "closed", header: "Closed", value: (a) => a.closedAt ?? "", cell: (a) => (a.closedAt ? dateOnly(a.closedAt) : ""), hideBelow: "md" },
              { id: "done", header: "Checked", value: (a) => a.done, cell: (a) => `${a.done} of ${a.total}`, className: "tabular" },
            ]}
            rowKey={(a) => a.id}
            itemLabel={["check", "checks"]}
            numbered
            rowActions={(a) => <RowAction label="View" icon={<Eye />} onClick={() => setViewingPast(a)} />}
          />
        </div>
      ) : null}
      <Dialog open={!!viewingPast} onClose={() => setViewingPast(null)} title={viewingPast?.name ?? ""} className="max-w-5xl">
        {viewingPast ? (
          <div className="p-5 sm:p-6">
            <DataTable rows={viewingPast.checks} columns={columns(false)} rowKey={(c) => c.assetId} itemLabel={["asset", "assets"]} bare exportName="past-asset-check" printTitle={viewingPast.name} />
          </div>
        ) : null}
      </Dialog>
      {starting ? <StartAuditDialog scheduled={typeof starting === "object" ? starting : null} onClose={() => setStarting(false)} /> : null}
      {checking ? <CheckDialog {...checking} onClose={() => setChecking(null)} /> : null}
    </div>
  );
}

function StartAuditDialog({ scheduled, onClose }: { scheduled: ScheduledCheck | null; onClose: () => void }) {
  const toast = useToast();
  const year = new Date().getFullYear();
  const soon = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);
  const [name, setName] = useState(scheduled?.name ?? `${year} year-end asset check`);
  const [deadline, setDeadline] = useState(scheduled && scheduled.due >= new Date().toISOString().slice(0, 10) ? scheduled.due : soon);
  const save = useMgtMutation(() => api.mgt.startAudit({ name, deadline, scheduledId: scheduled?.id }));
  const err = (k: string) => fieldError(save.error, k);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Start an asset check"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast.show("Asset check started. The deadline is on the calendar."), onClose()) })}>
            Start asset check
          </Button>
        </>
      }
    >
      <div className="space-y-4 p-5 sm:p-6">
        <Field label="Name" htmlFor="au-name" error={err("name")}>
          <input id="au-name" data-autofocus value={name} onChange={(e) => setName(e.target.value)} className={inputClass(!!err("name"))} />
        </Field>
        <Field label="Deadline" htmlFor="au-deadline" error={err("deadline")} hint="Reminders go out a week and a day before.">
          <input id="au-deadline" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={inputClass(!!err("deadline"))} />
        </Field>
      </div>
    </Dialog>
  );
}

function CheckDialog({ audit, row, onClose }: { audit: AssetAudit; row: AuditCheck; onClose: () => void }) {
  const toast = useToast();
  const [result, setResult] = useState<CheckResult>(row.result ?? "damaged");
  const [note, setNote] = useState(row.note);
  const save = useMgtMutation(() => api.mgt.checkAsset(audit.id, { assetId: row.assetId, result, note }));
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Check ${row.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast.show(result === "found" ? "Checked" : "Recorded. An incident was opened for it."), onClose()) })}>
            Save result
          </Button>
        </>
      }
    >
      <div className="space-y-4 p-5 sm:p-6">
        <p className="text-sm text-muted">
          {row.tag} · recorded at {row.location}
        </p>
        <fieldset>
          <legend className="mb-1.5 text-sm font-bold text-ink">What did you find?</legend>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(CHECK_LABEL) as CheckResult[]).map((r) => (
              <button key={r} type="button" aria-pressed={result === r} onClick={() => setResult(r)} className={cn("rounded-full px-3.5 py-2 text-sm font-bold ring-1", result === r ? "bg-maroon-700 text-cream-50 ring-maroon-700" : "bg-white text-ink ring-line hover:bg-cream-100")}>
                {CHECK_LABEL[r]}
              </button>
            ))}
          </div>
        </fieldset>
        <Field label={result === "found" ? "Note (optional)" : "What's wrong, or where was it last seen?"} htmlFor="ck-note" hint={result === "found" ? undefined : "Saving opens an incident so it's followed up."}>
          <textarea id="ck-note" data-autofocus rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={textareaClass} />
        </Field>
      </div>
    </Dialog>
  );
}
