import { AlertTriangle, ArrowRightLeft, Eye, HandHeart, PackageOpen, PackagePlus, Pencil, Plus, SlidersHorizontal, Store as StoreIcon, Trash2, UserCheck, UserPlus, UserX, Warehouse } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { useAuth } from "@/features/auth/auth";
import { fieldError } from "@/features/people/people-queries";
import { PillTabs, dateOnly } from "@/features/people/parts";
import { api } from "@/lib/api";
import { formatStamp } from "@/lib/time";
import { useBurdenTeam, useMgtMutation, useStock, useStores } from "./mgt-queries";
import {
  ADDS_STOCK,
  CATEGORY_GROUPS,
  CATEGORY_LABEL,
  CONDITION_LABEL,
  REMOVES_STOCK,
  STOCK_REASON_LABEL,
  type AdjustStockForm,
  type BurdenMember,
  type Condition,
  type Distribution,
  type DistributionForm,
  type GiveCategory,
  type NewStockForm,
  type StockChange,
  type StockLine,
  type StockReason,
  type Store,
  type WalkInForm,
} from "./mgt-types";
import { OffersTable, StoreSelect } from "./OffersPages";
import { textareaClass } from "./parts";

/**
 * Go › Burden Bearers (TKP review, Dec 2026; was Management 360 §8.3): gifts
 * offered and walk-in gifts, stock with its changes, give-outs, the stores,
 * and the burden bearing team. The Super Admin and Church Admin run the team;
 * the team works everything else.
 */

const CONSUMABLES = CATEGORY_GROUPS.find((g) => g.label === "Consumables")!.categories;
const today = () => new Date().toISOString().slice(0, 10);

export type BurdenTab = "offers" | "stock" | "giveouts" | "stores" | "team";

export function BurdenPage({ tab }: { tab: BurdenTab }) {
  const stock = useStock();
  const soon = stock.data?.lines.filter((l) => l.expiringSoon && l.balance > 0).length ?? 0;
  const { has } = useAuth();
  const [recording, setRecording] = useState(false);
  return (
    <div className="space-y-5">
      <PageHeader title="Burden Bearers" />
      <PillTabs
        label="Burden Bearers"
        tabs={[
          { to: "/go/burden", label: "Gifts offered", end: true },
          { to: "/go/burden/stock", label: "Stock", count: soon || null },
          { to: "/go/burden/give-outs", label: "Give-outs" },
          { to: "/go/burden/stores", label: "Stores" },
          { to: "/go/burden/team", label: "Team" },
        ]}
      />
      {tab === "offers" ? (
        <OffersTable
          destination="burden"
          actions={
            has("mgt.burden") ? (
              <Button icon={<PackagePlus className="size-4" />} onClick={() => setRecording(true)}>
                Record a gift
              </Button>
            ) : null
          }
        />
      ) : tab === "stock" ? (
        <StockTab />
      ) : tab === "giveouts" ? (
        <GiveOutsTab />
      ) : tab === "stores" ? (
        <StoresTab />
      ) : (
        <TeamTab />
      )}
      {recording ? <RecordGiftDialog onClose={() => setRecording(false)} /> : null}
    </div>
  );
}

/* ------------------------------------------------------------ walk-in gifts */

function RecordGiftDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const stores = (useStores().data?.items ?? []).filter((x) => x.active);
  const [f, setF] = useState<WalkInForm>({ donorId: null, donorName: "", anonymous: false, category: "food", item: "", description: "", quantity: 1, unit: "", condition: "good", expiresOn: "", location: "Kitchen pantry" });
  const set = (p: Partial<WalkInForm>) => setF((x) => ({ ...x, ...p }));
  const save = useMgtMutation((b: WalkInForm) => api.mgt.recordGift(b));
  const err = (k: string) => fieldError(save.error, k);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Record a gift"
      subtitle="Someone brought a gift to the church. It goes straight into stock."
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate(f, { onSuccess: (o) => (toast.show(`${o.item} recorded and added to ${f.location}`), onClose()) })}>
            Record gift
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Given by" htmlFor="wi-donor" error={err("donorName")} hint="Their name is kept even if they give anonymously.">
          <input id="wi-donor" data-autofocus value={f.donorName} onChange={(e) => set({ donorName: e.target.value })} className={inputClass(!!err("donorName"))} maxLength={80} placeholder="e.g. Mrs Adunni Lawal" />
        </Field>
        <label className="flex cursor-pointer items-center gap-2 self-end pb-3 text-sm font-semibold text-ink">
          <input type="checkbox" checked={f.anonymous} onChange={(e) => set({ anonymous: e.target.checked })} className="size-4 accent-maroon-700" />
          They'd like to stay anonymous
        </label>
        <Field label="What kind of gift" htmlFor="wi-cat" error={err("category")}>
          <select id="wi-cat" value={f.category} onChange={(e) => set({ category: e.target.value as GiveCategory, expiresOn: e.target.value === "food" ? f.expiresOn : "" })} className={selectClass(true)}>
            {CONSUMABLES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Item" htmlFor="wi-item" error={err("item")}>
          <input id="wi-item" value={f.item} onChange={(e) => set({ item: e.target.value })} className={inputClass(!!err("item"))} maxLength={80} placeholder="e.g. Bags of rice (10 kg)" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="How many" htmlFor="wi-qty" error={err("quantity")}>
            <input id="wi-qty" type="number" min={1} value={f.quantity} onChange={(e) => set({ quantity: Number(e.target.value) })} className={inputClass(!!err("quantity"))} />
          </Field>
          <Field label="Unit" htmlFor="wi-unit">
            <input id="wi-unit" value={f.unit} onChange={(e) => set({ unit: e.target.value })} className={inputClass()} maxLength={20} placeholder="bags" />
          </Field>
        </div>
        <Field label="Condition" htmlFor="wi-cond">
          <select id="wi-cond" value={f.condition} onChange={(e) => set({ condition: e.target.value as Condition })} className={selectClass(true)}>
            {(Object.keys(CONDITION_LABEL) as Condition[]).map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABEL[c]}
              </option>
            ))}
          </select>
        </Field>
        {f.category === "food" ? (
          <Field label="Best before" htmlFor="wi-exp" error={err("expiresOn")}>
            <input id="wi-exp" type="date" min={today()} value={f.expiresOn} onChange={(e) => set({ expiresOn: e.target.value })} className={inputClass(!!err("expiresOn"))} />
          </Field>
        ) : null}
        <Field label="Store" htmlFor="wi-store" className="sm:col-span-2">
          <StoreSelect id="wi-store" value={f.location} onChange={(location) => set({ location })} stores={stores} error={err("location")} />
        </Field>
        <Field label="Notes (optional)" htmlFor="wi-desc" className="sm:col-span-2">
          <textarea id="wi-desc" rows={2} value={f.description} onChange={(e) => set({ description: e.target.value })} className={textareaClass} maxLength={600} />
        </Field>
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ stock */

