import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, setUnauthorizedHandler, type MfaChallenge, type SignInResponse } from "@/lib/api";
import { permissionsFor, type Permission, type Role } from "@/lib/permissions";
import { session } from "@/lib/session";
import type { Member } from "@/lib/types";

/**
 * Who is signed in, what they may do, and keeping the session alive.
 * - 1-hour token renewed silently before it expires (API-A2, UI-G6)
 * - any 401 ends the session and returns to Sign in, then back to the same page
 * - several roles → a role switcher picks the active one (PRD); TKP Connect people have one
 */

type AuthState = {
  status: "loading" | "signed-out" | "signed-in";
  member: Member | null;
  activeRole: Role | null;
  setActiveRole: (role: Role) => void;
  has: (p: Permission) => boolean;
  /** Password step. Staff get an MFA challenge instead of a session (PRD A-2). */
  signIn: (email: string, password: string) => Promise<SignInResult>;
  /** Code step: completes the sign-in; `remember` skips the code on this browser for 30 days. */
  verifyMfa: (ticket: string, code: string, remember: boolean) => Promise<Member>;
  signOut: () => Promise<void>;
  /** Forget the session locally (the server already ended it, e.g. after a password change). */
  endSession: (reason: EndReason) => void;
  /** Why the last session ended, so Sign in can say the right thing. */
  endReason: EndReason | null;
};

/**
 * expired = the server refused the session (401): come back to the same page after signing in (UI-G6).
 * signed-out = the person chose Sign out. password-changed = API-A6 ended every session.
 * idle = no activity for the idle time in Settings (PRD 4.3): also comes back to the same page.
 */
export type EndReason = "expired" | "signed-out" | "password-changed" | "idle";

export type SignInResult = { kind: "done"; member: Member } | { kind: "mfa"; challenge: MfaChallenge };

const AuthContext = createContext<AuthState | null>(null);

const ROLE_KEY = "tkp.activeRole";
/** Remembered devices: email → device token ("Remember this device for 30 days"). Kept across sign-outs. */
const DEVICES_KEY = "tkp.trustedDevices";
const readDevices = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(DEVICES_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
};
const writeDevice = (email: string, token: string | null) => {
  const all = readDevices();
  if (token) all[email.toLowerCase()] = token;
  else delete all[email.toLowerCase()];
  localStorage.setItem(DEVICES_KEY, JSON.stringify(all));
};
/** A short, readable name for this browser, for the audit log. */
const deviceLabel = () => {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "A browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
};
const EXPIRES_KEY = "tkp.expiresAt";
/** Renew this long before expiry. */
const RENEW_LEAD_MS = 5 * 60 * 1000;

export const ME_KEY = ["me"] as const;

