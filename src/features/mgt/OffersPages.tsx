import { AlertTriangle, ArrowRightLeft, Check, Eye, HandHeart, MessageCircleQuestion, PackageCheck, PackageOpen, Plus, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/auth";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { fieldError, useDepartments } from "@/features/people/people-queries";
import { PillTabs, dateOnly } from "@/features/people/parts";
import { api } from "@/lib/api";
import { formatStamp } from "@/lib/time";
import { AuditTab, TransferDialog, TransfersTab } from "./AssetExtras";
import { useAssets, useAudits, useMgtMutation, useOffers, useStock, useTransfers } from "./mgt-queries";
import { CATEGORY_LABEL, CONDITION_LABEL, DESTINATION_LABEL, STOCK_LOCATIONS, type Asset, type Destination, type Distribution, type DistributionForm, type Offer, type StockLine } from "./mgt-types";
import { OfferStatusChip, offerDetails, textareaClass } from "./parts";

/**
 * Management 360 §8.3–8.4: the three places a gift can go. Each reviews its
 * offers (accept, ask a question, decline) and marks them received.
 * Burden Bearers then keep stock and log give-outs; durable items become
 * entries in the Asset Register.
 */

/* ------------------------------------------------------------ offers table */

function OffersTable({ destination }: { destination: Destination }) {
  const list = useOffers({ destination });
  const [viewing, setViewing] = useState<Offer | null>(null);
  const [reviewing, setReviewing] = useState<{ offer: Offer; action: "ask" | "decline" | "receive" } | null>(null);
  const toast = useToast();
  const accept = useMgtMutation((id: string) => api.mgt.review(id, { action: "accept" }));

  if (list.isError) return <ErrorBanner>{list.error.message}</ErrorBanner>;
  if (!list.data) return <Skeleton className="h-64 w-full" />;

  const columns: Column<Offer>[] = [
    { id: "ref", header: "Ref", value: (o) => o.ref, cell: (o) => o.ref, className: "tabular whitespace-nowrap", hideBelow: "lg" },
    {
      id: "item",
      header: "Gift",
      value: (o) => o.item,
      cell: (o) => (
        <span className="min-w-0">
          <span className="block font-bold text-ink">{o.item}</span>
          <span className="block text-xs text-muted">
            {o.quantity} {o.unit} · {CATEGORY_LABEL[o.category]}
          </span>
        </span>
      ),
    },
    { id: "donor", header: "From", value: (o) => o.donor, cell: (o) => (o.anonymous ? <Chip>{o.donor}</Chip> : o.donor), hideBelow: "md" },
    ...(destination === "pastoral" ? [{ id: "for", header: "For", value: (o: Offer) => o.forPastor ?? "", cell: (o: Offer) => o.forPastor ?? "Any pastor", hideBelow: "lg" as const }] : []),
    { id: "date", header: "Offered", value: (o) => o.createdAt, cell: (o) => dateOnly(o.createdAt), hideBelow: "lg", className: "whitespace-nowrap" },
    { id: "status", header: "Status", value: (o) => o.status, cell: (o) => <OfferStatusChip status={o.status} /> },
  ];

  const open = (o: Offer) => o.status === "offered" || o.status === "question";
  return (
    <>
      <DataTable
        rows={list.data.items}
        columns={columns}
        rowKey={(o) => o.id}
        itemLabel={["gift", "gifts"]}
        searchPlaceholder="Search gifts or donors"
        exportName={`${destination}-offers`}
        printTitle={`${DESTINATION_LABEL[destination]}: gifts offered`}
        numbered
        initialSort={{ id: "date", dir: "desc" }}
        empty={<EmptyState icon={<HandHeart />} title="No gifts yet">Gifts offered through Give an Item land here.</EmptyState>}
        rowActions={(o) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(o)} />
            {open(o) ? (
              <>
                <RowAction label="Accept" icon={<Check />} tone="primary" onClick={() => accept.mutate(o.id, { onSuccess: () => toast.show(`${o.item} accepted`) })} />
                <RowAction label="Ask the giver a question" icon={<MessageCircleQuestion />} onClick={() => setReviewing({ offer: o, action: "ask" })} disabled={o.status === "question"} disabledReason="Waiting for their answer" />
                <RowAction label="Decline" icon={<X />} tone="danger" onClick={() => setReviewing({ offer: o, action: "decline" })} />
              </>
            ) : o.status === "accepted" ? (
              <RowAction label="Mark received" icon={<PackageCheck />} tone="primary" onClick={() => setReviewing({ offer: o, action: "receive" })} />
            ) : null}
          </>
        )}
      />
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.item ?? ""} meta={viewing ? <div className="mt-1.5"><OfferStatusChip status={viewing.status} /></div> : null}>
        {viewing ? <div className="p-5 sm:p-6"><DetailList items={offerDetails(viewing)} /></div> : null}
      </Dialog>
      {reviewing ? <ReviewDialog {...reviewing} onClose={() => setReviewing(null)} /> : null}
    </>
  );
}