function StockTab() {
  const stock = useStock();
  const { has } = useAuth();
  const team = has("mgt.burden");
  const [giving, setGiving] = useState<StockLine | null>(null);
  const [viewing, setViewing] = useState<StockLine | null>(null);
  const [adding, setAdding] = useState(false);
  const [adjusting, setAdjusting] = useState<StockLine | null>(null);
  const [moving, setMoving] = useState<StockLine | null>(null);
  if (stock.isError) return <ErrorBanner>{stock.error.message}</ErrorBanner>;
  if (!stock.data) return <Skeleton className="h-64 w-full" />;
  const warn = stock.data.lines.filter((l) => (l.expiringSoon || l.expired) && l.balance > 0);
  const columns: Column<StockLine>[] = [
    {
      id: "item",
      header: "Item",
      value: (l) => l.item,
      cell: (l) => (
        <span className="min-w-0">
          <span className="block font-bold text-ink">{l.item}</span>
          <span className="block text-xs text-muted">{CATEGORY_LABEL[l.category]}</span>
        </span>
      ),
    },
    { id: "balance", header: "In stock", value: (l) => l.balance, align: "right", className: "tabular font-bold", cell: (l) => `${l.balance} ${l.unit}` },
    { id: "given", header: "Given out", value: (l) => l.given, align: "right", className: "tabular", hideBelow: "md", cell: (l) => l.given },
    { id: "loc", header: "Store", value: (l) => l.location, cell: (l) => l.location, hideBelow: "lg" },
    {
      id: "exp",
      header: "Best before",
      value: (l) => l.expiresOn ?? "",
      cell: (l) =>
        l.expiresOn ? (
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            {dateOnly(l.expiresOn)}
            {l.expired ? <Chip tone="crit">Expired</Chip> : l.expiringSoon ? <Chip tone="warn">Soon</Chip> : null}
          </span>
        ) : (
          <span className="text-muted">None</span>
        ),
    },
  ];
  const changeColumns: Column<StockChange>[] = [
    { id: "at", header: "When", value: (c) => c.at, cell: (c) => formatStamp(c.at), className: "whitespace-nowrap" },
    { id: "item", header: "Item", value: (c) => c.item, cell: (c) => <span className="font-bold text-ink">{c.item}</span> },
    { id: "change", header: "Change", value: (c) => c.change, align: "right", className: "tabular font-bold whitespace-nowrap", cell: (c) => <span className={c.change < 0 ? "text-crit" : "text-ok"}>{`${c.change > 0 ? "+" : ""}${c.change} ${c.unit}`}</span> },
    { id: "reason", header: "Reason", value: (c) => STOCK_REASON_LABEL[c.reason], cell: (c) => STOCK_REASON_LABEL[c.reason], hideBelow: "md" },
    { id: "by", header: "By", value: (c) => c.by, cell: (c) => c.by, hideBelow: "lg" },
  ];
  return (
    <div className="space-y-6">
      {warn.length ? (
        <Card className="flex items-start gap-3 border-warn/40 bg-warn-soft">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warn" />
          <div className="text-sm text-ink">
            <p className="font-bold">Give these out soon</p>
            <p>{warn.map((l) => `${l.item} (${l.balance} ${l.unit}, best before ${dateOnly(l.expiresOn)})`).join(" · ")}. A task has been added for the team.</p>
          </div>
        </Card>
      ) : null}
      <DataTable
        title="Stock"
        rows={stock.data.lines}
        columns={columns}
        rowKey={(l) => l.id}
        itemLabel={["line", "lines"]}
        exportName="burden-bearers-stock"
        printTitle="Burden Bearers stock"
        numbered
        rowClassName={(l) => l.balance === 0 && "text-muted"}
        actions={
          team ? (
            <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
              Add stock
            </Button>
          ) : null
        }
        empty={<EmptyState icon={<PackageOpen />} title="Nothing in stock" />}
        rowActions={(l) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(l)} />
            {team ? (
              <>
                <RowAction label="Log a give-out" icon={<HandHeart />} tone="primary" onClick={() => setGiving(l)} disabled={l.balance === 0} disabledReason="None left" />
                <RowAction label="Adjust stock" icon={<SlidersHorizontal />} onClick={() => setAdjusting(l)} />
                <RowAction label="Move to another store" icon={<ArrowRightLeft />} onClick={() => setMoving(l)} />
              </>
            ) : null}
          </>
        )}
      />
      <DataTable
        title="Stock changes"
        rows={stock.data.changes}
        columns={changeColumns}
        rowKey={(c) => c.id}
        itemLabel={["change", "changes"]}
        exportName="burden-bearers-stock-changes"
        printTitle="Burden Bearers stock changes"
        numbered
        initialSort={{ id: "at", dir: "desc" }}
        empty={<EmptyState icon={<SlidersHorizontal />} title="No changes yet">Stock bought, counted, corrected or written off shows here, with the reason.</EmptyState>}
        rowActions={(c) => <ChangeView c={c} />}
      />
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.item ?? ""}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["Category", CATEGORY_LABEL[viewing.category]],
                ["Received as gifts", `${viewing.received} ${viewing.unit}`],
                ["Bought, counted or corrected", `${viewing.adjusted > 0 ? "+" : ""}${viewing.adjusted} ${viewing.unit}`],
                ["Given out", `${viewing.given} ${viewing.unit}`],
                ["In stock", `${viewing.balance} ${viewing.unit}`],
                ["Store", viewing.location],
                ["Best before", viewing.expiresOn ? dateOnly(viewing.expiresOn) : "None"],
                ["From gift", viewing.fromOffer ?? "Bought or counted in"],
                ["Updated", formatStamp(viewing.updatedAt)],
              ]}
            />
          </div>
        ) : null}
      </Dialog>
      {giving ? <GiveOutDialog lines={stock.data.lines} line={giving} onClose={() => setGiving(null)} /> : null}
      {adding ? <AddStockDialog onClose={() => setAdding(false)} /> : null}
      {adjusting ? <AdjustDialog line={adjusting} onClose={() => setAdjusting(null)} /> : null}
      {moving ? <MoveDialog line={moving} onClose={() => setMoving(null)} /> : null}
    </div>
  );
}

