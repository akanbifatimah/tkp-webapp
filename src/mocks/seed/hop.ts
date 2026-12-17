import { fromZoneLocal } from "@/features/events/event-time";
import {
  DEFAULT_POSITIONS,
  DEFAULT_SETTINGS,
  type Answer,
  type Band,
  type DeliveryChannel,
  type DeliveryKind,
  type DeliveryStatus,
  type HopEventStatus,
  type HopRole,
  type HopSettings,
  type InviteStatus,
  type LineupState,
  type MinisterStatus,
  type Position,
  type SlotInput,
  type TimeLogFlag,
  type TimeLogSource,
  type TimeLogStatus,
} from "@/features/hop/hop-types";
import { HOUR, stripLive, syncAssignments } from "../hop-model";
import { DEMO_PASSWORD, type StaffRecord } from "./staff";

/** 168HOP records (docs/API.md §26). Fictional people only: example.com emails, 555 numbers. */

export type HopMemberRecord = {
  id: string;
  userId: string | null;
  shortName: string;
  fullName: string;
  email: string;
  phone: string;
  roles: HopRole[];
  positionIds: string[];
  active: boolean;
  invite: { status: InviteStatus; sentAt: string | null; failReason: string | null };
  flag: "phone_conflict" | null;
  hasApp: boolean;
  rowVer: number;
};
export type HopSlotRecord = SlotInput & { id: string; rowVer: number; ministerStatus: MinisterStatus; statusVersion: number; actualStart: string | null; actualEnd: string | null; liveNote: string };
export type AssignmentRecord = { id: string; slotId: string; memberId: string; role: HopRole; positionId: string | null; answer: Answer; reason: string | null; answeredAt: string | null; replacedById: string | null };
export type TimeLogRecord = {
  id: string;
  memberId: string;
  role: HopRole;
  blockId: string;
  scheduledStart: string;
  scheduledEnd: string;
  clockIn: string | null;
  clockOut: string | null;
  source: TimeLogSource;
  status: TimeLogStatus;
  original: { clockIn: string | null; clockOut: string | null } | null;
  adjustment: { by: string; at: string; reason: string } | null;
  approvedBy: string | null;
  approvedAt: string | null;
  backupApproval: boolean;
  rejectReason: string | null;
  flags: TimeLogFlag[];
  rowVer: number;
};
export type DeliveryRecord = { id: string; kind: DeliveryKind; memberId: string; channel: DeliveryChannel; status: DeliveryStatus; at: string; error: string | null };
export type HopEventRecord = {
  id: string;
  name: string;
  year: number;
  timeZone: string;
  startsAt: string;
  endsAt: string;
  status: HopEventStatus;
  publishedAt: string | null;
  /** Each slot as members last saw it (for "notify only the people affected"). */
  published: Record<string, string>;
  settings: HopSettings;
  positions: Position[];
  bands: Band[];
  members: HopMemberRecord[];
  slots: HopSlotRecord[];
  assignments: AssignmentRecord[];
  timeLogs: TimeLogRecord[];
  deliveries: DeliveryRecord[];
  handovers: { id: string; by: string; at: string; text: string }[];
  promptAcks: Record<string, { by: string; at: string }>;
  /** Ministers' single-use confirmation links. */
  confirmTokens: { token: string; assignmentId: string; usedAt: string | null; expiresAt: string }[];
  rowVer: number;
};

const TZ = "America/Chicago";
const START = fromZoneLocal("2026-12-24T19:00", TZ);
const at = (h: number, min = 0) => new Date(Date.parse(START) + h * HOUR + min * 60_000).toISOString();
const pos = (key: string) => `pos-${key}`;

/** People on the roster who have no TKP Hub account yet: the seed gives them one (168HOP-only). */
const NEW_ACCOUNTS: [string, string][] = [
  ["h01", "Tunde Kalejaiye"], ["h02", "Ruth Badmus"], ["h03", "Bukola Adeyinka"], ["h04", "Femi Adesina"], ["h05", "Yemi Popoola"],
  ["h06", "Chidi Okeke"], ["h07", "Ifeoma Nwankwo"], ["h08", "David Mensah"], ["h09", "Tayo Ogunleye"], ["h10", "Seun Afolabi"],
  ["h11", "Grace Uche"], ["h12", "Kemi Lawson"], ["h13", "Dami Oladele"], ["h14", "Peter Adeoye"], ["h15", "Nike Bello"],
  ["h16", "Toyin Akande"], ["h17", "Ebun Cole"],
];

