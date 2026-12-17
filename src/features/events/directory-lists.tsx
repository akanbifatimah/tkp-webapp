import { useQueryClient } from "@tanstack/react-query";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { RowAction } from "@/components/ui/DataTable";
import { Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { inputClass } from "@/features/admin/parts";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errText } from "./event-parts";
import { listsKey, useDirectoryLists } from "./event-queries";
import type { DirectoryLists } from "./event-types";

/** The managed tags and titles change, so every list that shows them reloads. */
function useListsSaved() {
  const qc = useQueryClient();
  return (lists: DirectoryLists) => {
    qc.setQueryData(listsKey, lists);
    void qc.invalidateQueries({ queryKey: ["events", "people"] });
    void qc.invalidateQueries({ queryKey: ["events", "programme"] });
  };
}

const fieldError = (e: unknown) => (e instanceof ApiError ? (e.fields?.label?.[0] ?? e.message) : errText(e));

/** A small "+ New …" control that opens into a text box. Used on the person form. */
export function AddInline({ noun, onAdd, max }: { noun: string; onAdd: (label: string) => Promise<void>; max: number }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => (setOpen(false), setV(""), setError(null));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onAdd(v);
      close();
    } catch (e) {
      setError(fieldError(e));
    } finally {
      setBusy(false);
    }
  };
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="flex h-8 items-center gap-1 rounded-full border border-dashed border-maroon-700/50 px-3 text-xs font-bold text-maroon-700 hover:bg-maroon-100">
        <Plus className="size-3.5" aria-hidden /> New {noun}
      </button>
    );
  return (
    <span className="flex w-full flex-col gap-1 sm:w-auto">
      <span className="flex items-center gap-1.5">
        <input
          autoFocus
          aria-label={`New ${noun}`}
          value={v}
          maxLength={max}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.preventDefault(), void save());
            if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), close());
          }}
          className={cn(inputClass(!!error), "h-8 w-44 text-sm")}
          placeholder={`New ${noun}`}
        />
        <Button size="sm" loading={busy} disabled={!v.trim()} disabledReason={`Type the ${noun} first`} onClick={() => void save()}>
          Add
        </Button>
        <button type="button" aria-label="Cancel" onClick={close} className="grid size-8 place-items-center rounded-full text-muted hover:bg-cream-100 hover:text-ink">
          <X className="size-4" />
        </button>
      </span>
      {error ? (
        <span role="alert" className="text-xs font-bold text-crit">
          {error}
        </span>
      ) : null}
    </span>
  );
}

/** Toggle chips for a managed list (titles, tags). */
export function ChipToggles({ items, selected, onChange, label }: { items: { key: string; label: string }[]; selected: string[]; onChange: (v: string[]) => void; label: string }) {
  return (
    <>
      {items.map((t) => {
        const on = selected.includes(t.key);
        return (
          <button
            key={t.key}
            type="button"
            aria-pressed={on}
            aria-label={`${label}: ${t.label}`}
            onClick={() => onChange(on ? selected.filter((x) => x !== t.key) : [...selected, t.key])}
            className={cn("flex h-8 items-center gap-1 rounded-full border px-3 text-xs font-bold", on ? "border-maroon-700 bg-maroon-700 text-cream-50" : "border-line bg-white text-muted hover:text-ink")}
          >
            {on ? <Check className="size-3.5" aria-hidden /> : null}
            {t.label}
          </button>
        );
      })}
    </>
  );
}

/** Adds a tag or title from the person form, and returns the fresh lists. */
export function useAddToList() {
  const saved = useListsSaved();
  return {
    tag: async (label: string) => {
      const r = await api.events.addTag(label);
      saved(r);
      return r;
    },
    title: async (label: string) => {
      const r = await api.events.addTitle(label);
      saved(r);
      return r;
    },
  };
}

/** People Directory › Manage tags and titles. */
export function ManageListsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<"tags" | "titles">("tags");
  const lists = useDirectoryLists();
  const d = lists.data;
  return (
    <Dialog open={open} onClose={onClose} title="Manage tags and titles" className="max-w-xl" footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-4">
        <div role="tablist" aria-label="Lists" className="flex gap-1.5">
          {(["tags", "titles"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn("rounded-full px-4 py-2 text-sm font-bold", tab === t ? "bg-maroon-700 text-cream-50" : "bg-white text-ink ring-1 ring-line hover:bg-cream-100")}
            >
              {t === "tags" ? "Tags" : "Titles"}
              {d ? <span className="ml-1.5 tabular-nums opacity-70">{t === "tags" ? d.tags.length : d.titles.length}</span> : null}
            </button>
          ))}
        </div>
        {!d ? <Skeleton className="h-60 w-full rounded-2xl" /> : tab === "tags" ? <TagsList d={d} /> : <TitlesList d={d} />}
      </div>
    </Dialog>
  );
}

