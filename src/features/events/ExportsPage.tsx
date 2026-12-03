import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarPlus, Copy, FileDown, FileSpreadsheet, FileText, Link2, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { selectClass } from "@/features/admin/parts";
import { download, toCsv } from "@/features/welcome/import-files";
import { api } from "@/lib/api";
import { env } from "@/lib/env";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { downloadTablePdf } from "@/lib/pdf-table";
import { downloadBytes, writeXlsx } from "@/lib/xlsx-write";
import { CheckRow, errText, Panel } from "./event-parts";
import { exportsKey, useExports } from "./event-queries";
import { civilDay, zoneWhen } from "./event-time";
import { EXPORT_HINT, EXPORT_LABEL, type ExportKind, type ExportResult, type ExportsResponse } from "./publish-types";

/**
 * Exports and calendar files (M10 step 5, PRD EV-19, EV-31). PDF, Excel and
 * CSV are written here from the rows the server sends; cells are text, never
 * formulas. Contacts need Church Admin and a confirmation. Every export is logged.
 */

type Format = "pdf" | "csv" | "xlsx";
const KINDS: { kind: ExportKind; formats: Format[]; contacts: boolean }[] = [
  { kind: "run", formats: ["pdf", "csv"], contacts: true },
  { kind: "public", formats: ["pdf", "csv"], contacts: false },
  { kind: "band", formats: ["pdf", "csv"], contacts: false },
  { kind: "cover", formats: ["pdf", "csv"], contacts: true },
  { kind: "person", formats: ["pdf", "csv"], contacts: false },
  { kind: "workbook", formats: ["xlsx"], contacts: true },
];
const FORMAT_LABEL: Record<Format, string> = { pdf: "PDF", csv: "CSV", xlsx: "Excel" };

export function ExportsPage() {
  const { id } = useParams();
  const q = useExports(id);
  if (q.isError) return <ErrorBanner>{q.error.message}</ErrorBanner>;
  if (!q.data) return <Skeleton className="mt-6 h-150 w-full rounded-3xl" />;
  return <View x={q.data} />;
}

function save(r: ExportResult, f: Format) {
  if (f === "pdf") return downloadTablePdf(r.fileName, r.title, r.subtitle, r.tables);
  if (f === "xlsx") return downloadBytes(`${r.fileName}.xlsx`, writeXlsx(r.tables.map((t) => ({ name: t.title.slice(0, 31), header: true, rows: [t.columns, ...t.rows], widths: t.columns.map((c) => Math.min(40, Math.max(12, c.length + 4))) }))));
  const rows = r.tables.length > 1 ? r.tables.flatMap((t) => [[t.title], t.columns, ...t.rows, []]) : [r.tables[0]!.columns, ...r.tables[0]!.rows];
  download(`${r.fileName}.csv`, toCsv(rows));
}

