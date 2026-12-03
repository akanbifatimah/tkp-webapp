import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Eye, Globe, Lock, Send, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass } from "@/features/admin/parts";
import { api, ApiError } from "@/lib/api";
import { errText, Panel } from "./event-parts";
import { eventKeys } from "./event-queries";
import { fromZoneLocal, zoneWhen } from "./event-time";
import { zoneLabel, type EventDetail } from "./event-types";

/**
 * Publishing (M10 step 5, PRD EV-15): publish now or on a schedule (in the
 * church time zone), a request to Church Admin when approval is on, approve
 * or decline, and unpublish. Every item on the readiness list must be done.
 */
export function PublishPanel({ e }: { e: EventDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"schedule" | "decline" | "unpublish" | null>(null);
  const p = e.publish;
  const ready = e.readiness.every((r) => r.done);
  const where = p.target === "public" ? "the public" : "staff (internal)";
  const set = (d: EventDetail) => {
    qc.setQueryData(eventKeys.one(d.id), d);
    void qc.invalidateQueries({ queryKey: ["events"] });
    void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
  };
  const run = async (key: string, fn: () => Promise<EventDetail>, done: string) => {
    setBusy(key);
    try {
      set(await fn());
      toast.show(done);
    } catch (x) {
      toast.show(x instanceof ApiError && x.fields?.readiness ? `Not ready: ${x.fields.readiness.join("; ")}` : errText(x), { tone: "crit" });
    }
    setBusy(null);
  };
  const publishNow = async () => {
    const asking = e.can.requestPublish;
    if (
      !(await confirm({
        title: asking ? `Ask Church Admin to publish ${e.name}?` : `Publish ${e.name} to ${where}?`,
        body: asking
          ? "Church Admin gets the request and publishes it, or tells you what to change."
          : p.target === "public"
            ? "The programme goes on the app and website. Names show only as the settings allow (by default, after a minister confirms); contacts, notes and honorarium are never shown."
            : "Staff can see it in TKP Hub. It isn't on the public app or website.",
        confirmLabel: asking ? "Send request" : "Publish",
        destructive: false,
      }))
    )
      return;
    await run("publish", () => api.events.publish(e.id, { publishAt: null, rowVer: e.rowVer }), asking ? "Sent to Church Admin" : `Published to ${where}`);
  };

  const status =
    e.visibility !== "draft" ? (
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Chip tone="ok" icon={e.visibility === "public" ? <Globe className="size-3" aria-hidden /> : <Lock className="size-3" aria-hidden />}>
          {e.visibility === "public" ? "Public" : "Internal"}
        </Chip>
        <span className="text-muted">{p.publishedAt ? `Since ${zoneWhen(p.publishedAt, e.timeZone)}${p.publishedBy ? ` · ${p.publishedBy}` : ""}` : "Published earlier"}</span>
      </p>
    ) : p.publishAt ? (
      <p className="text-sm text-ink">
        <Chip tone="gold" icon={<CalendarClock className="size-3" aria-hidden />}>
          Scheduled
        </Chip>{" "}
        Publishes to {where} on {zoneWhen(p.publishAt, e.timeZone)}.
      </p>
    ) : p.approval?.state === "pending" ? (
      <p className="text-sm text-ink">
        <Chip tone="gold">Waiting for Church Admin</Chip> {p.approval.requestedBy} asked {zoneWhen(p.approval.requestedAt, e.timeZone)}
        {p.approval.publishAt ? `, for ${zoneWhen(p.approval.publishAt, e.timeZone)}` : ""}.
      </p>
    ) : (
      <p className="text-sm text-muted">
        Not published. It will go to {where}
        {p.target === "public" && e.sharing.approvalRequired ? ", after Church Admin approves" : ""}.
      </p>
    );

  return (
    <Panel title="Publishing" hint={`Times are in ${zoneLabel(e.timeZone).toLowerCase()}.`}>
      <div className="space-y-4">
        {status}
        {p.approval?.state === "declined" && e.visibility === "draft" ? (
          <p className="rounded-xl bg-crit-soft px-3 py-2 text-sm text-crit">
            <span className="font-bold">{p.approval.decidedBy} declined:</span> {p.approval.note}
          </p>
        ) : null}
        {!ready && e.visibility === "draft" ? <p className="text-xs text-muted">Finish the readiness list below before publishing.</p> : null}
        <div className="flex flex-wrap gap-2">
          {e.visibility === "draft" && !p.publishAt && p.approval?.state !== "pending" && (e.can.publish || e.can.requestPublish) ? (
            <>
              <Button size="sm" icon={<Send className="size-4" />} onClick={() => void publishNow()} loading={busy === "publish"} disabled={!ready} disabledReason="Finish the readiness list first.">
                {e.can.requestPublish ? "Ask to publish" : "Publish now"}
              </Button>
              <Button size="sm" variant="ghost" icon={<CalendarClock className="size-4" />} onClick={() => setDialog("schedule")} disabled={!ready} disabledReason="Finish the readiness list first.">
                {e.can.requestPublish ? "Ask for a time" : "Schedule"}
              </Button>
            </>
          ) : null}
          {p.approval?.state === "pending" && e.can.approve ? (
            <>
              <Button size="sm" onClick={() => void run("approve", () => api.events.decide(e.id, { approve: true, note: "", rowVer: e.rowVer }), p.approval?.publishAt ? "Approved: it publishes as asked" : "Approved and published")} loading={busy === "approve"}>
                Approve and publish
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDialog("decline")}>
                Decline
              </Button>
            </>
          ) : null}
          {(p.publishAt || (p.approval?.state === "pending" && (e.can.requestPublish || e.can.approve))) && e.visibility === "draft" ? (
            <Button
              size="sm"
              variant="ghost"
              icon={<X className="size-4" />}
              loading={busy === "cancel"}
              onClick={async () => {
                if (!(await confirm({ title: p.publishAt ? "Cancel the scheduled publish?" : "Withdraw the publish request?", body: "The event stays a draft. You can publish or ask again later.", confirmLabel: p.publishAt ? "Cancel schedule" : "Withdraw request" }))) return;
                await run("cancel", () => api.events.cancelSchedule(e.id, e.rowVer), p.publishAt ? "Schedule cancelled" : "Request withdrawn");
              }}
            >
              {p.publishAt ? "Cancel schedule" : "Withdraw request"}
            </Button>
          ) : null}
          {e.visibility !== "draft" && e.can.unpublish ? (
            <Button size="sm" variant="danger" onClick={() => setDialog("unpublish")}>
              Unpublish
            </Button>
          ) : null}
          {e.can.programme ? (
            <Link to={`/events/${e.id}/public`} className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-maroon-700 hover:bg-cream-100">
              <Eye className="size-4" aria-hidden /> Preview what the public sees
            </Link>
          ) : null}
        </div>
      </div>
      {dialog === "schedule" ? <ScheduleDialog e={e} onClose={() => setDialog(null)} onDone={set} /> : null}
      {dialog === "decline" || dialog === "unpublish" ? <ReasonDialog e={e} kind={dialog} onClose={() => setDialog(null)} onDone={set} /> : null}
    </Panel>
  );
}