function TagsList({ d }: { d: DirectoryLists }) {
  const confirm = useConfirm();
  const toast = useToast();
  const saved = useListsSaved();
  const add = useAddToList();
  const [editing, setEditing] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rename = async (key: string) => {
    try {
      saved(await api.events.renameTag(key, label));
      setEditing(null);
      toast.show("Tag renamed");
    } catch (e) {
      setError(fieldError(e));
    }
  };
  const remove = async (key: string, name: string, people: number) => {
    const ok = await confirm({
      title: `Delete the ${name} tag?`,
      body: people ? `It comes off the ${people === 1 ? "1 person" : `${people} people`} who have it. Their other details stay.` : "Nobody has this tag yet.",
      confirmLabel: "Delete tag",
    });
    if (!ok) return;
    try {
      saved(await api.events.deleteTag(key));
      toast.show(`${name} deleted`);
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
  };
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line rounded-2xl border border-line">
        {d.tags.map((t) => (
          <li key={t.key} className="flex min-h-12 items-center gap-2 px-3 py-1.5">
            {editing === t.key ? (
              <span className="flex flex-1 flex-col gap-1">
                <span className="flex items-center gap-1.5">
                  <input
                    autoFocus
                    aria-label={`New name for ${t.label}`}
                    value={label}
                    maxLength={30}
                    onChange={(e) => setLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.preventDefault(), void rename(t.key));
                      if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), setEditing(null));
                    }}
                    className={cn(inputClass(!!error), "h-9 flex-1 text-sm")}
                  />
                  <Button size="sm" disabled={!label.trim()} disabledReason="Type a name" onClick={() => void rename(t.key)}>
                    Save
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                </span>
                {error ? (
                  <span role="alert" className="text-xs font-bold text-crit">
                    {error}
                  </span>
                ) : null}
              </span>
            ) : (
              <>
                <span className="flex-1 text-sm font-bold text-ink">{t.label}</span>
                <span className="text-xs text-muted tabular-nums">{t.people === 1 ? "1 person" : `${t.people} people`}</span>
                {d.canManage ? (
                  <>
                    <RowAction label={`Rename ${t.label}`} icon={<Pencil />} onClick={() => (setEditing(t.key), setLabel(t.label), setError(null))} />
                    <RowAction
                      label={`Delete ${t.label}`}
                      icon={<Trash2 />}
                      tone="danger"
                      disabled={t.builtIn}
                      disabledReason="Programmes and cover shifts use this tag, so it can be renamed but not deleted"
                      onClick={() => void remove(t.key, t.label, t.people)}
                    />
                  </>
                ) : null}
              </>
            )}
          </li>
        ))}
      </ul>
      {d.canManage ? (
        <AddInline
          noun="tag"
          max={30}
          onAdd={async (l) => {
            await add.tag(l);
            toast.show(`${l.trim()} added`);
          }}
        />
      ) : null}
    </div>
  );
}

function TitlesList({ d }: { d: DirectoryLists }) {
  const confirm = useConfirm();
  const toast = useToast();
  const saved = useListsSaved();
  const add = useAddToList();
  const remove = async (label: string, people: number) => {
    const ok = await confirm({
      title: `Remove the title ${label}?`,
      body: people ? `It comes off the list and off the ${people === 1 ? "1 person" : `${people} people`} who have it. Their other titles stay.` : "Nobody has this title yet.",
      confirmLabel: "Remove title",
    });
    if (!ok) return;
    try {
      saved(await api.events.deleteTitle(label));
      toast.show(`${label} removed`);
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
  };
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line rounded-2xl border border-line">
        {d.titles.map((t) => (
          <li key={t.label} className="flex min-h-12 items-center gap-2 px-3 py-1.5">
            <span className="flex-1 text-sm font-bold text-ink">{t.label}</span>
            <span className="text-xs text-muted tabular-nums">{t.people === 1 ? "1 person" : `${t.people} people`}</span>
            {d.canManage ? <RowAction label={`Remove ${t.label}`} icon={<Trash2 />} tone="danger" onClick={() => void remove(t.label, t.people)} /> : null}
          </li>
        ))}
      </ul>
      {d.canManage ? (
        <AddInline
          noun="title"
          max={20}
          onAdd={async (l) => {
            await add.title(l);
            toast.show(`${l.trim()} added`);
          }}
        />
      ) : null}
    </div>
  );
}
