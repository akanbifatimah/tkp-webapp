import { Ban, BarChart3, Download, Eye, HandCoins, Landmark, Mail, Pencil, Plus, Printer, Receipt, Table2, Users, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { Tile } from "@/components/ui/Tile";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { useAuth } from "@/features/auth/auth";
import { useChurch } from "@/features/mgt/mgt-queries";
import { textareaClass } from "@/features/mgt/parts";
import { fieldError } from "@/features/people/people-queries";
import { PillTabs } from "@/features/people/parts";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatStamp } from "@/lib/time";
import { PRESETS, useContributions, useFinanceMutation, useFinanceOverview, useGivers, usePeriod } from "./finance-queries";
import {
  FUND_LABEL,
  FUNDS,
  MANUAL_METHODS,
  METHOD_LABEL,
  METHODS,
  STATEMENT_PERIOD_LABEL,
  money,
  moneyExact,
  periodFor,
  periodLabel,
  type Contribution,
  type ContributionForm,
  type ContributionStatement,
  type Fund,
  type Giver,
  type Method,
  type Period,
  type StatementPeriodKind,
} from "./finance-types";
import { downloadStatementsPdf, printStatements } from "./statement";

/**
 * Finance (TKP review, Dec 2026): members' money giving. The Senior Pastor sees
 * totals; the finance team (and the Super Admin and Church Admin) see who gave,
 * record cash and checks, and send contribution statements per person or in bulk.
 */

export type FinanceTab = "overview" | "contributions" | "givers" | "statements";