function ScheduleDialog({ e, onClose, onDone }: { e: EventDetail; onClose: () => void; onDone: (d: EventDetail) => void }) {
  const toast = useToast();
  const [wall, setWall] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const asking = e.can.requestPublish;
  const go = async () => {
    if (!wall) return setErr("Choose a date and time.");
    setBusy(true);
    try {
      onDone(await api.events.publish(e.id, { publishAt: fromZoneLocal(wall, e.timeZone), rowVer: e.rowVer }));
      toast.show(asking ? "Sent to Church Admin" : "Scheduled");
      onClose();
    } catch (x) {
      setErr(x instanceof ApiError && x.fields?.publishAt ? x.fields.publishAt[0]! : errText(x));
    }
    setBusy(false);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      subtitle={e.name}
      title={asking ? "Ask to publish at a time" : "Schedule publishing"}
      className="max-w-md"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button onClick={() => void go()} loading={busy}>
            {asking ? "Send request" : "Schedule"}
          </Button>
        </div>
      }
    >
      <Field label={`Publish on (${zoneLabel(e.timeZone).toLowerCase()})`} htmlFor="pub-at" error={err ?? undefined}>
        <input id="pub-at" type="datetime-local" value={wall} onChange={(x) => setWall(x.target.value)} className={inputClass(!!err)} />
      </Field>
    </Dialog>
  );
}

function ReasonDialog({ e, kind, onClose, onDone }: { e: EventDetail; kind: "decline" | "unpublish"; onClose: () => void; onDone: (d: EventDetail) => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (reason.trim().length < 3) return setErr(kind === "decline" ? "Say what to change, so the team knows." : "Say why it's coming down.");
    setBusy(true);
    try {
      onDone(kind === "decline" ? await api.events.decide(e.id, { approve: false, note: reason, rowVer: e.rowVer }) : await api.events.unpublish(e.id, { reason, rowVer: e.rowVer }));
      toast.show(kind === "decline" ? "Request declined" : "Unpublished");
      onClose();
    } catch (x) {
      setErr(errText(x));
    }
    setBusy(false);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      subtitle={e.name}
      title={kind === "decline" ? "Decline the publish request" : `Unpublish ${e.name}?`}
      className="max-w-md"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => void go()} loading={busy}>
            {kind === "decline" ? "Decline request" : "Unpublish"}
          </Button>
        </div>
      }
    >
      {kind === "unpublish" ? <p className="mb-4 text-sm text-muted">It comes off the {e.visibility === "public" ? "app and website" : "staff view"} straight away and goes back to a draft. Confirmations already sent stay valid.</p> : null}
      <Field label={kind === "decline" ? "What should change?" : "Why is it coming down?"} htmlFor="pub-why" error={err ?? undefined} hint="The team sees this in the history.">
        <input id="pub-why" value={reason} onChange={(x) => setReason(x.target.value)} className={inputClass(!!err)} maxLength={200} />
      </Field>
    </Dialog>
  );
}
