import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import { NavLink } from "react-router";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { cn } from "@/lib/cn";
import { ADMIN_ROLES, ROLE_LABEL, type Role } from "@/lib/permissions";
import type { AccountStatus, InviteStatus, PeopleUser, Registration, RoleCard } from "./people-types";
import { ACCOUNT_STATUS_LABEL, INVITE_LABEL, REGISTRATION_LABEL } from "./people-types";

/** Pill tabs that are links, so each tab has its own address. */
export function PillTabs({ label, tabs }: { label: string; tabs: { to: string; label: string; count?: number | null; end?: boolean }[] }) {
  return (
    <nav aria-label={label} className="flex gap-1.5 overflow-x-auto pb-1">
      {tabs.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={t.end}
          className={({ isActive }) =>
            cn("flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold", isActive ? "bg-maroon-700 text-cream-50" : "bg-white text-ink ring-1 ring-line hover:bg-cream-100")
          }
        >
          {t.label}
          {t.count ? <span className="rounded-full bg-gold-300 px-1.5 text-xs leading-5 text-maroon-950 tabular">{t.count}</span> : null}
        </NavLink>
      ))}
    </nav>
  );
}

const ACCOUNT_TONE: Record<AccountStatus, ChipTone> = { invited: "warn", active: "ok", deactivated: "neutral" };
export const AccountChip = ({ status }: { status: AccountStatus }) => <Chip tone={ACCOUNT_TONE[status]}>{ACCOUNT_STATUS_LABEL[status]}</Chip>;

const INVITE_TONE: Record<InviteStatus, ChipTone> = { sent: "warn", confirmed: "ok", expired: "crit", revoked: "neutral" };
export const InviteChip = ({ status }: { status: InviteStatus }) => <Chip tone={INVITE_TONE[status]}>{INVITE_LABEL[status]}</Chip>;

const REG_TONE: Record<Registration, ChipTone> = { registered: "ok", invited: "warn", expired: "crit", not_invited: "neutral" };
export const RegistrationChip = ({ r }: { r: Registration }) => <Chip tone={REG_TONE[r]}>{REGISTRATION_LABEL[r]}</Chip>;

/** Every role and template a person holds, as one readable line. */
export function roleNames(u: Pick<PeopleUser, "roles" | "templateIds">, cards: RoleCard[] | undefined) {
  const templates = u.templateIds.map((id) => cards?.find((c) => c.id === id)?.name).filter(Boolean) as string[];
  return [...templates, ...u.roles.map((r) => ROLE_LABEL[r])];
}

export function RoleList({ u, cards }: { u: Pick<PeopleUser, "roles" | "templateIds">; cards: RoleCard[] | undefined }) {
  const names = roleNames(u, cards);
  if (!names.length) return <span className="text-muted">None</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {names.slice(0, 2).map((n) => (
        <Chip key={n} tone={ADMIN_ROLES.some((r) => ROLE_LABEL[r] === n) ? "maroon" : "neutral"}>
          {n}
        </Chip>
      ))}
      {names.length > 2 ? <Chip>+{names.length - 2}</Chip> : null}
    </span>
  );
}

/** Roles and templates to tick. Admin roles only show for someone who may give them. */
export function RolePicker({
  cards,
  roles,
  templateIds,
  onChange,
  canGiveAdmin,
  invalid,
}: {
  cards: RoleCard[];
  roles: Role[];
  templateIds: string[];
  onChange: (roles: Role[], templateIds: string[]) => void;
  canGiveAdmin: boolean;
  invalid?: boolean;
}) {
  const shown = cards.filter((c) => !c.builtIn || canGiveAdmin || !ADMIN_ROLES.includes(c.id as Role) || roles.includes(c.id as Role));
  const toggle = (c: RoleCard) => {
    if (c.builtIn) {
      const r = c.id as Role;
      onChange(roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r], templateIds);
    } else onChange(roles, templateIds.includes(c.id) ? templateIds.filter((x) => x !== c.id) : [...templateIds, c.id]);
  };
  const ticked = (c: RoleCard) => (c.builtIn ? roles.includes(c.id as Role) : templateIds.includes(c.id));
  const locked = (c: RoleCard) => c.builtIn && ADMIN_ROLES.includes(c.id as Role) && !canGiveAdmin;
  return (
    <div className={cn("max-h-64 divide-y divide-line overflow-y-auto rounded-xl border bg-white", invalid ? "border-crit" : "border-line")}>
      {shown.map((c) => (
        <label key={c.id} className={cn("flex items-start gap-3 px-3.5 py-2.5", locked(c) ? "cursor-not-allowed opacity-60" : "hover:bg-cream-50")}>
          <input type="checkbox" checked={ticked(c)} disabled={locked(c)} onChange={() => toggle(c)} className="mt-0.5 size-4 accent-maroon-700" />
          <span className="min-w-0">
            <span className="flex items-center gap-2 text-sm font-bold text-ink">
              {c.name}
              {!c.builtIn ? <Chip tone="gold">Template</Chip> : null}
            </span>
            <span className="block text-xs text-muted">{c.description}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

/** A link with a copy button (the demo invitation link). */
export function CopyLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  const full = link.startsWith("http") ? link : `${window.location.origin}${link}`;
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-cream-50 p-2 pl-3">
      <a href={link} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-sm font-semibold text-maroon-700 underline">
        {full}
      </a>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(full);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        }}
        className="flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-bold text-ink ring-1 ring-line hover:bg-cream-100"
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export const dateOnly = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)) : "");

/** CSV text downloaded as a file. */
export function downloadText(name: string, text: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