function ReviewDialog({ offer, action, onClose }: { offer: Offer; action: "ask" | "decline" | "receive"; onClose: () => void }) {
  const toast = useToast();
  const depts = useDepartments(offer.destination === "assets");
  const [text, setText] = useState("");
  const [location, setLocation] = useState(offer.destination === "assets" ? "Main hall store" : offer.category === "food" ? "Kitchen pantry" : "Welfare store");
  const [departmentId, setDepartmentId] = useState<string | null>(null);
  const [fundingSource, setFundingSource] = useState("Donation");
  const [maintainedBy, setMaintainedBy] = useState("");
  const save = useMgtMutation(() =>
    api.mgt.review(offer.id, action === "ask" ? { action, question: text } : action === "decline" ? { action, reason: text } : { action, location, departmentId, fundingSource, maintainedBy }),
  );
  const err = (k: string) => fieldError(save.error, k);
  const title = action === "ask" ? "Ask the giver a question" : action === "decline" ? `Decline ${offer.item}?` : `Mark ${offer.item} received`;
  const button = action === "ask" ? "Send question" : action === "decline" ? "Decline gift" : offer.destination === "assets" ? "Add to the Asset Register" : offer.destination === "burden" ? "Add to stock" : "Mark received";
  const done = action === "ask" ? "Question sent" : action === "decline" ? "Gift declined. The giver has been told." : `${offer.item} received`;
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant={action === "decline" ? "danger" : "primary"} disabled={action !== "receive" && !text.trim()} loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => (toast.show(done), onClose()) })}>
            {button}
          </Button>
        </>
      }
    >
      <div className="space-y-4 p-5 sm:p-6">
        <p className="text-sm text-muted">
          {offer.quantity} {offer.unit} of {offer.item}, from {offer.donor}.
        </p>
        {action === "ask" ? (
          <Field label="Your question" htmlFor="r-q" error={err("question")} hint="The giver sees it in My Donations and gets a notification.">
            <textarea id="r-q" data-autofocus rows={3} value={text} onChange={(e) => setText(e.target.value)} className={textareaClass} />
          </Field>
        ) : action === "decline" ? (
          <Field label="Why can't we take it?" htmlFor="r-why" error={err("reason")} hint="The giver sees this, so keep it kind.">
            <textarea id="r-why" data-autofocus rows={3} value={text} onChange={(e) => setText(e.target.value)} className={textareaClass} />
          </Field>
        ) : offer.destination === "pastoral" ? (
          <p className="text-sm text-ink">The gift is logged as received and the giver is thanked.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={offer.destination === "assets" ? "Where it's kept" : "Store"} htmlFor="r-loc">
              {offer.destination === "burden" ? (
                <select id="r-loc" value={location} onChange={(e) => setLocation(e.target.value)} className={selectClass()}>
                  {STOCK_LOCATIONS.map((l) => (
                    <option key={l}>{l}</option>
                  ))}
                </select>
              ) : (
                <input id="r-loc" value={location} onChange={(e) => setLocation(e.target.value)} className={inputClass()} />
              )}
            </Field>
            {offer.destination === "assets" ? (
              <>
                <Field label="Department" htmlFor="r-dept">
                  <select id="r-dept" value={departmentId ?? ""} onChange={(e) => setDepartmentId(e.target.value || null)} className={selectClass(!!departmentId)}>
                    <option value="">None</option>
                    {(depts.data?.items ?? []).filter((d) => d.status === "active").map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Funding source" htmlFor="r-fund">
                  <input id="r-fund" value={fundingSource} onChange={(e) => setFundingSource(e.target.value)} className={inputClass()} />
                </Field>
                <Field label="Looked after by" htmlFor="r-maint">
                  <input id="r-maint" value={maintainedBy} onChange={(e) => setMaintainedBy(e.target.value)} className={inputClass()} placeholder="e.g. Facilities" />
                </Field>
              </>
            ) : null}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/* ---------------------------------------------------------- Burden Bearers */

export function BurdenPage({ tab }: { tab: "offers" | "stock" | "giveouts" }) {
  const stock = useStock();
  const soon = stock.data?.lines.filter((l) => l.expiringSoon && l.balance > 0).length ?? 0;
  return (
    <div className="space-y-5">
      <PageHeader title="Burden Bearers" />
      <PillTabs
        label="Burden Bearers"
        tabs={[
          { to: "/mgt/burden", label: "Gifts offered", end: true },
          { to: "/mgt/burden/stock", label: "Stock", count: soon || null },
          { to: "/mgt/burden/give-outs", label: "Give-outs" },
        ]}
      />
      {tab === "offers" ? <OffersTable destination="burden" /> : tab === "stock" ? <StockTab /> : <GiveOutsTab />}
    </div>
  );
}

function StockTab() {
  const stock = useStock();
  const { has } = useAuth();
  const [giving, setGiving] = useState<StockLine | null>(null);
  const [viewing, setViewing] = useState<StockLine | null>(null);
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
      cell: (l) => (l.expiresOn ? <span className="flex items-center gap-1.5 whitespace-nowrap">{dateOnly(l.expiresOn)}{l.expired ? <Chip tone="crit">Expired</Chip> : l.expiringSoon ? <Chip tone="warn">Soon</Chip> : null}</span> : <span className="text-muted">None</span>),
    },
  ];
  return (
    <div className="space-y-4">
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
        rows={stock.data.lines}
        columns={columns}
        rowKey={(l) => l.id}
        itemLabel={["line", "lines"]}
        exportName="burden-bearers-stock"
        printTitle="Burden Bearers stock"
        numbered
        rowClassName={(l) => l.balance === 0 && "text-muted"}
        empty={<EmptyState icon={<PackageOpen />} title="Nothing in stock" />}
        rowActions={(l) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(l)} />
            {has("mgt.burden") ? <RowAction label="Log a give-out" icon={<HandHeart />} tone="primary" onClick={() => setGiving(l)} disabled={l.balance === 0} disabledReason="None left" /> : null}
          </>
        )}
      />
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.item ?? ""}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["Category", CATEGORY_LABEL[viewing.category]],
                ["Received", `${viewing.received} ${viewing.unit}`],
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
    </div>
  );
}

