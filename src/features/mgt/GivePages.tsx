import { Eye, FileText, Gift, MessageCircleQuestion, Send } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { fieldError } from "@/features/people/people-queries";
import { dateOnly } from "@/features/people/parts";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAuth } from "@/features/auth/auth";
import { useChurch, useMgtMutation, useMyOffers } from "./mgt-queries";
import { giftFromOffer, printStatement } from "./statement";
import { CATEGORY_GROUPS, CATEGORY_LABEL, CONDITION_LABEL, DESTINATION_LABEL, DESTINATION_OF, PASTORS, type Condition, type Offer, type OfferForm } from "./mgt-types";
import { OfferStatusChip, offerDetails } from "./parts";

/**
 * Give an Item (Management 360 PRD §8.4). A worker offers something; the
 * category decides where it goes: Pastoral Care, Burden Bearers or the
 * Asset Register. Anonymous gifts hide the giver from everyone but the
 * Super Admin.
 */
const blank: OfferForm = { category: "food", item: "", description: "", quantity: 1, unit: "items", condition: "new", expiresOn: "", anonymous: false, forPastor: "", message: "" };

export function GiveItemPage() {
  const toast = useToast();
  const [f, setF] = useState<OfferForm>(blank);
  const [sent, setSent] = useState<Offer | null>(null);
  const give = useMgtMutation((b: OfferForm) => api.give.offer(b));
  const set = <K extends keyof OfferForm>(k: K, v: OfferForm[K]) => setF((p) => ({ ...p, [k]: v }));
  const err = (k: string) => fieldError(give.error, k);
  const dest = DESTINATION_OF[f.category];

  if (sent)
    return (
      <div className="max-w-2xl space-y-5">
        <PageHeader title="Thank you" />
        <Card className="space-y-3">
          <p className="text-sm text-ink">
            Your gift <b>{sent.item}</b> ({sent.ref}) has gone to <b>{DESTINATION_LABEL[sent.destination]}</b>. They'll review it and let you know what happens next.
          </p>
          {sent.anonymous ? <p className="text-sm text-muted">You gave anonymously: the team sees “Anonymous donor”.</p> : null}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button onClick={() => (setSent(null), setF(blank))}>Give something else</Button>
            <Link to="/give/mine" className="flex h-10 items-center rounded-xl border border-line bg-white px-4 text-sm font-bold text-ink hover:bg-cream-50">
              See my donations
            </Link>
          </div>
        </Card>
      </div>
    );

  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader title="Give an Item" />
      <Card className="space-y-5">
        <fieldset>
          <legend className="mb-2 text-sm font-bold text-ink">What are you giving?</legend>
          <div className="space-y-4">
            {CATEGORY_GROUPS.map((g) => (
              <div key={g.label}>
                <p className="text-xs font-bold tracking-wide text-muted uppercase">
                  {g.label} <span className="font-semibold tracking-normal normal-case">· {g.hint}</span>
                </p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {g.categories.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={f.category === c}
                      onClick={() => set("category", c)}
                      className={cn("rounded-full px-3.5 py-2 text-sm font-bold ring-1", f.category === c ? "bg-maroon-700 text-cream-50 ring-maroon-700" : "bg-white text-ink ring-line hover:bg-cream-100")}
                    >
                      {CATEGORY_LABEL[c]}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </fieldset>
        <p className="rounded-xl bg-gold-100/60 px-3.5 py-2.5 text-sm text-ink">
          This goes to <b>{DESTINATION_LABEL[dest]}</b>.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Item" htmlFor="g-item" error={err("item")} className="sm:col-span-2">
            <input id="g-item" value={f.item} onChange={(e) => set("item", e.target.value)} className={inputClass(!!err("item"))} placeholder={f.category === "food" ? "e.g. Bags of rice" : "e.g. Office chairs"} />
          </Field>
          <Field label="Quantity" htmlFor="g-qty" error={err("quantity")}>
            <input id="g-qty" type="number" min={1} value={f.quantity} onChange={(e) => set("quantity", Number(e.target.value))} className={inputClass(!!err("quantity"))} />
          </Field>
          <Field label="Unit" htmlFor="g-unit">
            <input id="g-unit" value={f.unit} onChange={(e) => set("unit", e.target.value)} className={inputClass()} placeholder="items, bags, boxes" />
          </Field>
          <Field label="Condition" htmlFor="g-cond">
            <select id="g-cond" value={f.condition} onChange={(e) => set("condition", e.target.value as Condition)} className={selectClass()}>
              {(Object.keys(CONDITION_LABEL) as Condition[]).map((c) => (
                <option key={c} value={c}>
                  {CONDITION_LABEL[c]}
                </option>
              ))}
            </select>
          </Field>
          {f.category === "food" ? (
            <Field label="Best before" htmlFor="g-exp" error={err("expiresOn")}>
              <input id="g-exp" type="date" value={f.expiresOn} onChange={(e) => set("expiresOn", e.target.value)} className={inputClass(!!err("expiresOn"))} />
            </Field>
          ) : null}
          {f.category === "pastoral" ? (
            <Field label="Which pastor?" htmlFor="g-pastor" error={err("forPastor")}>
              <select id="g-pastor" value={f.forPastor} onChange={(e) => set("forPastor", e.target.value)} className={selectClass(!!f.forPastor)}>
                <option value="">Choose</option>
                {PASTORS.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </Field>
          ) : null}
          <Field label="Description (optional)" htmlFor="g-desc" className="sm:col-span-2">
            <textarea id="g-desc" rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} className="w-full rounded-xl border border-line bg-white p-3 text-sm" />
          </Field>
          <Field label="A message (optional)" htmlFor="g-msg" className="sm:col-span-2">
            <input id="g-msg" value={f.message} onChange={(e) => set("message", e.target.value)} className={inputClass()} />
          </Field>
        </div>
        <label className="flex items-start gap-2.5 text-sm text-ink">
          <input type="checkbox" checked={f.anonymous} onChange={(e) => set("anonymous", e.target.checked)} className="mt-0.5 size-4 accent-maroon-700" />
          <span>
            Give anonymously
            <span className="block text-xs text-muted">The team sees “Anonymous donor”. Only the Super Admin can see who you are, for church records.</span>
          </span>
        </label>
        <div className="flex justify-end">
          <Button icon={<Send className="size-4" />} loading={give.isPending} onClick={() => give.mutate(f, { onSuccess: (o) => (toast.show("Thank you for your gift"), setSent(o)) })}>
            Offer this gift
          </Button>
        </div>
      </Card>
    </div>
  );
}

/* ----------------------------------------------------------- my donations */

export function MyDonationsPage() {
  const list = useMyOffers();
  const { member } = useAuth();
  const church = useChurch();
  const received = (list.data?.items ?? []).filter((o) => o.status === "received" && o.receivedAt);
  const years = [...new Set(received.map((o) => Number(o.receivedAt!.slice(0, 4))))].sort((a, b) => b - a);
  const statement = (year: number) =>
    printStatement({ church, donor: member?.fullName ?? "", email: member?.email ?? "", year, gifts: received.filter((o) => o.receivedAt!.startsWith(String(year))).map(giftFromOffer) });
  const [viewing, setViewing] = useState<Offer | null>(null);
  const [answering, setAnswering] = useState<Offer | null>(null);
  const columns: Column<Offer>[] = [
    { id: "ref", header: "Ref", value: (o) => o.ref, cell: (o) => o.ref, className: "tabular whitespace-nowrap", hideBelow: "md" },
    { id: "item", header: "Item", value: (o) => o.item, cell: (o) => <span className="font-bold text-ink">{o.item}</span> },
    { id: "to", header: "Went to", value: (o) => DESTINATION_LABEL[o.destination], cell: (o) => DESTINATION_LABEL[o.destination], hideBelow: "lg" },
    { id: "given", header: "Offered", value: (o) => o.createdAt, cell: (o) => dateOnly(o.createdAt), hideBelow: "md", className: "whitespace-nowrap" },
    { id: "status", header: "Status", value: (o) => o.status, cell: (o) => <OfferStatusChip status={o.status} /> },
  ];
  return (
    <div className="space-y-5">
      <PageHeader
        title="My Donations"
        actions={
          <>
          {years.map((y) => (
            <Button key={y} variant="ghost" icon={<FileText className="size-4" />} onClick={() => statement(y)}>
              {y} statement
            </Button>
          ))}
          <Link to="/give" className="flex h-10 items-center gap-2 rounded-xl bg-maroon-700 px-4 text-sm font-bold text-cream-50 hover:bg-maroon-600">
            <Gift className="size-4" /> Give an Item
          </Link>
          </>
        }
      />
      {list.isError ? <ErrorBanner>{list.error.message}</ErrorBanner> : null}
      {!list.data ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <DataTable
          rows={list.data.items}
          columns={columns}
          rowKey={(o) => o.id}
          itemLabel={["gift", "gifts"]}
          exportName="my-donations"
          printTitle="My donations"
          numbered
          empty={<EmptyState icon={<Gift />} title="No gifts yet">What you give shows here, with what happened to it.</EmptyState>}
          rowActions={(o) => (
            <>
              <RowAction label="View" icon={<Eye />} onClick={() => setViewing(o)} />
              {o.status === "received" ? <RowAction label="Download receipt" icon={<FileText />} onClick={() => printStatement({ church, donor: member?.fullName ?? "", email: member?.email ?? "", year: null, gifts: [giftFromOffer(o)], single: true })} /> : null}
              {o.status === "question" ? <RowAction label="Answer their question" icon={<MessageCircleQuestion />} tone="primary" onClick={() => setAnswering(o)} /> : null}
            </>
          )}
        />
      )}
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.item ?? ""} meta={viewing ? <div className="mt-1.5"><OfferStatusChip status={viewing.status} /></div> : null}>
        {viewing ? <div className="p-5 sm:p-6"><DetailList items={offerDetails(viewing)} /></div> : null}
      </Dialog>
      {answering ? <AnswerDialog offer={answering} onClose={() => setAnswering(null)} /> : null}
    </div>
  );
}

function AnswerDialog({ offer, onClose }: { offer: Offer; onClose: () => void }) {
  const toast = useToast();
  const [answer, setAnswer] = useState("");
  const send = useMgtMutation((a: string) => api.give.answer(offer.id, a));
  return (
    <Dialog
      open
      onClose={onClose}
      title="Answer their question"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!answer.trim()} loading={send.isPending} onClick={() => send.mutate(answer, { onSuccess: () => (toast.show("Answer sent"), onClose()) })}>
            Send answer
          </Button>
        </>
      }
    >
      <div className="space-y-3 p-5 sm:p-6">
        <Card className="bg-cream-50">
          <p className="text-xs font-bold tracking-wide text-muted uppercase">{DESTINATION_LABEL[offer.destination]} asked</p>
          <p className="mt-1 text-sm text-ink">{offer.question}</p>
        </Card>
        <textarea data-autofocus rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} className="w-full rounded-xl border border-line bg-white p-3 text-sm" placeholder="Your answer" />
      </div>
    </Dialog>
  );
}