const today = () => new Date().toISOString().slice(0, 10);
const day = (iso: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));
const monthShort = (ym: string) => new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${ym}-15T12:00:00Z`));
const slug = (p: Period) => `${p.from}-to-${p.to}`;

export function FinancePage({ tab }: { tab: FinanceTab }) {
  const { has } = useAuth();
  const { period, set, search } = usePeriod();
  const donors = has("finance.donors");
  return (
    <div className="space-y-5">
      <PageHeader title="Finance" actions={tab === "statements" ? null : <PeriodPicker period={period} onChange={set} />} />
      {donors ? (
        <PillTabs
          label="Finance"
          tabs={[
            { to: `/finance${search}`, label: "Overview", end: true },
            { to: `/finance/contributions${search}`, label: "Contributions" },
            { to: `/finance/givers${search}`, label: "Givers" },
            { to: `/finance/statements${search}`, label: "Statements" },
          ]}
        />
      ) : null}
      {tab === "overview" ? <OverviewTab period={period} /> : tab === "contributions" ? <ContributionsTab period={period} /> : tab === "givers" ? <GiversTab period={period} /> : <StatementsTab />}
    </div>
  );
}

/* ------------------------------------------------------------ period picker */

function PeriodPicker({ period, onChange }: { period: Period; onChange: (p: Period) => void }) {
  const match = PRESETS.find((p) => {
    const x = p.period();
    return x.from === period.from && x.to === period.to;
  });
  const [custom, setCustom] = useState(!match);
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="block">
        <span className="mb-1 block text-xs font-bold text-muted">Period</span>
        <select
          value={custom ? "custom" : (match?.id ?? "custom")}
          onChange={(e) => {
            if (e.target.value === "custom") return setCustom(true);
            setCustom(false);
            onChange(PRESETS.find((p) => p.id === e.target.value)!.period());
          }}
          className={cn(selectClass(true), "h-10 w-auto")}
        >
          {PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
          <option value="custom">Choose dates</option>
        </select>
      </label>
      {custom ? (
        <>
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-muted">From</span>
            <input type="date" value={period.from} max={period.to} onChange={(e) => e.target.value && onChange({ ...period, from: e.target.value })} className={cn(inputClass(), "h-10 w-auto")} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-muted">To</span>
            <input type="date" value={period.to} min={period.from} max={today()} onChange={(e) => e.target.value && onChange({ ...period, to: e.target.value })} className={cn(inputClass(), "h-10 w-auto")} />
          </label>
        </>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- overview */

function OverviewTab({ period }: { period: Period }) {
  const o = useFinanceOverview(period);
  const [asTable, setAsTable] = useState(false);
  const { search } = usePeriod();
  if (o.isError) return <ErrorBanner>{o.error.message}</ErrorBanner>;
  if (!o.data) return <Skeleton className="h-96 w-full rounded-3xl" />;
  const d = o.data;
  const fund = (f: Fund) => d.byFund.find((x) => x.fund === f)?.total ?? 0;
  const change = d.previousTotal ? Math.round(((d.total - d.previousTotal) / d.previousTotal) * 100) : null;
  const chart = d.byMonth.map((m) => ({ ...m, label: monthShort(m.month), dollars: m.total / 100 }));
  return (
    <div className="space-y-5">
      <p className="text-sm font-semibold text-muted">{periodLabel(d.period)}</p>
      <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Total given" value={d.total} format={money} icon={<Wallet />} hint={change === null ? `${d.count} gifts` : `${d.count} gifts · ${change >= 0 ? "+" : ""}${change}% on the period before`} />
        <Tile label="Tithes" value={fund("tithe")} format={money} icon={<Landmark />} accent="gold" hint={`${d.tithers} ${d.tithers === 1 ? "person" : "people"} tithed`} />
        <Tile label="Offerings" value={fund("offering")} format={money} icon={<HandCoins />} accent="teal" hint="Sunday and freewill offerings" />
        <Tile label="Givers" value={d.givers} icon={<Users />} accent="blue" hint="Members who gave (loose cash not counted)" />
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-ink">Given each month</h2>
          <Button size="sm" variant="ghost" icon={asTable ? <BarChart3 className="size-4" /> : <Table2 className="size-4" />} onClick={() => setAsTable((x) => !x)}>
            {asTable ? "Chart" : "Table"}
          </Button>
        </div>
        {asTable ? (
          <table className="mt-4 w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs font-bold tracking-wide text-muted uppercase">
                <th className="py-2">Month</th>
                {FUNDS.filter((f) => d.byFund.some((x) => x.fund === f)).map((f) => (
                  <th key={f} className="py-2 text-right">
                    {FUND_LABEL[f]}
                  </th>
                ))}
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {d.byMonth.map((m) => (
                <tr key={m.month} className="border-b border-line/60">
                  <td className="py-2 font-semibold text-ink">{monthShort(m.month)}</td>
                  {FUNDS.filter((f) => d.byFund.some((x) => x.fund === f)).map((f) => (
                    <td key={f} className="py-2 text-right tabular-nums">
                      {money(m[f] ?? 0)}
                    </td>
                  ))}
                  <td className="py-2 text-right font-bold tabular-nums">{money(m.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="mt-4 h-72" role="img" aria-label={`Total given each month, ${periodLabel(d.period)}. Use the Table button for the numbers by fund.`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} margin={{ top: 12, right: 8, bottom: 0, left: 8 }} barCategoryGap="28%">
                <CartesianGrid vertical={false} stroke="#ebe3d6" strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "#ebe3d6" }} tick={{ fontSize: 11, fill: "#6b5f57", fontWeight: 600 }} interval="preserveStartEnd" />
                <YAxis tickLine={false} axisLine={false} width={56} tick={{ fontSize: 11, fill: "#6b5f57" }} tickFormatter={(v: number) => (v >= 1000 ? `$${Math.round(v / 1000)}k` : `$${v}`)} />
                <Tooltip
                  cursor={{ fill: "#f4e3e1", opacity: 0.6 }}
                  content={({ active, payload }) => {
                    const row = payload?.[0]?.payload as (typeof chart)[number] | undefined;
                    return active && row ? (
                      <div className="rounded-xl bg-ink px-3 py-2 text-xs text-cream-50 shadow-lift">
                        <p className="mb-1 font-bold">
                          {monthShort(row.month)}: {money(row.total)}
                        </p>
                        {FUNDS.filter((f) => row[f]).map((f) => (
                          <p key={f}>
                            {FUND_LABEL[f]}: <b>{money(row[f]!)}</b>
                          </p>
                        ))}
                      </div>
                    ) : null;
                  }}
                />
                <Bar dataKey="dollars" fill="#6e0d12" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="h-full">
          <h2 className="mb-3 font-display text-lg font-bold text-ink">By fund</h2>
          {d.byFund.length ? (
            <ul className="space-y-3">
              {[...d.byFund]
                .sort((a, b) => b.total - a.total)
                .map((f) => (
                  <li key={f.fund}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-bold text-ink">{FUND_LABEL[f.fund]}</span>
                      <span className="tabular-nums">
                        <b className="text-ink">{money(f.total)}</b> <span className="text-muted">· {f.count} gifts · {Math.round((f.total / d.total) * 100)}%</span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 rounded-full bg-cream-100">
                      <div className="h-2 rounded-full bg-maroon-700" style={{ width: `${Math.max(1, (f.total / d.total) * 100)}%` }} />
                    </div>
                  </li>
                ))}
            </ul>
          ) : (
            <EmptyState icon={<Wallet />} title="Nothing given in this period" />
          )}
        </Card>
        <Card className="h-full">
          <h2 className="mb-3 font-display text-lg font-bold text-ink">{d.topGivers ? "Top givers" : "How people gave"}</h2>
          {d.topGivers ? (
            <ol className="divide-y divide-line">
              {d.topGivers.map((g, i) => (
                <li key={g.memberId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="flex items-center gap-3">
                    <span className="grid size-7 place-items-center rounded-full bg-cream-100 text-xs font-bold text-muted tabular-nums">{i + 1}</span>
                    <span className="font-bold text-ink">{g.name}</span>
                  </span>
                  <b className="tabular-nums text-ink">{money(g.total)}</b>
                </li>
              ))}
              <li className="pt-3">
                <Link to={`/finance/givers${search}`} className="text-sm font-bold text-maroon-700 hover:underline">
                  Every giver
                </Link>
              </li>
            </ol>
          ) : (
            <ul className="divide-y divide-line">
              {d.byMethod.map((m) => (
                <li key={m.method} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="font-bold text-ink">{METHOD_LABEL[m.method]}</span>
                  <span className="tabular-nums">
                    <b className="text-ink">{money(m.total)}</b> <span className="text-muted">· {m.count} gifts</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- contributions */

function ContributionsTab({ period }: { period: Period }) {
  const [fund, setFund] = useState<Fund | "">("");
  const [method, setMethod] = useState<Method | "">("");
  const [status, setStatus] = useState<"" | "completed" | "voided">("");
  const list = useContributions({ ...period, fund, method, status });
  const [viewing, setViewing] = useState<Contribution | null>(null);
  const [editing, setEditing] = useState<Contribution | "new" | null>(null);
  const [voiding, setVoiding] = useState<Contribution | null>(null);
  if (list.isError) return <ErrorBanner>{list.error.message}</ErrorBanner>;
  if (!list.data) return <Skeleton className="h-96 w-full rounded-3xl" />;
  const d = list.data;
  const columns: Column<Contribution>[] = [
    { id: "date", header: "Date", value: (c) => c.receivedOn, cell: (c) => day(c.receivedOn), className: "whitespace-nowrap" },
    { id: "ref", header: "Ref", value: (c) => c.ref, cell: (c) => c.ref, hideBelow: "xl", className: "tabular-nums" },
    {
      id: "donor",
      header: "Giver",
      value: (c) => c.donor,
      cell: (c) => (
        <span className="block leading-tight">
          <span className="block font-bold text-ink">{c.donor}</span>
          {c.memberNo ? <span className="text-xs text-muted">{c.memberNo}</span> : null}
        </span>
      ),
    },
    { id: "fund", header: "Fund", value: (c) => FUND_LABEL[c.fund], cell: (c) => FUND_LABEL[c.fund] },
    { id: "method", header: "How", value: (c) => METHOD_LABEL[c.method], cell: (c) => METHOD_LABEL[c.method], hideBelow: "md" },
    {
      id: "amount",
      header: "Amount",
      align: "right",
      value: (c) => c.amount / 100,
      exportValue: (c) => (c.amount / 100).toFixed(2),
      className: "tabular-nums whitespace-nowrap",
      cell: (c) => (c.status === "voided" ? <span className="text-muted line-through">{moneyExact(c.amount)}</span> : <b className="text-ink">{moneyExact(c.amount)}</b>),
    },
    { id: "status", header: "Status", value: (c) => (c.status === "voided" ? "Voided" : c.recurring ? "Recurring" : "Received"), cell: (c) => (c.status === "voided" ? <Chip tone="crit">Voided</Chip> : c.recurring ? <Chip tone="gold">Recurring</Chip> : <Chip tone="ok">Received</Chip>), hideBelow: "lg" },
  ];
  return (
    <>
      <DataTable
        rows={d.items}
        columns={columns}
        rowKey={(c) => c.id}
        itemLabel={["gift", "gifts"]}
        searchPlaceholder="Search giver, ref or member number"
        exportName={`contributions-${slug(period)}`}
        printTitle={`Contributions, ${periodLabel(period)}`}
        numbered
        initialSort={{ id: "date", dir: "desc" }}
        rowClassName={(c) => c.status === "voided" && "text-muted"}
        note={`Total received (voided gifts left out): ${moneyExact(d.total)}`}
        toolbar={
          <>
            <select aria-label="Fund" value={fund} onChange={(e) => setFund(e.target.value as Fund | "")} className={cn(selectClass(!!fund), "h-10 w-auto")}>
              <option value="">Every fund</option>
              {FUNDS.map((f) => (
                <option key={f} value={f}>
                  {FUND_LABEL[f]}
                </option>
              ))}
            </select>
            <select aria-label="How given" value={method} onChange={(e) => setMethod(e.target.value as Method | "")} className={cn(selectClass(!!method), "h-10 w-auto")}>
              <option value="">Any way</option>
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABEL[m]}
                </option>
              ))}
            </select>
            <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={cn(selectClass(!!status), "h-10 w-auto")}>
              <option value="">Received and voided</option>
              <option value="completed">Received</option>
              <option value="voided">Voided</option>
            </select>
          </>
        }
        actions={
          d.canManage ? (
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
              Record a gift
            </Button>
          ) : null
        }
        empty={<EmptyState icon={<Receipt />} title="No gifts in this period">Choose a longer period, or record cash and checks.</EmptyState>}
        rowActions={(c) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(c)} />
            {d.canManage && c.status === "completed" ? (
              <>
                <RowAction label="Edit" icon={<Pencil />} onClick={() => setEditing(c)} disabled={!MANUAL_METHODS.includes(c.method)} disabledReason="Card gifts come from the payment processor. Void it instead" />
                <RowAction label="Void" icon={<Ban />} tone="danger" onClick={() => setVoiding(c)} />
              </>
            ) : null}
          </>
        )}
      />
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing ? `${moneyExact(viewing.amount)} · ${FUND_LABEL[viewing.fund]}` : ""} subtitle={viewing?.ref}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["Giver", viewing.donor],
                ["Member number", viewing.memberNo ?? "Not a member record"],
                ["Fund", FUND_LABEL[viewing.fund]],
                ["Amount", moneyExact(viewing.amount)],
                ["How given", METHOD_LABEL[viewing.method]],
                ["Reference", viewing.reference || "None"],
                ["Received", day(viewing.receivedOn)],
                ["Recurring gift", viewing.recurring ? "Yes, set up in the app" : "No"],
                ["Note", viewing.note || "None"],
                ["Status", viewing.status === "voided" ? "Voided" : "Received"],
                ...(viewing.voidReason ? ([["Why it was voided", viewing.voidReason]] as [string, string][]) : []),
                ["Recorded by", viewing.recordedBy ?? "The payment processor (app)"],
                ["Recorded", formatStamp(viewing.createdAt)],
              ]}
            />
          </div>
        ) : null}
      </Dialog>
      {editing ? <ContributionDialog c={editing === "new" ? null : editing} people={d.people} onClose={() => setEditing(null)} /> : null}
      {voiding ? <VoidDialog c={voiding} onClose={() => setVoiding(null)} /> : null}
    </>
  );
}

function ContributionDialog({ c, people, onClose }: { c: Contribution | null; people: { id: string; name: string; memberNo: string | null }[]; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<ContributionForm>(() => ({
    memberId: c?.memberId ?? null,
    donorName: c?.memberId ? "" : (c?.donor ?? ""),
    fund: c?.fund ?? "offering",
    amount: c?.amount ?? 0,
    method: c?.method ?? "cash",
    reference: c?.reference ?? "",
    receivedOn: c?.receivedOn ?? today(),
    note: c?.note ?? "",
  }));
  const [dollars, setDollars] = useState(c ? (c.amount / 100).toFixed(2) : "");
  const [q, setQ] = useState("");
  const set = (p: Partial<ContributionForm>) => setF((x) => ({ ...x, ...p }));
  const save = useFinanceMutation((b: ContributionForm) => (c ? api.finance.update(c.id, b) : api.finance.record(b)));
  const err = (k: string) => fieldError(save.error, k);
  const needle = q.trim().toLowerCase();
  const matches = needle ? people.filter((p) => `${p.name} ${p.memberNo ?? ""}`.toLowerCase().includes(needle)).slice(0, 6) : [];
  const picked = people.find((p) => p.id === f.memberId);
  const submit = () => save.mutate({ ...f, amount: Math.round(Number(dollars) * 100) }, { onSuccess: (r) => (toast.show(c ? "Gift updated" : `${moneyExact(r.amount)} recorded for ${r.donor}`), onClose()) });
  return (
    <Dialog
      open
      onClose={onClose}
      title={c ? `Edit ${c.ref}` : "Record a gift"}
      subtitle={c ? undefined : "Cash, checks, Zelle and bank transfers. Card gifts in the app are recorded on their own."}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={submit}>
            {c ? "Save changes" : "Record gift"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <div className="sm:col-span-2">
          <Field label="Giver" htmlFor="cf-q" error={err("memberId") ?? err("donorName")} hint={picked ? undefined : "Find a member, or type a name for loose cash (for example, Loose offering)."}>
            {picked ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-maroon-600 bg-white px-3 py-2.5">
                <span className="text-sm">
                  <b className="text-ink">{picked.name}</b> {picked.memberNo ? <span className="text-muted">· {picked.memberNo}</span> : null}
                </span>
                <Button size="sm" variant="ghost" onClick={() => set({ memberId: null })}>
                  Change
                </Button>
              </div>
            ) : (
              <>
                <input
                  id="cf-q"
                  data-autofocus
                  value={q || f.donorName}
                  onChange={(e) => (setQ(e.target.value), set({ donorName: e.target.value }))}
                  className={inputClass(!!(err("memberId") ?? err("donorName")))}
                  placeholder="Name or member number"
                  autoComplete="off"
                />
                {matches.length ? (
                  <ul className="mt-1.5 divide-y divide-line rounded-xl border border-line bg-white">
                    {matches.map((p) => (
                      <li key={p.id}>
                        <button type="button" onClick={() => (set({ memberId: p.id, donorName: "" }), setQ(""))} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-cream-100">
                          <b className="text-ink">{p.name}</b>
                          <span className="text-xs text-muted">{p.memberNo}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
          </Field>
        </div>
        <Field label="Fund" htmlFor="cf-fund" error={err("fund")}>
          <select id="cf-fund" value={f.fund} onChange={(e) => set({ fund: e.target.value as Fund })} className={selectClass(true)}>
            {FUNDS.map((x) => (
              <option key={x} value={x}>
                {FUND_LABEL[x]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount (US dollars)" htmlFor="cf-amount" error={err("amount")}>
          <input id="cf-amount" inputMode="decimal" value={dollars} onChange={(e) => setDollars(e.target.value.replace(/[^\d.]/g, ""))} className={inputClass(!!err("amount"))} placeholder="0.00" />
        </Field>
        <Field label="How it was given" htmlFor="cf-method" error={err("method")}>
          <select id="cf-method" value={f.method} onChange={(e) => set({ method: e.target.value as Method })} className={selectClass(true)}>
            {MANUAL_METHODS.map((m) => (
              <option key={m} value={m}>
                {METHOD_LABEL[m]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={f.method === "check" ? "Check number" : "Reference (optional)"} htmlFor="cf-ref" error={err("reference")}>
          <input id="cf-ref" value={f.reference} onChange={(e) => set({ reference: e.target.value })} className={inputClass(!!err("reference"))} maxLength={60} />
        </Field>
        <Field label="Date received" htmlFor="cf-on" error={err("receivedOn")}>
          <input id="cf-on" type="date" max={today()} value={f.receivedOn} onChange={(e) => set({ receivedOn: e.target.value })} className={inputClass(!!err("receivedOn"))} />
        </Field>
        <Field label="Note (optional)" htmlFor="cf-note" className="sm:col-span-2">
          <textarea id="cf-note" rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} className={textareaClass} maxLength={300} />
        </Field>
      </div>
    </Dialog>
  );
}

function VoidDialog({ c, onClose }: { c: Contribution; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const save = useFinanceMutation((r: string) => api.finance.void(c.id, r));
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Void ${moneyExact(c.amount)} from ${c.donor}?`}
      subtitle="It stays on the record but leaves the totals and statements. This can't be undone."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button variant="danger" disabled={reason.trim().length < 5} disabledReason="Say why it's being voided" loading={save.isPending} onClick={() => save.mutate(reason, { onSuccess: () => (toast.show(`${c.ref} voided`), onClose()) })}>
            Void gift
          </Button>
        </>
      }
    >
      <div className="p-5 sm:p-6">
        <Field label="Why" htmlFor="vd-why" error={fieldError(save.error, "reason")} hint="For example: entered twice, or the check bounced.">
          <textarea id="vd-why" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClass} maxLength={300} />
        </Field>
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ givers */

