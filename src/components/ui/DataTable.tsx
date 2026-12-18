import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsUpDown, Download, Printer, Search, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { download, toCsv } from "@/features/welcome/import-files";
import { cn } from "@/lib/cn";

/**
 * The one table used across TKP Hub (team feedback, Nov 2026): numbered rows,
 * search, sortable columns, CSV export of everything that matches, an actions
 * column, and pagination (10 / 20 / 50 / 100 / All). Data stays in the
 * caller; this only decides what is shown. Pattern from the KiaRelay webapp.
 */

export type CellValue = string | number | boolean | null | undefined;

export type Column<T> = {
  id: string;
  header: ReactNode;
  /** Header text for the CSV when `header` is not a plain string. */
  label?: string;
  cell: (row: T) => ReactNode;
  /** The plain value behind the cell: used to sort, search and export. */
  value?: (row: T) => CellValue;
  /** Defaults to true when `value` is given. */
  sortable?: boolean;
  /** Defaults to true when `value` is given. */
  searchable?: boolean;
  /** Defaults to true when `value` is given. Pass a function to export something else. */
  exportValue?: false | ((row: T) => CellValue);
  align?: "left" | "right" | "center";
  /** Extra classes for the cells of this column (width, wrapping). */
  className?: string;
  /** Hide on narrow screens. The value is still searchable, exported and shown in the row's details. */
  /** "wide": only on very wide screens (1800px and up), for columns the View dialog also shows. */
  hideBelow?: "sm" | "md" | "lg" | "xl" | "wide";
};

export type SortState = { id: string; dir: "asc" | "desc" };

export type DataTableProps<T> = {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string | number;
  /** Card heading. */
  title?: ReactNode;
  /** Buttons on the right of the heading (e.g. "Add user"). */
  actions?: ReactNode;
  /** Filters shown beside the search box. */
  toolbar?: ReactNode;
  /** Icons in the last column (view, edit, delete…). */
  rowActions?: (row: T) => ReactNode;
  search?: boolean;
  searchPlaceholder?: string;
  /** File name (without .csv). Turns on the Export CSV button. */
  exportName?: string;
  /** The Print button (on by default): prints every row that matches, not just this page. */
  print?: boolean;
  /** Heading on the printed sheet. Defaults to the table title, then exportName. */
  printTitle?: string;
  /** e.g. ["guest", "guests"]. */
  itemLabel?: [string, string];
  initialSort?: SortState;
  pageSizes?: number[];
  defaultPageSize?: number;
  /** Row numbers in the first column. */
  numbered?: boolean;
  /** Shown when there are no rows at all (before any search). */
  empty?: ReactNode;
  rowClassName?: (row: T) => string | false | undefined;
  /** Search box value controlled by the caller (e.g. kept in the address bar). */
  query?: string;
  /** The caller sends `query` to the API, which filters; the table does not filter again. */
  remoteSearch?: boolean;
  onQueryChange?: (q: string) => void;
  /** Leave out the white card around the table. */
  bare?: boolean;
  className?: string;
  /** Text under the pagination (e.g. "Showing the first 1,500"). */
  note?: ReactNode;
  /**
   * The API pages the list: `rows` is one page. Search is then the caller's
   * (pass `query` / `onQueryChange`), and columns don't sort.
   */
  server?: ServerPaging;
};

export type ServerPaging = {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  /** The most the API returns in one page; "All" is offered when everything fits. */
  maxPageSize: number;
};

const HIDE: Record<NonNullable<Column<unknown>["hideBelow"]>, string> = {
  sm: "max-sm:hidden",
  md: "max-md:hidden",
  lg: "max-lg:hidden",
  xl: "max-xl:hidden",
  wide: "max-[1800px]:hidden",
};

const ALIGN = { left: "text-left", right: "text-right", center: "text-center" } as const;

const asText = (v: CellValue) => (v === null || v === undefined ? "" : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v));

function compare(a: CellValue, b: CellValue) {
  const ea = a === null || a === undefined || a === "";
  const eb = b === null || b === undefined || b === "";
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1; // blanks last either way
  if (typeof a === "number" && typeof b === "number") return a - b;
  return asText(a).localeCompare(asText(b), "en", { numeric: true, sensitivity: "base" });
}

