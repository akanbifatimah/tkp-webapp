import { useQueryClient } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { CheckRow, errText, Panel } from "./event-parts";
import { eventKeys, useEditions } from "./event-queries";
import { fromZoneLocal, toZoneLocal, zoneRange, zoneWhen, zoneYear } from "./event-time";
import type { EventDetail } from "./event-types";
import type { EditionOption } from "./import-types";

/**
 * Copy from a previous edition (M10 step 4, PRD EV-30): the slots, music
 * positions, bands and cover roles, every time moved by one offset so the
 * days keep their order. People come over as Pencilled only if asked;
 * confirmations, notes, honorarium and history never do.
 */
export function CopyEditionPanel({ e }: { e: EventDetail }) {
  const [open, setOpen] = useState(false);
  return (
    <Panel title="Or copy an earlier edition" hint="Start from last year's programme: its slots, music positions, bands and cover roles, moved to this year's dates.">
      <Button variant="ghost" icon={<Copy className="size-4" />} onClick={() => setOpen(true)}>
        Copy from an edition
      </Button>
      {open ? <CopyDialog e={e} onClose={() => setOpen(false)} /> : null}
    </Panel>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
/** The same calendar date in the target year, and the nearest date on the same weekday. */
function choices(src: EditionOption, tz: string, year: number) {
  const wall = toZoneLocal(src.startsAt, tz);
  const sameDate = `${year}${wall.slice(4)}`;
  const day = (s: string) => new Date(`${s.slice(0, 10)}T12:00:00Z`);
  const want = day(wall).getUTCDay();
  const got = day(sameDate).getUTCDay();
  let shift = (want - got + 7) % 7;
  if (shift > 3) shift -= 7;
  const d = new Date(day(sameDate).getTime() + shift * 86_400_000);
  const sameWeekday = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}${wall.slice(10)}`;
  return { sameDate, sameWeekday };
}

function CopyDialog({ e, onClose }: { e: EventDetail; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const q = useEditions(e.id, true);
  const items = q.data?.items ?? [];
  const [sourceId, setSourceId] = useState("");
  const src = items.find((x) => x.id === (sourceId || items[0]?.id)) ?? null;
  const tz = e.timeZone;
  const year = e.startsAt ? zoneYear(e.startsAt, tz) : src ? zoneYear(src.startsAt, tz) + 1 : new Date().getFullYear();
  const ch = src ? choices(src, tz, year) : null;
  const [when, setWhen] = useState<"date" | "weekday" | "custom">("date");
  const [custom, setCustom] = useState("");
  const [people, setPeople] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const wall = when === "date" ? ch?.sameDate : when === "weekday" ? ch?.sameWeekday : custom;
  const first = wall ? fromZoneLocal(wall, tz) : null;
  const go = async () => {
    if (!src || !first) return;
    if (e.slots && !(await confirm({ title: `Replace the ${e.slots} slots with ${src.name}'s?`, body: "The programme is rebuilt from the earlier edition. Titles, people, line-ups and cover shifts on the current slots are lost.", confirmLabel: "Replace slots" }))) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api.events.copyEdition(e.id, { sourceId: src.id, firstStart: first, people, rowVer: e.rowVer, replace: !!e.slots });
      qc.setQueryData(eventKeys.one(e.id), r);
      void qc.invalidateQueries({ queryKey: ["events"] });
      toast.show(`${r.slots} slots copied from ${src.name}`);
      onClose();
    } catch (x) {
      setErr(x instanceof ApiError && x.fields ? Object.values(x.fields)[0]![0]! : errText(x));
    }
    setBusy(false);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      subtitle={e.name}
      title="Copy from an earlier edition"
      className="max-w-xl"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button onClick={() => void go()} loading={busy} disabled={!src || !first} disabledReason="Choose an edition and the first slot's start.">
            {e.slots ? "Replace with this edition" : "Copy edition"}
          </Button>
        </div>
      }
    >
      {!q.data ? (
        <p className="text-sm text-muted">Loading the editions…</p>
      ) : !items.length ? (
        <p className="text-sm text-muted">There's no earlier programmed event to copy from yet.</p>
      ) : (
        <div className="space-y-4">
          {err ? (
            <p className="rounded-xl bg-crit-soft px-3 py-2 text-sm font-bold text-crit" role="alert">
              {err}
            </p>
          ) : null}
          <Field label="Copy from" htmlFor="ce-src">
            <select id="ce-src" value={src?.id ?? ""} onChange={(x) => setSourceId(x.target.value)} className={selectClass()}>
              {items.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} · {x.slots} slots
                </option>
              ))}
            </select>
          </Field>
          {src ? (
            <p className="text-xs text-muted">
              {zoneRange(src.startsAt, src.endsAt, tz)} · {src.bands} bands · {src.shifts} cover shifts · {src.people} slots with people
            </p>
          ) : null}
          {ch ? (
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-bold text-ink">The first slot starts</legend>
              {(
                [
                  ["date", `On the same date: ${zoneWhen(fromZoneLocal(ch.sameDate, tz), tz)}`],
                  ["weekday", `On the same weekday: ${zoneWhen(fromZoneLocal(ch.sameWeekday, tz), tz)}`],
                  ["custom", "At another time"],
                ] as const
              ).map(([k, l]) => (
                <label key={k} className={cn("flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm", when === k ? "border-maroon-700 bg-cream-100" : "border-line")}>
                  <input type="radio" name="ce-when" checked={when === k} onChange={() => setWhen(k)} className="size-4 accent-maroon-700" />
                  {l}
                </label>
              ))}
              {when === "custom" ? <input type="datetime-local" aria-label="First slot starts" value={custom} onChange={(x) => setCustom(x.target.value)} className={inputClass()} /> : null}
              <p className="text-xs text-muted">Every slot moves by the same amount, so the days keep their order.</p>
            </fieldset>
          ) : null}
          <CheckRow checked={people} onChange={setPeople} label="Copy the people too, as Pencilled" hint="Ministers, line-ups, backup singers and cover shifts. Without this, only the structure comes over and every slot starts Open." />
          <p className="text-xs text-muted">Confirmations, notes, honorarium and history are never copied.</p>
        </div>
      )}
    </Dialog>
  );
}