function ChangeView({ c }: { c: StockChange }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <RowAction label="View" icon={<Eye />} onClick={() => setOpen(true)} />
      <Dialog open={open} onClose={() => setOpen(false)} title={`${c.item}: ${c.change > 0 ? "+" : ""}${c.change} ${c.unit}`}>
        <div className="p-5 sm:p-6">
          <DetailList items={[["When", formatStamp(c.at)], ["Reason", STOCK_REASON_LABEL[c.reason]], ["Note", c.note || "None"], ["By", c.by]]} />
        </div>
      </Dialog>
    </>
  );
}

function AddStockDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const stores = (useStores().data?.items ?? []).filter((x) => x.active);
  const [f, setF] = useState<NewStockForm>({ category: "food", item: "", unit: "", quantity: 1, location: "Kitchen pantry", expiresOn: "", reason: "purchase", note: "" });
  const set = (p: Partial<NewStockForm>) => setF((x) => ({ ...x, ...p }));
  const save = useMgtMutation((b: NewStockForm) => api.mgt.addStock(b));
  const err = (k: string) => fieldError(save.error, k);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Add stock"
      subtitle="For items the church bought or found in a stock count. Gifts go through Record a gift."
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate(f, { onSuccess: () => (toast.show(`${f.item.trim()} added to ${f.location}`), onClose()) })}>
            Add stock
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Where it came from" htmlFor="as-reason" error={err("reason")}>
          <select id="as-reason" value={f.reason} onChange={(e) => set({ reason: e.target.value as StockReason })} className={selectClass(true)}>
            {ADDS_STOCK.map((r) => (
              <option key={r} value={r}>
                {STOCK_REASON_LABEL[r]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="What kind" htmlFor="as-cat" error={err("category")}>
          <select id="as-cat" value={f.category} onChange={(e) => set({ category: e.target.value as GiveCategory, expiresOn: e.target.value === "food" ? f.expiresOn : "" })} className={selectClass(true)}>
            {CONSUMABLES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Item" htmlFor="as-item" error={err("item")}>
          <input id="as-item" data-autofocus value={f.item} onChange={(e) => set({ item: e.target.value })} className={inputClass(!!err("item"))} maxLength={80} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="How many" htmlFor="as-qty" error={err("quantity")}>
            <input id="as-qty" type="number" min={1} value={f.quantity} onChange={(e) => set({ quantity: Number(e.target.value) })} className={inputClass(!!err("quantity"))} />
          </Field>
          <Field label="Unit" htmlFor="as-unit">
            <input id="as-unit" value={f.unit} onChange={(e) => set({ unit: e.target.value })} className={inputClass()} maxLength={20} placeholder="items" />
          </Field>
        </div>
        {f.category === "food" ? (
          <Field label="Best before" htmlFor="as-exp" error={err("expiresOn")}>
            <input id="as-exp" type="date" min={today()} value={f.expiresOn} onChange={(e) => set({ expiresOn: e.target.value })} className={inputClass(!!err("expiresOn"))} />
          </Field>
        ) : null}
        <Field label="Store" htmlFor="as-store" className="sm:col-span-2">
          <StoreSelect id="as-store" value={f.location} onChange={(location) => set({ location })} stores={stores} error={err("location")} />
        </Field>
        <Field label="Note (optional)" htmlFor="as-note" className="sm:col-span-2" hint="For example, where the receipt is.">
          <textarea id="as-note" rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} className={textareaClass} maxLength={300} />
        </Field>
      </div>
    </Dialog>
  );
}

const ADJUST_REASONS: StockReason[] = ["purchase", "count", "correction", "damaged", "expired"];

function AdjustDialog({ line, onClose }: { line: StockLine; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState<StockReason>("correction");
  const [amount, setAmount] = useState(1);
  const [direction, setDirection] = useState<"add" | "remove">("remove");
  const [note, setNote] = useState("");
  const dir = ADDS_STOCK.includes(reason) ? "add" : REMOVES_STOCK.includes(reason) ? "remove" : direction;
  const change = dir === "add" ? Math.abs(amount) : -Math.abs(amount);
  const save = useMgtMutation((b: AdjustStockForm) => api.mgt.adjustStock(b));
  const err = (k: string) => fieldError(save.error, k);
  const after = line.balance + (Number.isFinite(change) ? change : 0);
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Adjust ${line.item}`}
      subtitle={`${line.balance} ${line.unit} in stock now, in ${line.location}.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={!amount || after < 0}
            disabledReason={after < 0 ? `Only ${line.balance} ${line.unit} in stock` : "Enter how many"}
            onClick={() => save.mutate({ stockLineId: line.id, change, reason, note }, { onSuccess: () => (toast.show(`${line.item}: ${after} ${line.unit} in stock`), onClose()) })}
          >
            Save change
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Reason" htmlFor="ad-reason" error={err("reason")} className="sm:col-span-2">
          <select id="ad-reason" data-autofocus value={reason} onChange={(e) => setReason(e.target.value as StockReason)} className={selectClass(true)}>
            {ADJUST_REASONS.map((r) => (
              <option key={r} value={r}>
                {STOCK_REASON_LABEL[r]}
              </option>
            ))}
          </select>
        </Field>
        {reason === "correction" ? (
          <fieldset className="sm:col-span-2">
            <legend className="mb-1.5 text-sm font-bold text-ink">The count was</legend>
            <div className="flex gap-4">
              {(["remove", "add"] as const).map((d) => (
                <label key={d} className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
                  <input type="radio" name="ad-dir" checked={direction === d} onChange={() => setDirection(d)} className="size-4 accent-maroon-700" />
                  {d === "remove" ? "Too high: take some away" : "Too low: add some"}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        <Field label={dir === "add" ? `How many to add (${line.unit})` : `How many to take away (${line.unit})`} htmlFor="ad-qty" error={err("change")}>
          <input id="ad-qty" type="number" min={1} value={amount} onChange={(e) => setAmount(Math.abs(Number(e.target.value)))} className={inputClass(!!err("change"))} />
        </Field>
        <div className="self-end pb-3 text-sm text-ink">
          After this: <b className="tabular">{after < 0 ? "not enough stock" : `${after} ${line.unit}`}</b>
        </div>
        <Field label={reason === "correction" ? "What was wrong" : "Note (optional)"} htmlFor="ad-note" error={err("note")} className="sm:col-span-2">
          <textarea id="ad-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={textareaClass} maxLength={300} />
        </Field>
      </div>
    </Dialog>
  );
}

function MoveDialog({ line, onClose }: { line: StockLine; onClose: () => void }) {
  const toast = useToast();
  const stores = (useStores().data?.items ?? []).filter((x) => x.active && x.name !== line.location);
  const [to, setTo] = useState("");
  const save = useMgtMutation((v: string) => api.mgt.moveStock(line.id, v));
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Move ${line.item}`}
      subtitle={`Now in ${line.location}.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!to} disabledReason="Choose a store" loading={save.isPending} onClick={() => save.mutate(to, { onSuccess: () => (toast.show(`${line.item} moved to ${to}`), onClose()) })}>
            Move
          </Button>
        </>
      }
    >
      <div className="p-5 sm:p-6">
        <Field label="Move to" htmlFor="mv-to" error={fieldError(save.error, "location")}>
          <StoreSelect id="mv-to" value={to} onChange={setTo} stores={stores} />
        </Field>
      </div>
    </Dialog>
  );
}

function GiveOutDialog({ lines, line, onClose }: { lines: StockLine[]; line: StockLine | null; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<DistributionForm>({ stockLineId: line?.id ?? "", quantity: 1, recipient: "", programme: "", on: today() });
  const save = useMgtMutation((b: DistributionForm) => api.mgt.distribute(b));
  const err = (k: string) => fieldError(save.error, k);
  const picked = lines.find((l) => l.id === f.stockLineId);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Log a give-out"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate(f, { onSuccess: () => (toast.show("Give-out logged"), onClose()) })}>
            Log give-out
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="Item" htmlFor="go-item" error={err("stockLineId")} className="sm:col-span-2">
          <select id="go-item" value={f.stockLineId} onChange={(e) => setF({ ...f, stockLineId: e.target.value })} className={selectClass(!!f.stockLineId)}>
            <option value="">Choose</option>
            {lines
              .filter((l) => l.balance > 0)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.item} ({l.balance} {l.unit} left)
                </option>
              ))}
          </select>
        </Field>
        <Field label={`How many${picked ? ` ${picked.unit}` : ""}`} htmlFor="go-qty" error={err("quantity")}>
          <input id="go-qty" type="number" min={1} max={picked?.balance} value={f.quantity} onChange={(e) => setF({ ...f, quantity: Number(e.target.value) })} className={inputClass(!!err("quantity"))} />
        </Field>
        <Field label="Date" htmlFor="go-on" error={err("on")}>
          <input id="go-on" type="date" value={f.on} onChange={(e) => setF({ ...f, on: e.target.value })} className={inputClass()} />
        </Field>
        <Field label="Given to" htmlFor="go-to" error={err("recipient")} hint="A family, person or group. Keep it discreet.">
          <input id="go-to" value={f.recipient} onChange={(e) => setF({ ...f, recipient: e.target.value })} className={inputClass(!!err("recipient"))} />
        </Field>
        <Field label="Programme (optional)" htmlFor="go-prog">
          <input id="go-prog" value={f.programme} onChange={(e) => setF({ ...f, programme: e.target.value })} className={inputClass()} placeholder="e.g. Saturday food bank" />
        </Field>
      </div>
    </Dialog>
  );
}

/* --------------------------------------------------------------- give-outs */

function GiveOutsTab() {
  const stock = useStock();
  const { has } = useAuth();
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<Distribution | null>(null);
  if (stock.isError) return <ErrorBanner>{stock.error.message}</ErrorBanner>;
  if (!stock.data) return <Skeleton className="h-64 w-full" />;
  const columns: Column<Distribution>[] = [
    { id: "on", header: "Date", value: (d) => d.on, cell: (d) => dateOnly(d.on), className: "whitespace-nowrap" },
    { id: "item", header: "Item", value: (d) => d.item, cell: (d) => <span className="font-bold text-ink">{d.item}</span> },
    { id: "qty", header: "Quantity", value: (d) => d.quantity, align: "right", className: "tabular", cell: (d) => `${d.quantity} ${d.unit}` },
    { id: "to", header: "Given to", value: (d) => d.recipient, cell: (d) => d.recipient, hideBelow: "md" },
    { id: "prog", header: "Programme", value: (d) => d.programme, cell: (d) => d.programme || <span className="text-muted">None</span>, hideBelow: "lg" },
  ];
  return (
    <>
      <DataTable
        rows={stock.data.distributions}
        columns={columns}
        rowKey={(d) => d.id}
        itemLabel={["give-out", "give-outs"]}
        exportName="burden-bearers-give-outs"
        printTitle="Burden Bearers give-outs"
        numbered
        initialSort={{ id: "on", dir: "desc" }}
        actions={
          has("mgt.burden") ? (
            <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
              Log a give-out
            </Button>
          ) : null
        }
        empty={<EmptyState icon={<HandHeart />} title="No give-outs yet" />}
        rowActions={(d) => <RowAction label="View" icon={<Eye />} onClick={() => setViewing(d)} />}
      />
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.item ?? ""}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["Date", dateOnly(viewing.on)],
                ["Quantity", `${viewing.quantity} ${viewing.unit}`],
                ["Given to", viewing.recipient],
                ["Programme", viewing.programme || "None"],
                ["Logged by", viewing.by],
              ]}
            />
          </div>
        ) : null}
      </Dialog>
      {adding ? <GiveOutDialog lines={stock.data.lines} line={null} onClose={() => setAdding(false)} /> : null}
    </>
  );
}

