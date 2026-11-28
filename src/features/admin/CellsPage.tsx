import { MapPin, MapPinOff, Pencil, Plus, TriangleAlert } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { Tile } from "@/components/ui/Tile";
import { useToast } from "@/components/ui/Toast";
import { CellChip } from "@/features/welcome/parts";
import { CELL_COLOR } from "@/features/welcome/model";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { stagger } from "@/lib/motion";
import { formatStamp, serviceDateShort } from "@/lib/time";
import { useCellMap, useSetZip } from "./config-queries";
import { CELL_NAMES, type CellMapResponse, type CellName, type ZipRow } from "./config-types";
import { Field, inputClass } from "./parts";

/**
 * Admin › Cells and ZIPs (PRD W-12, W-11, IL-5). Which home cell each ZIP code
 * belongs to. A change recalculates the cell group of every entry with that ZIP,
 * so the Welcome overview, LCM Metrics, Connect and the dashboard follow at once.
 */

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

type Target = { zip: string; row: ZipRow | null; cell: CellName | null } | "new";

export function CellsPage() {
  const map = useCellMap();
  const d = map.data;
  const [cellFilter, setCellFilter] = useState<CellName | "">("");
  const [target, setTarget] = useState<Target | null>(null);

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <PageHeader
        title="Cells and ZIPs"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {d?.updatedAt ? (
              <Chip>
                Last changed {formatStamp(d.updatedAt)}
                {d.updatedBy ? ` by ${d.updatedBy}` : ""}
              </Chip>
            ) : null}
            <Button icon={<Plus className="size-4" />} onClick={() => setTarget("new")} disabled={!d}>
              Add a ZIP
            </Button>
          </div>
        }
      />
      {map.isError ? <ErrorBanner>{map.error.message}</ErrorBanner> : null}
      {!d ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {CELL_NAMES.map((c) => (
            <Skeleton key={c} className="h-36 w-full rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            {d.cells.map((c) => (
              <Tile
                key={c.cell}
                label={`${c.cell} cell`}
                value={c.zips.length}
                format={(n) => plural(n, "ZIP")}
                hint={`${c.thisYear.toLocaleString()} guests this year`}
                icon={<span className="size-3 rounded-full" style={{ background: CELL_COLOR[c.cell] }} />}
                accent="gold"
                selected={cellFilter === c.cell}
                onClick={() => setCellFilter((f) => (f === c.cell ? "" : c.cell))}
              />
            ))}
          </div>
          <MappedTable d={d} cell={cellFilter} setCell={setCellFilter} onOpen={(row, cell) => setTarget({ zip: row.zip, row, cell })} />
          <Unmapped d={d} onAdd={(row) => setTarget({ zip: row.zip, row, cell: null })} />
        </>
      )}
      {d ? <ZipDialog target={target} map={d} onClose={() => setTarget(null)} /> : null}
    </motion.div>
  );
}

type MappedRow = ZipRow & { cell: CellName };

const placeOf = (z: ZipRow) => `${z.city ?? ""}${z.county ? ` · ${z.county} County` : ""}`;

/** Every ZIP on the map, with its cell. Pick a cell above or in the filter. */
function MappedTable({
  d,
  cell,
  setCell,
  onOpen,
}: {
  d: CellMapResponse;
  cell: CellName | "";
  setCell: (c: CellName | "") => void;
  onOpen: (z: ZipRow, cell: CellName) => void;
}) {
  const all = useMemo<MappedRow[]>(() => d.cells.flatMap((c) => c.zips.map((z) => ({ ...z, cell: c.cell }))), [d]);
  const rows = cell ? all.filter((z) => z.cell === cell) : all;
  const columns: Column<MappedRow>[] = [
    { id: "zip", header: "ZIP", value: (z) => z.zip, className: "font-mono font-bold text-ink tabular", cell: (z) => z.zip },
    { id: "cell", header: "Cell", value: (z) => z.cell, cell: (z) => <CellChip cell={z.cell} /> },
    { id: "place", header: "Place", value: placeOf, className: "text-muted", cell: (z) => placeOf(z) || "—" },
    { id: "year", header: "This year", align: "right", value: (z) => z.thisYear, searchable: false, className: "font-bold text-ink tabular", cell: (z) => z.thisYear.toLocaleString() },
    { id: "entries", header: "All entries", align: "right", value: (z) => z.entries, searchable: false, hideBelow: "md", className: "text-muted tabular", cell: (z) => z.entries.toLocaleString() },
  ];
  return (
    <DataTable
      title={`ZIPs on the map · ${all.length.toLocaleString()}`}
      rows={rows}
      columns={columns}
      rowKey={(z) => z.zip}
      itemLabel={["ZIP", "ZIPs"]}
      searchPlaceholder="Find a ZIP or city"
      exportName={`Cells and ZIPs${cell ? ` - ${cell}` : ""}`}
      initialSort={{ id: "zip", dir: "asc" }}
      toolbar={
        <label className="block">
          <span className="sr-only">Cell</span>
          <select value={cell} onChange={(e) => setCell(e.target.value as CellName | "")} className={cn(inputClass(), "h-10 w-auto")}>
            <option value="">Every cell</option>
            {CELL_NAMES.map((c) => (
              <option key={c} value={c}>
                {c} cell
              </option>
            ))}
          </select>
        </label>
      }
      empty={
        <EmptyState icon={<MapPin />} title="No ZIPs yet">
          Use Add a ZIP.
        </EmptyState>
      }
      rowActions={(z) => <RowAction label={`Move ${z.zip} or take it off the map`} icon={<Pencil />} onClick={() => onOpen(z, z.cell)} />}
    />
  );
}

