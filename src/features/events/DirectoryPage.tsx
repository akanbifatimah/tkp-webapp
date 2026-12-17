import { ArrowLeft, Check, Eye, GitMerge, Pencil, Tags, UserPlus, X } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { IconAction, selectClass } from "@/features/admin/parts";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { CheckRow, errText } from "./event-parts";
import { useDuplicates, usePeople } from "./event-queries";
import { ManageListsDialog } from "./directory-lists";
import { useDirectoryLists } from "./event-queries";
import { CHANNEL_LABEL, tagLabel, type Channel, type DirectoryPerson, type PersonTag, type Revealed } from "./event-types";
import { PersonDialog } from "./PersonDialog";

/**
 * The programme directory (PRD EV-7): ministers, groups, musicians, choir
 * directors and duty managers. Contacts are masked; Reveal is logged.
 */
export function DirectoryPage() {
  const [tag, setTag] = useState("");
  const [inactive, setInactive] = useState(false);
  const [edit, setEdit] = useState<DirectoryPerson | "new" | null>(null);
  const [shown, setShown] = useState<Record<string, Revealed>>({});
  const [manage, setManage] = useState(false);
  const lists = useDirectoryLists().data;
  const toast = useToast();
  const navigate = useNavigate();
  const dups = useDuplicates();
  // The table searches name, title and church itself.
  const r = usePeople({ q: "", tag, inactive });
  const d = r.data;

  const columns: Column<DirectoryPerson>[] = [
    {
      id: "name",
      header: "Name",
      value: (p) => `${[p.title, p.name].filter(Boolean).join(" ")} ${p.organisation ?? ""}`,
      exportValue: (p) => [p.title, p.name].filter(Boolean).join(" "),
      cell: (p) => (
        <>
          <span className="block font-bold text-ink">{[p.title, p.name].filter(Boolean).join(" ")}</span>
          <span className="block text-xs text-muted">
            {p.organisation}
            {!p.active ? " · Inactive" : ""}
          </span>
        </>
      ),
    },
    {
      id: "tags",
      header: "Tags",
      hideBelow: "md",
      value: (p) => p.tags.map((t) => tagLabel(t, lists)).join(", "),
      cell: (p) => (
        <span className="flex flex-wrap gap-1">
          {p.tags.map((t: PersonTag) => (
            <Chip key={t}>{tagLabel(t, lists)}</Chip>
          ))}
          {p.youth ? <Chip tone="phase">Youth: group name only</Chip> : null}
        </span>
      ),
    },
    {
      id: "contact",
      header: "Contact",
      sortable: false,
      searchable: false,
      className: "whitespace-nowrap",
      cell: (p) => {
        const v = shown[p.id];
        return p.hasEmail || p.hasPhone ? (
          <span className="block leading-relaxed">
            <span className="block">{v ? (v.email ?? "No email") : (p.email ?? "No email")}</span>
            <span className="block">{v ? (v.phone ?? "No phone") : (p.phone ?? "No phone")}</span>
          </span>
        ) : (
          <Chip tone="gold">No contact yet</Chip>
        );
      },
    },
    {
      id: "consent",
      header: "May be contacted by",
      hideBelow: "lg",
      sortable: false,
      searchable: false,
      cell: (p) => (
        <span className="flex flex-wrap gap-1">
          {(Object.keys(CHANNEL_LABEL) as Channel[]).map((c) => (
            <Chip key={c} tone={p.consent[c].given ? "ok" : "neutral"} icon={p.consent[c].given ? <Check className="size-3" aria-hidden /> : <X className="size-3" aria-hidden />}>
              <span className="sr-only">{p.consent[c].given ? "Yes: " : "No: "}</span>
              {CHANNEL_LABEL[c]}
            </Chip>
          ))}
        </span>
      ),
    },
    { id: "slots", header: "Upcoming slots", align: "right", value: (p) => p.upcomingSlots, searchable: false, className: "tabular-nums", cell: (p) => p.upcomingSlots },
  ];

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
        title="People Directory"
        actions={
          <>
            <Button variant="ghost" icon={<GitMerge className="size-4" />} onClick={() => void navigate("/events/people/duplicates")}>
              Duplicates{dups.data?.groups.length ? ` (${dups.data.groups.length})` : ""}
            </Button>
            {d?.can.edit ? (
              <Button variant="ghost" icon={<Tags className="size-4" />} onClick={() => setManage(true)}>
                Manage tags and titles
              </Button>
            ) : null}
            {d?.can.edit ? (
              <Button icon={<UserPlus className="size-4" />} onClick={() => setEdit("new")}>
                Add person
              </Button>
            ) : null}
          </>
        }
      />
      {r.isError ? <ErrorBanner>{r.error.message}</ErrorBanner> : null}
      {!d ? (
        <Skeleton className="h-100 w-full rounded-3xl" />
      ) : (
        <DataTable
          rows={d.items}
          columns={columns}
          rowKey={(p) => p.id}
          itemLabel={["person", "people"]}
          searchPlaceholder="Search by name, title or church"
          rowClassName={(p) => !p.active && "opacity-60"}
          toolbar={
            <>
              <label className="block">
                <span className="sr-only">Tag</span>
                <select value={tag} onChange={(e) => setTag(e.target.value)} className={cn(selectClass(!!tag), "h-10 w-auto")}>
                  <option value="">Everyone</option>
                  {(lists?.tags ?? []).map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <CheckRow checked={inactive} onChange={setInactive} label="Include inactive people" />
            </>
          }
          empty={
            <EmptyState title={tag ? "Nobody matches" : "Nobody in the directory yet"}>{tag ? "Try another tag." : "Add the ministers and groups who serve in programmes."}</EmptyState>
          }
          note={d.can.reveal ? "Revealing a phone number or email is written to the access log." : "Phone numbers and emails are hidden. The event owner can give you access."}
          rowActions={(p) => {
            const name = [p.title, p.name].filter(Boolean).join(" ");
            return (
              <>
                {d.can.reveal && (p.hasEmail || p.hasPhone) && !shown[p.id] ? <IconAction label={`Reveal ${name}'s contact details`} icon={<Eye />} onClick={() => void reveal(p)} /> : null}
                {d.can.edit ? <IconAction label={`Edit ${name}`} icon={<Pencil />} onClick={() => setEdit(p)} /> : null}
              </>
            );
          }}
        />
      )}
      <PersonDialog open={!!edit} onClose={() => setEdit(null)} person={edit === "new" ? null : edit} />
      <ManageListsDialog open={manage} onClose={() => setManage(false)} />
    </motion.div>
  );
}
