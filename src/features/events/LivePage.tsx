import { useQueryClient } from "@tanstack/react-query";
import { AlarmClock, ArrowLeft, CheckCheck, Clock, Copy, MessageCircle, MessageSquare, NotebookPen, Phone, Play, Search, UserRoundX, WifiOff } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { inputClass } from "@/features/admin/parts";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errText } from "./event-parts";
import { liveKey, programmeKey, useLive } from "./event-queries";
import { fromZoneLocal, toZoneLocal, zoneDay, zoneSlot, zoneTime, zoneWhen } from "./event-time";
import { SLOT_STATUS_LABEL, zoneLabel } from "./event-types";
import { LATE_CHOICES, LIVE_STATE_LABEL, type CoverCandidate, type CoverOptions, type LiveContact, type LiveResponse, type LiveSlot, type LiveState } from "./live-types";
import { BandChip } from "./music-parts";

/**
 * The live view for duty managers (M10 step 6, PRD EV-21): now and next in
 * large type, time left, the band and backup, who's on cover, status
 * buttons, one-tap Call, Text and WhatsApp, notes, a handover note and Find
 * cover. It refreshes every 30 seconds, keeps the last view on the device,
 * and queues changes made offline to send when the connection is back.
 */

type Queued = { id: string; kind: "status" | "note" | "handover"; slotId?: string; body: Record<string, unknown>; label: string };
const cacheKey = (id: string) => `tkp.live.${id}`;
const queueKey = (id: string) => `tkp.liveQueue.${id}`;
const readQueue = (id: string): Queued[] => {
  try {
    return JSON.parse(localStorage.getItem(queueKey(id)) ?? "[]") as Queued[];
  } catch {
    return [];
  }
};
const isNetwork = (e: unknown) => !(e instanceof ApiError);

export function LivePage() {
  const { id = "" } = useParams();
  /** A practice time, in UTC (picked in the event's time zone). */
  const [at, setAt] = useState("");
  const q = useLive(id, at);
  const [cached, setCached] = useState<{ data: LiveResponse; savedAt: string } | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(cacheKey(id)) ?? "null");
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (q.data && !at) {
      const v = { data: q.data, savedAt: new Date().toISOString() };
      localStorage.setItem(cacheKey(id), JSON.stringify(v));
      setCached(v);
    }
  }, [q.data, id, at]);
  const data = q.data ?? (q.isError && cached && !(q.error instanceof ApiError) ? cached.data : null);
  if (q.isError && !data) return <ErrorBanner>{q.error.message}</ErrorBanner>;
  if (!data) return <Skeleton className="mt-6 h-150 w-full rounded-3xl" />;
  return <View d={data} at={at} setAt={setAt} offline={!q.data ? cached!.savedAt : null} />;
}

