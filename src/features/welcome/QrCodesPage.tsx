import { CalendarClock, Eye, Pause, Pencil, Play, Plus, Power, Printer, QrCode as QrIcon, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { IconAction, inputClass } from "@/features/admin/parts";
import { dateOnly } from "@/features/people/parts";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { stagger } from "@/lib/motion";
import { QrDatesDialog, QrDialog, type QrDialogMode } from "./QrDialogs";
import { QrDetailDrawer } from "./QrDetailDrawer";
import { QrImage } from "./QrImage";
import { CopyButton, DEST_ICON, QrStatusChip, datesText, shortText } from "./qr-parts";
import { useDeleteQr, useQrList, useSetQrState } from "./qr-queries";
import { STATUS_LABEL, type QrCode, type QrStatus } from "./qr-types";

/**
 * Welcome › QR codes (PRD 5.8, QR-1 to QR-9). Church Admin and the integration
 * lead create and change codes; the welcome team views and prints; the pastor
 * sees scan counts. The printed address never changes, only where it leads.
 */

const FILTERS: (QrStatus | "all")[] = ["all", "active", "scheduled", "paused", "draft", "expired"];

export function QrCodesPage() {
  const list = useQrList();
  const d = list.data;
  const navigate = useNavigate();
  const [filter, setFilter] = useState<QrStatus | "all">("all");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<QrDialogMode | null>(null);
  const [datesFor, setDatesFor] = useState<QrCode | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const items = useMemo(() => (d?.items ?? []).filter((c) => filter === "all" || c.status === filter), [d, filter]);

  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const print = (ids: string[]) => navigate(`/welcome/qr/print?ids=${ids.join(",")}`);
  const live = d?.items.find((c) => c.id === openId) ?? null;

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <PageHeader
        title="QR Codes"
        actions={
          d ? (
            <>
              {d.can.print ? (
                <Button
                  variant="ghost"
                  icon={<Printer className="size-4" />}
                  onClick={() => print(picked.size ? [...picked] : [])}
                >
                  {picked.size ? `Print ${picked.size} selected` : "Print codes"}
                </Button>
              ) : null}
              {d.can.manage ? (
                // One way in (TKP, 2026-11-25): the form asks whether the code is already printed.
                <Button icon={<Plus className="size-4" />} onClick={() => setDialog({ kind: "new" })}>
                  Add a QR code
                </Button>
              ) : null}
            </>
          ) : null
        }
      />
      {list.isError ? <ErrorBanner>{list.error.message}</ErrorBanner> : null}
      {!d ? (
        <Skeleton className="h-125 w-full rounded-3xl" />
      ) : (
        <DataTable
          rows={items}
          columns={[
            ...(d.can.print
              ? [
                  {
                    id: "pick",
                    header: (
                      <input
                        type="checkbox"
                        aria-label="Select every code shown for printing"
                        checked={items.length > 0 && items.every((c) => picked.has(c.id))}
                        onChange={(e) => setPicked(e.target.checked ? new Set(items.map((c) => c.id)) : new Set())}
                        className="size-4.5 accent-maroon-700"
                      />
                    ),
                    label: "Selected",
                    cell: (c: QrCode) => (
                      <input
                        type="checkbox"
                        checked={picked.has(c.id)}
                        onChange={() => toggle(c.id)}
                        aria-label={`Select ${c.name} for printing`}
                        className="size-4.5 accent-maroon-700"
                      />
                    ),
                  } satisfies Column<QrCode>,
                ]
              : []),
            ...qrColumns((c) => setOpenId(c.id)),
          ]}
          rowKey={(c) => c.id}
          itemLabel={["code", "codes"]}
          searchPlaceholder="Find a code"
          exportName="QR codes"
          toolbar={
            <label className="block">
              <span className="sr-only">Status</span>
              <select value={filter} onChange={(e) => setFilter(e.target.value as QrStatus | "all")} className={cn(inputClass(), "h-10 w-auto")}>
                {FILTERS.map((f) => (
                  <option key={f} value={f}>
                    {f === "all" ? "Every status" : STATUS_LABEL[f]} ({f === "all" ? d.items.length : d.counts[f]})
                  </option>
                ))}
              </select>
            </label>
          }
          empty={
            <EmptyState icon={<QrIcon />} title="No QR codes yet">
              Add a code, or register the one already printed.
            </EmptyState>
          }
          rowActions={(c) => (
            <QrActions
              code={c}
              canManage={d.can.manage}
              onOpen={() => setOpenId(c.id)}
              onEdit={() => setDialog({ kind: "edit", code: c })}
              onDates={() => setDatesFor(c)}
            />
          )}
        />
      )}
      {d ? (
        <>
          <QrDialog mode={dialog} list={d} onClose={() => setDialog(null)} />
          <QrDatesDialog code={datesFor} onClose={() => setDatesFor(null)} />
          <QrDetailDrawer
            id={openId}
            summary={live}
            can={d.can}
            onClose={() => setOpenId(null)}
            onEdit={(c) => setDialog({ kind: "edit", code: c })}
            onDates={(c) => setDatesFor(c)}
            onPrint={(c) => print([c.id])}
          />
        </>
      ) : null}
    </motion.div>
  );
}

