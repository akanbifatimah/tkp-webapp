import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BellRing, Copy, Eye, MessageCircle, MessageSquare, PhoneCall, Rows3, Send } from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { errText } from "./event-parts";
import { confirmationsKey, programmeKey, useConfirmations } from "./event-queries";
import { zoneDay, zoneSlot, zoneWhen } from "./event-time";
import { CHANNEL_LABEL, reminderLabel } from "./event-types";
import { OUTBOX_KIND_LABEL, REPLY_VIA_LABEL, type ConfirmationsResponse, type ConfirmRow, type OutboxItem, type ReplyVia } from "./publish-types";

/**
 * Confirmations (M10 step 5, PRD EV-14): who has been asked, who replied and
 * how, and the reminders due. Email goes out with a single-use link; WhatsApp
 * and text messages are prepared for a person to send. Only channels each
 * person agreed to are used.
 */

type Show = "" | "notAsked" | "due" | "waiting" | "confirmed" | "declined";

export function ConfirmationsPage() {
  const { id } = useParams();
  const q = useConfirmations(id);
  if (q.isError) return <ErrorBanner>{q.error.message}</ErrorBanner>;
  if (!q.data) return <Skeleton className="mt-6 h-150 w-full rounded-3xl" />;
  return <View c={q.data} />;
}

const statusOf = (r: ConfirmRow, now: number): { label: string; tone: ChipTone } => {
  if (!r.request) return Date.parse(r.dueAt) <= now ? { label: "Due to be asked", tone: "gold" } : { label: "Not asked yet", tone: "neutral" };
  if (r.request.status === "confirmed") return { label: "Confirmed", tone: "ok" };
  if (r.request.status === "declined") return { label: "Can't make it", tone: "crit" };
  return { label: "Waiting for a reply", tone: "gold" };
};

