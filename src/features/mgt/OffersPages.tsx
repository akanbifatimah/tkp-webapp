import { ArrowRightLeft, Check, Eye, HandHeart, MessageCircleQuestion, PackageCheck, PackageOpen, Plus, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/auth";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { fieldError, useDepartments } from "@/features/people/people-queries";
import { PillTabs, dateOnly } from "@/features/people/parts";
import { api } from "@/lib/api";
import { AuditTab, TransferDialog, TransfersTab } from "./AssetExtras";
import { useAssets, useAudits, useMgtMutation, useOffers, useStores, useTransfers } from "./mgt-queries";
import { CATEGORY_LABEL, CONDITION_LABEL, DESTINATION_LABEL, type Asset, type Destination, type Offer, type Store } from "./mgt-types";
import { OfferStatusChip, offerDetails, textareaClass } from "./parts";

/**
 * Management 360 §8.3–8.4: the three places a gift can go. Each reviews its
 * offers (accept, ask a question, decline) and marks them received.
 * Burden Bearers (now under Go, BurdenPages.tsx) then keep stock and log
 * give-outs; Pastoral Care is under Care; durable items become entries in the
 * Asset Register.
 */

/* ------------------------------------------------------------ offers table */

export function OffersTable({ destination, actions }: { destination: Destination; actions?: React.ReactNode }) {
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
    {
      id: "donor",
      header: "From",
      value: (o) => o.donor,
      cell: (o) => (
        <span className="flex flex-wrap items-center gap-1.5">
          {o.anonymous ? <Chip>{o.donor}</Chip> : o.donor}
          {o.walkIn ? <Chip tone="gold">Walk-in</Chip> : null}
        </span>
      ),
      hideBelow: "md",
    },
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
        actions={actions}
        empty={<EmptyState icon={<HandHeart />} title="No gifts yet">Gifts offered in the TKP Hub app land here.</EmptyState>}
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
  const stores = useStores();
  const openStores = (stores.data?.items ?? []).filter((x) => x.active);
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
            <Field label={offer.destination === "assets" ? "Where it's kept" : "Store"} htmlFor="r-loc" error={offer.destination === "burden" ? undefined : err("location")} className={offer.destination === "burden" ? "sm:col-span-2" : undefined}>
              {offer.destination === "burden" ? (
                <StoreSelect id="r-loc" value={location} onChange={setLocation} stores={openStores} error={err("location")} />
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

/* ------------------------------------------------------- store picker */

/** The open stores, with "+ Add store" to make a new one without leaving the form. */
export function StoreSelect({ id, value, onChange, stores, error }: { id: string; value: string; onChange: (v: string) => void; stores: Store[]; error?: string }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const toast = useToast();
  const create = useMgtMutation((n: string) => api.mgt.createStore({ name: n, description: "" }));
  const nameErr = fieldError(create.error, "name");
  const known = stores.some((x) => x.name === value);
  return (
    <div className="space-y-2">
      {adding ? (
        <div className="space-y-1.5">
          <div className="flex gap-2">
            <input
              id={id}
              data-autofocus
              value={name}
              maxLength={60}
              placeholder="New store name"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.preventDefault(), name.trim() && create.mutate(name.trim(), { onSuccess: (r) => (onChange(r.store.name), setAdding(false), setName(""), toast.show(`${r.store.name} added`)) }));
              }}
              className={inputClass(!!nameErr)}
            />
            <Button
              size="sm"
              className="h-11"
              disabled={!name.trim()}
              disabledReason="Type the store's name"
              loading={create.isPending}
              onClick={() => create.mutate(name.trim(), { onSuccess: (r) => (onChange(r.store.name), setAdding(false), setName(""), toast.show(`${r.store.name} added`)) })}
            >
              Add store
            </Button>
            <Button size="sm" variant="ghost" className="h-11" onClick={() => (setAdding(false), setName(""))}>
              Cancel
            </Button>
          </div>
          {nameErr ? (
            <p role="alert" className="text-xs font-bold text-crit">
              {nameErr}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="flex gap-2">
          <select id={id} value={known ? value : ""} onChange={(e) => onChange(e.target.value)} className={selectClass(known)}>
            <option value="">Choose a store</option>
            {stores.map((x) => (
              <option key={x.id} value={x.name}>
                {x.name}
              </option>
            ))}
          </select>
          <Button size="sm" variant="ghost" className="h-11 shrink-0" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
            Add store
          </Button>
        </div>
      )}
      {error ? (
        <p role="alert" className="text-xs font-bold text-crit">
          {error}
        </p>
      ) : null}
    </div>
  );
}
