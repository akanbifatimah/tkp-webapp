import { Eye, Lock, ScrollText, X } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Chip } from "@/components/ui/Chip";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import { stagger } from "@/lib/motion";
import { ROLE_LABEL, type ConnectTeam, type Role } from "@/lib/permissions";
import { formatDay, formatTime, formatWhen } from "@/lib/time";
import { CATEGORIES, FIELD_LABEL, actionLabel, actionTone } from "./audit-labels";
import { TEAM_NAME, selectClass } from "./parts";
import { useAudit } from "./queries";
import type { AuditCategory, AuditEntry } from "./types";

/**
 * Admin › Audit Log (PRD F-5, SA-3). Read-only and immutable: sign-ins, guest
 * searches and views, assignments, saves, exports and admin changes, with old
 * and new values. Tech Admin and Tech Team.
 */
const PAGE_SIZE = 50;

export function AuditPage() {
  const [q, setQ] = useState("");
  const [actorId, setActorId] = useState("");
  const [category, setCategory] = useState<AuditCategory | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [viewing, setViewing] = useState<AuditEntry | null>(null);
  const audit = useAudit({ q, actorId, category, from, to, page, pageSize });
  const d = audit.data;
  const filtered = !!(q || actorId || category || from || to);

  const set = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(1);
  };
  const clear = () => {
    setQ("");
    setActorId("");
    setCategory("");
    setFrom("");
    setTo("");
    setPage(1);
  };
  const small = (active: boolean) => cn(selectClass(active), "h-10 w-auto");

  const columns: Column<AuditEntry>[] = [
    {
      id: "when",
      header: "When",
      className: "text-xs leading-tight font-semibold whitespace-nowrap text-muted tabular",
      cell: (e) => (
        <>
          <span className="block text-ink">{formatDay(e.at)}</span>
          {formatTime(e.at)}
        </>
      ),
    },
    { id: "who", header: "Who", className: "font-bold whitespace-nowrap text-ink", cell: (e) => e.actorName ?? "Someone" },
    { id: "action", header: "Action", cell: (e) => <Chip tone={actionTone(e.action)}>{actionLabel(e.action)}</Chip> },
    { id: "record", header: "Record", hideBelow: "md", className: "max-w-80 truncate text-xs text-muted", cell: (e) => e.targetLabel ?? "—" },
  ];

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <PageHeader
        title="Audit Log"
        actions={
          <Chip tone="neutral" icon={<Lock className="size-3" aria-hidden />}>
            Read-only{d ? ` · kept ${Math.round(d.retentionDays / 365)} ${Math.round(d.retentionDays / 365) === 1 ? "year" : "years"}` : ""}
          </Chip>
        }
      />

      {audit.isError ? <ErrorBanner>{audit.error.message}</ErrorBanner> : null}

      {!d ? (
        <Card className="space-y-2">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </Card>
      ) : (
        <DataTable
          className={cn(audit.isFetching && "opacity-70 transition-opacity")}
          rows={d.items}
          columns={columns}
          rowKey={(e) => e.id}
          itemLabel={["entry", "entries"]}
          searchPlaceholder="Search action, person or record"
          query={q}
          onQueryChange={set(setQ)}
          server={{ page: d.page, pageSize: d.pageSize, total: d.total, onPage: setPage, onPageSize: setPageSize, maxPageSize: 200 }}
          pageSizes={[10, 20, 50, 100, 200]}
          toolbar={
            <>
              <label className="block">
                <span className="sr-only">Who</span>
                <select value={actorId} onChange={(e) => set(setActorId)(e.target.value)} className={small(!!actorId)}>
                  <option value="">Everyone</option>
                  {d.actors.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.fullName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="sr-only">Kind of action</span>
                <select value={category} onChange={(e) => set(setCategory)(e.target.value as AuditCategory | "")} className={small(!!category)}>
                  <option value="">Every action</option>
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1.5">
                <span className="text-xs font-extrabold tracking-wide text-muted uppercase">From</span>
                <input type="date" value={from} max={to || undefined} onChange={(e) => set(setFrom)(e.target.value)} className={small(!!from)} />
              </label>
              <label className="flex items-center gap-1.5">
                <span className="text-xs font-extrabold tracking-wide text-muted uppercase">To</span>
                <input type="date" value={to} min={from || undefined} onChange={(e) => set(setTo)(e.target.value)} className={small(!!to)} />
              </label>
              {filtered ? (
                <button type="button" onClick={clear} className="inline-flex items-center gap-1 text-sm font-bold text-maroon-700 hover:text-maroon-600">
                  <X className="size-4" aria-hidden />
                  Clear filters
                </button>
              ) : null}
            </>
          }
          empty={
            <EmptyState icon={<ScrollText />} title="Nothing matches">
              Try a wider date range or clear the filters.
            </EmptyState>
          }
          rowActions={(e) => <RowAction label="View details" icon={<Eye />} onClick={() => setViewing(e)} />}
        />
      )}

      <Dialog
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing ? actionLabel(viewing.action) : ""}
        meta={viewing ? <p className="mt-1 text-sm font-semibold text-muted">{`${viewing.actorName ?? "Someone"} · ${formatWhen(viewing.at)}`}</p> : null}
      >
        {viewing ? (
          <div className="space-y-4 p-5 sm:p-6">
            <DetailList
              items={[
                ["When", formatWhen(viewing.at)],
                ["Who", viewing.actorName ?? "Someone"],
                ["Action", <Chip key="a" tone={actionTone(viewing.action)}>{actionLabel(viewing.action)}</Chip>],
                ["Record", viewing.targetLabel],
              ]}
            />
            {viewing.meta && (Object.keys(viewing.meta.before ?? {}).length > 0 || Object.keys(viewing.meta.after ?? {}).length > 0) ? (
              <Changes before={viewing.meta.before ?? {}} after={viewing.meta.after ?? {}} />
            ) : (
              <p className="text-sm text-muted">No field changes recorded for this action.</p>
            )}
          </div>
        ) : null}
      </Dialog>
    </motion.div>
  );
}