/** PRD W-11: ZIPs guests gave that no cell covers. Busiest first. */
function Unmapped({ d, onAdd }: { d: CellMapResponse; onAdd: (z: ZipRow) => void }) {
  const columns: Column<ZipRow>[] = [
    { id: "zip", header: "ZIP", value: (z) => z.zip, className: "font-mono font-bold text-ink tabular", cell: (z) => z.zip },
    { id: "place", header: "Place", value: placeOf, className: "text-muted", cell: (z) => placeOf(z) || "—" },
    { id: "year", header: "This year", align: "right", value: (z) => z.thisYear, searchable: false, className: "font-bold text-ink tabular", cell: (z) => z.thisYear.toLocaleString() },
    { id: "entries", header: "All entries", align: "right", value: (z) => z.entries, searchable: false, hideBelow: "md", className: "text-muted tabular", cell: (z) => z.entries.toLocaleString() },
    { id: "seen", header: "Last seen", value: (z) => z.lastSeen ?? "", searchable: false, hideBelow: "lg", className: "text-muted whitespace-nowrap", cell: (z) => (z.lastSeen ? serviceDateShort(z.lastSeen) : "—") },
  ];
  return (
    <DataTable
      printTitle="Greater Houston ZIPs no cell covers"
      title={
        <span className="flex items-center gap-2">
          <MapPinOff className="size-5 text-muted" aria-hidden /> Greater Houston ZIPs no cell covers
        </span>
      }
      rows={d.unmapped}
      columns={columns}
      rowKey={(z) => z.zip}
      itemLabel={["ZIP", "ZIPs"]}
      searchPlaceholder="Find a ZIP or city"
      exportName="ZIPs no cell covers"
      empty={
        <EmptyState icon={<MapPin />} title="Every Greater Houston ZIP is on a cell">
          Guests from Greater Houston all count toward a cell.
        </EmptyState>
      }
      note={`Not listed: ${plural(d.outOfArea, "entry", "entries")} from outside Greater Houston and ${plural(d.noZip, "entry", "entries")} with no ZIP.`}
      rowActions={(z) => <RowAction label={`Add ${z.zip} to a cell`} icon={<MapPin />} onClick={() => onAdd(z)} />}
    />
  );
}

/** Add a ZIP to a cell, move it, or take it off the map. */
function ZipDialog({ target, map, onClose }: { target: Target | null; map: CellMapResponse; onClose: () => void }) {
  const open = !!target;
  const isNew = target === "new";
  const t = target && target !== "new" ? target : null;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      subtitle={isNew ? "Cell map" : t?.cell ? `${t.cell} cell` : "Not on a cell"}
      title={isNew ? "Add a ZIP" : t ? `${t.zip}${t.row?.city ? ` · ${t.row.city}` : ""}` : ""}
      className="max-w-lg"
    >
      {/* Re-mount per target so the form starts fresh. */}
      {open ? <ZipForm key={isNew ? "new" : t?.zip} target={target} map={map} onClose={onClose} /> : null}
    </Dialog>
  );
}