/** Print, download or email statements for these people and this period. */
function useStatementActions() {
  const church = useChurch();
  const confirm = useConfirm();
  const toast = useToast();
  const send = useFinanceMutation((b: { from: string; to: string; memberIds?: string[]; fund?: Fund | ""; tithersOnly?: boolean }) => api.finance.sendStatements(b));
  const load = async (p: Period, memberIds: string[]) => (await api.finance.statements({ ...p, memberIds })).items;
  return {
    sending: send.isPending,
    print: async (p: Period, memberIds: string[]) => printStatements(church, await load(p, memberIds)),
    download: async (p: Period, memberIds: string[], name: string) => {
      await downloadStatementsPdf(church, await load(p, memberIds), name);
      toast.show("Statement downloaded");
    },
    printItems: (items: ContributionStatement[]) => printStatements(church, items),
    downloadItems: async (items: ContributionStatement[], name: string) => {
      await downloadStatementsPdf(church, items, name);
      toast.show(items.length === 1 ? "Statement downloaded" : `${items.length} statements downloaded in one PDF`);
    },
    email: async (b: { from: string; to: string; memberIds?: string[]; fund?: Fund | ""; tithersOnly?: boolean }, who: string, count: number) => {
      const ok = await confirm({
        title: `Email ${count === 1 ? "the statement" : `${count} statements`}?`,
        body: `${who} get${count === 1 ? "s" : ""} an email with a PDF of their contribution statement for ${periodLabel(b)}.`,
        confirmLabel: count === 1 ? "Email statement" : `Email ${count} statements`,
        destructive: false,
      });
      if (ok) send.mutate(b, { onSuccess: (r) => toast.show(`${r.sent} ${r.sent === 1 ? "statement" : "statements"} emailed${r.noEmail.length ? `. No email address for ${r.noEmail.join(", ")}` : ""}`, { ms: 6000 }) });
    },
  };
}

