import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, inputClass } from "@/features/admin/parts";
import { cn } from "@/lib/cn";
import { CheckRow } from "./event-parts";
import { NOTIFY_LABEL, type ChangeInput, type NotifyGroup } from "./publish-types";

/**
 * Change control (M10 step 5, PRD EV-22). On a published programme, a change
 * the public or the people would notice says who to tell, or is a quiet edit
 * for a typo. A slot that starts within 24 hours (or has passed) needs a reason.
 */

export type ChangeQuestion = { what: string; slotStarts: string[]; people: number; team: number };
export type AskChange = (q: ChangeQuestion) => Promise<ChangeInput | null>;

const DAY = 86_400_000;

export function useChangeAsker(): { ask: AskChange; dialog: ReactNode } {
  const [q, setQ] = useState<ChangeQuestion | null>(null);
  const done = useRef<((v: ChangeInput | null) => void) | null>(null);
  const ask: AskChange = (question) =>
    new Promise((resolve) => {
      done.current = resolve;
      setQ(question);
    });
  const close = (v: ChangeInput | null) => {
    done.current?.(v);
    done.current = null;
    setQ(null);
  };
  return { ask, dialog: q ? <Form key={q.what + q.slotStarts.join()} q={q} onDone={close} /> : null };
}

function Form({ q, onDone }: { q: ChangeQuestion; onDone: (v: ChangeInput | null) => void }) {
  const soon = q.slotStarts.some((s) => Date.parse(s) < Date.now() + DAY);
  const [reason, setReason] = useState("");
  const [quiet, setQuiet] = useState(false);
  const [notify, setNotify] = useState<NotifyGroup[]>(q.people ? ["people", "team"] : ["team"]);
  const [err, setErr] = useState<string | null>(null);
  const count: Record<NotifyGroup, number> = { people: q.people, team: q.team };
  const submit = () => {
    if (soon && reason.trim().length < 3) {
      setErr("Say why it's changing: this slot starts within 24 hours, or has passed.");
      return;
    }
    onDone({ reason: reason.trim(), notify: quiet ? [] : notify, quiet });
  };
  return (
    <Dialog
      open
      onClose={() => onDone(null)}
      subtitle="This programme is published"
      title={q.what}
      className="max-w-lg"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={() => onDone(null)} data-autofocus>
            Cancel
          </Button>
          <Button onClick={submit}>{quiet ? "Save quietly" : notify.length ? "Save and tell them" : "Save"}</Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label={soon ? "Why is it changing?" : "Why is it changing? (optional)"} htmlFor="cc-reason" error={err ?? undefined} hint="Kept in the event's history.">
          <input id="cc-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass(!!err)} maxLength={200} />
        </Field>
        <fieldset className={cn("space-y-2", quiet && "opacity-50")}>
          <legend className="mb-1 text-sm font-bold text-ink">Who to tell</legend>
          {(Object.keys(NOTIFY_LABEL) as NotifyGroup[]).map((g) => (
            <CheckRow
              key={g}
              checked={notify.includes(g)}
              disabled={quiet || !count[g]}
              onChange={(on) => setNotify((n) => (on ? [...n, g] : n.filter((x) => x !== g)))}
              label={`${NOTIFY_LABEL[g]} (${count[g]})`}
              hint={g === "people" ? "By the channel each agreed to; WhatsApp and text are prepared for you to send." : "In TKP Hub and by email."}
            />
          ))}
        </fieldset>
        <CheckRow checked={quiet} onChange={setQuiet} label="A quiet edit (a typo): tell nobody" hint="Still kept in the history." />
      </div>
    </Dialog>
  );
}