export const ALL_ROWS = 0;

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  title,
  actions,
  toolbar,
  rowActions,
  search = true,
  searchPlaceholder = "Search",
  exportName,
  print = true,
  printTitle,
  itemLabel = ["row", "rows"],
  initialSort,
  pageSizes = [10, 20, 50, 100],
  defaultPageSize = 10,
  numbered = true,
  empty,
  rowClassName,
  query: controlledQuery,
  remoteSearch,
  onQueryChange,
  bare,
  className,
  note,
  server,
}: DataTableProps<T>) {
  const [ownQuery, setOwnQuery] = useState("");
  const query = controlledQuery ?? ownQuery;
  const setQuery = (q: string) => {
    if (onQueryChange) onQueryChange(q);
    else setOwnQuery(q);
    setPage(1);
  };
  const [sort, setSort] = useState<SortState | null>(initialSort ?? null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const searchable = useMemo(() => columns.filter((c) => c.value && c.searchable !== false), [columns]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (server || remoteSearch || !q || !searchable.length) return rows;
    const words = q.split(/\s+/);
    return rows.filter((r) => {
      const hay = searchable.map((c) => asText(c.value!(r))).join(" ").toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [rows, query, searchable, server, remoteSearch]);

  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const col = columns.find((c) => c.id === sort.id);
    if (!col?.value) return filtered;
    const get = col.value;
    const out = [...filtered].sort((a, b) => compare(get(a), get(b)));
    return sort.dir === "desc" ? out.reverse() : out;
  }, [filtered, sort, columns]);

  const total = server ? server.total : sorted.length;
  const size = server ? server.pageSize : pageSize === ALL_ROWS ? Math.max(total, 1) : pageSize;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const current = server ? server.page : Math.min(page, pageCount);
  const start = (current - 1) * size;
  const shown = server ? sorted : sorted.slice(start, start + size);
  const allFits = !server || total <= server.maxPageSize;
  const sizeValue = server ? (server.pageSize >= server.maxPageSize && allFits && !pageSizes.includes(server.pageSize) ? ALL_ROWS : server.pageSize) : pageSize;

  const toggleSort = (id: string) => {
    setPage(1);
    setSort((s) => (s?.id !== id ? { id, dir: "asc" } : s.dir === "asc" ? { id, dir: "desc" } : null));
  };

  const exportCsv = () => {
    const cols = columns.filter((c) => c.exportValue !== false && (c.exportValue || c.value));
    const head = [...(numbered ? ["#"] : []), ...cols.map((c) => c.label ?? (typeof c.header === "string" ? c.header : c.id))];
    const body = sorted.map((r, i) => [
      ...(numbered ? [String(i + 1)] : []),
      ...cols.map((c) => asText((c.exportValue || c.value)!(r))),
    ]);
    download(`${exportName}.csv`, toCsv([head, ...body]));
  };

  const [one, many] = itemLabel;
  const searching = query.trim().length > 0;

  const printRows = () => {
    const cols = columns.filter((c) => c.exportValue !== false && (c.exportValue || c.value));
    const head = [...(numbered ? ["#"] : []), ...cols.map((c) => c.label ?? (typeof c.header === "string" ? c.header : c.id))];
    const body = sorted.map((r, i) => [...(numbered ? [String((server ? start : 0) + i + 1)] : []), ...cols.map((c) => asText((c.exportValue || c.value)!(r)))]);
    // The page title, then this table's own title: "Work Queue · Assign guests · Sun, Nov 22".
    const page = document.querySelector("main h1")?.textContent?.trim();
    const own = typeof title === "string" ? title : exportName;
    const heading = printTitle ?? ([page, own && own !== page ? own : null].filter(Boolean).join(" · ") || "TKP Hub");
    const filters = [searching ? `Search: “${query.trim()}”` : null, server && pageCount > 1 ? `Page ${current} of ${pageCount}` : null].filter(Boolean).join(" · ");
    printTable({ heading, sub: `${body.length.toLocaleString("en-US")} ${body.length === 1 ? one : many}${filters ? ` · ${filters}` : ""}`, head, body });
  };

  const showToolbar = search || toolbar || exportName || print;

  const table = (
    <>
      {showToolbar ? (
        <div className={cn("flex flex-wrap items-center gap-2", bare ? "mb-3" : "border-b border-line px-4 py-3 sm:px-5")}>
          {search ? (
            <label className="relative min-w-0 flex-1 basis-56 sm:max-w-80">
              <span className="sr-only">{searchPlaceholder}</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="h-10 w-full rounded-xl border border-line bg-white pr-9 pl-9 text-sm font-semibold text-ink placeholder:font-normal placeholder:text-muted/70 focus:border-maroon-300 focus:outline-none"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-cream-200 hover:text-ink"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              ) : null}
            </label>
          ) : null}
          {toolbar}
          {exportName || print ? (
            <span className="ml-auto flex items-center gap-2">
              {print ? (
                <button
                  type="button"
                  onClick={printRows}
                  disabled={!total}
                  title={total ? `Print ${server ? "this page" : `all ${total.toLocaleString("en-US")} ${total === 1 ? one : many}`}` : "Nothing to print"}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-3.5 text-sm font-bold text-ink hover:border-maroon-200 hover:bg-cream-50 disabled:opacity-50"
                >
                  <Printer className="size-4" aria-hidden /> Print
                </button>
              ) : null}
              {exportName ? (
                <button
                  type="button"
                  onClick={exportCsv}
                  disabled={!total}
                  title={total ? `Download all ${total.toLocaleString("en-US")} ${total === 1 ? one : many} as a CSV file` : "Nothing to export"}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-3.5 text-sm font-bold text-ink hover:border-maroon-200 hover:bg-cream-50 disabled:opacity-50"
                >
                  <Download className="size-4" aria-hidden /> Export CSV
                </button>
              ) : null}
            </span>
          ) : null}
        </div>
      ) : null}

      {!rows.length && empty ? (
        empty
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs font-extrabold tracking-wide whitespace-nowrap text-muted uppercase">
                {numbered ? <th className="w-12 py-3 pr-2 pl-4 text-right sm:pl-5">#</th> : null}
                {columns.map((c, i) => {
                  const canSort = !server && (c.sortable ?? !!c.value);
                  const active = sort?.id === c.id;
                  return (
                    <th
                      key={c.id}
                      scope="col"
                      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                      className={cn("px-3 py-3", !numbered && i === 0 && "pl-4 sm:pl-5", ALIGN[c.align ?? "left"], c.hideBelow && HIDE[c.hideBelow])}
                    >
                      {canSort ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(c.id)}
                          className={cn("inline-flex items-center gap-1 uppercase hover:text-ink", active && "text-ink")}
                        >
                          {c.header}
                          {active ? (
                            sort.dir === "asc" ? (
                              <ChevronUp className="size-3.5" aria-hidden />
                            ) : (
                              <ChevronDown className="size-3.5" aria-hidden />
                            )
                          ) : (
                            <ChevronsUpDown className="size-3.5 opacity-40" aria-hidden />
                          )}
                        </button>
                      ) : (
                        c.header
                      )}
                    </th>
                  );
                })}
                {rowActions ? <th className="py-3 pr-4 pl-3 text-right sm:pr-5">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {shown.length ? (
                shown.map((r, i) => (
                  <tr key={rowKey(r)} className={cn("border-t border-line align-middle hover:bg-cream-50/70", rowClassName?.(r))}>
                    {numbered ? <td className="py-3 pr-2 pl-4 text-right text-xs font-bold text-muted tabular sm:pl-5">{(start + i + 1).toLocaleString("en-US")}</td> : null}
                    {columns.map((c, ci) => (
                      <td
                        key={c.id}
                        className={cn("px-3 py-3", !numbered && ci === 0 && "pl-4 sm:pl-5", ALIGN[c.align ?? "left"], c.hideBelow && HIDE[c.hideBelow], c.className)}
                      >
                        {c.cell(r)}
                      </td>
                    ))}
                    {rowActions ? (
                      <td className="py-2 pr-4 pl-3 sm:pr-5">
                        <div className="flex items-center justify-end gap-1">{rowActions(r)}</div>
                      </td>
                    ) : null}
                  </tr>
                ))
              ) : (
                <tr className="border-t border-line">
                  <td colSpan={columns.length + (numbered ? 1 : 0) + (rowActions ? 1 : 0)} className="px-5 py-10 text-center text-sm font-semibold text-muted">
                    {searching ? `No ${many} match “${query.trim()}”.` : `No ${many} to show.`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {rows.length ? (
        <Pagination
          page={current}
          pageCount={pageCount}
          total={total}
          start={start}
          shown={shown.length}
          pageSize={sizeValue}
          pageSizes={pageSizes}
          allowAll={allFits}
          onPage={server ? server.onPage : setPage}
          onPageSize={(s) => {
            if (server) {
              server.onPageSize(s === ALL_ROWS ? server.maxPageSize : s);
              server.onPage(1);
              return;
            }
            setPageSize(s);
            setPage(1);
          }}
          itemLabel={itemLabel}
          bare={bare}
          note={note}
        />
      ) : null}
    </>
  );

  if (bare) return <div className={className}>{table}</div>;
  return (
    <section className={cn("overflow-hidden rounded-3xl border border-white bg-white shadow-card", className)}>
      {title || actions ? (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5">
          {title ? <h2 className="font-display text-lg font-semibold text-maroon-900">{title}</h2> : <span />}
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      {table}
    </section>
  );
}

function Pagination({
  page,
  pageCount,
  total,
  start,
  shown,
  pageSize,
  pageSizes,
  allowAll,
  onPage,
  onPageSize,
  itemLabel: [one, many],
  bare,
  note,
}: {
  allowAll: boolean;
  page: number;
  pageCount: number;
  total: number;
  start: number;
  shown: number;
  pageSize: number;
  pageSizes: number[];
  onPage: (p: number) => void;
  onPageSize: (s: number) => void;
  itemLabel: [string, string];
  bare?: boolean;
  note?: ReactNode;
}) {
  const pages = Array.from({ length: pageCount }, (_, i) => i + 1).filter((p) => p === 1 || p === pageCount || Math.abs(p - page) <= 1);
  const btn = "grid h-8 min-w-8 place-items-center rounded-lg border px-2 text-xs font-bold tabular";
  return (
    <div
      className={cn(
        "flex flex-col gap-3 text-sm font-semibold text-muted sm:flex-row sm:flex-wrap sm:items-center sm:justify-between",
        bare ? "mt-3" : "border-t border-line px-4 py-3 sm:px-5",
      )}
    >
      <span>
        {total ? (
          <>
            Showing <b className="text-ink tabular">{(start + 1).toLocaleString("en-US")}</b>–<b className="text-ink tabular">{(start + shown).toLocaleString("en-US")}</b> of{" "}
            <b className="text-ink tabular">{total.toLocaleString("en-US")}</b> {total === 1 ? one : many}
          </>
        ) : (
          `0 ${many}`
        )}
        {note ? <span className="ml-2 text-xs">{note}</span> : null}
      </span>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2">
          <span className="whitespace-nowrap">Rows per page</span>
          <select
            value={pageSize}
            onChange={(e) => onPageSize(Number(e.target.value))}
            className="h-8 rounded-lg border border-line bg-white px-2 text-xs font-bold text-ink"
          >
            {pageSizes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
            {allowAll ? <option value={ALL_ROWS}>All</option> : null}
          </select>
        </label>
        {pageCount > 1 ? (
          <nav aria-label="Pages" className="flex items-center gap-1">
            <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)} className={cn(btn, "border-line bg-white text-ink hover:bg-cream-50 disabled:opacity-40")}>
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            {pages.map((p, i) => (
              <span key={p} className="flex items-center gap-1">
                {i > 0 && p - pages[i - 1]! > 1 ? <span className="px-0.5">…</span> : null}
                <button
                  type="button"
                  onClick={() => onPage(p)}
                  aria-current={p === page ? "page" : undefined}
                  className={cn(btn, p === page ? "border-ink bg-ink text-cream-50" : "border-line bg-white text-ink hover:bg-cream-50")}
                >
                  {p}
                </button>
              </span>
            ))}
            <button type="button" aria-label="Next page" disabled={page >= pageCount} onClick={() => onPage(page + 1)} className={cn(btn, "border-line bg-white text-ink hover:bg-cream-50 disabled:opacity-40")}>
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </nav>
        ) : null}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- print */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * Prints rows as a plain, paper-friendly sheet: in a hidden frame, so no
 * pop-up blocker gets in the way and the page itself is untouched.
 */
export function printTable({ heading, sub, head, body }: { heading: string; sub: string; head: string[]; body: string[][] }) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(frame);
  const printed = new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(heading)}</title><style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font: 11px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color: #210e0a; }
    header { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
    header img { height: 36px; }
    h1 { font: 600 18px Georgia, serif; margin: 0; }
    p { margin: 2px 0 0; color: #6b5f57; }
    table { width: 100%; border-collapse: collapse; }
    th { text-align: left; font-size: 9px; text-transform: uppercase; letter-spacing: .06em; color: #6b5f57; border-bottom: 1.5px solid #210e0a; padding: 5px 6px; }
    td { border-bottom: 1px solid #e5dccd; padding: 5px 6px; vertical-align: top; }
    tr { break-inside: avoid; }
    thead { display: table-header-group; }
  </style></head><body>
    <header><img src="${location.origin}/tkp-logo.png" alt=""><div><h1>${esc(heading)}</h1><p>${esc(sub)} · Printed ${esc(printed)} · TKP Hub</p></div></header>
    <table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
    <tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>
  </body></html>`;
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 1000);
  };
  // Wait for the logo so it is on the sheet, but never more than a second.
  const img = doc.querySelector("img");
  if (img && !img.complete) {
    img.onload = go;
    img.onerror = go;
    window.setTimeout(go, 1000);
  } else go();
}

/* ----------------------------------------------------------------- row actions */

const ACTION_TONE = {
  neutral: "border-line bg-white text-ink hover:border-maroon-200 hover:bg-cream-50",
  primary: "border-ink bg-ink text-cream-50 hover:bg-maroon-900",
  danger: "border-crit/25 bg-white text-crit hover:border-crit/60 hover:bg-crit-soft",
} as const;

/**
 * An icon button in a row's Actions cell. The label is the tooltip and the
 * accessible name. Give `to` for a link, `href` for tel:/mailto:, else `onClick`.
 */
export function RowAction({
  label,
  icon,
  onClick,
  to,
  href,
  external,
  tone = "neutral",
  disabled,
  disabledReason,
}: {
  label: string;
  icon: ReactNode;
  onClick?: () => void;
  to?: string;
  href?: string;
  external?: boolean;
  tone?: keyof typeof ACTION_TONE;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const cls = cn("grid size-8 shrink-0 place-items-center rounded-lg border transition-colors [&_svg]:size-4", ACTION_TONE[tone]);
  if (disabled) {
    return (
      <span title={disabledReason ?? label} aria-label={`${label} (${disabledReason ?? "not available"})`} aria-disabled="true" className={cn(cls, "cursor-not-allowed border-line/70 bg-cream-50 text-muted/50 hover:border-line/70 hover:bg-cream-50")}>
        {icon}
      </span>
    );
  }
  if (to) {
    return (
      <Link to={to} title={label} aria-label={label} className={cls}>
        {icon}
      </Link>
    );
  }
  if (href) {
    return (
      <a href={href} title={label} aria-label={label} className={cls} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
        {icon}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} className={cls}>
      {icon}
    </button>
  );
}

/* ----------------------------------------------------------------- details */

export type DetailItem = [label: string, value: ReactNode];

/** Label / value pairs for a "View" modal. Blank values show as "—" so nothing looks lost. */
export function DetailList({ items, columns = 2, className }: { items: DetailItem[]; columns?: 1 | 2 | 3; className?: string }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-3", columns === 2 && "sm:grid-cols-2", columns === 3 && "sm:grid-cols-2 lg:grid-cols-3", className)}>
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs font-extrabold tracking-wide text-muted uppercase">{label}</dt>
          <dd className="mt-0.5 text-sm font-semibold wrap-break-word text-ink">{value === null || value === undefined || value === "" ? <span className="text-muted">—</span> : value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A titled block inside a details modal. */
export function DetailSection({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-line bg-white p-4", className)}>
      <h3 className="mb-3 font-display text-base font-semibold text-maroon-900">{title}</h3>
      {children}
    </section>
  );
}