function View({ c }: { c: ConfirmationsResponse }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const tz = c.event.timeZone;
  const now = Date.now();
  const [tab, setTab] = useState<"people" | "messages">("people");
  const [show, setShow] = useState<Show>("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<OutboxItem[] | null>(null);
  const [record, setRecord] = useState<ConfirmRow | null>(null);
  const [viewMsg, setViewMsg] = useState<OutboxItem | null>(null);
  const origin = window.location.origin;
  const set = (r: ConfirmationsResponse) => {
    qc.setQueryData(confirmationsKey(c.event.id), r);
    void qc.invalidateQueries({ queryKey: programmeKey(c.event.id) });
    void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
  };
  const askable = (r: ConfirmRow) => c.can.ask && Date.parse(r.startsAt) > now && ["open", "pencilled", "invited"].includes(r.slotStatus) && (!r.request || r.request.status === "declined");
  const rows = useMemo(
    () =>
      c.rows.filter((r) => {
        const st = r.request?.status;
        if (show === "notAsked") return !r.request;
        if (show === "due") return !r.request && Date.parse(r.dueAt) <= now;
        if (show === "waiting") return st === "pending";
        if (show === "confirmed") return st === "confirmed";
        if (show === "declined") return st === "declined";
        return true;
      }),
    [c.rows, show, now],
  );

  const ask = async (body: { keys?: string[]; due?: boolean }) => {
    setBusy(body.due ? "due" : "selected");
    try {
      const r = await api.events.ask(c.event.id, { ...body, origin });
      set(r.confirmations);
      setSelected(new Set());
      toast.show(`${r.asked} asked${r.skipped.length ? `; ${r.skipped.length} not contacted (${r.skipped[0]!.reason.toLowerCase()})` : ""}`);
      if (r.prepared.length) setPrepared(r.prepared);
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
    setBusy(null);
  };
  const remind = async () => {
    setBusy("remind");
    try {
      const r = await api.events.remind(c.event.id, origin);
      set(r);
      toast.show("Reminders sent");
      const fresh = r.outbox.filter((o) => o.kind === "reminder" && o.status === "prepared" && Date.parse(o.at) >= now - 5000);
      if (fresh.length) setPrepared(fresh);
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
    setBusy(null);
  };

  const k = c.counts;
  const tiles: [Show, string, number, ChipTone][] = [
    ["notAsked", "Not asked", k.notAsked, "neutral"],
    ["due", "Due to be asked", k.due, "gold"],
    ["waiting", "Waiting", k.waiting, "gold"],
    ["confirmed", "Confirmed", k.confirmed, "ok"],
    ["declined", "Can't make it", k.declined, "crit"],
  ];

  const columns: Column<ConfirmRow>[] = [
    ...(c.can.ask
      ? [
          {
            id: "sel",
            header: <span className="sr-only">Select</span>,
            label: "Select",
            sortable: false,
            searchable: false,
            exportValue: false as const,
            cell: (r: ConfirmRow) =>
              askable(r) ? (
                <input
                  type="checkbox"
                  aria-label={`Select ${r.name}, ${zoneSlot(r.startsAt, r.endsAt, tz)}`}
                  checked={selected.has(r.key)}
                  onChange={() => {
                    const n = new Set(selected);
                    if (n.has(r.key)) n.delete(r.key);
                    else n.add(r.key);
                    setSelected(n);
                  }}
                  className="size-4 accent-maroon-700"
                />
              ) : null,
          },
        ]
      : []),
    { id: "slot", header: "Slot", value: (r) => r.startsAt, exportValue: (r) => `${zoneDay(r.startsAt, tz)} ${zoneSlot(r.startsAt, r.endsAt, tz)}`, searchable: false, className: "whitespace-nowrap", cell: (r) => <span className="leading-tight"><span className="block text-xs font-bold text-muted">{zoneDay(r.startsAt, tz)}</span><span className="font-bold text-ink">{zoneSlot(r.startsAt, r.endsAt, tz)}</span></span> },
    { id: "who", header: "Person", value: (r) => r.name, cell: (r) => <span className="leading-tight"><span className="block font-bold text-ink">{r.name}</span><span className="block text-xs text-muted">{r.role}</span></span> },
    {
      id: "channels",
      header: "May be contacted by",
      hideBelow: "lg",
      sortable: false,
      value: (r) => r.channels.map((x) => CHANNEL_LABEL[x]).join(", "),
      cell: (r) => (r.channels.length ? <span className="flex flex-wrap gap-1">{r.channels.map((x) => <Chip key={x}>{CHANNEL_LABEL[x]}</Chip>)}</span> : <Chip tone="gold">{r.hasEmail || r.hasPhone ? "No consent" : "No contact"}</Chip>),
    },
    {
      id: "status",
      header: "Confirmation",
      value: (r) => statusOf(r, now).label,
      cell: (r) => {
        const st = statusOf(r, now);
        const q = r.request;
        return (
          <span className="block leading-snug">
            <Chip tone={st.tone}>{st.label}</Chip>
            <span className="mt-0.5 block text-xs text-muted">
              {!q
                ? `Ask from ${zoneWhen(r.dueAt, tz)}`
                : q.status === "pending"
                  ? `Asked ${zoneWhen(q.askedAt, tz)}${q.channel ? ` by ${CHANNEL_LABEL[q.channel].toLowerCase()}` : ""}${r.nextReminder ? ` · reminder ${reminderLabel(r.nextReminder.hours)}` : ""}`
                  : `${q.repliedAt ? zoneWhen(q.repliedAt, tz) : ""}${q.via ? ` · ${REPLY_VIA_LABEL[q.via]}` : ""}${q.reason ? ` · "${q.reason}"` : ""}`}
            </span>
          </span>
        );
      },
    },
  ];

  const msgColumns: Column<OutboxItem>[] = [
    { id: "at", header: "When", value: (o) => o.at, exportValue: (o) => zoneWhen(o.at, tz), searchable: false, className: "text-sm whitespace-nowrap", cell: (o) => zoneWhen(o.at, tz) },
    { id: "kind", header: "Message", value: (o) => OUTBOX_KIND_LABEL[o.kind], cell: (o) => <span className="leading-tight"><span className="block font-bold text-ink">{OUTBOX_KIND_LABEL[o.kind]}</span><span className="block max-w-80 truncate text-xs text-muted">{o.subject}</span></span> },
    { id: "to", header: "To", value: (o) => o.to, cell: (o) => <span className="leading-tight"><span className="block text-ink">{o.to}</span>{o.address ? <span className="block text-xs text-muted">{o.address}</span> : null}</span> },
    { id: "channel", header: "By", hideBelow: "md", value: (o) => (o.channel === "in_app" ? "TKP Hub" : CHANNEL_LABEL[o.channel]), cell: (o) => (o.channel === "in_app" ? "TKP Hub" : CHANNEL_LABEL[o.channel]) },
    {
      id: "status",
      header: "Status",
      value: (o) => o.status,
      cell: (o) => (
        <span className="block leading-tight">
          <Chip tone={o.status === "sent" ? "ok" : o.status === "prepared" ? "gold" : "crit"}>{o.status === "sent" ? "Sent" : o.status === "prepared" ? "Ready to send" : "Not sent"}</Chip>
          {o.reason ? <span className="mt-0.5 block text-xs text-muted">{o.reason}</span> : null}
        </span>
      ),
    },
  ];

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={fadeUp}>
        <Link to={`/events/${c.event.id}`} className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> {c.event.name}
        </Link>
      </motion.div>
      <PageHeader
        title="Confirmations"
        meta={`Ask ${c.event.askDays} days before the slot; reminders ${c.event.reminderHours.map(reminderLabel).join(", ")}; by ${c.event.channels.map((x) => ({ email: "email", whatsapp: "WhatsApp", text: "text message" })[x]).join(", ")}.`}
        actions={
          <Button variant="ghost" icon={<Rows3 className="size-4" />} onClick={() => void navigate(`/events/${c.event.id}/programme`)}>
            Programme
          </Button>
        }
      />
      <div className="inline-flex rounded-xl border border-line bg-white p-1" role="group" aria-label="Show">
        {(
          [
            ["people", `People (${k.people})`],
            ["messages", `Messages (${c.outbox.length})`],
          ] as const
        ).map(([v, l]) => (
          <button key={v} type="button" aria-pressed={tab === v} onClick={() => setTab(v)} className={cn("h-8 rounded-lg px-3 text-sm font-bold", tab === v ? "bg-maroon-700 text-cream-50" : "text-muted hover:text-ink")}>
            {l}
          </button>
        ))}
      </div>
      {tab === "people" ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            {tiles.map(([key, label, n, tone]) => (
              <button key={key} type="button" aria-pressed={show === key} onClick={() => setShow(show === key ? "" : key)} className={cn("rounded-2xl border bg-white p-4 text-left shadow-card", show === key ? "border-maroon-700 ring-2 ring-maroon-700/20" : "border-white")}>
                <Chip tone={tone}>{label}</Chip>
                <span className="mt-2 block font-display text-3xl font-semibold text-maroon-900 tabular-nums">{n}</span>
              </button>
            ))}
          </div>
          {c.can.ask ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button icon={<Send className="size-4" />} onClick={() => void ask({ due: true })} loading={busy === "due"} disabled={!k.due} disabledReason={`Nobody is due yet. Requests go ${c.event.askDays} days before each slot.`}>
                Ask everyone due ({k.due})
              </Button>
              <Button variant="ghost" icon={<Send className="size-4" />} onClick={() => void ask({ keys: [...selected] })} loading={busy === "selected"} disabled={!selected.size} disabledReason="Tick the people to ask now.">
                Ask the selected now ({selected.size})
              </Button>
              <Button variant="ghost" icon={<BellRing className="size-4" />} onClick={() => void remind()} loading={busy === "remind"} disabled={!k.remindersDue} disabledReason="No reminders are due.">
                Send reminders due ({k.remindersDue})
              </Button>
              <span className="text-xs text-muted">On the live system these go out on their own; the buttons send what's due now.</span>
            </div>
          ) : null}
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={(r) => r.key}
            itemLabel={["person", "people"]}
            searchPlaceholder="Search by name"
            exportName={`${c.event.name} - confirmations`}
            defaultPageSize={50}
            empty={<EmptyState title="Nobody here">Choose another tile above.</EmptyState>}
            note="Nobody is contacted on a channel they didn't agree to. A reply by phone or in person can be recorded here."
            rowActions={(r) => (
              <>
                {c.can.ask && Date.parse(r.startsAt) > now ? <RowAction label={`Record ${r.name}'s reply`} icon={<PhoneCall />} onClick={() => setRecord(r)} /> : null}
                {c.can.contacts && r.request?.status === "pending" ? (
                  <RowAction
                    label={`Copy ${r.name}'s confirmation link`}
                    icon={<Copy />}
                    onClick={() => {
                      void navigator.clipboard?.writeText(`${origin}${r.request!.link}`);
                      toast.show("Link copied. It works once, for this person only.");
                    }}
                  />
                ) : null}
              </>
            )}
          />
        </>
      ) : (
        <DataTable
          rows={c.outbox}
          columns={msgColumns}
          rowKey={(o) => o.id}
          itemLabel={["message", "messages"]}
          exportName={`${c.event.name} - messages`}
          empty={<EmptyState title="No messages yet">Requests, reminders and alerts show here.</EmptyState>}
          note={c.can.contacts ? undefined : "Addresses and links are hidden. The event owner can give you access to contacts."}
          rowActions={(o) => <RowAction label="View the message" icon={<Eye />} onClick={() => setViewMsg(o)} />}
        />
      )}
      {prepared ? <PreparedDialog items={prepared} onClose={() => setPrepared(null)} /> : null}
      {record ? <RecordDialog c={c} row={record} onClose={() => setRecord(null)} onDone={set} /> : null}
      <Dialog open={!!viewMsg} onClose={() => setViewMsg(null)} subtitle={viewMsg ? OUTBOX_KIND_LABEL[viewMsg.kind] : ""} title={viewMsg?.subject ?? ""} className="max-w-xl">
        {viewMsg ? (
          <DetailList
            columns={1}
            items={[
              ["To", `${viewMsg.to}${viewMsg.address ? ` · ${viewMsg.address}` : ""}`],
              ["By", viewMsg.channel === "in_app" ? "TKP Hub" : CHANNEL_LABEL[viewMsg.channel]],
              ["When", zoneWhen(viewMsg.at, tz)],
              ["Status", viewMsg.status === "sent" ? "Sent" : viewMsg.status === "prepared" ? "Ready for a person to send" : `Not sent: ${viewMsg.reason ?? ""}`],
              ["Message", viewMsg.body],
            ]}
          />
        ) : null}
      </Dialog>
    </motion.div>
  );
}