/* ------------------------------------------------------------------ stores */

function StoresTab() {
  const list = useStores();
  const { has } = useAuth();
  const canEdit = has("mgt.burden") || has("mgt.all");
  const confirm = useConfirm();
  const toast = useToast();
  const [editing, setEditing] = useState<Store | "new" | null>(null);
  const [viewing, setViewing] = useState<Store | null>(null);
  const toggle = useMgtMutation((v: { s: Store; open: boolean }) => api.mgt.setStoreOpen(v.s.id, v.open));
  if (list.isError) return <ErrorBanner>{list.error.message}</ErrorBanner>;
  if (!list.data) return <Skeleton className="h-64 w-full" />;
  const close = async (s: Store) => {
    const ok = await confirm({ title: `Close ${s.name}?`, body: "Gifts and new stock can't go into a closed store. Its history stays, and you can open it again later.", confirmLabel: "Close store" });
    if (ok) toggle.mutate({ s, open: false }, { onSuccess: () => toast.show(`${s.name} closed`) });
  };
  const columns: Column<Store>[] = [
    { id: "name", header: "Store", value: (s) => s.name, cell: (s) => <span className="font-bold text-ink">{s.name}</span> },
    { id: "lines", header: "Items in stock", value: (s) => s.lines, align: "right", className: "tabular", cell: (s) => s.lines },
    { id: "status", header: "Status", value: (s) => (s.active ? "Open" : "Closed"), cell: (s) => <Chip tone={s.active ? "ok" : "neutral"}>{s.active ? "Open" : "Closed"}</Chip> },
    { id: "about", header: "What it holds", value: (s) => s.description, cell: (s) => s.description || <span className="text-muted">Not set</span>, hideBelow: "lg" },
  ];
  return (
    <>
      <DataTable
        rows={list.data.items}
        columns={columns}
        rowKey={(s) => s.id}
        itemLabel={["store", "stores"]}
        exportName="burden-bearers-stores"
        printTitle="Burden Bearers stores"
        numbered
        rowClassName={(s) => !s.active && "text-muted"}
        actions={
          canEdit ? (
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
              Add store
            </Button>
          ) : null
        }
        empty={<EmptyState icon={<Warehouse />} title="No stores yet">Add the places where Burden Bearers keep gifts.</EmptyState>}
        rowActions={(s) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(s)} />
            {canEdit ? (
              <>
                <RowAction label="Edit" icon={<Pencil />} onClick={() => setEditing(s)} />
                {s.active ? (
                  <RowAction label="Close store" icon={<StoreIcon />} tone="danger" onClick={() => void close(s)} disabled={s.lines > 0} disabledReason="Give out or move its stock first" />
                ) : (
                  <RowAction label="Open again" icon={<StoreIcon />} onClick={() => toggle.mutate({ s, open: true }, { onSuccess: () => toast.show(`${s.name} is open again`) })} />
                )}
              </>
            ) : null}
          </>
        )}
      />
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.name ?? ""}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["What it holds", viewing.description || "Not set"],
                ["Items in stock", String(viewing.lines)],
                ["Status", viewing.active ? "Open" : "Closed"],
                ["Added", dateOnly(viewing.createdAt)],
              ]}
            />
          </div>
        ) : null}
      </Dialog>
      {editing ? <StoreDialog store={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function StoreDialog({ store, onClose }: { store: Store | null; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(store?.name ?? "");
  const [description, setDescription] = useState(store?.description ?? "");
  const save = useMgtMutation(() => (store ? api.mgt.updateStore(store.id, { name, description }) : api.mgt.createStore({ name, description })));
  const err = (k: string) => fieldError(save.error, k);
  return (
    <Dialog
      open
      onClose={onClose}
      title={store ? `Edit ${store.name}` : "Add store"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast.show(store ? "Store saved" : `${name.trim()} added`), onClose()) })}>
            {store ? "Save store" : "Add store"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 p-5 sm:p-6">
        <Field label="Name" htmlFor="sd-name" error={err("name")} hint={store ? "Its stock moves with the new name." : undefined}>
          <input id="sd-name" data-autofocus value={name} onChange={(e) => setName(e.target.value)} className={inputClass(!!err("name"))} maxLength={60} placeholder="e.g. Youth store" />
        </Field>
        <Field label="What it holds (optional)" htmlFor="sd-desc" error={err("description")}>
          <textarea id="sd-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={textareaClass} maxLength={200} />
        </Field>
      </div>
    </Dialog>
  );
}

/* -------------------------------------------------------------------- team */

function TeamTab() {
  const team = useBurdenTeam();
  const confirm = useConfirm();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<BurdenMember | null>(null);
  const active = useMgtMutation((v: { m: BurdenMember; on: boolean }) => api.mgt.setTeamActive(v.m.userId, v.on));
  const remove = useMgtMutation((m: BurdenMember) => api.mgt.removeTeamMember(m.userId));
  if (team.isError) return <ErrorBanner>{team.error.message}</ErrorBanner>;
  if (!team.data) return <Skeleton className="h-64 w-full" />;
  const d = team.data;
  const onDeactivate = async (m: BurdenMember) => {
    const ok = await confirm({ title: `Deactivate ${m.fullName}?`, body: "They stop seeing Burden Bearers at once. What they logged stays. You can reactivate them later.", confirmLabel: "Deactivate" });
    if (ok) active.mutate({ m, on: false }, { onSuccess: () => toast.show(`${m.fullName} deactivated`) });
  };
  const onRemove = async (m: BurdenMember) => {
    const ok = await confirm({ title: `Remove ${m.fullName} from the team?`, body: "They lose access to Burden Bearers. Their name stays on the give-outs they logged.", confirmLabel: "Remove from team" });
    if (ok) remove.mutate(m, { onSuccess: () => toast.show(`${m.fullName} removed from the team`) });
  };
  const columns: Column<BurdenMember>[] = [
    {
      id: "name",
      header: "Name",
      value: (m) => m.fullName,
      cell: (m) => (
        <span className="block leading-tight">
          <span className="block font-bold text-ink">{m.fullName}</span>
          <span className="text-xs text-muted">{m.jobTitle ?? m.email}</span>
        </span>
      ),
    },
    { id: "status", header: "Status", value: (m) => (m.active ? "Active" : "Deactivated"), cell: (m) => <Chip tone={m.active ? "ok" : "neutral"}>{m.active ? "Active" : "Deactivated"}</Chip> },
    { id: "giveouts", header: "Give-outs logged", value: (m) => m.giveOuts, align: "right", className: "tabular", cell: (m) => m.giveOuts, hideBelow: "md" },
    { id: "added", header: "On the team since", value: (m) => m.addedAt, cell: (m) => dateOnly(m.addedAt), hideBelow: "lg", className: "whitespace-nowrap" },
  ];
  return (
    <>
      <DataTable
        rows={d.items}
        columns={columns}
        rowKey={(m) => m.userId}
        itemLabel={["member", "members"]}
        exportName="burden-bearers-team"
        printTitle="Burden Bearers team"
        numbered
        rowClassName={(m) => !m.active && "text-muted"}
        note={d.canManage ? "Team members see gifts, stock and give-outs, record gifts, accept or decline them, and manage the stores." : "The Super Admin or Church Admin adds and removes team members."}
        actions={
          d.canManage ? (
            <Button icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>
              Add team member
            </Button>
          ) : null
        }
        empty={<EmptyState icon={<UserPlus />} title="No one on the team yet">Add the people who run Burden Bearers.</EmptyState>}
        rowActions={(m) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(m)} />
            {d.canManage ? (
              <>
                {m.active ? (
                  <RowAction label="Deactivate" icon={<UserX />} tone="danger" onClick={() => void onDeactivate(m)} />
                ) : (
                  <RowAction label="Reactivate" icon={<UserCheck />} onClick={() => active.mutate({ m, on: true }, { onSuccess: () => toast.show(`${m.fullName} reactivated`) })} />
                )}
                <RowAction label="Remove from team" icon={<Trash2 />} tone="danger" onClick={() => void onRemove(m)} />
              </>
            ) : null}
          </>
        )}
      />
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.fullName ?? ""}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["Email", viewing.email],
                ["Job title", viewing.jobTitle ?? "Not set"],
                ["Status", viewing.active ? "Active" : "Deactivated"],
                ["Give-outs logged", String(viewing.giveOuts)],
                ["On the team since", dateOnly(viewing.addedAt)],
                ["Added by", viewing.addedBy ?? "Not recorded"],
              ]}
            />
          </div>
        ) : null}
      </Dialog>
      {adding ? <AddMemberDialog candidates={d.candidates} onClose={() => setAdding(false)} /> : null}
    </>
  );
}