type M = [id: string, userId: string | null, short: string, full: string, roles: HopRole[], positions: string[], invite: InviteStatus];
const MEMBERS: M[] = [
  ["m01", "u28", "Bisi C", "Bisi Coker", ["choir_director"], [], "accepted"],
  ["m02", "u29", "Kunle O", "Kunle Ojo", ["duty_manager"], [], "accepted"],
  ["m03", "u31", "Funmi L", "Funmi Lawal", ["duty_manager"], [], "accepted"],
  ["m04", "u30", "Sola A", "Sola Adeniran", ["band"], ["bass_guitar"], "accepted"],
  ["m05", "u13", "Caleb J", "Caleb Johnson", ["backup"], [], "accepted"],
  ["m06", "h01", "Tunde K", "Tunde Kalejaiye", ["band"], ["piano_1", "piano_2"], "accepted"],
  ["m07", "h02", "Ruth B", "Ruth Badmus", ["backup"], [], "accepted"],
  ["m08", "h03", "Bukky A", "Bukola Adeyinka", ["choir_director"], [], "accepted"],
  ["m09", "h04", "Femi A", "Femi Adesina", ["duty_manager"], [], "accepted"],
  ["m10", "h05", "Yemi P", "Yemi Popoola", ["protocol"], [], "accepted"],
  ["m11", "h06", "Chidi O", "Chidi Okeke", ["band"], ["drums"], "sent"],
  ["m12", "h07", "Ify N", "Ifeoma Nwankwo", ["backup"], [], "sent"],
  ["m13", "h08", "David M", "David Mensah", ["band"], ["guitar"], "accepted"],
  ["m14", "h09", "Tayo O", "Tayo Ogunleye", ["band"], ["gdrum", "talking_drum"], "sent"],
  ["m15", "h10", "Seun A", "Seun Afolabi", ["band"], ["omele", "talking_drum"], "not_sent"],
  ["m16", "h11", "Grace U", "Grace Uche", ["protocol", "backup"], [], "accepted"],
  ["m17", "h12", "Kemi L", "Kemi Lawson", ["band", "backup"], ["piano_1", "piano_2"], "accepted"],
  ["m18", "h13", "Dami O", "Dami Oladele", ["duty_manager"], [], "accepted"],
  ["m19", "h14", "Peter A", "Peter Adeoye", ["band"], ["bass_guitar"], "sent"],
  ["m20", "h15", "Nike B", "Nike Bello", ["band"], ["drums"], "not_sent"],
  ["m21", "h16", "Toyin A", "Toyin Akande", ["backup"], [], "failed"],
  ["m22", "h17", "Ebun C", "Ebun Cole", ["protocol"], [], "accepted"],
  // Ministers: no TKP Hub account. They get their times by email and answer through the confirmation link.
  ["m30", null, "Pastor Adebayo", "Pastor Adebayo Ogunbiyi", ["minister"], [], "sent"],
  ["m31", null, "Prof Alabi", "Prof Olumide Alabi", ["minister"], [], "sent"],
  ["m32", null, "Min Precious", "Minister Precious Okon", ["minister"], [], "sent"],
  ["m33", null, "Pastor Funke", "Pastor Funke Adeola", ["minister"], [], "sent"],
  ["m34", null, "Evang Tobi", "Evangelist Tobi Ayo", ["minister"], [], "sent"],
  ["m35", null, "Pastor Eze", "Pastor Michael Eze", ["minister"], [], "sent"],
  ["m36", null, "Min Esther", "Minister Esther Johnson", ["minister"], [], "sent"],
  ["m37", null, "Bishop Ade", "Bishop Samuel Ade", ["minister"], [], "sent"],
  ["m38", null, "Pastor Ruth", "Pastor Ruth Okafor", ["minister"], [], "sent"],
  ["m39", null, "Youth Choir", "TKP Youth Choir", ["minister"], [], "sent"],
  ["m40", null, "Min Kingsley", "Minister Kingsley Obi", ["minister"], [], "sent"],
  ["m41", null, "Pastor Lola", "Pastor Lola Bankole", ["minister"], [], "sent"],
  // Added by form with a new email, but the phone is Isaac Ward's: flagged, never merged (brief, step 2).
  ["m42", null, "Joseph W", "Joseph Ward", ["band"], ["guitar"], "not_sent"],
];

