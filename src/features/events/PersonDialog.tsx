import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass } from "@/features/admin/parts";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useQueryClient } from "@tanstack/react-query";
import { CheckRow, errText } from "./event-parts";
import { AddInline, ChipToggles, useAddToList } from "./directory-lists";
import { useDirectoryLists } from "./event-queries";
import { CHANNEL_LABEL, DEFAULT_TITLES, PERSON_TAG_LABEL, type Channel, type DirectoryPerson, type PersonInput, type PersonTag } from "./event-types";

/**
 * Add or change someone in the programme directory (EV-7). Ministers don't
 * need accounts. Duplicates are found by email or phone, never by name (A-1).
 * Contact details are never sent back to the screen, so on edit a blank
 * email or phone keeps what's there.
 */
export function PersonDialog({
  open,
  onClose,
  person,
  onSaved,
  defaultTags = ["minister"],
}: {
  open: boolean;
  onClose: () => void;
  person: DirectoryPerson | null;
  onSaved?: (p: DirectoryPerson) => void;
  defaultTags?: PersonTag[];
}) {
  return open ? <Form key={person?.id ?? "new"} onClose={onClose} person={person} onSaved={onSaved} defaultTags={defaultTags} /> : null;
}

function Form({ onClose, person, onSaved, defaultTags }: { onClose: () => void; person: DirectoryPerson | null; onSaved?: (p: DirectoryPerson) => void; defaultTags: PersonTag[] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [v, setV] = useState<PersonInput>(() => ({
    name: person?.name ?? "",
    titles: person?.titles ?? [],
    organisation: person?.organisation ?? "RCCG The King's Palace",
    email: "",
    phone: "",
    country: person?.country ?? "US",
    notes: person?.notes ?? "",
    tags: person?.tags ?? defaultTags,
    youth: person?.youth ?? false,
    active: person?.active ?? true,
    consent: {
      email: person?.consent.email.given ?? false,
      whatsapp: person?.consent.whatsapp.given ?? false,
      text: person?.consent.text.given ?? false,
    },
  }));
  const set = (p: Partial<PersonInput>) => setV((x) => ({ ...x, ...p }));
  const err = (k: string) => fields[k]?.[0];
  const lists = useDirectoryLists();
  const add = useAddToList();
  const canAdd = lists.data?.canManage ?? false;
  const titleItems = (lists.data?.titles.map((t) => t.label) ?? DEFAULT_TITLES).map((t) => ({ key: t, label: t }));
  const tagItems = lists.data?.tags.map((t) => ({ key: t.key, label: t.label })) ?? Object.entries(PERSON_TAG_LABEL).map(([key, label]) => ({ key, label }));
  // Keep chosen titles in the list's order, so "Pastor Dr" never reads "Dr Pastor".
  const ordered = (ts: string[]) => titleItems.map((t) => t.key).filter((t) => ts.includes(t));

  const submit = async () => {
    setBusy(true);
    setFields({});
    setError(null);
    try {
      const r = person ? await api.events.editPerson(person.id, { ...v, rowVer: person.rowVer }) : await api.events.addPerson(v);
      void qc.invalidateQueries({ queryKey: ["events", "people"] });
      void qc.invalidateQueries({ queryKey: ["events", "programme"] });
      toast.show(`${r.person.name} ${person ? "updated" : "added to the directory"}${r.assumedUs ? ". The phone number was saved as a US number" : ""}`);
      onSaved?.(r.person);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.fields) setFields(e.fields);
      else setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      subtitle={person ? "Programme directory" : "Add to the programme directory"}
      title={person ? [person.title, person.name].filter(Boolean).join(" ") : "New person"}
      className="max-w-2xl"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={busy}>
            {person ? "Save changes" : "Add person"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {error ? (
          <p className="rounded-xl bg-crit-soft px-3 py-2 text-sm font-bold text-crit" role="alert">
            {error}
          </p>
        ) : null}
        <Field label="Name" htmlFor="pd-name" error={err("name")}>
          <input id="pd-name" value={v.name} onChange={(e) => set({ name: e.target.value })} className={inputClass(!!err("name"))} maxLength={80} />
        </Field>
        <fieldset>
          <legend className="mb-1 text-sm font-bold text-ink">Title</legend>
          <p className="mb-2 text-xs text-muted">Choose one or more{v.titles.length ? `: shown as "${[...ordered(v.titles), v.name.trim() || "Name"].join(" ")}"` : "."}</p>
          <div className="flex flex-wrap items-start gap-2">
            <ChipToggles label="Title" items={titleItems} selected={v.titles} onChange={(titles) => set({ titles: ordered(titles) })} />
            {canAdd ? (
              <AddInline
                noun="title"
                max={20}
                onAdd={async (l) => {
                  const r = await add.title(l);
                  const made = r.titles.find((t) => t.label.toLowerCase() === l.trim().toLowerCase())?.label;
                  if (made) setV((x) => ({ ...x, titles: r.titles.map((t) => t.label).filter((t) => [...x.titles, made].includes(t)) }));
                }}
              />
            ) : null}
          </div>
          {err("title") ? (
            <p role="alert" className="mt-1.5 text-xs font-bold text-crit">
              {err("title")}
            </p>
          ) : null}
        </fieldset>
        <Field label="Church or organisation" htmlFor="pd-org" error={err("organisation")}>
          <input id="pd-org" value={v.organisation} onChange={(e) => set({ organisation: e.target.value })} className={inputClass(!!err("organisation"))} maxLength={120} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email" htmlFor="pd-email" error={err("email")} hint={person?.hasEmail ? `Saved as ${person.email}. Leave blank to keep it.` : undefined}>
            <input id="pd-email" type="email" value={v.email} onChange={(e) => set({ email: e.target.value })} className={inputClass(!!err("email"))} autoComplete="off" />
          </Field>
          <Field
            label="Phone"
            htmlFor="pd-phone"
            error={err("phone")}
            hint={person?.hasPhone ? `Saved as ${person.phone}. Leave blank to keep it.` : "Ten digits are taken as a US number. Start with + for other countries."}
          >
            <input id="pd-phone" type="tel" value={v.phone} onChange={(e) => set({ phone: e.target.value })} className={inputClass(!!err("phone"))} autoComplete="off" placeholder="(281) 555-0100" />
          </Field>
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-bold text-ink">Tags</legend>
          <div className="flex flex-wrap items-start gap-2">
            <ChipToggles label="Tag" items={tagItems} selected={v.tags} onChange={(tags) => set({ tags })} />
            {canAdd ? (
              <AddInline
                noun="tag"
                max={30}
                onAdd={async (l) => {
                  const r = await add.tag(l);
                  const made = r.tags.find((t) => t.label.toLowerCase() === l.trim().toLowerCase())?.key;
                  if (made) setV((x) => ({ ...x, tags: [...x.tags, made] }));
                }}
              />
            ) : null}
          </div>
          {err("tags") ? (
            <p role="alert" className="mt-1.5 text-xs font-bold text-crit">
              {err("tags")}
            </p>
          ) : null}
        </fieldset>
        {v.tags.includes("group") ? <CheckRow checked={v.youth} onChange={(youth) => set({ youth })} label="A youth group (under-18s)" hint="The public programme shows the group's name only." /> : null}
        <fieldset>
          <legend className="mb-1 text-sm font-bold text-ink">They agreed to be contacted by</legend>
          <p className="mb-2 text-xs text-muted">Confirmations and reminders only go by the channels ticked here. The date and who recorded it are kept.</p>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {(Object.keys(CHANNEL_LABEL) as Channel[]).map((c) => (
              <CheckRow key={c} checked={v.consent[c]} onChange={(on) => set({ consent: { ...v.consent, [c]: on } })} label={CHANNEL_LABEL[c]} />
            ))}
          </div>
        </fieldset>
        <Field label="Notes" htmlFor="pd-notes" error={err("notes")} hint="Staff only.">
          <textarea id="pd-notes" value={v.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} maxLength={500} className={cn(inputClass(!!err("notes")), "h-auto py-2.5")} />
        </Field>
        {person ? <CheckRow checked={v.active} onChange={(active) => set({ active })} label="Active" hint="Inactive people stay on past programmes but can't be added to new slots." /> : null}
      </div>
    </Dialog>
  );
}