/** The table columns for a code. */
function qrColumns(onOpen: (c: QrCode) => void): Column<QrCode>[] {
  return [
    {
      id: "code",
      header: "Code",
      value: (c) => `${c.name} ${c.destinationLabel} ${c.shortUrl}`,
      exportValue: (c) => c.name,
      label: "Name",
      cell: (c) => (
        <span className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onOpen(c)}
            aria-label={`Open ${c.name}`}
            className={cn("shrink-0 rounded-lg border border-line bg-white p-0.5 hover:border-maroon-200", c.status !== "active" && "opacity-60")}
          >
            <QrImage value={c.shortUrl} className="size-10" title={`QR code: ${c.name}`} />
          </button>
          <span className="min-w-0">
            <button type="button" onClick={() => onOpen(c)} className="block text-left font-bold text-ink hover:text-maroon-700">
              {c.name}
            </button>
            {c.legacy ? <Chip tone="maroon">Already printed</Chip> : null}
          </span>
        </span>
      ),
    },
    { id: "status", header: "Status", value: (c) => STATUS_LABEL[c.status], cell: (c) => <QrStatusChip status={c.status} /> },
    {
      id: "dest",
      header: "Leads to",
      hideBelow: "md",
      value: (c) => `${c.destinationLabel}${c.serviceName ? ` · ${c.serviceName}` : ""}`,
      cell: (c) => {
        const Icon = DEST_ICON[c.destination];
        return (
          <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
            <Icon className="size-4 shrink-0 text-gold-600" aria-hidden />
            <span className="max-w-32 truncate" title={`${c.destinationLabel}${c.serviceName ? ` · ${c.serviceName}` : ""}`}>
              {c.destinationLabel}
              {c.serviceName ? ` · ${c.serviceName}` : ""}
            </span>
          </span>
        );
      },
    },
    {
      id: "address",
      header: "Address",
      hideBelow: "wide",
      value: (c) => c.shortUrl,
      cell: (c) => (
        <span className="flex min-w-0 items-center gap-0.5 text-sm">
          <span className="max-w-48 truncate font-semibold text-maroon-700" title={c.shortUrl}>
            {shortText(c.shortUrl)}
          </span>
          <CopyButton value={c.shortUrl} label={`Copy the address of ${c.name}`} />
        </span>
      ),
    },
    {
      // One short line; the full start and end, with times, are in the View drawer.
      id: "dates",
      header: "Runs Until",
      hideBelow: "lg",
      value: (c) => (c.activeFrom && c.activeFrom > new Date().toISOString() ? `0 ${c.activeFrom}` : c.expiresAt ? `1 ${c.expiresAt}` : "2"),
      exportValue: (c) => `${datesText(c).from} – ${datesText(c).until}`,
      label: "Dates",
      searchable: false,
      className: "whitespace-nowrap text-sm",
      cell: (c) => {
        if (c.activeFrom && c.activeFrom > new Date().toISOString()) return <span className="font-semibold text-ink">Starts {dateOnly(c.activeFrom)}</span>;
        if (c.expiresAt) return <span className={cn("font-semibold", c.expiresAt < new Date().toISOString() ? "text-muted" : "text-ink")}>{dateOnly(c.expiresAt)}</span>;
        return <span className="text-muted">No end date</span>;
      },
    },
    {
      id: "scans",
      header: "30-Day Scans",
      align: "right",
      value: (c) => c.scans.last30,
      searchable: false,
      className: "font-display text-lg font-semibold text-ink tabular",
      cell: (c) => c.scans.last30.toLocaleString(),
    },
  ];
}

