import { ChevronDown, FlaskConical } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { ROLE_LABEL, ROLE_SUMMARY, type Role } from "@/lib/permissions";
import { HOP_ROLE_LABEL, type HopRole } from "@/features/hop/hop-types";
import { HOP_DEMO } from "@/mocks/seed/hop";
import { DEMO_PASSWORD, STAFF } from "@/mocks/seed/staff";

/** "168HOP: Band (Piano 1, Piano 2)": roles on the roster aren't account roles, so they're named apart. */
function hopRoles(userId: string) {
  const r = HOP_DEMO.roles.get(userId);
  if (!r) return null;
  return `168HOP: ${r.roles.map((x) => HOP_ROLE_LABEL[x]).join(" + ")}${r.positions.length ? ` (${r.positions.join(", ")})` : ""}`;
}

/** What each 168HOP roster role does, for the demo tooltips. */
const HOP_ROLE_SUMMARY: Record<HopRole, string> = {
  choir_director: "Runs 168 Hours of Praise: builds and publishes the roster, sees everyone's contacts, approves hours and exports.",
  duty_manager: "Runs shifts on the day: the live view of who's on, clocking in and approving hours. Sees everyone's contacts.",
  minister: "Ministers in their slots and confirms or declines them.",
  backup: "Sees their own slots in My schedule, confirms or declines them, and clocks in on the day.",
  band: "Sees their own slots in My schedule, confirms or declines them, and clocks in on the day.",
  protocol: "Looks after the ministers: sees the ministers' contacts and the live view, and clocks in.",
};

/** The tooltip for one demo account: what they can do. */
function accountTip(id: string, roles: readonly Role[] = []) {
  const parts = roles.map((r) => ROLE_SUMMARY[r]);
  const hop = HOP_DEMO.roles.get(id);
  if (hop) parts.push(`168HOP: ${[...new Set(hop.roles.map((r) => HOP_ROLE_SUMMARY[r]))].join(" ")}`);
  return parts.join(" ");
}