function GiversTab({ period }: { period: Period }) {
  const list = useGivers(period);
  const { has } = useAuth();
  const canSend = has("finance.manage");
  const [tithers, setTithers] = useState(false);
  const [viewing, setViewing] = useState<Giver | null>(null);
  const act = useStatementActions();
  if (list.isError) return <ErrorBanner>{list.error.message}</ErrorBanner>;
  if (!list.data) return <Skeleton className="h-96 w-full rounded-3xl" />;
  const rows = tithers ? list.data.items.filter((g) => g.regularTither) : list.data.items;
  const columns: Column<Giver>[] = [
    {
      id: "name",
      header: "Name",
      value: (g) => `${g.name} ${g.memberNo ?? ""}`,
      exportValue: (g) => g.name,
      cell: (g) => (
        <span className="block leading-tight">
          <span className="block font-bold text-ink">{g.name}</span>
          <span className="text-xs text-muted">{g.memberNo}</span>
        </span>
      ),
    },
    { id: "total", header: "Total", align: "right", value: (g) => g.total / 100, exportValue: (g) => (g.total / 100).toFixed(2), className: "tabular-nums font-bold whitespace-nowrap", cell: (g) => moneyExact(g.total) },
    { id: "count", header: "Gifts", align: "right", value: (g) => g.count, className: "tabular-nums", cell: (g) => g.count, hideBelow: "md" },
    {
      id: "tithe",
      header: "Tithe",
      align: "right",
      value: (g) => g.tithe / 100,
      exportValue: (g) => (g.tithe / 100).toFixed(2),
      className: "tabular-nums whitespace-nowrap",
      cell: (g) => (
        <span className="inline-flex items-center gap-1.5">
          {g.regularTither ? <Chip tone="ok">Regular</Chip> : null}
          {g.tithe ? moneyExact(g.tithe) : <span className="text-muted">None</span>}
        </span>
      ),
      hideBelow: "lg",
    },
    { id: "last", header: "Last gift", value: (g) => g.lastOn, cell: (g) => day(g.lastOn), className: "whitespace-nowrap", hideBelow: "lg" },
  ];
  return (
    <>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(g) => g.memberId}
        itemLabel={["giver", "givers"]}
        searchPlaceholder="Search name or member number"
        exportName={`givers-${slug(period)}`}
        printTitle={`Givers, ${periodLabel(period)}`}
        numbered
        initialSort={{ id: "total", dir: "desc" }}
        note="A regular tither gave a tithe in at least half the months of the period."
        toolbar={
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
            <input type="checkbox" checked={tithers} onChange={(e) => setTithers(e.target.checked)} className="size-4 accent-maroon-700" /> Regular tithers only
          </label>
        }
        empty={<EmptyState icon={<Users />} title="No givers in this period" />}
        rowActions={(g) => (
          <>
            <RowAction label="View their giving" icon={<Eye />} onClick={() => setViewing(g)} />
            <RowAction label="Download statement (PDF)" icon={<Download />} onClick={() => void act.download(period, [g.memberId], `statement-${g.name}-${slug(period)}`)} />
            {canSend ? <RowAction label="Email statement" icon={<Mail />} onClick={() => void act.email({ ...period, memberIds: [g.memberId] }, g.name, 1)} /> : null}
          </>
        )}
      />
      {viewing ? <GiverDialog g={viewing} period={period} canSend={canSend} act={act} onClose={() => setViewing(null)} /> : null}
    </>
  );
}

