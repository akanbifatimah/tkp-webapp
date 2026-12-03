import type { Channel } from "@/features/events/event-types";
import type { ConfirmStatus, ReplyVia } from "@/features/events/publish-types";
import type { PersonRecord } from "./event-people";
import type { EventRecord } from "./events";

/** Confirmation requests (M10 step 5, EV-14). Kept apart from the server so the database can seed them. */
export type ConfirmationRecord = {
  id: string;
  eventId: string;
  slotId: string;
  personId: string;
  /** Stored hashed on a real backend; single use. */
  token: string;
  channel: Channel | null;
  status: ConfirmStatus;
  askedAt: string;
  askedById: string | null;
  repliedAt: string | null;
  via: ReplyVia | null;
  reason: string | null;
  /** The reminders sent, in hours before the slot. */
  reminders: number[];
};

const DAY = 86_400_000;
/** The channels someone agreed to and can be reached on (F-4, C-15). */
export const channelsOf = (p: PersonRecord | undefined): Channel[] => (p ? (["email", "whatsapp", "text"] as Channel[]).filter((c) => p.consent[c].given && (c === "email" ? !!p.email : !!p.phone)) : []);


/** Requests for the seeded 168HOP 2026 slots that are Invited (waiting) or Confirmed (replied by link). */
export function seedConfirmations(events: EventRecord[], people: PersonRecord[]): ConfirmationRecord[] {
  const out: ConfirmationRecord[] = [];
  const e = events.find((x) => x.id === "evt-hop26");
  if (!e) return out;
  let n = 0;
  for (const s of e.slots)
    for (const x of s.participants) {
      if (s.status !== "invited" && s.status !== "confirmed") continue;
      const p = people.find((y) => y.id === x.personId);
      const ch = channelsOf(p)[0] ?? null;
      if (!ch) continue;
      const asked = s.invitedAt ?? "2026-11-05T15:00:00.000Z";
      n += 1;
      out.push({
        id: `cf-seed-${n}`,
        eventId: e.id,
        slotId: s.id,
        personId: x.personId,
        token: `seed${String(n).padStart(4, "0")}${s.id.slice(-3)}`,
        channel: ch,
        status: s.status === "confirmed" ? "confirmed" : "pending",
        askedAt: asked,
        askedById: "u29",
        repliedAt: s.status === "confirmed" ? new Date(Date.parse(asked) + 2 * DAY).toISOString() : null,
        via: s.status === "confirmed" ? "link" : null,
        reason: null,
        reminders: [],
      });
    }
  return out;
}