function QrActions({
  code: c,
  canManage,
  onOpen,
  onEdit,
  onDates,
}: {
  code: QrCode;
  canManage: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onDates: () => void;
}) {
  const setState = useSetQrState();
  const remove = useDeleteQr();
  const confirm = useConfirm();
  const toast = useToast();
  const busy = setState.isPending || remove.isPending;
  const fail = (e: unknown) => toast.show(e instanceof ApiError ? e.message : "Something went wrong. Please try again.", { tone: "crit" });

  const pause = () =>
    setState.mutate(
      { id: c.id, verb: "pause", rowVer: c.rowVer },
      {
        onSuccess: (r) =>
          toast.show(`${c.name} paused. Scans now show the “not active” page.`, {
            undo: () => setState.mutate({ id: c.id, verb: "resume", rowVer: r.code.rowVer }, { onError: fail }),
          }),
        onError: fail,
      },
    );

  const del = async () => {
    const ok = await confirm({
      title: `Delete ${c.name}?`,
      body: (
        <>
          Anyone who scans a printed copy will see the “This code is not active” page, with links to the guest form and Plan a Visit. Its scan counts go too. This
          cannot be undone. {c.status === "active" ? "To stop it for a while, pause it instead." : ""}
        </>
      ),
      confirmLabel: `Delete ${c.name}`,
    });
    if (ok) remove.mutate(c.id, { onSuccess: () => toast.show(`${c.name} deleted`), onError: fail });
  };

  return (
    <>
      <IconAction label={`View ${c.name}`} icon={<Eye />} onClick={onOpen} />
      {canManage ? (
        <>
          <IconAction label={`Change the dates of ${c.name}`} icon={<CalendarClock />} onClick={onDates} disabled={busy} />
          <IconAction label={`Change ${c.name}`} icon={<Pencil />} onClick={onEdit} disabled={busy} />
          {c.state === "draft" ? (
            <IconAction
              label={`Turn on ${c.name}`}
              icon={<Power />}
              tone="ok"
              disabled={busy}
              onClick={() => setState.mutate({ id: c.id, verb: "publish", rowVer: c.rowVer }, { onSuccess: () => toast.show(`${c.name} is on`), onError: fail })}
            />
          ) : c.state === "paused" ? (
            <IconAction
              label={`Resume ${c.name}`}
              icon={<Play />}
              tone="ok"
              disabled={busy}
              onClick={() => setState.mutate({ id: c.id, verb: "resume", rowVer: c.rowVer }, { onSuccess: () => toast.show(`${c.name} resumed`), onError: fail })}
            />
          ) : (
            <IconAction label={`Pause ${c.name}`} icon={<Pause />} onClick={pause} disabled={busy} />
          )}
          <IconAction
            label={`Delete ${c.name}`}
            icon={<Trash2 />}
            tone="crit"
            onClick={() => void del()}
            disabled={busy || c.legacy}
            reason={c.legacy ? "This code is already printed around the church. Pause it instead." : undefined}
          />
        </>
      ) : null}
    </>
  );
}
