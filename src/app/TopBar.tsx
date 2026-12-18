import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CalendarCheck, CheckCheck, Gift, LogOut, Settings, ShieldAlert, Sparkles, UserPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router";
import { Tooltip } from "@/components/ui/Tooltip";
import { useAuth, useConfirmedSignOut } from "@/features/auth/auth";
import type { Notification } from "@/features/people/people-types";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { firstName } from "@/lib/names";
import { ROLE_LABEL } from "@/lib/permissions";
import { formatLongDay, formatStamp, greeting } from "@/lib/time";

const notificationsKey = ["me", "notifications"] as const;

const KIND_ICON: Record<Notification["kind"], typeof Bell> = {
  invite: UserPlus,
  donation: Gift,
  incident: ShieldAlert,
  task: CalendarCheck,
  stock: Sparkles,
  system: Bell,
};

/**
 * The top of every page (team feedback, Dec 2026): greeting and date, then the
 * notification bell, Settings and Sign out (which asks first).
 */
export function TopBar() {
  const { member, activeRole } = useAuth();
  const signOut = useConfirmedSignOut();
  const first = member ? firstName(member.fullName) : undefined;
  const icon = "grid size-10 place-items-center rounded-xl border border-line bg-white text-maroon-800 transition-colors hover:bg-cream-50 [&_svg]:size-4.5";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-5 sm:px-6 lg:px-10 lg:pt-7">
      <p className="text-sm font-semibold text-muted">
        {greeting()}
        {first ? `, ${first}` : ""} · <span className="text-maroon-700">{formatLongDay(new Date())}</span>
      </p>
      <div className="flex items-center gap-2">
        {activeRole ? (
          <span className="mr-1 hidden items-center gap-2 rounded-full border border-line bg-white py-1 pr-3 pl-1 text-xs font-bold text-maroon-800 md:inline-flex">
            {member?.photo ? <img src={member.photo} alt="" className="size-6 rounded-full object-cover" /> : null}
            <span className="rounded-full bg-maroon-100 px-2 py-0.5 text-maroon-700">{ROLE_LABEL[activeRole]}</span>
            {member?.fullName}
          </span>
        ) : null}
        <NotificationBell />
        <Tooltip label="Settings">
          <Link to="/account/settings" aria-label="Settings" className={icon}>
            <Settings />
          </Link>
        </Tooltip>
        <Tooltip label="Sign out">
          <button type="button" aria-label="Sign out" onClick={() => void signOut()} className={cn(icon, "hover:border-crit/30 hover:bg-crit-soft hover:text-crit")}>
            <LogOut />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, right: 0 });
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: notificationsKey, queryFn: ({ signal }) => api.me.notifications(signal), refetchInterval: 30_000 });
  const mark = useMutation({ mutationFn: api.me.markRead, onSuccess: (r) => qc.setQueryData(notificationsKey, r) });
  const unread = q.data?.unread ?? 0;

  // Place the panel under the bell (portalled, so the page's overflow can't clip it); close on Esc or a click outside.
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = button.current!.getBoundingClientRect();
      setPos({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) });
    };
    place();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!panel.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const go = (n: Notification) => {
    if (!n.read) mark.mutate({ ids: [n.id] });
    setOpen(false);
    if (n.link) navigate(n.link);
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative grid size-10 place-items-center rounded-xl border border-line bg-white text-maroon-800 transition-colors hover:bg-cream-50"
      >
        <Bell className="size-4.5" />
        {unread ? (
          <span className="absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-crit px-1 text-[11px] font-extrabold text-white ring-2 ring-cream-100">{unread > 9 ? "9+" : unread}</span>
        ) : null}
      </button>
      {open
        ? createPortal(
            <div
              ref={panel}
              role="dialog"
              aria-label="Notifications"
              style={{ top: pos.top, right: pos.right }}
              className="fixed z-90 flex max-h-[min(32rem,calc(100svh-6rem))] w-[min(24rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-panel"
            >
              <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                <h2 className="font-display text-base font-semibold text-maroon-900">Notifications</h2>
                <button
                  type="button"
                  disabled={!unread || mark.isPending}
                  onClick={() => mark.mutate({ all: true })}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-bold text-maroon-700 hover:bg-cream-100 disabled:opacity-40"
                >
                  <CheckCheck className="size-3.5" aria-hidden />
                  Mark all as read
                </button>
              </div>
              <ul className="flex-1 divide-y divide-line overflow-y-auto">
                {!q.data ? (
                  <li className="px-4 py-6 text-sm text-muted">Loading…</li>
                ) : !q.data.items.length ? (
                  <li className="px-4 py-8 text-center text-sm text-muted">You&apos;re all caught up.</li>
                ) : (
                  q.data.items.map((n) => {
                    const Icon = KIND_ICON[n.kind];
                    return (
                      <li key={n.id}>
                        <button type="button" onClick={() => go(n)} className={cn("flex w-full gap-3 px-4 py-3 text-left hover:bg-cream-50", !n.read && "bg-gold-100/40")}>
                          <span className={cn("mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg", n.read ? "bg-cream-200 text-muted" : "bg-maroon-100 text-maroon-700")}>
                            <Icon className="size-4" aria-hidden />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={cn("block text-sm", n.read ? "font-semibold text-ink" : "font-extrabold text-ink")}>{n.title}</span>
                            <span className="block text-xs text-muted">{n.body}</span>
                            <span className="mt-0.5 block text-[11px] font-semibold text-muted">{formatStamp(n.at)}</span>
                          </span>
                          {!n.read ? <span className="mt-2 size-2 shrink-0 rounded-full bg-crit" aria-label="Unread" /> : null}
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
