import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, KeyRound, Mail, Trash2 } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { Link, NavLink, Outlet } from "react-router";
import { Button } from "@/components/ui/Button";
import { Card, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass } from "@/features/admin/parts";
import { useAuth } from "@/features/auth/auth";
import type { Profile } from "@/features/people/people-types";
import { CHANGE_PASSWORD_PATH } from "@/app/guards";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ROLE_LABEL } from "@/lib/permissions";

export const profileKey = ["me", "profile"] as const;
export const useProfile = () => useQuery({ queryKey: profileKey, queryFn: ({ signal }) => api.me.profile(signal) });

/**
 * Settings (PRD Dec 2026 §8.7, team feedback): every user's profile, password,
 * and, for people who sign certificates, their signature. It replaces the
 * signature and password buttons that sat at the bottom of the side menu.
 */
export function SettingsLayout() {
  const profile = useProfile();
  const tabs = [
    { to: "/account/settings", label: "Profile", end: true },
    { to: "/account/security", label: "Password" },
    ...(profile.data?.signsCertificates ? [{ to: "/account/signature", label: "My signature" }] : []),
  ];
  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader title="Settings" />
      <nav aria-label="Settings" className="flex gap-1.5 overflow-x-auto pb-1">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) => cn("shrink-0 rounded-full px-4 py-2 text-sm font-bold", isActive ? "bg-maroon-700 text-cream-50" : "bg-white text-ink ring-1 ring-line hover:bg-cream-100")}
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}

/** A photo read in the browser and shrunk to a 256 px square JPEG, so it stays small. */
function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const size = 256;
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const side = Math.min(img.width, img.height);
      c.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

export function ProfilePage() {
  const profile = useProfile();
  if (profile.isError) return <ErrorBanner>{profile.error.message}</ErrorBanner>;
  if (!profile.data) return <Skeleton className="h-96 w-full rounded-3xl" />;
  return <ProfileForm key={profile.data.id} p={profile.data} />;
}

function ProfileForm({ p }: { p: Profile }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ firstName: p.firstName, lastName: p.lastName, phone: p.phone ?? "", photo: p.photo });
  const [photoError, setPhotoError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api.me.saveProfile(f),
    onSuccess: (r) => {
      qc.setQueryData(profileKey, r);
      void qc.invalidateQueries({ queryKey: ["me"] });
      toast.show("Profile saved");
    },
  });
  const err = (k: string) => (save.error instanceof ApiError ? save.error.fields?.[k]?.[0] : undefined);
  const onPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setPhotoError("Use a JPG, PNG or WebP photo.");
    if (file.size > 8 * 1024 * 1024) return setPhotoError("That photo is over 8 MB. Try a smaller one.");
    setPhotoError(null);
    setF({ ...f, photo: await shrink(file) });
  };
  const initials = `${f.firstName[0] ?? ""}${f.lastName[0] ?? ""}`.toUpperCase();
  return (
    <Card className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        {f.photo ? (
          <img src={f.photo} alt="Your profile" className="size-20 rounded-full object-cover ring-2 ring-gold-300" />
        ) : (
          <span className="grid size-20 place-items-center rounded-full bg-linear-to-br from-gold-300 to-gold-600 font-display text-2xl font-bold text-maroon-950">{initials}</span>
        )}
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-bold text-ink hover:bg-cream-50">
            <Camera className="size-4" aria-hidden />
            {f.photo ? "Change photo" : "Add a photo"}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => void onPhoto(e)} />
          </label>
          {f.photo ? (
            <Button variant="subtle" icon={<Trash2 className="size-4" />} onClick={() => setF({ ...f, photo: null })}>
              Remove photo
            </Button>
          ) : null}
        </div>
        {photoError || err("photo") ? <p className="w-full text-xs font-bold text-crit">{photoError ?? err("photo")}</p> : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="First name" htmlFor="pf-first" error={err("firstName")}>
          <input id="pf-first" value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} className={inputClass(!!err("firstName"))} autoComplete="given-name" />
        </Field>
        <Field label="Last name" htmlFor="pf-last" error={err("lastName")}>
          <input id="pf-last" value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} className={inputClass(!!err("lastName"))} autoComplete="family-name" />
        </Field>
        <Field label="Phone" htmlFor="pf-phone">
          <input id="pf-phone" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} className={inputClass()} autoComplete="tel" />
        </Field>
        <Field label="Email" htmlFor="pf-email" hint="Your email is how TKP Hub knows you. Only an admin can change it.">
          <input id="pf-email" value={p.email} disabled className={inputClass()} />
        </Field>
      </div>
      <dl className="grid gap-3 rounded-2xl bg-cream-50 p-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs font-bold text-muted">Role</dt>
          <dd className="font-bold text-ink">{p.roles.map((r) => ROLE_LABEL[r]).join(", ")}</dd>
        </div>
        <div>
          <dt className="text-xs font-bold text-muted">Department</dt>
          <dd className="font-bold text-ink">{p.departmentName ?? "None"}</dd>
        </div>
        <div>
          <dt className="text-xs font-bold text-muted">Job title</dt>
          <dd className="font-bold text-ink">{p.jobTitle ?? "None"}</dd>
        </div>
      </dl>
      {save.error && !(save.error instanceof ApiError && save.error.fields) ? <ErrorBanner>{save.error.message}</ErrorBanner> : null}
      <div className="flex justify-end">
        <Button loading={save.isPending} onClick={() => save.mutate()}>
          Save profile
        </Button>
      </div>
    </Card>
  );
}

export function SecurityPage() {
  const { member } = useAuth();
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-maroon-100 text-maroon-700">
            <KeyRound className="size-5" aria-hidden />
          </span>
          <div>
            <h2 className="font-display text-lg font-semibold text-maroon-900">Change your password</h2>
            <p className="text-sm text-muted">You&apos;ll be signed out everywhere afterwards, then sign in with the new one.</p>
          </div>
        </div>
        <Link to={CHANGE_PASSWORD_PATH} className="inline-flex h-10 items-center rounded-xl bg-maroon-700 px-4 text-sm font-bold text-cream-50 hover:bg-maroon-600">
          Change password
        </Link>
      </Card>
      <Card className="flex items-start gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-gold-100 text-gold-800">
          <Mail className="size-5" aria-hidden />
        </span>
        <div>
          <h2 className="font-display text-lg font-semibold text-maroon-900">Forgot it?</h2>
          <p className="text-sm text-muted">
            Choose &quot;Forgot password?&quot; on the sign-in page and we&apos;ll email a reset link to <span className="font-bold text-ink">{member?.email}</span>. An admin can also send you one.
          </p>
        </div>
      </Card>
    </div>
  );
}