function View({ d, at, setAt, offline }: { d: LiveResponse; at: string; setAt: (v: string) => void; offline: string | null }) {
  const qc = useQueryClient();
  const toast = useToast();
  const tz = d.event.timeZone;
  const [queue, setQueue] = useState<Queued[]>(() => readQueue(d.event.id));
  const [cover, setCover] = useState<LiveSlot | null>(null);
  const [contact, setContact] = useState<LiveContact | null>(null);
  // The server's "now" against this device's clock, so the countdown is right even if the device clock is off.
  const offset = useMemo(() => Date.parse(d.serverNow) - Date.now(), [d.serverNow]);
  const [tick, setTick] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const clockNow = tick + offset;

  const saveQueue = (q: Queued[]) => {
    localStorage.setItem(queueKey(d.event.id), JSON.stringify(q));
    setQueue(q);
  };
  const put = (r: LiveResponse) => {
    qc.setQueryData(liveKey(d.event.id, at), r);
    void qc.invalidateQueries({ queryKey: programmeKey(d.event.id) });
  };
  const call = (x: Queued) =>
    x.kind === "status"
      ? api.events.liveStatus(d.event.id, x.slotId!, x.body as { state: LiveState; version: number })
      : x.kind === "note"
        ? api.events.liveNote(d.event.id, x.slotId!, x.body as { text: string })
        : api.events.handover(d.event.id, x.body as { text: string });
  /** Send now, or keep it on the device until the connection is back. */
  const send = async (x: Omit<Queued, "id">, done: string) => {
    const item = { ...x, id: crypto.randomUUID(), body: { ...x.body, at: at || undefined } };
    if (!navigator.onLine) {
      saveQueue([...queue, item]);
      toast.show("Saved on this device. It sends when you're back online.");
      return;
    }
    try {
      put(await call(item));
      toast.show(done);
    } catch (e) {
      if (isNetwork(e)) {
        saveQueue([...queue, item]);
        toast.show("No connection. Saved on this device; it sends when you're back online.");
      } else {
        toast.show(errText(e), { tone: "crit" });
        void qc.invalidateQueries({ queryKey: liveKey(d.event.id, at) });
      }
    }
  };
  const flush = async () => {
    let left = readQueue(d.event.id);
    for (const x of [...left]) {
      try {
        put(await call(x));
        left = left.filter((y) => y.id !== x.id);
      } catch (e) {
        if (isNetwork(e)) break;
        // A version clash: someone changed the slot meanwhile, so this change isn't applied.
        left = left.filter((y) => y.id !== x.id);
        toast.show(`Not sent: ${x.label}. ${errText(e)}`, { tone: "crit" });
      }
    }
    saveQueue(left);
    if (!left.length) toast.show("Everything saved on this device has been sent");
  };
  useEffect(() => {
    const on = () => void flush();
    window.addEventListener("online", on);
    return () => window.removeEventListener("online", on);
  });

  const reach = async (personId: string, how: "call" | "text" | "whatsapp") => {
    try {
      const c = await api.events.liveContact(d.event.id, { personId, at: at || undefined });
      const link = how === "call" ? c.tel : how === "text" ? c.sms : c.whatsapp;
      // On a phone the link opens the app; on a computer, show the number to copy (C-4).
      if (link && window.matchMedia("(pointer: coarse)").matches) window.location.href = link;
      else setContact(c);
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
  };

  return (
    <div className="space-y-5">
      <Link to={`/events/${d.event.id}`} className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> {d.event.name}
      </Link>
      <PageHeader
        title="Live"
        meta={`${zoneTime(new Date(clockNow).toISOString(), tz)} ${zoneLabel(tz).toLowerCase()} · ${d.access.role}${d.access.until ? ` · your access ends ${zoneWhen(d.access.until, tz)}` : ""}`}
        actions={
          <label className="flex flex-col text-xs font-bold text-muted">
            Practise at another time
            <span className="mt-1 flex gap-2">
              <input type="datetime-local" value={at ? toZoneLocal(at, tz) : ""} onChange={(e) => setAt(e.target.value ? fromZoneLocal(e.target.value, tz) : "")} className={cn(inputClass(!!at), "h-10 w-56")} aria-label="Practise at another time" />
              {at ? (
                <Button size="sm" variant="ghost" onClick={() => setAt("")}>
                  Now
                </Button>
              ) : null}
            </span>
          </label>
        }
      />
      {at ? <p className="rounded-2xl bg-gold-100 px-4 py-3 text-sm font-bold text-gold-800">Practice: you're seeing the live view as at {zoneWhen(at, tz)}. Changes are real.</p> : null}
      {offline ? (
        <p className="flex items-center gap-2 rounded-2xl bg-crit-soft px-4 py-3 text-sm font-bold text-crit">
          <WifiOff className="size-4" aria-hidden /> Offline. Showing what was saved on this device at {zoneTime(offline, tz)}.
        </p>
      ) : null}
      {queue.length ? (
        <p className="flex flex-wrap items-center gap-2 rounded-2xl bg-cream-200 px-4 py-3 text-sm text-ink">
          <Chip tone="gold">Waiting to send ({queue.length})</Chip>
          {queue.map((x) => x.label).join(" · ")}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => void flush()}>
            Send now
          </Button>
        </p>
      ) : null}

      {d.phase === "before" ? <p className="text-lg text-ink">The event hasn't started. It begins {d.event.startsAt ? zoneWhen(d.event.startsAt, tz) : "soon"}.</p> : null}
      {d.phase === "after" ? <p className="text-lg text-ink">The event has ended. Thank you.</p> : null}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {d.now ? <SlotCard s={d.now} kind="now" tz={tz} clockNow={clockNow} onStatus={(b, l) => void send({ kind: "status", slotId: d.now!.id, body: { ...b, version: d.now!.version }, label: l }, `${l} saved`)} onReach={reach} onCover={() => setCover(d.now)} onNote={(t) => void send({ kind: "note", slotId: d.now!.id, body: { text: t }, label: "A note" }, "Note saved")} /> : <EmptyState icon={<Clock />} title="Nothing on now">{d.next ? "The next slot is beside this." : "No more slots."}</EmptyState>}
        <div className="space-y-5">
          {d.next ? <SlotCard s={d.next} kind="next" tz={tz} clockNow={clockNow} onStatus={(b, l) => void send({ kind: "status", slotId: d.next!.id, body: { ...b, version: d.next!.version }, label: l }, `${l} saved`)} onReach={reach} onCover={() => setCover(d.next)} onNote={(t) => void send({ kind: "note", slotId: d.next!.id, body: { text: t }, label: "A note" }, "Note saved")} /> : null}
          {d.later.length ? (
            <section className="rounded-3xl bg-white p-5 shadow-card">
              <h2 className="font-display text-lg font-semibold text-maroon-800">After that</h2>
              <ul className="mt-2 divide-y divide-line">
                {d.later.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-base">
                    <span className="font-bold whitespace-nowrap text-ink">{zoneSlot(s.startsAt, s.endsAt, tz)}</span>
                    <span className="min-w-0 flex-1 truncate text-right text-ink">{s.display || <span className="text-muted">Nobody yet</span>}</span>
                    <Chip tone={s.status === "confirmed" ? "ok" : s.status === "open" || s.status === "declined" ? "crit" : "gold"}>{SLOT_STATUS_LABEL[s.status]}</Chip>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <Handover d={d} onSave={(t) => void send({ kind: "handover", body: { text: t }, label: "The handover note" }, "Handover note saved")} />
        </div>
      </div>
      {cover ? <FindCover d={d} slot={cover} at={at} onClose={() => setCover(null)} onDone={put} onReach={reach} /> : null}
      <Dialog open={!!contact} onClose={() => setContact(null)} subtitle="Reach" title={contact?.name ?? ""} className="max-w-md">
        {contact ? <ContactBody c={contact} /> : null}
      </Dialog>
    </div>
  );
}

function SlotCard({
  s,
  kind,
  tz,
  clockNow,
  onStatus,
  onReach,
  onCover,
  onNote,
}: {
  s: LiveSlot;
  kind: "now" | "next";
  tz: string;
  clockNow: number;
  onStatus: (b: { state: LiveState; lateMinutes?: number }, label: string) => void;
  onReach: (personId: string, how: "call" | "text" | "whatsapp") => void;
  onCover: () => void;
  onNote: (text: string) => void;
}) {
  const confirm = useConfirm();
  const [late, setLate] = useState(false);
  const [note, setNote] = useState("");
  const left = Math.max(0, Date.parse(s.endsAt) - clockNow);
  const toStart = Math.max(0, Date.parse(s.startsAt) - clockNow);
  const mmss = (ms: number) => {
    const m = Math.floor(ms / 60000);
    return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
  };
  const big = kind === "now";
  return (
    <section className={cn("rounded-3xl bg-white p-5 shadow-card sm:p-6", big && "ring-2 ring-maroon-700/15")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-extrabold tracking-[0.18em] text-gold-600 uppercase">{kind === "now" ? "On now" : "Up next"}</p>
          <p className={cn("font-display font-semibold text-maroon-950", big ? "text-3xl sm:text-4xl" : "text-2xl")}>{zoneSlot(s.startsAt, s.endsAt, tz)}</p>
          <p className="text-sm text-muted">{zoneDay(s.startsAt, tz)}{s.title ? ` · ${s.title}` : ""}</p>
        </div>
        <div className="text-right">
          <p className="text-xs font-bold text-muted">{kind === "now" ? "Time left" : "Starts in"}</p>
          <p className={cn("font-display font-semibold text-ink tabular-nums", big ? "text-3xl sm:text-4xl" : "text-2xl")} aria-live="off">
            {mmss(kind === "now" ? left : toStart)}
          </p>
        </div>
      </div>
      {s.live ? (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <Chip tone={s.live.state === "absent" ? "crit" : s.live.state === "late" ? "gold" : "ok"}>{s.live.state === "late" ? `Running ${s.live.lateMinutes} minutes late` : LIVE_STATE_LABEL[s.live.state]}</Chip>
          <span className="text-muted">
            {zoneTime(s.live.at, tz)} · {s.live.by}
          </span>
        </p>
      ) : null}

      <ul className="mt-4 space-y-2">
        {s.people.length ? (
          s.people.map((p) => (
            <li key={p.personId} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1">
                <span className={cn("block font-bold text-ink", big ? "text-2xl" : "text-lg")}>{p.name}</span>
                <span className="block text-sm text-muted">{p.role}</span>
              </span>
              <Reach personId={p.personId} name={p.name} phone={p.hasPhone} onReach={onReach} />
            </li>
          ))
        ) : (
          <li className={cn("font-bold text-crit", big ? "text-2xl" : "text-lg")}>Nobody in this slot</li>
        )}
      </ul>

      <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-extrabold tracking-wide text-muted uppercase">Band</p>
          {s.band ? <BandChip band={s.band} /> : <span className="text-muted">No band</span>}
          <p className="mt-1 text-ink">{s.lineup.filter((x) => x.text !== "Not needed").map((x) => `${x.position}: ${x.text}`).join(" · ")}</p>
        </div>
        <div>
          <p className="mb-1 text-xs font-extrabold tracking-wide text-muted uppercase">Backup</p>
          <p className="text-ink">{s.backup.join(", ") || "—"}</p>
          <p className="mt-2 mb-1 text-xs font-extrabold tracking-wide text-muted uppercase">On cover</p>
          <ul className="space-y-1">
            {s.cover.map((c) => (
              <li key={c.role} className="flex flex-wrap items-center gap-2">
                <span className="flex-1 text-ink">
                  {c.role}: {c.name ? <span className="font-bold">{c.name}</span> : <span className="font-bold text-crit">nobody</span>}
                </span>
                {c.personId && kind === "now" ? <Reach personId={c.personId} name={c.name} phone={c.hasPhone} onReach={onReach} small /> : null}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label={`Status for ${zoneSlot(s.startsAt, s.endsAt, tz)}`}>
        <Button size="sm" variant={s.live?.state === "started" ? "primary" : "ghost"} icon={<Play className="size-4" />} onClick={() => onStatus({ state: "started" }, "Started")}>
          Started
        </Button>
        <Button size="sm" variant={s.live?.state === "late" ? "gold" : "ghost"} icon={<AlarmClock className="size-4" />} onClick={() => setLate((x) => !x)} aria-expanded={late}>
          Running late
        </Button>
        <Button size="sm" variant={s.live?.state === "finished" ? "primary" : "ghost"} icon={<CheckCheck className="size-4" />} onClick={() => onStatus({ state: "finished" }, "Finished")}>
          Finished
        </Button>
        <Button
          size="sm"
          variant={s.live?.state === "absent" ? "danger" : "ghost"}
          icon={<UserRoundX className="size-4" />}
          onClick={async () => {
            if (await confirm({ title: "Mark the minister absent?", body: "The event team is told straight away. Next, find someone to cover.", confirmLabel: "Mark absent", destructive: false })) onStatus({ state: "absent" }, "Minister absent");
          }}
        >
          Minister absent
        </Button>
        <Button size="sm" variant="ghost" icon={<Search className="size-4" />} onClick={onCover}>
          Find cover
        </Button>
      </div>
      {late ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-cream-100 p-3">
          <span className="text-sm font-bold text-ink">How late?</span>
          {LATE_CHOICES.map((m) => (
            <Button
              key={m}
              size="sm"
              variant="ghost"
              onClick={() => {
                setLate(false);
                onStatus({ state: "late", lateMinutes: m }, `Running ${m} minutes late`);
              }}
            >
              {m} min
            </Button>
          ))}
        </div>
      ) : null}

      <div className="mt-5 border-t border-line pt-4">
        <p className="mb-2 flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-muted uppercase">
          <NotebookPen className="size-3.5" aria-hidden /> Notes on this slot
        </p>
        {s.notes.length ? (
          <ul className="mb-2 space-y-1 text-sm">
            {s.notes.map((n, i) => (
              <li key={i}>
                <span className="text-muted">{zoneTime(n.at, tz)} · {n.by}:</span> {n.text}
              </li>
            ))}
          </ul>
        ) : null}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim().length < 2) return;
            onNote(note.trim());
            setNote("");
          }}
        >
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (e.g. mic 2 crackling)" className={inputClass()} maxLength={300} aria-label="Add a note on this slot" />
          <Button type="submit" variant="ghost" disabled={note.trim().length < 2} disabledReason="Write the note first.">
            Add
          </Button>
        </form>
      </div>
    </section>
  );
}

function Reach({ personId, name, phone, onReach, small }: { personId: string; name: string; phone: boolean; onReach: (id: string, how: "call" | "text" | "whatsapp") => void; small?: boolean }) {
  if (!phone) return <Chip tone="gold">No phone</Chip>;
  const cls = cn("grid place-items-center rounded-xl border border-line bg-white text-maroon-700 hover:border-maroon-200 hover:bg-cream-50", small ? "size-8" : "size-11");
  return (
    <span className="flex gap-1.5">
      <button type="button" className={cls} aria-label={`Call ${name}`} title={`Call ${name}`} onClick={() => onReach(personId, "call")}>
        <Phone className="size-4.5" aria-hidden />
      </button>
      <button type="button" className={cls} aria-label={`Text ${name}`} title={`Text ${name}`} onClick={() => onReach(personId, "text")}>
        <MessageSquare className="size-4.5" aria-hidden />
      </button>
      <button type="button" className={cls} aria-label={`WhatsApp ${name}`} title={`WhatsApp ${name}`} onClick={() => onReach(personId, "whatsapp")}>
        <MessageCircle className="size-4.5" aria-hidden />
      </button>
    </span>
  );
}

function ContactBody({ c }: { c: LiveContact }) {
  const toast = useToast();
  return (
    <div className="space-y-3">
      {c.phone ? (
        <p className="flex items-center gap-2">
          <span className="font-display text-2xl font-semibold text-ink">{c.phone}</span>
          <Button
            size="sm"
            variant="ghost"
            icon={<Copy className="size-4" />}
            onClick={() => {
              void navigator.clipboard?.writeText(c.phone!);
              toast.show("Number copied");
            }}
          >
            Copy
          </Button>
        </p>
      ) : (
        <p className="text-muted">No phone number.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {c.tel ? (
          <a href={c.tel} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-bold text-ink hover:border-maroon-200">
            <Phone className="size-4" aria-hidden /> Call
          </a>
        ) : null}
        {c.sms ? (
          <a href={c.sms} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-bold text-ink hover:border-maroon-200">
            <MessageSquare className="size-4" aria-hidden /> Text
          </a>
        ) : null}
        {c.whatsapp ? (
          <a href={c.whatsapp} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-bold text-ink hover:border-maroon-200">
            <MessageCircle className="size-4" aria-hidden /> WhatsApp
          </a>
        ) : null}
        {c.email ? (
          <a href={`mailto:${c.email}`} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-bold text-ink hover:border-maroon-200">
            Email
          </a>
        ) : null}
      </div>
      <p className="text-xs text-muted">Looking up a number is written to the access log.</p>
    </div>
  );
}

function Handover({ d, onSave }: { d: LiveResponse; onSave: (t: string) => void }) {
  const [text, setText] = useState("");
  const tz = d.event.timeZone;
  return (
    <section className="rounded-3xl bg-white p-5 shadow-card">
      <h2 className="font-display text-lg font-semibold text-maroon-800">Handover</h2>
      <p className="text-sm text-muted">For the next duty manager. The event team sees it too.</p>
      {d.handover.length ? (
        <ul className="mt-3 space-y-2">
          {d.handover.map((h) => (
            <li key={h.id} className="rounded-xl bg-cream-100 p-3 text-sm">
              <span className="block text-xs text-muted">
                {zoneWhen(h.at, tz)} · {h.by}
              </span>
              <span className="text-ink">{h.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="mt-3 space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim().length < 2) return;
          onSave(text.trim());
          setText("");
        }}
      >
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1000} className={cn(inputClass(), "h-auto py-2.5")} placeholder="What the next shift needs to know" aria-label="Handover note" />
        <Button type="submit" size="sm" disabled={text.trim().length < 2} disabledReason="Write the note first.">
          Save handover note
        </Button>
      </form>
    </section>
  );
}

function FindCover({ d, slot, at, onClose, onDone, onReach }: { d: LiveResponse; slot: LiveSlot; at: string; onClose: () => void; onDone: (r: LiveResponse) => void; onReach: (id: string, how: "call" | "text" | "whatsapp") => void }) {
  const tz = d.event.timeZone;
  const toast = useToast();
  const confirm = useConfirm();
  const [o, setO] = useState<CoverOptions | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.events.coverOptions(d.event.id, slot.id).then(setO, (e) => setErr(errText(e)));
  }, [d.event.id, slot.id]);
  const put = async (p: CoverCandidate) => {
    if (!(await confirm({ title: `Put ${p.name} in ${zoneSlot(slot.startsAt, slot.endsAt, tz)}?`, body: `${slot.display ? `${slot.display} comes out of the slot. ` : ""}${p.name} goes in as Confirmed, and the event team is told.`, confirmLabel: "Put them in", destructive: !!slot.display }))) return;
    try {
      onDone(await api.events.coverSlot(d.event.id, slot.id, { personId: p.personId, version: slot.version, at: at || undefined }));
      toast.show(`${p.name} is covering`);
      onClose();
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
  };
  const columns: Column<CoverCandidate>[] = [
    { id: "name", header: "Who", value: (p) => p.name, cell: (p) => <span className="leading-tight"><span className="block font-bold text-ink">{p.name}</span><span className="block text-xs text-muted">{p.organisation}</span></span> },
    { id: "same", header: "Here today", value: (p) => p.sameDay ?? "", cell: (p) => (p.sameDay ? <Chip tone="ok">On at {p.sameDay.split(", ").at(-1)}</Chip> : <span className="text-muted">—</span>) },
  ];
  return (
    <Dialog open onClose={onClose} subtitle="Find cover" title={`${zoneDay(slot.startsAt, tz)}, ${zoneSlot(slot.startsAt, slot.endsAt, tz)}`} className="max-w-3xl">
      {err ? <ErrorBanner>{err}</ErrorBanner> : !o ? (
        <Skeleton className="h-60 w-full" />
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">People in the directory who aren't on anywhere at this time. Those already at church today come first.</p>
          <DataTable
            rows={o.people}
            columns={columns}
            rowKey={(p) => p.personId}
            itemLabel={["person", "people"]}
            print={false}
            defaultPageSize={10}
            rowActions={(p) => (
              <>
                {p.hasPhone ? (
                  <button type="button" className="grid size-8 place-items-center rounded-lg border border-line bg-white text-maroon-700 hover:bg-cream-50" aria-label={`Call ${p.name}`} title={`Call ${p.name}`} onClick={() => onReach(p.personId, "call")}>
                    <Phone className="size-4" aria-hidden />
                  </button>
                ) : null}
                <Button size="sm" onClick={() => void put(p)}>
                  Put in
                </Button>
              </>
            )}
          />
          {o.openLater.length ? (
            <p className="text-sm text-ink">
              <span className="font-bold">Also open later today:</span> {o.openLater.map((x) => zoneSlot(x.startsAt, x.endsAt, tz)).join(", ")}.
            </p>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
