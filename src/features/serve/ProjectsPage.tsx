import { Briefcase, Eye, Hourglass, Inbox, MousePointerClick, Plus, Users } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "@/components/ui/Button";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { Tile } from "@/components/ui/Tile";
import { selectClass } from "@/features/admin/parts";
import { cn } from "@/lib/cn";
import { stagger } from "@/lib/motion";
import { DueChip, ICON, ProjectStatusChip } from "./project-parts";
import { useProjects } from "./project-queries";
import { MINISTRIES, PROJECT_STATUS_LABEL, type ProjectStatus } from "./project-types";

/**
 * Serve › Projects (M9 step 2): member project posts reviewed by the pastoral
 * team within 3 days (Figma PJ5), and the projects live in the app (PJ1).
 */

const TABS: ProjectStatus[] = ["submitted", "changes", "live", "closed", "declined"];
const ago = (iso: string) => {
  const h = Math.round((Date.now() - Date.parse(iso)) / 3_600_000);
  const d = Math.round(h / 24);
  return h < 1 ? "just now" : h < 24 ? `${h} ${h === 1 ? "hour" : "hours"} ago` : d === 1 ? "yesterday" : `${d} days ago`;
};

type ProjectRow = NonNullable<ReturnType<typeof useProjects>["data"]>["items"][number];

const COLUMNS: Column<ProjectRow>[] = [
  {
    id: "project",
    header: "Project",
    value: (p) => p.name,
    cell: (p) => (
      <Link to={`/serve/projects/${p.id}`} className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-linear-to-br from-maroon-800 to-ink text-cream-50/80 [&_svg]:size-5" aria-hidden>
          {ICON[p.ministry]}
        </span>
        <span className="font-bold text-maroon-950 hover:underline">{p.name}</span>
      </Link>
    ),
  },
  { id: "ministry", header: "Ministry", hideBelow: "lg", value: (p) => p.ministry, className: "text-sm", cell: (p) => p.ministry },
  {
    id: "posted",
    header: "Posted by",
    hideBelow: "md",
    value: (p) => `${p.postedBy}${p.lead ? ` · Lead: ${p.lead}` : ""}`,
    className: "text-sm text-muted",
    cell: (p) => (
      <>
        {p.postedBy} · {ago(p.submittedAt)}
        {p.lead ? <span className="block text-xs">Lead: {p.lead}</span> : null}
      </>
    ),
  },
  { id: "status", header: "Status", value: (p) => PROJECT_STATUS_LABEL[p.status], cell: (p) => <ProjectStatusChip status={p.status} /> },
  {
    id: "activity",
    header: "Review · openings",
    hideBelow: "xl",
    sortable: false,
    exportValue: (p) => (p.status === "live" ? `${p.openPositions} open positions · ${p.openSpots} spots · ${p.contactTaps} contact taps` : p.status === "submitted" ? (p.overdue ? "Review overdue" : `Review due ${p.reviewDueAt}`) : ""),
    cell: (p) =>
      p.status === "submitted" ? (
        <DueChip dueAt={p.reviewDueAt} overdue={p.overdue} />
      ) : p.status === "live" ? (
        <span className="text-xs font-bold text-gold-800">
          {p.openPositions} open {p.openPositions === 1 ? "position" : "positions"} · {p.openSpots} {p.openSpots === 1 ? "spot" : "spots"}
          <span className="block font-semibold text-muted">{p.contactTaps} contact taps</span>
        </span>
      ) : (
        "—"
      ),
  },
];

export function ProjectsPage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<ProjectStatus>("submitted");
  const [text, setText] = useState("");
  const [ministry, setMinistry] = useState("");
  const q = useProjects({ status, q: text, ministry });
  const d = q.data;

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <PageHeader
        title="Projects"
        actions={
          d?.can.create ? (
            <Button icon={<Plus className="size-4" />} onClick={() => void navigate("/serve/projects/new")}>
              New project
            </Button>
          ) : null
        }
      />
      {q.isError ? <ErrorBanner>{q.error.message}</ErrorBanner> : null}
      {!d ? (
        <Skeleton className="h-125 w-full rounded-3xl" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Tile label="Waiting for review" value={d.counts.submitted} icon={<Hourglass />} accent="gold" critical={d.counts.overdue > 0} hint={d.counts.overdue ? `${d.counts.overdue} past the 3-day promise` : "All within 3 days"} />
            <Tile label="Live projects" value={d.counts.live} icon={<Briefcase />} accent="maroon" hint="On the Projects page in the app" />
            <Tile label="Open spots" value={d.stats.openSpots} icon={<Users />} accent="teal" hint={`Across ${d.stats.openPositions} open positions`} />
            <Tile label="Contact taps" value={d.stats.contactTaps} icon={<MousePointerClick />} accent="blue" hint="Call, WhatsApp or Email taps on live positions" />
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
            {TABS.map((st) => (
              <button
                key={st}
                type="button"
                aria-pressed={status === st}
                onClick={() => setStatus(st)}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-bold transition-colors",
                  status === st ? "border-maroon-700 bg-maroon-700 text-cream-50" : "border-line bg-white text-muted hover:text-ink",
                )}
              >
                {st === "submitted" && d.counts.overdue ? <span className={cn("size-1.5 rounded-full", status === st ? "bg-white" : "bg-crit")} aria-hidden /> : null}
                {PROJECT_STATUS_LABEL[st]} ({d.counts[st]})
              </button>
            ))}
          </div>

          <DataTable
            key={status}
            rows={d.items}
            columns={COLUMNS}
            rowKey={(p) => p.id}
            itemLabel={["project", "projects"]}
            searchPlaceholder="Search projects, positions or who posted"
            query={text}
            onQueryChange={setText}
            remoteSearch
            exportName={`Projects - ${PROJECT_STATUS_LABEL[status]}`}
            toolbar={
              <label>
                <span className="sr-only">Ministry</span>
                <select value={ministry} onChange={(e) => setMinistry(e.target.value)} className={cn(selectClass(!!ministry), "h-10 w-auto")}>
                  <option value="">Every ministry</option>
                  {MINISTRIES.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            }
            empty={
              <EmptyState icon={<Inbox />} title={status === "submitted" ? "Nothing waiting for review" : "No projects here"}>
                {status === "submitted" ? "New project posts from members show here." : text ? "Try another search." : "Projects move here as their status changes."}
              </EmptyState>
            }
            rowActions={(p) => <RowAction label={`Open ${p.name}`} icon={<Eye />} to={`/serve/projects/${p.id}`} />}
          />
        </>
      )}
    </motion.div>
  );
}