/** WhatsApp and text are sent by a person: open the app on a phone, or copy the words on a computer. */
function PreparedDialog({ items, onClose }: { items: OutboxItem[]; onClose: () => void }) {
  const toast = useToast();
  return (
    <Dialog open onClose={onClose} subtitle="Ready for you to send" title={`${items.length} WhatsApp and text ${items.length === 1 ? "message" : "messages"}`} className="max-w-2xl">
      <ul className="space-y-3">
        {items.map((o) => (
          <li key={o.id} className="rounded-2xl border border-line p-3">
            <p className="text-sm font-bold text-ink">
              {o.to} · {o.channel === "in_app" ? "TKP Hub" : CHANNEL_LABEL[o.channel]}
              {o.address ? <span className="font-normal text-muted"> · {o.address}</span> : null}
            </p>
            <p className="mt-1 text-sm text-muted">{o.body}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {o.open ? (
                <a href={o.open} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-white px-3 text-sm font-bold text-ink hover:border-maroon-200">
                  {o.channel === "whatsapp" ? <MessageCircle className="size-4" aria-hidden /> : <MessageSquare className="size-4" aria-hidden />}
                  {o.channel === "whatsapp" ? "Open WhatsApp" : "Open Messages"}
                </a>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                icon={<Copy className="size-4" />}
                onClick={() => {
                  void navigator.clipboard?.writeText(o.body);
                  toast.show("Message copied");
                }}
              >
                Copy the message
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {!items.some((o) => o.open) ? <p className="mt-3 text-xs text-muted">Phone numbers are hidden from you. Ask someone with contact access to send these.</p> : null}
    </Dialog>
  );
}

function RecordDialog({ c, row, onClose, onDone }: { c: ConfirmationsResponse; row: ConfirmRow; onClose: () => void; onDone: (r: ConfirmationsResponse) => void }) {
  const toast = useToast();
  const [answer, setAnswer] = useState<"confirm" | "decline">("confirm");
  const [via, setVia] = useState<ReplyVia>("phone");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    try {
      onDone(await api.events.recordReply(c.event.id, { key: row.key, answer, via, reason }));
      toast.show(answer === "confirm" ? "Recorded as confirmed" : "Recorded: can't make it. The team has been told.");
      onClose();
    } catch (e) {
      setErr(e instanceof ApiError && e.fields ? Object.values(e.fields)[0]![0]! : errText(e));
    }
    setBusy(false);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      subtitle={`${zoneDay(row.startsAt, c.event.timeZone)}, ${zoneSlot(row.startsAt, row.endsAt, c.event.timeZone)}`}
      title={`Record ${row.name}'s reply`}
      className="max-w-md"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button variant={answer === "decline" ? "danger" : "primary"} onClick={() => void go()} loading={busy}>
            {answer === "confirm" ? "Record confirmed" : "Record can't make it"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {err ? <p className="rounded-xl bg-crit-soft px-3 py-2 text-sm font-bold text-crit">{err}</p> : null}
        <fieldset className="flex gap-2">
          <legend className="mb-2 text-sm font-bold text-ink">They said</legend>
          {(
            [
              ["confirm", "They'll be there"],
              ["decline", "They can't make it"],
            ] as const
          ).map(([v, l]) => (
            <label key={v} className={cn("flex flex-1 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm", answer === v ? "border-maroon-700 bg-cream-100" : "border-line")}>
              <input type="radio" name="ans" checked={answer === v} onChange={() => setAnswer(v)} className="size-4 accent-maroon-700" />
              {l}
            </label>
          ))}
        </fieldset>
        <Field label="How they told you" htmlFor="rr-via">
          <select id="rr-via" value={via} onChange={(e) => setVia(e.target.value as ReplyVia)} className={selectClass()}>
            {(["phone", "whatsapp", "text", "email", "in_person"] as ReplyVia[]).map((v) => (
              <option key={v} value={v}>
                {REPLY_VIA_LABEL[v]}
              </option>
            ))}
          </select>
        </Field>
        {answer === "decline" ? (
          <Field label="Reason (optional)" htmlFor="rr-why" hint="The team sees it in the alert.">
            <input id="rr-why" value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass()} maxLength={500} />
          </Field>
        ) : null}
        {answer === "decline" ? <p className="text-xs text-muted">The slot is set to Declined at once and the event team is told.</p> : null}
      </div>
    </Dialog>
  );
}