/** A small tooltip above the account, drawn over the page so the scrolling list can't clip it. */
function Tip({ text, children }: { text: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const show = () => {
    const r = ref.current?.firstElementChild?.getBoundingClientRect();
    if (!r) return;
    const half = Math.min(144, window.innerWidth / 2 - 8);
    setPos({ top: r.top - 8, left: Math.min(Math.max(r.left + r.width / 2, half + 8), window.innerWidth - half - 8) });
  };
  const hide = () => setPos(null);
  return (
    <span ref={ref} className="contents" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      {children}
      {pos
        ? createPortal(
            <span
              role="tooltip"
              className="pointer-events-none fixed z-100 w-max max-w-72 -translate-x-1/2 -translate-y-full rounded-lg bg-ink px-3 py-2 text-left text-xs leading-relaxed font-semibold text-cream-50 shadow-lift"
              style={{ top: pos.top, left: pos.left }}
            >
              {text}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}

/**
 * Mock mode only: one click fills in a fictional account for any role, so
 * every cell of the access matrix can be tried. Never shown against the real API.
 */
/**
 * One click signs in as a role and opens where that role works. The 168HOP
 * roles are on the roster, not the account, so each button names the person too.
 */
// The same people as the mobile app's demo logins (tkp-hub-mobile DemoLogins), so a role means one person everywhere.
const QUICK: { label: string; email: string; to: string; tip: string }[] = [
  { label: "Choir Director", email: "bukola.adeyinka@example.com", to: "/hop", tip: HOP_ROLE_SUMMARY.choir_director },
  { label: "Duty Manager", email: "funmi.lawal@example.com", to: "/hop", tip: HOP_ROLE_SUMMARY.duty_manager },
  { label: "Band member", email: "tunde.kalejaiye@example.com", to: "/hop", tip: HOP_ROLE_SUMMARY.band },
  { label: "Choir Backup", email: "ruth.badmus@example.com", to: "/hop", tip: HOP_ROLE_SUMMARY.backup },
  { label: "Protocol", email: "yemi.popoola@example.com", to: "/hop", tip: HOP_ROLE_SUMMARY.protocol },
  {
    label: "Church Admin (starts a year)",
    email: "esther.coleman@example.com",
    to: "/hop",
    tip: "Starts a new 168 Hours of Praise year and picks its Choir Director. Also runs the church dashboard, Welcome and both Connect teams.",
  },
];
const ALL = [...STAFF.map((s) => ({ id: s.id, email: s.email, fullName: s.fullName })), ...HOP_DEMO.accounts];

export function DemoAccounts({ onPick, onSignIn }: { onPick: (email: string, password: string) => void; onSignIn: (email: string, password: string, to: string) => void }) {
  const [open, setOpen] = useState(false);
  const [hopOpen, setHopOpen] = useState(false);
  return (
    <div className="mt-5 rounded-2xl border border-dashed border-gold-400 bg-gold-100/50">
      <button
        type="button"
        onClick={() => setHopOpen((o) => !o)}
        aria-expanded={hopOpen}
        className="flex w-full items-center justify-between gap-2 px-4 pt-3 pb-1 text-left text-[13px] font-extrabold text-gold-800"
      >
        Sign in to 168 Hours of Praise as
        <ChevronDown className={cn("size-4 transition-transform", hopOpen && "rotate-180")} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {hopOpen ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="overflow-hidden px-4"
          >
            <div className="mt-1 flex flex-wrap gap-1.5">
              {QUICK.map((x) => {
                const who = ALL.find((s) => s.email === x.email);
                return who ? (
                  <Tip key={x.label} text={`${x.tip} Click to sign in as ${who.fullName}.`}>
                    <button
                      type="button"
                      onClick={() => onSignIn(x.email, DEMO_PASSWORD, x.to)}
                      className="rounded-full bg-white px-3 py-1.5 text-left text-xs font-bold text-maroon-800 ring-1 ring-gold-300 hover:bg-maroon-700 hover:text-cream-50"
                    >
                      {x.label} <span className="font-semibold opacity-70">· {who.fullName}</span>
                    </button>
                  </Tip>
                ) : null;
              })}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-[13px] font-extrabold text-gold-800"
      >
        <span className="flex items-center gap-2">
          <FlaskConical className="size-4" aria-hidden />
          All demo accounts (mock data)
        </span>
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.ul
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="grid max-h-64 gap-1 overflow-y-auto px-2 pb-2"
          >
            {STAFF.map((s) => (
              <li key={s.id}>
                <Tip text={accountTip(s.id, s.roles)}>
                  <button
                    type="button"
                    onClick={() => onPick(s.email, DEMO_PASSWORD)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[13px] hover:bg-white"
                  >
                    <span className="font-bold text-ink">{s.fullName}</span>
                    <span className="text-right text-xs font-semibold text-muted">
                      {s.roles.map((r) => ROLE_LABEL[r]).join(" + ")}
                      {s.mgtModules?.length ? ` (${s.mgtModules.join(", ")})` : ""}
                      {s.invite && s.invite.status !== "confirmed" ? ` · invitation ${s.invite.status}, open /invite/${s.inviteToken}` : ""}
                      {s.isActive ? "" : " · inactive"}
                      {s.mustChangePassword ? " · temporary password" : ""}
                      {!s.connectTeam && (s.roles.includes("integration_team") || s.roles.includes("church_office")) ? " · no team" : ""}
                      {hopRoles(s.id) ? <span className="block text-maroon-700">{hopRoles(s.id)}</span> : null}
                    </span>
                  </button>
                </Tip>
              </li>
            ))}
            <li className="px-3 pt-3 pb-1 text-[11px] font-extrabold tracking-wider text-gold-800 uppercase">168 Hours of Praise only</li>
            {HOP_DEMO.accounts.map((s) => (
              <li key={s.id}>
                <Tip text={accountTip(s.id)}>
                  <button
                    type="button"
                    onClick={() => onPick(s.email, DEMO_PASSWORD)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[13px] hover:bg-white"
                  >
                    <span className="font-bold text-ink">{s.fullName}</span>
                    <span className="text-right text-xs font-semibold text-maroon-700">{hopRoles(s.id)}</span>
                  </button>
                </Tip>
              </li>
            ))}
          </motion.ul>
        ) : null}
      </AnimatePresence>
      <p className="px-4 pb-3 text-xs text-gold-800/80">
        Password for every demo account: <code className="font-bold">{DEMO_PASSWORD}</code>
      </p>
    </div>
  );
}