const MINISTERS = MEMBERS.filter((m) => m[4].includes("minister")).map((m) => m[0]);
const BANDS: Band[] = [
  { id: "band-tkp", code: "TKP", name: "TKP Band", defaultLineup: { [pos("piano_1")]: "m06", [pos("piano_2")]: "m17", [pos("bass_guitar")]: "m04", [pos("guitar")]: "m13", [pos("drums")]: "m11", [pos("gdrum")]: "m14", [pos("omele")]: "m15" } },
  { id: "band-yth", code: "YTH", name: "Youth Band", defaultLineup: { [pos("piano_1")]: "m17", [pos("bass_guitar")]: "m19", [pos("drums")]: "m20" } },
  { id: "band-glr", code: "GLR", name: "Glory Band", defaultLineup: { [pos("piano_1")]: "m06", [pos("bass_guitar")]: "m19", [pos("drums")]: "m11", [pos("talking_drum")]: "m14", [pos("omele")]: "m15" } },
];
const BACKUPS = [["m05", "m07"], ["m12", "m21"], ["m16", "m07"]];
const DUTY = ["m03", "m02", "m09", "m18"];
// Grace (m16) is backup in rotation 2, so she does Protocol in rotation 0, never both at once.
const PROTOCOL = ["m16", "m10", "m22"];

const email = (full: string) => `${full.toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "")}@example.com`;
const e164 = (n: number) => `+1281555${String(1000 + n).slice(-4)}`;

/**
 * For the sign-in page's demo list (mock mode): each account's roles on the
 * 2026 roster, and the 168HOP-only accounts, which aren't in `STAFF`.
 */
export const HOP_DEMO = {
  roles: new Map(MEMBERS.filter((m) => m[1]).map((m) => [m[1]!, { roles: m[4], positions: m[5].map((k) => DEFAULT_POSITIONS.find((p) => p.key === k)?.label ?? k) }])),
  accounts: NEW_ACCOUNTS.map(([id, fullName]) => ({ id, fullName, email: email(fullName) })),
};

/** Adds the 168HOP-only accounts to `staff`, gives existing users the hop_member role, and returns the 2026 event. */
export function seedHop(staff: StaffRecord[]): HopEventRecord[] {
  for (const [id, fullName] of NEW_ACCOUNTS)
    staff.push({ id, fullName, email: email(fullName), phone: `(281) 555-02${id.slice(1)}`, roles: ["hop_member"], connectTeam: null, isActive: true, mustChangePassword: false, password: DEMO_PASSWORD, sessionsRevokedAt: 0, createdAt: "2026-12-01T16:00:00.000Z", lastSignInAt: null, rowVer: 1, signature: null });
  const user = (id: string | null) => (id ? staff.find((s) => s.id === id) : undefined);
  const members: HopMemberRecord[] = MEMBERS.map(([id, userId, shortName, fullName, roles, positions, invite], i) => {
    const u = user(userId);
    if (u && !u.roles.includes("hop_member")) u.roles.push("hop_member");
    const bounced = invite === "failed";
    return {
      id, userId, shortName, fullName, roles,
      email: bounced ? "toyin.akande@example.con" : (u?.email ?? email(fullName)), // a typo in the domain: the invite bounces
      phone: id === "m42" ? "+12815550115" : e164(i + 40),
      positionIds: positions.map(pos), active: true,
      invite: { status: invite, sentAt: invite === "not_sent" ? null : "2026-12-02T15:00:00.000Z", failReason: bounced ? "The mailbox doesn't exist." : null },
      flag: id === "m42" ? "phone_conflict" : null,
      hasApp: !!u && invite === "accepted",
      rowVer: 1,
    };
  });

  const positions: Position[] = DEFAULT_POSITIONS.map((p) => ({ ...p, id: pos(p.key) }));
  const slots: HopSlotRecord[] = [];
  for (let i = 0; i < 168; i++) {
    if (i === 120) continue; // a gap, for the checks
    const b = Math.floor(i / 6);
    const band = BANDS[b % 3]!;
    const lineup = positions.map((p) => {
      const memberId = band.defaultLineup[p.id] ?? null;
      const state: LineupState = memberId ? "assigned" : p.key === "piano_2" || p.key === "guitar" ? "open" : "na";
      return { positionId: p.id, memberId, state };
    });
    slots.push({
      id: `hs-${String(i).padStart(3, "0")}`,
      startsAt: at(i),
      endsAt: at(i + 1),
      ministerId: i % 41 === 40 ? null : MINISTERS[i % MINISTERS.length]!,
      bandId: band.id,
      lineup,
      backupIds: i === 30 ? [...BACKUPS[b % 3]!, "m06"] : [...BACKUPS[b % 3]!], // slot 30: Tunde is also on piano
      choirDirectorId: Math.floor(i / 24) % 2 === 0 ? "m01" : "m08",
      dutyManagerId: i === 140 || i === 141 ? null : DUTY[b % 4]!,
      protocolId: PROTOCOL[b % 3]!,
      note: "",
      rowVer: 1,
      ministerStatus: "none",
      statusVersion: 1,
      actualStart: null,
      actualEnd: null,
      liveNote: "",
    });
  }

  const e: HopEventRecord = {
    id: "hop-2026", name: "168 Hours of Praise 2026", year: 2026, timeZone: TZ, startsAt: START, endsAt: at(168),
    status: "published", publishedAt: "2026-12-03T16:00:00.000Z", published: {},
    settings: { ...DEFAULT_SETTINGS, messages: { ...DEFAULT_SETTINGS.messages } },
    positions, bands: BANDS, members, slots, assignments: [], timeLogs: [], deliveries: [], handovers: [], promptAcks: {}, confirmTokens: [], rowVer: 1,
  };
  for (const s of slots) syncAssignments(e, s, "confirmed");
  // Some answers are still waiting, and one minister has declined.
  e.assignments.forEach((a, i) => {
    if (i % 5 === 0) Object.assign(a, { answer: "pending" });
    else a.answeredAt = "2026-12-04T18:00:00.000Z";
  });
  const declined = e.assignments.find((a) => a.slotId === "hs-012" && a.role === "minister")!;
  Object.assign(declined, { answer: "declined", reason: "Travelling that week.", answeredAt: "2026-12-05T14:00:00.000Z" });
  for (const a of e.assignments.filter((x) => x.role === "minister" && x.answer === "pending"))
    e.confirmTokens.push({ token: `hopc-${a.slotId}-${a.memberId}`, assignmentId: a.id, usedAt: null, expiresAt: e.endsAt });
  e.published = Object.fromEntries(slots.map((s) => [s.id, JSON.stringify(stripLive(s))]));
  seedTimeLogs(e);
  seedDeliveries(e);
  return [e];
}