function ZipForm({ target, map, onClose }: { target: Target; map: CellMapResponse; onClose: () => void }) {
  const isNew = target === "new";
  const t = target === "new" ? null : target;
  const [zipText, setZipText] = useState(t?.zip ?? "");
  const [cell, setCell] = useState<CellName | null>(t?.cell ?? null);
  const [error, setError] = useState<string | null>(null);
  const save = useSetZip();
  const confirm = useConfirm();
  const toast = useToast();
  // The newest map version at the moment of saving, even after a confirm dialog.
  const latest = useRef(map);
  useEffect(() => {
    latest.current = map;
  }, [map]);

  const zip = zipText.trim();
  const valid = /^\d{5}$/.test(zip);
  // What is known about the ZIP typed in: its cell now and how many entries it carries.
  const known = useMemo(() => {
    for (const c of map.cells) {
      const row = c.zips.find((z) => z.zip === zip);
      if (row) return { row, cell: c.cell as CellName | null };
    }
    const row = map.unmapped.find((z) => z.zip === zip) ?? null;
    return { row, cell: null };
  }, [map, zip]);
  const current = isNew ? known.cell : t!.cell;
  const entries = (isNew ? known.row : t!.row)?.entries ?? 0;
  const changed = valid && cell !== null && cell !== current;

  const run = async (to: CellName | null) => {
    setError(null);
    try {
      const r = await save.mutateAsync({ zip, cell: to, rowVer: latest.current.rowVer });
      const what = to ? (r.from ? `${zip} moved to ${to}` : `${zip} added to ${to}`) : `${zip} taken off the map`;
      toast.show(r.recalculated ? `${what} · ${plural(r.recalculated, "entry", "entries")} updated` : what);
      onClose();
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.isConflict
            ? "Someone else changed the cell map a moment ago. It has been reloaded: check the cells and save again."
            : e.message
          : "Something went wrong. Please try again.",
      );
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Take ${zip} off the ${current} cell?`,
      body: entries
        ? `${plural(entries, "guest entry", "guest entries")} from ${zip} will count as N/A (not on a cell) in Welcome, LCM Metrics, Connect and the dashboard, including past months.`
        : `${zip} has no guest entries yet. Future guests from it will count as N/A.`,
      confirmLabel: `Take ${zip} off the map`,
    });
    if (ok) await run(null);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (changed) void run(cell);
      }}
      noValidate
      className="space-y-5"
    >
      {error ? (
        <p role="alert" className="rounded-xl border border-crit/20 bg-crit-soft px-4 py-3 text-sm font-bold text-crit">
          {error}
        </p>
      ) : null}

      {isNew ? (
        <Field
          label="ZIP code"
          htmlFor="z-zip"
          error={zip && !valid ? "Enter a 5-digit ZIP code" : undefined}
          hint={valid ? (known.cell ? `Now on the ${known.cell} cell.` : known.row ? `Not on a cell yet · ${plural(known.row.entries, "entry", "entries")}.` : "No guest has given this ZIP yet.") : "5 digits, for example 77494."}
        >
          <input
            id="z-zip"
            data-autofocus
            inputMode="numeric"
            autoComplete="off"
            maxLength={5}
            value={zipText}
            onChange={(e) => setZipText(e.target.value.replace(/\D/g, ""))}
            className={cn(inputClass(!!zip && !valid), "font-mono tracking-wider")}
          />
        </Field>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <CellChip cell={current ?? "N/A"} />
          {t!.row?.county ? <span>{t!.row.county} County</span> : null}
          <span>· {entries ? plural(entries, "guest entry", "guest entries") : "no guest entries yet"}</span>
          {t!.row?.lastSeen ? <span>· last {serviceDateShort(t!.row.lastSeen)}</span> : null}
        </div>
      )}

      <fieldset>
        <legend className="mb-2 text-sm font-bold text-ink">{current ? "Move to" : "Cell group"}</legend>
        <div className="grid grid-cols-2 gap-2" role="radiogroup">
          {CELL_NAMES.map((c) => {
            const on = cell === c;
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={on}
                data-autofocus={!isNew && on ? true : undefined}
                onClick={() => setCell(c)}
                className={cn(
                  "flex h-12 items-center gap-2.5 rounded-xl border px-3.5 text-sm font-bold transition-colors",
                  on ? "border-maroon-700 bg-maroon-100/40 text-maroon-900" : "border-line bg-white text-ink hover:border-maroon-200",
                )}
              >
                <span className="size-3 rounded-full" style={{ background: CELL_COLOR[c] }} aria-hidden />
                {c}
                {c === current ? <span className="ml-auto text-xs font-semibold text-muted">now</span> : null}
              </button>
            );
          })}
        </div>
      </fieldset>

      {changed && entries ? (
        <p className="flex items-start gap-2 rounded-xl bg-warn-soft px-4 py-3 text-xs font-bold text-warn">
          <TriangleAlert className="mt-px size-4 shrink-0" aria-hidden />
          {plural(entries, "guest entry", "guest entries")} will move from {current ?? "N/A"} to {cell}, including past months. Welcome, LCM Metrics, Connect and the
          dashboard update straight away.
        </p>
      ) : null}

      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:items-center">
        {current ? (
          <Button variant="subtle" className="text-crit hover:bg-crit-soft sm:mr-auto" onClick={() => void remove()} disabled={save.isPending}>
            Take off the map
          </Button>
        ) : null}
        <Button variant="ghost" className={current ? undefined : "sm:ml-auto"} onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          loading={save.isPending}
          disabled={!changed}
          disabledReason={!valid ? "Enter a 5-digit ZIP first" : cell === null ? "Choose a cell group" : "It is already on that cell"}
        >
          {!valid || cell === null ? "Save" : current ? `Move to ${cell}` : `Add to ${cell}`}
        </Button>
      </div>
    </form>
  );
}