function GiveOutDialog({ lines, line, onClose }: { lines: StockLine[]; line: StockLine | null; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<DistributionForm>({ stockLineId: line?.id ?? "", quantity: 1, recipient: "", programme: "", on: new Date().toISOString().slice(0, 10) });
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
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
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
            {lines.filter((l) => l.balance > 0).map((l) => (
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
        actions={has("mgt.burden") ? <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Log a give-out</Button> : null}
        empty={<EmptyState icon={<HandHeart />} title="No give-outs yet" />}
        rowActions={(d) => <RowAction label="View" icon={<Eye />} onClick={() => setViewing(d)} />}
      />
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.item ?? ""}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList items={[["Date", dateOnly(viewing.on)], ["Quantity", `${viewing.quantity} ${viewing.unit}`], ["Given to", viewing.recipient], ["Programme", viewing.programme || "None"], ["Logged by", viewing.by]]} />
          </div>
        ) : null}
      </Dialog>
      {adding ? <GiveOutDialog lines={stock.data.lines} line={null} onClose={() => setAdding(false)} /> : null}
    </>
  );
}

/* ------------------------------------------------------------ Pastoral Care */

export function PastoralPage() {
  return (
    <div className="space-y-5">
      <PageHeader title="Pastoral Care" />
      <OffersTable destination="pastoral" />
    </div>
  );
}