function AddMemberDialog({ candidates, onClose }: { candidates: { id: string; fullName: string; email: string }[]; onClose: () => void }) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [userId, setUserId] = useState("");
  const add = useMgtMutation((id: string) => api.mgt.addTeamMember(id));
  const needle = q.trim().toLowerCase();
  const shown = candidates.filter((c) => !needle || `${c.fullName} ${c.email}`.toLowerCase().includes(needle)).slice(0, 50);
  const picked = candidates.find((c) => c.id === userId);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Add team member"
      subtitle="Anyone with a TKP Hub account."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!userId} disabledReason="Choose someone" loading={add.isPending} onClick={() => add.mutate(userId, { onSuccess: () => (toast.show(`${picked?.fullName} added to the team`), onClose()) })}>
            Add to team
          </Button>
        </>
      }
    >
      <div className="space-y-3 p-5 sm:p-6">
        <Field label="Find someone" htmlFor="tm-q" error={fieldError(add.error, "userId")}>
          <input id="tm-q" data-autofocus type="search" value={q} onChange={(e) => setQ(e.target.value)} className={inputClass()} placeholder="Name or email" />
        </Field>
        <ul role="listbox" aria-label="People" className="max-h-72 divide-y divide-line overflow-y-auto rounded-2xl border border-line">
          {shown.length ? (
            shown.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={userId === c.id}
                  onClick={() => setUserId(c.id)}
                  className={userId === c.id ? "flex w-full items-center justify-between gap-3 bg-maroon-100 px-3 py-2.5 text-left" : "flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-cream-100"}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-ink">{c.fullName}</span>
                    <span className="block truncate text-xs text-muted">{c.email}</span>
                  </span>
                  {userId === c.id ? <Chip tone="ok">Chosen</Chip> : null}
                </button>
              </li>
            ))
          ) : (
            <li className="px-3 py-6 text-center text-sm text-muted">No one matches.</li>
          )}
        </ul>
      </div>
    </Dialog>
  );
}