function readActiveRole(member: Member | null): Role | null {
  if (!member) return null;
  const saved = sessionStorage.getItem(ROLE_KEY) as Role | null;
  return saved && member.roles.includes(saved) ? saved : (member.roles[0] ?? null);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [hasToken, setHasToken] = useState(() => !!session.get());
  const [expiresAt, setExpiresAt] = useState<number | null>(() => Number(sessionStorage.getItem(EXPIRES_KEY)) || null);
  const [roleChoice, setRoleChoice] = useState<Role | null>(null);
  const [endReason, setEndReason] = useState<EndReason | null>(null);

  useEffect(() => {
    const unsubscribe = session.subscribe(() => setHasToken(!!session.get()));
    return () => {
      unsubscribe();
    };
  }, []);

  const me = useQuery({
    queryKey: ME_KEY,
    queryFn: ({ signal }) => api.auth.me(signal).then((r) => r.member),
    enabled: hasToken,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const clear = useCallback((reason: EndReason = "expired") => {
    setEndReason(reason);
    session.set(null);
    sessionStorage.removeItem(EXPIRES_KEY);
    sessionStorage.removeItem(ROLE_KEY);
    setExpiresAt(null);
    setRoleChoice(null);
    qc.clear();
  }, [qc]);

  // Any 401 on a signed-in call ends the session (API-A3: deactivated, revoked, expired).
  useEffect(() => {
    setUnauthorizedHandler(() => clear("expired"));
    return () => setUnauthorizedHandler(null);
  }, [clear]);

  const accept = useCallback(
    (res: SignInResponse) => {
      session.set(res.token);
      const exp = new Date(res.expiresAt).getTime();
      sessionStorage.setItem(EXPIRES_KEY, String(exp));
      setExpiresAt(exp);
      qc.setQueryData(ME_KEY, res.member);
    },
    [qc],
  );

  // Silent renewal (API-A2). The server enforces the 12-hour ceiling.
  useEffect(() => {
    if (!hasToken || !expiresAt) return;
    const wait = Math.max(5_000, expiresAt - Date.now() - RENEW_LEAD_MS);
    const t = window.setTimeout(() => {
      api.auth.renew().then(accept).catch(() => clear("expired"));
    }, wait);
    return () => window.clearTimeout(t);
  }, [hasToken, expiresAt, accept, clear]);

  const start = useCallback(
    (res: SignInResponse) => {
      sessionStorage.removeItem(ROLE_KEY);
      setRoleChoice(null);
      setEndReason(null);
      accept(res);
      return res.member;
    },
    [accept],
  );

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      const key = email.trim().toLowerCase();
      const known = readDevices()[key];
      const res = await api.auth.signIn(email, password, known);
      if ("mfa" in res) {
        // The server didn't accept the remembered device (expired or revoked): forget it here too.
        if (known) writeDevice(key, null);
        return { kind: "mfa", challenge: res.mfa };
      }
      return { kind: "done", member: start(res) };
    },
    [start],
  );

  const verifyMfa = useCallback(
    async (ticket: string, code: string, remember: boolean) => {
      const res = await api.auth.verifyMfa(ticket, code, remember, deviceLabel());
      if (res.device) writeDevice(res.member.email, res.device.token);
      return start(res);
    },
    [start],
  );

  const signOut = useCallback(async () => {
    await api.auth.signOut().catch(() => undefined);
    clear("signed-out");
  }, [clear]);

  const member = hasToken ? (me.data ?? null) : null;
  const activeRole = roleChoice && member?.roles.includes(roleChoice) ? roleChoice : readActiveRole(member);

  const setActiveRole = useCallback((role: Role) => {
    sessionStorage.setItem(ROLE_KEY, role);
    setRoleChoice(role);
  }, []);

  const value = useMemo<AuthState>(() => {
    const perms = activeRole ? permissionsFor([activeRole]) : new Set<Permission>();
    // 168HOP access comes from the roster, not from a job role: being on it shows the module whatever role is chosen (§26).
    if (member?.roles.includes("hop_member")) perms.add("hop.view");
    // Templates, TKP 360 modules and heading a department apply whatever role is chosen (PRD Dec 2026 §1).
    for (const p of member?.extraPermissions ?? []) perms.add(p);
    return {
      status: !hasToken ? "signed-out" : member ? "signed-in" : me.isError ? "signed-out" : "loading",
      member,
      activeRole,
      setActiveRole,
      has: (p) => perms.has(p),
      signIn,
      verifyMfa,
      signOut,
      endSession: clear,
      endReason,
    };
  }, [hasToken, member, me.isError, activeRole, setActiveRole, signIn, verifyMfa, signOut, clear, endReason]);

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth() {
  const ctx = use(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

/** Sign out, after a confirmation (dangerous actions always ask first). */
export function useConfirmedSignOut() {
  const { signOut } = useAuth();
  const confirm = useConfirm();
  return async () => {
    const ok = await confirm({
      title: "Sign out of TKP Hub?",
      body: "You will need your email and password to sign back in. Anything you have not saved on this page will be lost.",
      confirmLabel: "Sign out",
    });
    if (ok) await signOut();
  };
}

/** Only same-site paths may be returned to after sign-in (UI-G6). */
export function safeNext(next: string | null): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  if (next.startsWith("/sign-in")) return null;
  return next;
}