/* ----------------------------------------------------------- Asset Register */

export function AssetsPage({ tab }: { tab: "register" | "transfers" | "audit" | "intake" }) {
  const { has } = useAuth();
  const admin = has("mgt.assets") || has("mgt.all");
  const pending = useTransfers().data?.items.filter((t) => t.canDecide).length ?? 0;
  const audit = useAudits({ enabled: admin }).data?.current;
  return (
    <div className="space-y-5">
      <PageHeader title="Asset Register" />
      <PillTabs
        label="Asset Register"
        tabs={[
          { to: "/mgt/assets", label: "Assets", end: true },
          { to: "/mgt/assets/transfers", label: "Transfers", count: pending || null },
          ...(admin
            ? [
                { to: "/mgt/assets/audit", label: audit?.overdue ? "Asset check (overdue)" : "Asset check", count: audit ? audit.total - audit.done || null : null },
                { to: "/mgt/assets/intake", label: "Gifts offered" },
              ]
            : []),
        ]}
      />
      {tab === "intake" ? <OffersTable destination="assets" /> : tab === "transfers" ? <TransfersTab /> : tab === "audit" ? <AuditTab /> : <AssetsTab />}
    </div>
  );
}

function AssetsTab() {
  const list = useAssets();
  const [viewing, setViewing] = useState<Asset | null>(null);
  const [moving, setMoving] = useState<Asset | null>(null);
  if (list.isError) return <ErrorBanner>{list.error.message}</ErrorBanner>;
  if (!list.data) return <Skeleton className="h-64 w-full" />;
  const columns: Column<Asset>[] = [
    { id: "tag", header: "Tag", value: (a) => a.tag, cell: (a) => a.tag, className: "tabular whitespace-nowrap" },
    { id: "name", header: "Asset", value: (a) => a.name, cell: (a) => <span className="font-bold text-ink">{a.name}</span> },
    { id: "loc", header: "Location", value: (a) => a.location, cell: (a) => a.location, hideBelow: "md" },
    { id: "dept", header: "Department", value: (a) => a.departmentName ?? "", cell: (a) => a.departmentName ?? <span className="text-muted">None</span>, hideBelow: "lg" },
    { id: "cond", header: "Condition", value: (a) => CONDITION_LABEL[a.condition], cell: (a) => CONDITION_LABEL[a.condition], hideBelow: "lg" },
  ];
  return (
    <>
      <DataTable
        rows={list.data.items}
        columns={columns}
        rowKey={(a) => a.id}
        itemLabel={["asset", "assets"]}
        searchPlaceholder="Search tag, name or location"
        exportName="tkp-assets"
        printTitle="Asset Register"
        numbered
        empty={<EmptyState icon={<PackageOpen />} title="No assets yet">Durable gifts you receive are added here.</EmptyState>}
        rowActions={(a) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(a)} />
            <RowAction label="Move to another department or place" icon={<ArrowRightLeft />} onClick={() => setMoving(a)} />
          </>
        )}
      />
      {moving ? <TransferDialog asset={moving} assets={list.data.items} onClose={() => setMoving(null)} /> : null}
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.name ?? ""}>
        {viewing ? (
          <div className="p-5 sm:p-6">
            <DetailList
              items={[
                ["Tag", viewing.tag],
                ["Category", CATEGORY_LABEL[viewing.category]],
                ["Condition", CONDITION_LABEL[viewing.condition]],
                ["Location", viewing.location],
                ["Department", viewing.departmentName ?? "None"],
                ["Funding source", viewing.fundingSource],
                ["Looked after by", viewing.maintainedBy || "Not set"],
                ["Acquired", dateOnly(viewing.acquiredOn)],
                ["From gift", viewing.fromOffer ?? "No"],
                ["Incidents", String(viewing.incidents)],
              ]}
            />
          </div>
        ) : null}
      </Dialog>
    </>
  );
}
