import { BookOpen, Eye, Plus } from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "@/components/ui/Button";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { inputClass } from "@/features/admin/parts";
import { cn } from "@/lib/cn";
import { stagger } from "@/lib/motion";
import { CourseStatusChip, SeatsBar, StepTag } from "./grow-parts";
import { useCourses } from "./grow-queries";
import { STATUS_LABEL, type CourseStatus, type CourseSummary } from "./grow-types";

/** Grow › Classes (Figma 135:20953 "Class Management"; PRD WEB-10, WEB-17). */

const FILTERS: (CourseStatus | "all")[] = ["all", "open", "in_session", "completed", "draft", "archived"];

export function ClassesPage() {
  const q = useCourses();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<CourseStatus | "all">("all");
  const d = q.data;

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: 0 };
    for (const x of d?.items ?? []) {
      if (x.status !== "archived") c.all = (c.all ?? 0) + 1;
      c[x.status] = (c[x.status] ?? 0) + 1;
    }
    return c;
  }, [d]);

  // "All" leaves out archived classes (they have their own filter).
  const items = (d?.items ?? []).filter((c) => (filter === "all" ? c.status !== "archived" : c.status === filter));

  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-6">
      <PageHeader
        title="Classes"
        actions={
          d?.can.manage ? (
            <Button icon={<Plus className="size-4" />} onClick={() => void navigate("/grow/classes/new")}>
              Create a class
            </Button>
          ) : null
        }
      />
      {q.isError ? <ErrorBanner>{q.error.message}</ErrorBanner> : null}

      {!d ? (
        <Skeleton className="h-125 w-full rounded-3xl" />
      ) : (
        <DataTable
          rows={items}
          columns={COLUMNS}
          rowKey={(c) => c.id}
          itemLabel={["class", "classes"]}
          searchPlaceholder="Search class, teacher or term"
          exportName="Classes"
          toolbar={
            <label className="block">
              <span className="sr-only">Show</span>
              <select value={filter} onChange={(e) => setFilter(e.target.value as CourseStatus | "all")} className={cn(inputClass(), "h-10 w-auto")}>
                {FILTERS.filter((f) => f === "all" || counts[f]).map((f) => (
                  <option key={f} value={f}>
                    {f === "all" ? "All but archived" : STATUS_LABEL[f]} ({counts[f] ?? 0})
                  </option>
                ))}
              </select>
            </label>
          }
          empty={
            <EmptyState icon={<BookOpen />} title="No classes here">
              {d.items.length ? "Try another filter." : d.can.manage ? "Create the first class for this term." : "When the Registrar assigns you a class, it shows here."}
            </EmptyState>
          }
          rowActions={(c) => <RowAction label={`Open ${c.title}`} icon={<Eye />} to={`/grow/classes/${c.id}`} />}
        />
      )}
    </motion.div>
  );
}

const COLUMNS: Column<CourseSummary>[] = [
  {
    id: "class",
    header: "Class",
    value: (c) => `${c.title} ${c.term ?? ""}`,
    exportValue: (c) => c.title,
    cell: (c) => (
      <Link to={`/grow/classes/${c.id}`} className="block">
        <span className="font-bold text-ink hover:text-maroon-700">{c.title}</span>
        {c.term ? <span className="block text-xs text-muted">{c.term}</span> : null}
      </Link>
    ),
  },
  { id: "step", header: "Pathway step", hideBelow: "md", value: (c) => c.step ?? "", searchable: false, cell: (c) => <StepTag step={c.step} /> },
  { id: "teacher", header: "Teacher", value: (c) => c.teachers.map((t) => t.name).join(", "), className: "text-ink", cell: (c) => c.teachers.map((t) => t.name).join(", ") },
  { id: "schedule", header: "Schedule", hideBelow: "xl", value: (c) => c.scheduleLabel, className: "max-w-48 text-muted", cell: (c) => c.scheduleLabel },
  {
    id: "enrolled",
    header: "Enrolled",
    hideBelow: "lg",
    value: (c) => c.enrolled,
    searchable: false,
    exportValue: (c) => `${c.enrolled} of ${c.seats}${c.waitlisted ? ` (+${c.waitlisted} waiting)` : ""}`,
    cell: (c) => <SeatsBar enrolled={c.enrolled} seats={c.seats} waitlisted={c.waitlisted} />,
  },
  {
    id: "status",
    header: "Status",
    value: (c) => STATUS_LABEL[c.status],
    cell: (c) => (
      <span className="flex flex-col items-start gap-1">
        <CourseStatusChip status={c.status} />
        {c.status !== "draft" && c.status !== "archived" && c.status !== "completed" ? <span className="text-xs text-muted">Registration {c.registration}</span> : null}
      </span>
    ),
  },
];