function GiverDialog({ g, period, canSend, act, onClose }: { g: Giver; period: Period; canSend: boolean; act: ReturnType<typeof useStatementActions>; onClose: () => void }) {
  const list = useContributions({ ...period, memberId: g.memberId, status: "completed" });
  const columns: Column<Contribution>[] = [
    { id: "date", header: "Date", value: (c) => c.receivedOn, cell: (c) => day(c.receivedOn), className: "whitespace-nowrap" },
    { id: "fund", header: "Fund", value: (c) => FUND_LABEL[c.fund], cell: (c) => FUND_LABEL[c.fund] },
    { id: "method", header: "How", value: (c) => METHOD_LABEL[c.method], cell: (c) => METHOD_LABEL[c.method], hideBelow: "md" },
    { id: "amount", header: "Amount", align: "right", value: (c) => c.amount / 100, exportValue: (c) => (c.amount / 100).toFixed(2), className: "tabular-nums font-bold", cell: (c) => moneyExact(c.amount) },
  ];
  return (
    <Dialog
      open
      onClose={onClose}
      title={g.name}
      subtitle={`${g.memberNo ?? ""} · ${periodLabel(period)}`}
      className="max-w-3xl"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button variant="ghost" icon={<Printer className="size-4" />} onClick={() => void act.print(period, [g.memberId])}>
            Print statement
          </Button>
          <Button variant="ghost" icon={<Download className="size-4" />} onClick={() => void act.download(period, [g.memberId], `statement-${g.name}-${slug(period)}`)}>
            Download PDF
          </Button>
          {canSend ? (
            <Button icon={<Mail className="size-4" />} loading={act.sending} onClick={() => void act.email({ ...period, memberIds: [g.memberId] }, g.name, 1)}>
              Email statement
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="space-y-4 p-5 sm:p-6">
        <DetailList
          items={[
            ["Email", g.email || "None"],
            ["Total", moneyExact(g.total)],
            ["Gifts", String(g.count)],
            ...FUNDS.filter((f) => g.byFund[f]).map((f) => [FUND_LABEL[f], moneyExact(g.byFund[f]!)] as [string, string]),
            ["Regular tither", g.regularTither ? "Yes" : "No"],
            ["First and last gift", `${day(g.firstOn)} and ${day(g.lastOn)}`],
          ]}
        />
        {list.data ? (
          <DataTable bare rows={list.data.items} columns={columns} rowKey={(c) => c.id} itemLabel={["gift", "gifts"]} exportName={`giving-${g.name}-${slug(period)}`} printTitle={`${g.name}: giving, ${periodLabel(period)}`} numbered initialSort={{ id: "date", dir: "desc" }} defaultPageSize={10} />
        ) : (
          <Skeleton className="h-40 w-full" />
        )}
      </div>
    </Dialog>
  );
}

/* -------------------------------------------------------------- statements */

const YEAR = Number(today().slice(0, 4));

function StatementsTab() {
  const { has } = useAuth();
  const canSend = has("finance.manage");
  const act = useStatementActions();
  const [kind, setKind] = useState<StatementPeriodKind>("monthly");
  const [anchor, setAnchor] = useState(today());
  const [custom, setCustom] = useState<Period>({ from: `${YEAR}-01-01`, to: today() });
  const [fund, setFund] = useState<Fund | "">("");
  const [tithersOnly, setTithersOnly] = useState(false);
  const [preview, setPreview] = useState<ContributionStatement | null>(null);
  const [busy, setBusy] = useState(false);
  const period = useMemo(() => (kind === "custom" ? custom : periodFor(kind, anchor)), [kind, anchor, custom]);
  const q = { ...period, fund, tithersOnly };
  const [result, setResult] = useState<{ key: string; items: ContributionStatement[] } | null>(null);
  const key = JSON.stringify(q);
  const loading = result?.key !== key;
  if (loading && !busy) {
    setBusy(true);
    void api.finance
      .statements(q)
      .then((r) => setResult({ key, items: r.items }))
      .catch(() => setResult({ key, items: [] }))
      .finally(() => setBusy(false));
  }
  const items = result?.key === key ? result.items : [];
  const total = items.reduce((n, s) => n + s.total, 0);
  const name = `statements-${slug(period)}${fund ? `-${fund}` : ""}`;
  const columns: Column<ContributionStatement>[] = [
    {
      id: "name",
      header: "Name",
      value: (s) => `${s.name} ${s.memberNo ?? ""}`,
      exportValue: (s) => s.name,
      cell: (s) => (
        <span className="block leading-tight">
          <span className="block font-bold text-ink">{s.name}</span>
          <span className="text-xs text-muted">{s.memberNo}</span>
        </span>
      ),
    },
    { id: "email", header: "Email", value: (s) => s.email, cell: (s) => s.email || <Chip tone="warn">No email</Chip>, hideBelow: "lg" },
    { id: "gifts", header: "Gifts", align: "right", value: (s) => s.lines.length, className: "tabular-nums", cell: (s) => s.lines.length, hideBelow: "md" },
    { id: "total", header: "Total", align: "right", value: (s) => s.total / 100, exportValue: (s) => (s.total / 100).toFixed(2), className: "tabular-nums font-bold whitespace-nowrap", cell: (s) => moneyExact(s.total) },
  ];
  const years = Array.from({ length: 4 }, (_, i) => YEAR - i);
  const anchorInput = () => {
    if (kind === "weekly")
      return (
        <Field label="Week of" htmlFor="st-week">
          <input id="st-week" type="date" value={anchor} max={today()} onChange={(e) => e.target.value && setAnchor(e.target.value)} className={inputClass()} />
        </Field>
      );
    if (kind === "monthly")
      return (
        <Field label="Month" htmlFor="st-month">
          <input id="st-month" type="month" value={anchor.slice(0, 7)} max={today().slice(0, 7)} onChange={(e) => e.target.value && setAnchor(`${e.target.value}-01`)} className={inputClass()} />
        </Field>
      );
    if (kind === "quarterly" || kind === "biannual") {
      const parts = kind === "quarterly" ? ["Q1 (Jan to Mar)", "Q2 (Apr to Jun)", "Q3 (Jul to Sep)", "Q4 (Oct to Dec)"] : ["January to June", "July to December"];
      const size = kind === "quarterly" ? 3 : 6;
      const idx = Math.floor((Number(anchor.slice(5, 7)) - 1) / size);
      return (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Year" htmlFor="st-y">
            <select id="st-y" value={anchor.slice(0, 4)} onChange={(e) => setAnchor(`${e.target.value}-${anchor.slice(5)}`)} className={selectClass(true)}>
              {years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
          </Field>
          <Field label={kind === "quarterly" ? "Quarter" : "Half"} htmlFor="st-part">
            <select id="st-part" value={idx} onChange={(e) => setAnchor(`${anchor.slice(0, 4)}-${String(Number(e.target.value) * size + 1).padStart(2, "0")}-01`)} className={selectClass(true)}>
              {parts.map((p, i) => (
                <option key={p} value={i}>
                  {p}
                </option>
              ))}
            </select>
          </Field>
        </div>
      );
    }
    if (kind === "annual")
      return (
        <Field label="Year" htmlFor="st-year">
          <select id="st-year" value={anchor.slice(0, 4)} onChange={(e) => setAnchor(`${e.target.value}-06-01`)} className={selectClass(true)}>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </Field>
      );
    return (
      <div className="grid grid-cols-2 gap-3">
        <Field label="From" htmlFor="st-from">
          <input id="st-from" type="date" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} className={inputClass()} />
        </Field>
        <Field label="To" htmlFor="st-to">
          <input id="st-to" type="date" value={custom.to} min={custom.from} max={today()} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} className={inputClass()} />
        </Field>
      </div>
    );
  };
  return (
    <div className="space-y-5">
      <Card>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Field label="Statement period" htmlFor="st-kind">
            <select id="st-kind" value={kind} onChange={(e) => setKind(e.target.value as StatementPeriodKind)} className={selectClass(true)}>
              {(Object.keys(STATEMENT_PERIOD_LABEL) as StatementPeriodKind[]).map((k) => (
                <option key={k} value={k}>
                  {STATEMENT_PERIOD_LABEL[k]}
                </option>
              ))}
            </select>
          </Field>
          <div>{anchorInput()}</div>
          <Field label="Fund" htmlFor="st-fund">
            <select id="st-fund" value={fund} onChange={(e) => setFund(e.target.value as Fund | "")} className={selectClass(!!fund)}>
              <option value="">Every fund</option>
              {FUNDS.map((f) => (
                <option key={f} value={f}>
                  {FUND_LABEL[f]}
                </option>
              ))}
            </select>
          </Field>
          <label className="flex cursor-pointer items-center gap-2 self-end pb-3 text-sm font-semibold text-ink">
            <input type="checkbox" checked={tithersOnly} onChange={(e) => setTithersOnly(e.target.checked)} className="size-4 accent-maroon-700" /> Only people who tithed
          </label>
        </div>
        <p className="mt-4 text-sm text-ink">
          <b>{periodLabel(period)}</b> · {loading ? "Loading…" : `${items.length} ${items.length === 1 ? "statement" : "statements"}, ${moneyExact(total)} in all`}
        </p>
      </Card>
      <DataTable
        title="Statements"
        rows={items}
        columns={columns}
        rowKey={(s) => s.memberId}
        itemLabel={["statement", "statements"]}
        searchPlaceholder="Search name or member number"
        exportName={name}
        printTitle={`Statements list, ${periodLabel(period)}`}
        numbered
        actions={
          items.length ? (
            <>
              <Button size="sm" variant="ghost" icon={<Printer className="size-4" />} onClick={() => act.printItems(items)}>
                Print all statements
              </Button>
              <Button size="sm" variant="ghost" icon={<Download className="size-4" />} onClick={() => void act.downloadItems(items, name)}>
                Download all (PDF)
              </Button>
              {canSend ? (
                <Button size="sm" icon={<Mail className="size-4" />} loading={act.sending} onClick={() => void act.email(q, "Everyone listed", items.length)}>
                  Email all ({items.length})
                </Button>
              ) : null}
            </>
          ) : null
        }
        empty={loading ? <Skeleton className="h-40 w-full" /> : <EmptyState icon={<Receipt />} title="No one gave in this period">Choose another period or fund.</EmptyState>}
        rowActions={(s) => (
          <>
            <RowAction label="Preview" icon={<Eye />} onClick={() => setPreview(s)} />
            <RowAction label="Print" icon={<Printer />} onClick={() => act.printItems([s])} />
            <RowAction label="Download PDF" icon={<Download />} onClick={() => void act.downloadItems([s], `statement-${s.name}-${slug(period)}`)} />
            {canSend ? <RowAction label="Email" icon={<Mail />} disabled={!s.email} disabledReason="No email address" onClick={() => void act.email({ ...q, memberIds: [s.memberId] }, s.name, 1)} /> : null}
          </>
        )}
      />
      <Dialog
        open={!!preview}
        onClose={() => setPreview(null)}
        title={preview?.name ?? ""}
        subtitle={preview ? `Contribution Statement · ${periodLabel(preview.period)}` : undefined}
        className="max-w-2xl"
        footer={
          preview ? (
            <div className="flex w-full flex-wrap justify-end gap-2">
              <Button variant="ghost" icon={<Printer className="size-4" />} onClick={() => act.printItems([preview])}>
                Print
              </Button>
              <Button icon={<Download className="size-4" />} onClick={() => void act.downloadItems([preview], `statement-${preview.name}-${slug(period)}`)}>
                Download PDF
              </Button>
            </div>
          ) : undefined
        }
      >
        {preview ? (
          <div className="space-y-4 p-5 sm:p-6">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink text-left text-xs font-bold tracking-wide text-muted uppercase">
                  <th className="py-1.5">Date</th>
                  <th className="py-1.5">Fund</th>
                  <th className="hidden py-1.5 sm:table-cell">How given</th>
                  <th className="py-1.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {preview.lines.map((l) => (
                  <tr key={l.ref} className="border-b border-line">
                    <td className="py-1.5 whitespace-nowrap">{day(l.date)}</td>
                    <td className="py-1.5">{FUND_LABEL[l.fund]}</td>
                    <td className="hidden py-1.5 sm:table-cell">{METHOD_LABEL[l.method]}</td>
                    <td className="py-1.5 text-right tabular-nums">{moneyExact(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {preview.byFund.map((f) => (
                  <tr key={f.fund}>
                    <td colSpan={3} className="pt-2 text-right text-muted">
                      {FUND_LABEL[f.fund]}
                    </td>
                    <td className="pt-2 text-right tabular-nums">{moneyExact(f.total)}</td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={3} className="pt-2 text-right font-bold text-ink">
                    Total
                  </td>
                  <td className="pt-2 text-right font-bold tabular-nums text-ink">{moneyExact(preview.total)}</td>
                </tr>
              </tfoot>
            </table>
            <p className="rounded-xl bg-cream-50 p-3 text-xs text-muted">The PDF adds the church&apos;s name, address and EIN, and the IRS wording: no goods or services were given in return, other than intangible religious benefits.</p>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