function show(key: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (key === "roles" && Array.isArray(v)) return v.map((r) => ROLE_LABEL[r as Role] ?? String(r)).join(", ");
  if (key === "connectTeam") return TEAM_NAME[v as ConnectTeam] ?? String(v);
  if (typeof v === "boolean") return v ? "Yes" : "No";
  // QR dates are UTC instants: show them in church time (PRD 8.3).
  if ((key === "activeFrom" || key === "expiresAt") && typeof v === "string") return formatWhen(v);
  // Duplicate merges list the records involved: "Marcus Adeleke (#612)".
  if (Array.isArray(v)) return v.map((x) => (x && typeof x === "object" ? `${(x as { name?: string }).name ?? "?"} (#${(x as { connectId?: number }).connectId ?? "?"})` : key === "merged" || key === "records" ? `#${x}` : String(x))).join(", ");
  if (key === "kept" || key === "journeyFrom") return `#${v}`;
  return String(v);
}

/** Old and new values, one line per field. */
function Changes({ before, after }: { before: Record<string, unknown>; after: Record<string, unknown> }) {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const isNew = Object.keys(before).length === 0;
  return (
    <div className="overflow-x-auto rounded-2xl bg-cream-100 p-3">
      <table className="w-full text-left text-xs">
        <thead className="text-muted">
          <tr>
            <th className="px-2 py-1 font-bold">Field</th>
            {isNew ? null : <th className="px-2 py-1 font-bold">Before</th>}
            <th className="px-2 py-1 font-bold">{isNew ? "Value" : "After"}</th>
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => (
              <tr key={k} className="border-t border-line align-top">
                <td className="px-2 py-1.5 font-bold text-ink">{FIELD_LABEL[k] ?? k}</td>
                {isNew ? null : <td className="px-2 py-1.5 text-muted line-through decoration-crit/50">{show(k, before[k])}</td>}
                <td className="px-2 py-1.5 font-semibold text-ink">{show(k, after[k])}</td>
              </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
