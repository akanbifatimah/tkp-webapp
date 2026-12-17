import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { useToast } from "@/components/ui/Toast";
import { inputClass, selectClass } from "@/features/admin/parts";
import { errMessage, fieldError } from "@/features/people/people-queries";
import type { DetailItem } from "@/components/ui/DataTable";
import { dateOnly } from "@/features/people/parts";
import { api } from "@/lib/api";
import { formatStamp } from "@/lib/time";
import { usePlaces } from "./mgt-queries";
import {
  CATEGORY_LABEL,
  CONDITION_LABEL,
  DESTINATION_LABEL,
  INCIDENT_STATUS_LABEL,
  OFFER_STATUS_LABEL,
  SEVERITY_LABEL,
  TASK_STATUS_LABEL,
  type IncidentStatus,
  type Offer,
  type OfferStatus,
  type Severity,
  type TaskStatus,
} from "./mgt-types";

const OFFER_TONE: Record<OfferStatus, ChipTone> = { offered: "warn", question: "gold", accepted: "phase", declined: "neutral", received: "ok", withdrawn: "neutral" };
export const OfferStatusChip = ({ status }: { status: OfferStatus }) => <Chip tone={OFFER_TONE[status]}>{OFFER_STATUS_LABEL[status]}</Chip>;

const SEVERITY_TONE: Record<Severity, ChipTone> = { low: "neutral", medium: "gold", high: "warn", critical: "crit" };
export const SeverityChip = ({ s }: { s: Severity }) => <Chip tone={SEVERITY_TONE[s]}>{SEVERITY_LABEL[s]}</Chip>;

const INCIDENT_TONE: Record<IncidentStatus, ChipTone> = { new: "crit", triaged: "warn", assigned: "phase", resolved: "ok", closed: "neutral" };
export const IncidentChip = ({ s }: { s: IncidentStatus }) => <Chip tone={INCIDENT_TONE[s]}>{INCIDENT_STATUS_LABEL[s]}</Chip>;

const TASK_TONE: Record<TaskStatus, ChipTone> = { open: "neutral", done: "warn", approved: "ok" };
export const TaskChip = ({ s }: { s: TaskStatus }) => <Chip tone={TASK_TONE[s]}>{TASK_STATUS_LABEL[s]}</Chip>;

/** Every field of a gift, for its View modal. */
export function offerDetails(o: Offer): DetailItem[] {
  return [
    ["Ref", o.ref],
    ["Item", o.item],
    ["Category", CATEGORY_LABEL[o.category]],
    ["Goes to", DESTINATION_LABEL[o.destination]],
    ["Quantity", `${o.quantity} ${o.unit}`],
    ["Condition", CONDITION_LABEL[o.condition]],
    ...(o.expiresOn ? ([["Best before", dateOnly(o.expiresOn)]] as DetailItem[]) : []),
    ...(o.forPastor ? ([["For", o.forPastor]] as DetailItem[]) : []),
    ["Given by", o.donor],
    ["Description", o.description || "None"],
    ["Message", o.message || "None"],
    ["Status", OFFER_STATUS_LABEL[o.status]],
    ...(o.question ? ([["Question asked", o.question]] as DetailItem[]) : []),
    ...(o.answer ? ([["Their answer", o.answer]] as DetailItem[]) : []),
    ...(o.declineReason ? ([["Why it was declined", o.declineReason]] as DetailItem[]) : []),
    ...(o.withdrawReason ? ([["Why they withdrew it", o.withdrawReason]] as DetailItem[]) : []),
    ["How it came", o.walkIn ? "Brought to the church (recorded by Burden Bearers)" : "Offered through Give an Item"],
    [o.walkIn ? "Recorded by" : "Reviewed by", o.reviewedBy ?? "Not yet"],
    [o.walkIn ? "Recorded" : "Offered", formatStamp(o.createdAt)],
    ["Received", o.receivedAt ? formatStamp(o.receivedAt) : "Not yet"],
  ];
}

export const textareaClass = "w-full rounded-xl border border-line bg-white p-3 text-sm";

/**
 * A list to pick from, with "Add" beside it so a missing entry can be made
 * without leaving the form (stores, places). `onCreate` saves it and returns
 * the name to select; its field error shows under the box.
 */
export function SelectWithAdd({
  id,
  value,
  onChange,
  options,
  noun,
  error,
  onCreate,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  noun: string;
  error?: string;
  onCreate: (name: string) => Promise<string>;
  placeholder?: string;
}) {
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [addErr, setAddErr] = useState<string | null>(null);
  const known = options.includes(value);
  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setAddErr(null);
    try {
      const made = await onCreate(name.trim());
      onChange(made);
      setAdding(false);
      setName("");
      toast.show(`${made} added`);
    } catch (e) {
      setAddErr(fieldError(e, "name") ?? errMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      {adding ? (
        <div className="space-y-1.5">
          <div className="flex gap-2">
            <input
              id={id}
              autoFocus
              value={name}
              maxLength={60}
              placeholder={`New ${noun}`}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.preventDefault(), void save());
                if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), setAdding(false));
              }}
              className={inputClass(!!addErr)}
            />
            <Button size="sm" className="h-11 shrink-0" disabled={!name.trim()} disabledReason={`Type the ${noun}'s name`} loading={busy} onClick={() => void save()}>
              Add
            </Button>
            <Button size="sm" variant="ghost" className="h-11 shrink-0" onClick={() => (setAdding(false), setName(""), setAddErr(null))}>
              Cancel
            </Button>
          </div>
          {addErr ? (
            <p role="alert" className="text-xs font-bold text-crit">
              {addErr}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="flex gap-2">
          <select id={id} value={known ? value : ""} onChange={(e) => onChange(e.target.value)} className={selectClass(known)}>
            <option value="">{placeholder ?? `Choose a ${noun}`}</option>
            {options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <Button size="sm" variant="ghost" className="h-11 shrink-0" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
            Add {noun}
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

/** The church's places (rooms and grounds), with "Add place" (TKP review, Dec 2026). */
export function PlaceSelect({ id, value, onChange, error }: { id: string; value: string; onChange: (v: string) => void; error?: string }) {
  const qc = useQueryClient();
  const places = usePlaces();
  return (
    <SelectWithAdd
      id={id}
      value={value}
      onChange={onChange}
      options={places.data?.items ?? []}
      noun="place"
      error={error}
      onCreate={async (name) => {
        const r = await api.mgt.addPlace(name);
        qc.setQueryData(["mgt", "places"], { items: r.items });
        return r.name;
      }}
    />
  );
}
