import { Chip, type ChipTone } from "@/components/ui/Chip";
import type { DetailItem } from "@/components/ui/DataTable";
import { dateOnly } from "@/features/people/parts";
import { formatStamp } from "@/lib/time";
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
