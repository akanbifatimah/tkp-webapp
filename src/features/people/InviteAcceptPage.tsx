import { useQuery } from "@tanstack/react-query";
import { Check, Eye, EyeOff, X } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { Skeleton } from "@/components/ui/misc";
import { inputClass } from "@/features/admin/parts";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { firstName } from "@/lib/names";
import { PASSWORD_RULES, checkPassword } from "@/lib/password-policy";
import { errMessage } from "./people-queries";

/** §1 step 5: the link in the invitation email. The person confirms and chooses a password. */
export function InviteAcceptPage() {
  const { token = "" } = useParams();
  const invite = useQuery({ queryKey: ["invite", token], queryFn: () => api.people.readInvite(token), retry: false });
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const rules = checkPassword(pw);

  const submit = async () => {
    setErr(null);
    if (!rules.ok) return setErr("Choose a password that meets every rule.");
    if (pw !== again) return setErr("The two passwords don't match.");
    setBusy(true);
    try {
      const r = await api.people.acceptInvite(token, pw);
      setDone(r.email);
    } catch (e) {
      setErr(errMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grain relative isolate flex min-h-svh flex-col items-center justify-center overflow-hidden bg-sanctuary px-4 py-10 text-cream-100 sm:px-8">
      <Logo large className="relative z-10 mb-8" />
      <div className="relative z-10 w-full max-w-md min-w-0 rounded-[28px] border border-white/60 bg-cream-100 p-6 text-ink shadow-panel sm:p-8">
        {invite.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : invite.isError ? (
          <Message title="This link doesn't work">{invite.error.message}</Message>
        ) : invite.data.expired ? (
          <Message title="This invitation has expired">Invitation links last 7 days. Ask the church office to send you a new one.</Message>
        ) : done ? (
          <Message title="You're all set">
            Your account is ready. Sign in with <b>{done}</b> and the password you just chose.
            <Link to="/sign-in" className="mt-5 flex h-11 items-center justify-center rounded-xl bg-maroon-700 text-sm font-bold text-cream-50 hover:bg-maroon-600">
              Go to sign in
            </Link>
          </Message>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div>
              <h1 className="font-display text-2xl font-bold">Welcome, {firstName(invite.data.fullName)}</h1>
              <p className="mt-1 text-sm text-muted">Confirm your TKP Hub account for {invite.data.email} by choosing a password.</p>
            </div>
            <label className="block">
              <span className="mb-1.5 block text-sm font-bold">Password</span>
              <span className="relative block">
                <input type={show ? "text" : "password"} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" className={cn(inputClass(), "pr-11")} autoFocus />
                <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted hover:text-ink">
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </span>
            </label>
            <ul className="space-y-1">
              {PASSWORD_RULES.map((r) => {
                const met = r.test(pw);
                return (
                  <li key={r.key} className={cn("flex items-center gap-2 text-xs font-semibold", met ? "text-ok" : "text-muted")}>
                    {met ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                    {r.label}
                  </li>
                );
              })}
            </ul>
            <label className="block">
              <span className="mb-1.5 block text-sm font-bold">Type it again</span>
              <input type={show ? "text" : "password"} value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" className={inputClass()} />
            </label>
            {err ? (
              <p className="text-sm font-bold text-crit" role="alert">
                {err}
              </p>
            ) : null}
            <Button type="submit" size="lg" className="w-full" loading={busy}>
              Confirm my account
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h1 className="font-display text-2xl font-bold">{title}</h1>
      <div className="mt-2 text-sm text-muted">{children}</div>
    </div>
  );
}