/** Hours from the first night, so Approvals and the time report have something in them (practice data). */
function seedTimeLogs(e: HopEventRecord) {
  const block = (m: string, role: HopRole) => `${m}:${role}:hs-000`;
  const log = (id: string, memberId: string, role: HopRole, status: TimeLogStatus, inAt: string | null, outAt: string | null, extra: Partial<TimeLogRecord> = {}): TimeLogRecord => ({
    id, memberId, role, blockId: block(memberId, role), scheduledStart: at(0), scheduledEnd: at(6), clockIn: inAt, clockOut: outAt, source: "self", status,
    original: null, adjustment: null, approvedBy: null, approvedAt: null, backupApproval: false, rejectReason: null, flags: [], rowVer: 1, ...extra,
  });
  e.timeLogs.push(
    log("tl-01", "m06", "band", "approved", at(0, -20), at(6, 5), { approvedBy: "m03", approvedAt: at(6, 30) }),
    log("tl-02", "m04", "band", "pending", at(0, -15), at(6, 2)),
    log("tl-03", "m03", "duty_manager", "pending", at(0, -30), at(6, 10)),
    log("tl-04", "m11", "band", "rejected", at(0, -10), at(9, 10), { rejectReason: "Clock-out is three hours after your last slot. Please correct it." }),
    log("tl-05", "m05", "backup", "approved", at(0, 45 - 60), at(6), { original: { clockIn: at(0, -40), clockOut: at(6) }, adjustment: { by: "m03", at: at(6, 20), reason: "Arrived at 6:45 pm, as on the sign-in sheet." }, approvedBy: "m03", approvedAt: at(6, 20) }),
    log("tl-06", "m17", "band", "clocked_in", at(0, -5), null, { flags: ["missing_clock_out"], scheduledEnd: at(12) }),
    log("tl-07", "m30", "minister", "pending", at(0, 2), at(0, 58), { source: "minister_actual", blockId: "m30:minister:hs-000", scheduledEnd: at(1) }),
  );
}

function seedDeliveries(e: HopEventRecord) {
  let n = 0;
  const add = (kind: DeliveryKind, memberId: string, channel: DeliveryChannel, status: DeliveryStatus, error: string | null = null) =>
    e.deliveries.push({ id: `dl-${++n}`, kind, memberId, channel, status, at: "2026-12-03T16:05:00.000Z", error });
  for (const m of e.members) {
    if (m.invite.status === "not_sent") continue;
    add(m.roles.includes("minister") ? "published" : "invite", m.id, "email", m.invite.status === "failed" ? "failed" : "delivered", m.invite.failReason);
    if (m.hasApp) add("published", m.id, "push", "delivered");
  }
}
