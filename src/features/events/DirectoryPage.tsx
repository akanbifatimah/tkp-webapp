import { ArrowLeft, Check, Eye, Pencil, Search, UserPlus, X } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { IconAction, inputClass, selectClass } from "@/features/admin/parts";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { CheckRow, errText } from "./event-parts";
import { usePeople } from "./event-queries";
import { CHANNEL_LABEL, PERSON_TAG_LABEL, type Channel, type DirectoryPerson, type PersonTag, type Revealed } from "./event-types";
import { PersonDialog } from "./PersonDialog";

/**
 * The programme directory (PRD EV-7): ministers, groups, musicians, choir
 * directors and duty managers. Contacts are masked; Reveal is logged.
 */
export function DirectoryPage() {
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [inactive, setInactive] = useState(false);
  const [edit, setEdit] = useState<DirectoryPerson | "new" | null>(null);
  const [shown, setShown] = useState<Record<string, Revealed>>({});
  const toast = useToast();
  const r = usePeople({ q, tag, inactive });
  const d = r.data;

  const reveal = async (p: DirectoryPerson) => {
    try {
      const v = await api.events.reveal(p.id);
      setShown((s) => ({ ...s, [p.id]: v }));
    } catch (e) {
      toast.show(errText(e), { tone: "crit" });
    }
  };

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={fadeUp}>
        <Link to="/events" className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> All events
        </Link>
      </motion.div>
      <PageHeader
        eyebrow="Events"
        title="People directory"
        tagline="Ministers, choirs, musicians and duty managers for programmes. They don't need TKP Hub accounts."
        actions={
          d?.can.edit ? (
            <Button icon={<UserPlus className="size-4" />} onClick={() => setEdit("new")}>
              Add person
            </Button>
          ) : null
        }
      />
      {r.isError ? <ErrorBanner>{r.error.message}</ErrorBanner> : null}
      <Card className="space-y-3 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row">
          <label className="relative block flex-1">
            <span className="sr-only">Search people</span>
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, title or church…" className={cn(inputClass(), "pl-10")} />
          </label>
          <label className="sm:w-52">
            <span className="sr-only">Tag</span>
            <select value={tag} onChange={(e) => setTag(e.target.value)} className={selectClass(!!tag)}>
              <option value="">Everyone</option>
              {Object.entries(PERSON_TAG_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CheckRow checked={inactive} onChange={setInactive} label="Include inactive people" />
          {d?.can.reveal ? (
            <p className="text-xs text-muted">Revealing a phone number or email is written to the access log.</p>
          ) : (
            <p className="text-xs text-muted">Phone numbers and emails are hidden. The event owner can give you access.</p>
          )}
        </div>
      </Card>

      {!d ? (
        <Skeleton className="h-100 w-full rounded-3xl" />
      ) : d.items.length ? (
        <motion.div variants={fadeUp} className="overflow-hidden rounded-3xl border border-white bg-white shadow-card">
          {/* relative: the screen-reader-only labels are positioned inside the scroll box, not beyond it */}
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-220 text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-cream-50 text-xs font-extrabold tracking-wider text-muted uppercase">
                  <th scope="col" className="px-4 py-3">
                    Name
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Tags
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Contact
                  </th>
                  <th scope="col" className="px-3 py-3">
                    May be contacted by
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Upcoming slots
                  </th>
                  <th scope="col" className="px-3 py-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((p) => {
                  const v = shown[p.id];
                  const name = [p.title, p.name].filter(Boolean).join(" ");
                  return (
                    <tr key={p.id} className={cn("border-b border-line/70 last:border-0", !p.active && "opacity-60")}>
                      <th scope="row" className="px-4 py-3 font-normal">
                        <span className="block font-bold text-ink">{name}</span>
                        <span className="block text-xs text-muted">
                          {p.organisation}
                          {!p.active ? " · Inactive" : ""}
                        </span>
                      </th>
                      <td className="px-3 py-3">
                        <span className="flex flex-wrap gap-1">
                          {p.tags.map((t: PersonTag) => (
                            <Chip key={t}>{PERSON_TAG_LABEL[t]}</Chip>
                          ))}
                          {p.youth ? <Chip tone="phase">Youth: group name only</Chip> : null}
                        </span>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {p.hasEmail || p.hasPhone ? (
                          <span className="block leading-relaxed">
                            <span className="block">{v ? (v.email ?? "No email") : (p.email ?? "No email")}</span>
                            <span className="block">{v ? (v.phone ?? "No phone") : (p.phone ?? "No phone")}</span>
                          </span>
                        ) : (
                          <Chip tone="gold">No contact yet</Chip>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span className="flex flex-wrap gap-1">
                          {(Object.keys(CHANNEL_LABEL) as Channel[]).map((c) => (
                            <Chip key={c} tone={p.consent[c].given ? "ok" : "neutral"} icon={p.consent[c].given ? <Check className="size-3" aria-hidden /> : <X className="size-3" aria-hidden />}>
                              <span className="sr-only">{p.consent[c].given ? "Yes: " : "No: "}</span>
                              {CHANNEL_LABEL[c]}
                            </Chip>
                          ))}
                        </span>
                      </td>
                      <td className="px-3 py-3 tabular-nums">{p.upcomingSlots}</td>
                      <td className="px-3 py-3">
                        <span className="flex justify-end gap-1">
                          {d.can.reveal && (p.hasEmail || p.hasPhone) && !v ? <IconAction label={`Reveal ${name}'s contact details`} icon={<Eye />} onClick={() => void reveal(p)} /> : null}
                          {d.can.edit ? <IconAction label={`Edit ${name}`} icon={<Pencil />} onClick={() => setEdit(p)} /> : null}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </motion.div>
      ) : (
        <Card>
          <EmptyState title={q || tag ? "Nobody matches" : "Nobody in the directory yet"}>{q || tag ? "Try another search." : "Add the ministers and groups who serve in programmes."}</EmptyState>
        </Card>
      )}
      <PersonDialog open={!!edit} onClose={() => setEdit(null)} person={edit === "new" ? null : edit} />
    </motion.div>
  );
}
