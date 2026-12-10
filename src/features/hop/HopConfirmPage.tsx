import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, CircleCheck, CircleX } from "lucide-react";
import { useState } from "react";
import { useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Field, inputClass } from "@/features/admin/parts";
import { zoneDay, zoneSlot } from "@/features/events/event-time";
import { zoneLabel } from "@/features/events/event-types";
import { api } from "@/lib/api";
import { errText } from "./hop-ui";

/**
 * A minister's confirmation link (§26: ministers never sign in). Single use:
 * Confirm, or Can't make it with a reason, which alerts the Choir Director.
 */
export function HopConfirmPage() {
  const { token = "" } = useParams();
  const qc = useQueryClient();
  const key = ["hop-confirm", token];
  const q = useQuery({ queryKey: key, queryFn: ({ signal }) => api.hop.readConfirm(token, signal), retry: false });
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const d = q.data;
  const answer = async (a: "confirm" | "decline") => {
    setBusy(a);
    setError(null);
    try {
      qc.setQueryData(key, { ...(await api.hop.answerConfirm(token, { answer: a, reason })), used: true });
    } catch (e) {
      setError(errText(e));
    }
    setBusy(null);
  };
  return (
    <main className="grid min-h-dvh place-items-center bg-cream-100 px-4 py-10">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-card sm:p-8">
        <p className="text-xs font-extrabold tracking-[0.18em] text-gold-600 uppercase">RCCG The King&apos;s Palace</p>
        {q.isPending ? (
          <p className="mt-4 text-sm text-muted">Loading…</p>
        ) : q.isError || !d ? (
          <>
            <h1 className="mt-2 font-display text-2xl font-semibold text-maroon-950">This link doesn&apos;t work</h1>
            <p className="mt-2 text-sm text-muted">{q.error ? errText(q.error) : "Ask the Choir Director for a new one."}</p>
          </>
        ) : (
          <>
            <h1 className="mt-2 font-display text-2xl font-semibold text-maroon-950">{d.eventName}</h1>
            <p className="mt-1 text-sm text-ink">{d.minister} · Minister</p>
            <div className="mt-4 flex items-start gap-3 rounded-2xl bg-cream-100 p-4">
              <CalendarCheck className="mt-0.5 size-5 text-maroon-700" aria-hidden />
              <p className="text-sm">
                <span className="block font-bold text-ink">{zoneDay(d.startsAt, d.timeZone)}, {zoneSlot(d.startsAt, d.endsAt, d.timeZone)}</span>
                <span className="block text-muted">{zoneLabel(d.timeZone)}</span>
              </p>
            </div>
            {d.answer === "confirmed" ? (
              <p className="mt-5 flex items-center gap-2 font-bold text-ok"><CircleCheck className="size-5" aria-hidden /> Thank you, you&apos;re confirmed.</p>
            ) : d.answer === "declined" ? (
              <p className="mt-5 flex items-center gap-2 font-bold text-crit"><CircleX className="size-5" aria-hidden /> Thank you for letting us know. The Choir Director will find someone else.</p>
            ) : Date.now() >= Date.parse(d.startsAt) ? (
              <p className="mt-5 text-sm text-muted">This slot has started, so the link has expired.</p>
            ) : declining ? (
              <div className="mt-5 space-y-3">
                <Field label="Can you tell us why?" htmlFor="hc-why">
                  <input id="hc-why" value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass()} maxLength={300} />
                </Field>
                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  <Button variant="ghost" onClick={() => setDeclining(false)} data-autofocus>Back</Button>
                  <Button variant="danger" disabled={!reason.trim()} onClick={() => void answer("decline")} loading={busy === "decline"}>I can&apos;t make it</Button>
                </div>
              </div>
            ) : (
              <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                <Button className="sm:flex-1" onClick={() => void answer("confirm")} loading={busy === "confirm"}>Confirm</Button>
                <Button className="sm:flex-1" variant="ghost" onClick={() => setDeclining(true)}>Can&apos;t make it</Button>
              </div>
            )}
            {error ? <p className="mt-3 rounded-xl bg-crit-soft px-3 py-2 text-sm font-bold text-crit" role="alert">{error}</p> : null}
            <p className="mt-6 text-xs text-muted">This link is just for you and works once. To change your answer later, contact the Choir Director.</p>
          </>
        )}
      </div>
    </main>
  );
}