function View({ x }: { x: ExportsResponse }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [contacts, setContacts] = useState<Partial<Record<ExportKind, boolean>>>({});
  const [personId, setPersonId] = useState(x.people[0]?.id ?? "");
  const [day, setDay] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [icsDay, setIcsDay] = useState(x.event.days[0] ?? "");
  const [icsPerson, setIcsPerson] = useState(x.people[0]?.id ?? "");
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: exportsKey(x.event.id) });
    void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
  };

  const run = async (kind: ExportKind, f: Format) => {
    const withContacts = !!contacts[kind];
    if (withContacts && !(await confirm({ title: "Export phone numbers and emails?", body: "This file will hold people's contact details. Keep it on a church device, don't forward it, and delete it after the event. The export is logged with your name.", confirmLabel: "Export with contacts", destructive: false }))) return;
    setBusy(`${kind}-${f}`);
    try {
      const r = await api.events.runExport(x.event.id, { kind, contacts: withContacts, confirmed: withContacts, personId: kind === "person" ? personId : undefined, day: day || undefined, format: f });
      await save(r, f);
      toast.show(`${r.title} downloaded`);
      refresh();
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
    setBusy(null);
  };
  const ics = async (scope: "event" | "day" | "person") => {
    setBusy(`ics-${scope}`);
    try {
      const r = await api.events.calendar(x.event.id, { scope, day: scope === "day" ? icsDay : undefined, personId: scope === "person" ? icsPerson : undefined });
      download(r.fileName, r.text);
      refresh();
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
    setBusy(null);
  };
  const feed = async (fn: () => Promise<ExportsResponse>, msg: string) => {
    try {
      qc.setQueryData(exportsKey(x.event.id), await fn());
      toast.show(msg);
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
  };
  const mine = x.feeds.find((f) => f.mine);

  type Log = ExportsResponse["log"][number];
  const logCols: Column<Log>[] = [
    { id: "at", header: "When", value: (l) => l.at, exportValue: (l) => zoneWhen(l.at, x.event.timeZone), searchable: false, className: "text-sm whitespace-nowrap", cell: (l) => zoneWhen(l.at, x.event.timeZone) },
    { id: "by", header: "Who", value: (l) => l.by, cell: (l) => l.by },
    { id: "what", header: "What", value: (l) => l.what, cell: (l) => l.what },
    { id: "contacts", header: "Contacts", value: (l) => (l.contacts ? "Included" : "None"), cell: (l) => (l.contacts ? <Chip tone="crit">Included</Chip> : <span className="text-muted">None</span>) },
  ];

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={fadeUp}>
        <Link to={`/events/${x.event.id}`} className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> {x.event.name}
        </Link>
      </motion.div>
      <PageHeader title="Exports" meta="Every export is logged with who made it. Honorarium is never included." />
      <Panel title="Sheets" hint="PDF for printing; CSV and Excel open in a spreadsheet.">
        <div className="mb-4 flex flex-wrap gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-muted">Day</span>
            <select value={day} onChange={(e) => setDay(e.target.value)} className={cn(selectClass(!!day), "h-10 w-auto")}>
              <option value="">Every day</option>
              {x.event.days.map((d) => (
                <option key={d} value={d}>
                  {civilDay(d)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <ul className="divide-y divide-line">
          {KINDS.filter((k) => x.people.length || k.kind === "public").map((k) => (
            <li key={k.kind} className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center">
              <div className="min-w-0 flex-1">
                <p className="font-bold text-ink">{EXPORT_LABEL[k.kind]}</p>
                <p className="text-sm text-muted">{EXPORT_HINT[k.kind]}</p>
                {k.kind === "person" ? (
                  <label className="mt-2 block">
                    <span className="sr-only">Person</span>
                    <select value={personId} onChange={(e) => setPersonId(e.target.value)} className={cn(selectClass(), "h-9 w-auto max-w-full")}>
                      {x.people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {k.contacts && x.can.contacts ? (
                  <div className="mt-2">
                    <CheckRow checked={!!contacts[k.kind]} onChange={(on) => setContacts({ ...contacts, [k.kind]: on })} label="Include phone numbers and emails" />
                  </div>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {k.formats.map((f) => (
                  <Button key={f} size="sm" variant="ghost" icon={f === "pdf" ? <FileText className="size-4" /> : f === "xlsx" ? <FileSpreadsheet className="size-4" /> : <FileDown className="size-4" />} loading={busy === `${k.kind}-${f}`} onClick={() => void run(k.kind, f)}>
                    {FORMAT_LABEL[f]}
                  </Button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      {x.people.length ? (
        <Panel title="Calendar files (.ics)" hint="For Google, Apple or Outlook calendars. Names only, never contacts.">
          <div className="flex flex-wrap items-end gap-3">
            <Button size="sm" variant="ghost" icon={<CalendarPlus className="size-4" />} onClick={() => void ics("event")} loading={busy === "ics-event"}>
              Every slot
            </Button>
            <span className="flex items-end gap-2">
              <label>
                <span className="sr-only">Day</span>
                <select value={icsDay} onChange={(e) => setIcsDay(e.target.value)} className={cn(selectClass(), "h-9 w-auto")}>
                  {x.event.days.map((d) => (
                    <option key={d} value={d}>
                      {civilDay(d)}
                    </option>
                  ))}
                </select>
              </label>
              <Button size="sm" variant="ghost" icon={<CalendarPlus className="size-4" />} onClick={() => void ics("day")} loading={busy === "ics-day"}>
                That day
              </Button>
            </span>
            <span className="flex items-end gap-2">
              <label>
                <span className="sr-only">Person</span>
                <select value={icsPerson} onChange={(e) => setIcsPerson(e.target.value)} className={cn(selectClass(), "h-9 w-auto max-w-56")}>
                  {x.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <Button size="sm" variant="ghost" icon={<CalendarPlus className="size-4" />} onClick={() => void ics("person")} loading={busy === "ics-person"}>
                Their slots
              </Button>
            </span>
          </div>
          {x.can.feeds ? (
            <div className="mt-5 rounded-2xl bg-cream-100 p-4 text-sm">
              <p className="font-bold text-ink">Your private calendar feed</p>
              <p className="text-muted">Subscribe once and the programme stays up to date in your calendar. The address is private to you; revoke it if it's shared by mistake. It stops when your access to the event ends.</p>
              {mine ? (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <code className="max-w-full truncate rounded-lg bg-white px-2 py-1 text-xs">{`${window.location.origin}${env.apiBaseUrl}${mine.url}`}</code>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Copy className="size-4" />}
                    onClick={() => {
                      void navigator.clipboard?.writeText(`${window.location.origin}${env.apiBaseUrl}${mine.url}`);
                      toast.show("Feed address copied");
                    }}
                  >
                    Copy
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Trash2 className="size-4" />}
                    onClick={async () => {
                      if (await confirm({ title: "Revoke your calendar feed?", body: "Calendars subscribed to this address stop updating. You can make a new address afterwards.", confirmLabel: "Revoke feed" })) await feed(() => api.events.revokeFeed(x.event.id, mine.id), "Feed revoked");
                    }}
                  >
                    Revoke
                  </Button>
                </div>
              ) : (
                <Button size="sm" className="mt-3" icon={<Link2 className="size-4" />} onClick={() => void feed(() => api.events.createFeed(x.event.id), "Feed made")}>
                  Make my feed
                </Button>
              )}
              {x.feeds.filter((f) => !f.mine).length ? <p className="mt-3 text-xs text-muted">Other team feeds: {x.feeds.filter((f) => !f.mine).map((f) => f.staffName).join(", ")}.</p> : null}
            </div>
          ) : null}
        </Panel>
      ) : null}

      <DataTable title="Export log" rows={x.log} columns={logCols} rowKey={(l) => l.at + l.what} itemLabel={["export", "exports"]} empty={<EmptyState title="No exports yet">Every file made here is listed.</EmptyState>} />
    </motion.div>
  );
}
