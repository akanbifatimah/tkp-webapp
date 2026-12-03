import { Drum, Guitar, Mic, Music, Piano, Plus, Search, Star, Type, UserPlus, X } from "lucide-react";
import { useState, type ComponentType } from "react";
import { cn } from "@/lib/cn";
import { inputClass } from "@/features/admin/parts";
import { usePeople } from "./event-queries";
import { BAND_COLOURS, type BandIcon, type BandRef, type NameRef, type PersonTag } from "./event-types";
import { PersonDialog } from "./PersonDialog";

/** Shared pieces for the band board and cover shifts (M10 step 3). */

export const BAND_ICON: Record<BandIcon, ComponentType<{ className?: string; "aria-hidden"?: boolean }>> = { music: Music, mic: Mic, piano: Piano, guitar: Guitar, drum: Drum, star: Star };
export const bandHex = (c: string) => BAND_COLOURS.find((x) => x.id === c)?.hex ?? "#6b5f57";

/** A band always shows its code and name next to its colour (EV-38: never colour alone). */
export function BandChip({ band, short }: { band: BandRef | null | undefined; short?: boolean }) {
  if (!band) return <span className="text-xs font-bold text-muted">No band</span>;
  const Icon = BAND_ICON[band.icon] ?? Music;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-white py-0.5 pr-2.5 pl-1 text-xs font-bold whitespace-nowrap text-ink">
      <span className="grid size-5 shrink-0 place-items-center rounded-full text-white" style={{ backgroundColor: bandHex(band.colour) }}>
        <Icon className="size-3" aria-hidden />
      </span>
      <span>{band.code}</span>
      {short ? <span className="sr-only">{band.name}</span> : <span className="truncate font-semibold text-muted">{band.name}</span>}
    </span>
  );
}

export type Picked = NameRef & { name: string };
export const pickedOf = (r: NameRef & { name?: string | null }): Picked | null => (r.personId || r.freeText ? { personId: r.personId, freeText: r.freeText, name: r.name ?? r.freeText ?? "" } : null);

/**
 * Choose someone from the programme directory, or type a name the way the
 * workbook has it (EV-8: a typed name needs no account and is linked later).
 */
export function NamePicker({
  value,
  onChange,
  label,
  id,
  tag,
  canCreate,
  disabled,
  invalid,
  directoryOnly,
}: {
  value: Picked | null;
  onChange: (v: Picked | null) => void;
  label: string;
  id: string;
  tag?: PersonTag;
  canCreate?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  /** Linking a typed name: only directory people. */
  directoryOnly?: boolean;
}) {
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const term = q.trim();
  const r = usePeople({ q: term, tag: "", inactive: false }, term.length >= 2);
  if (value)
    return (
      <div className={cn("flex min-h-11 items-center gap-2 rounded-xl border bg-white px-3 py-1.5", invalid ? "border-crit" : "border-line", disabled && "bg-cream-200")}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-ink">{value.name}</span>
          {!value.personId ? <span className="block text-xs text-muted">Typed name, not in the directory yet</span> : null}
        </span>
        {!disabled ? (
          <button type="button" onClick={() => onChange(null)} aria-label={`Clear ${label}`} title="Clear" className="grid size-8 place-items-center rounded-lg text-muted hover:bg-cream-200 hover:text-maroon-700">
            <X className="size-4" aria-hidden />
          </button>
        ) : null}
      </div>
    );
  // Picking clears the search, so "add another" starts empty.
  const pick = (v: Picked) => {
    setQ("");
    onChange(v);
  };
  const items = (r.data?.items ?? []).slice().sort((a, b) => Number(tag ? b.tags.includes(tag) : 0) - Number(tag ? a.tags.includes(tag) : 0)).slice(0, 6);
  return (
    <div className="relative">
      <label className="relative block" htmlFor={id}>
        <span className="sr-only">{label}</span>
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          id={id}
          value={q}
          disabled={disabled}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && term.length >= 2 && !directoryOnly) {
              e.preventDefault();
              pick({ personId: null, freeText: term, name: term });
            }
          }}
          placeholder={directoryOnly ? "Find them in the directory" : "Find in the directory, or type a name"}
          className={cn(inputClass(invalid), "pl-10")}
          autoComplete="off"
        />
      </label>
      {term.length >= 2 ? (
        <ul className="mt-1 space-y-0.5 rounded-xl border border-line bg-white p-1 shadow-card">
          {items.map((x) => {
            const name = [x.title, x.name].filter(Boolean).join(" ");
            return (
              <li key={x.id}>
                <button type="button" onClick={() => pick({ personId: x.id, freeText: null, name })} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-cream-100">
                  <Plus className="size-4 shrink-0 text-maroon-700" aria-hidden />
                  <span className="font-bold text-ink">{name}</span>
                  <span className="truncate text-xs text-muted">{x.organisation}</span>
                </button>
              </li>
            );
          })}
          {directoryOnly && !items.length ? <li className="px-2.5 py-1.5 text-sm text-muted">Nobody by that name.</li> : null}
          {directoryOnly ? null : <li>
            <button type="button" onClick={() => pick({ personId: null, freeText: term, name: term })} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-cream-100">
              <Type className="size-4 shrink-0 text-maroon-700" aria-hidden />
              <span>
                Use <span className="font-bold text-ink">“{term}”</span> as a typed name
              </span>
            </button>
          </li>}
          {canCreate ? (
            <li>
              <button type="button" onClick={() => setCreating(true)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-bold text-maroon-700 hover:bg-cream-100">
                <UserPlus className="size-4 shrink-0" aria-hidden /> Add someone new to the directory
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
      <PersonDialog
        open={creating}
        onClose={() => setCreating(false)}
        person={null}
        defaultTags={tag ? [tag] : ["musician"]}
        onSaved={(x) => pick({ personId: x.id, freeText: null, name: [x.title, x.name].filter(Boolean).join(" ") })}
      />
    </div>
  );
}

/** Day buttons, as on the programme. */
export function DayTabs({ days, value, onChange, all }: { days: { date: string; label: string; n: number }[]; value: string; onChange: (d: string) => void; all?: number }) {
  const list = all !== undefined ? [{ date: "", label: "All days", n: all }, ...days] : days;
  return (
    <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Day">
      {list.map((d) => (
        <button
          key={d.date || "all"}
          type="button"
          aria-pressed={value === d.date}
          onClick={() => onChange(d.date)}
          className={cn(
            "inline-flex h-9 shrink-0 items-center rounded-full border px-3.5 text-sm font-bold whitespace-nowrap transition-colors",
            value === d.date ? "border-maroon-700 bg-maroon-700 text-cream-50" : "border-line bg-white text-muted hover:text-ink",
          )}
        >
          {d.label} ({d.n})
        </button>
      ))}
    </div>
  );
}
