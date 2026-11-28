import { ArrowLeft, CircleCheck, Eye, EyeOff, Heart, Lock, LockOpen, MessageCircleQuestion, MessagesSquare, Pin, PinOff, Plus, Reply, ShieldCheck, Undo2, Users } from "lucide-react";
import { motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { IconAction, selectClass } from "@/features/admin/parts";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fadeUp, stagger } from "@/lib/motion";
import { ago, AuthorLine, HideDialog, PostText, PromptDialog } from "./forum-parts";
import { useCourse, useForum, useSetHidden, useThreadFlag } from "./grow-queries";
import { THREAD_KIND_LABEL, type ForumFilter, type ForumSort, type ThreadSummary } from "./grow-types";

/**
 * Cohort community and forum (Figma 136:29952): what the cohort is talking
 * about, what waits for a pastor, and moderation.
 */

const FILTERS: { id: ForumFilter; label: string }[] = [
  { id: "all", label: "All discussions" },
  { id: "pastor", label: "Pastor replies needed" },
  { id: "reflection", label: "Weekly reflections" },
  { id: "prayer", label: "Prayer requests" },
  { id: "question", label: "Study questions" },
  { id: "testimony", label: "Testimonies" },
];
const errText = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong. Please try again.");

export function ForumPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const filter = (FILTERS.some((f) => f.id === params.get("filter")) ? params.get("filter") : "all") as ForumFilter;
  const [text, setText] = useState("");
  const [sort, setSort] = useState<ForumSort>("activity");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const q = useForum(id, { filter, q: text, sort, page, pageSize });
  const course = useCourse(id);
  const [prompt, setPrompt] = useState<{ id: string; title: string; body: string } | "new" | null>(null);
  const [hiding, setHiding] = useState<{ kind: "threads"; id: string; label: string } | null>(null);
  const d = q.data;

  const setFilter = (f: ForumFilter) => {
    setPage(1);
    setParams(f === "all" ? {} : { filter: f }, { replace: true });
  };

  return (
    <motion.div variants={stagger(0.04)} initial="hidden" animate="show" className="space-y-6">
      <Link to={`/grow/classes/${id}`} className="inline-flex items-center gap-1.5 text-sm font-bold text-maroon-700 hover:text-maroon-900">
        <ArrowLeft className="size-4" aria-hidden />
        Back to {d?.course.title ?? "the class"}
      </Link>
      {q.isError ? <ErrorBanner>{q.error.message}</ErrorBanner> : null}
      {!d ? (
        <Skeleton className="h-150 w-full rounded-3xl" />
      ) : (
        <>
          <PageHeader
            title={`${d.course.title}: Cohort Community`}
            meta={`${d.course.enrolled} enrolled · moderated by ${d.course.moderators.join(" and ")}`}
            actions={
              d.can.reply ? (
                <Button icon={<Plus className="size-4" />} onClick={() => setPrompt("new")}>
                  New reflection prompt
                </Button>
              ) : null
            }
          />

          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label="Cohort discussion" icon={<MessagesSquare />} value={`${d.stats.threads} threads`} />
            <Stat label="Pastoral questions" icon={<MessageCircleQuestion />} value={`${d.stats.needsPastor} waiting`} tone={d.stats.needsPastor ? "gold" : undefined} />
            <Stat label="Cohort participation" icon={<Users />} value={`${d.stats.participation}%`} hint={`${d.stats.participants} of ${d.course.enrolled} posted in the last 30 days`} />
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-bold transition-colors",
                  filter === f.id ? "border-gold-600 bg-gold-500 text-ink" : "border-line bg-white text-muted hover:text-ink",
                )}
              >
                {f.id === "pastor" && d.counts.pastor ? <span className="size-1.5 rounded-full bg-crit" aria-hidden /> : null}
                {f.label} ({d.counts[f.id]})
              </button>
            ))}
          </div>

          {d.pinned ? <PinnedCard t={d.pinned} courseId={id} canEdit={d.can.reply && d.pinned.author.staff} onEdit={() => setPrompt({ id: d.pinned!.id, title: d.pinned!.title, body: d.pinned!.body })} /> : null}

          <DataTable
            rows={d.items}
            columns={threadColumns(id)}
            rowKey={(t) => t.id}
            itemLabel={["conversation", "conversations"]}
            searchPlaceholder="Search threads, topics, Scripture or names"
            query={text}
            onQueryChange={(v) => {
              setText(v);
              setPage(1);
            }}
            server={{ page: d.page, pageSize: d.pageSize, total: d.total, onPage: setPage, onPageSize: setPageSize, maxPageSize: 100 }}
            pageSizes={[10, 20, 50]}
            rowClassName={(t) => cn(t.hidden && "opacity-70", t.needsPastor && "border-l-4 border-l-crit")}
            toolbar={
              <label>
                <span className="sr-only">Sort</span>
                <select value={sort} onChange={(e) => setSort(e.target.value as ForumSort)} className={cn(selectClass(false), "h-10 w-auto")}>
                  <option value="activity">Latest activity</option>
                  <option value="newest">Newest first</option>
                  <option value="replies">Most replies</option>
                </select>
              </label>
            }
            empty={
              <EmptyState icon={<MessagesSquare />} title={filter === "pastor" ? "Nothing waits for a pastor" : "No conversations here"}>
                {filter === "pastor" ? "Every question and prayer request has a reply, or was marked done." : text ? "Try another search." : "Conversations show here as the cohort posts."}
              </EmptyState>
            }
            rowActions={(t) => <ThreadActions t={t} courseId={id} moderate={d.can.moderate} onHide={() => setHiding({ kind: "threads", id: t.id, label: t.title })} />}
          />
        </>
      )}

      <PromptDialog
        open={!!prompt}
        onClose={() => setPrompt(null)}
        courseId={id}
        sessions={(course.data?.sessions ?? []).map((s) => ({ number: s.number, title: s.title }))}
        editing={prompt && prompt !== "new" ? prompt : null}
      />
      <HideDialog target={hiding} onClose={() => setHiding(null)} />
    </motion.div>
  );
}

function Stat({ label, icon, value, hint, tone }: { label: string; icon: ReactNode; value: string; hint?: string; tone?: "gold" }) {
  return (
    <Card className="p-5">
      <p className="mb-3 flex items-center justify-between text-[11px] font-extrabold tracking-[0.12em] text-muted uppercase">
        {label}
        <span className="grid size-8 place-items-center rounded-full bg-cream-100 text-gold-800 [&_svg]:size-4" aria-hidden>
          {icon}
        </span>
      </p>
      <p className={cn("font-display text-2xl font-semibold", tone === "gold" ? "text-gold-800" : "text-ink")}>{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </Card>
  );
}

function PinnedCard({ t, courseId, canEdit, onEdit }: { t: ThreadSummary; courseId: string; canEdit: boolean; onEdit: () => void }) {
  const navigate = useNavigate();
  return (
    <motion.article variants={fadeUp} className="rounded-3xl border-l-4 border-gold-500 bg-cream-100 p-5 sm:p-6">
      <p className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-extrabold tracking-[0.12em] text-gold-800 uppercase">
        <span className="inline-flex items-center gap-1.5">
          <Pin className="size-3.5" aria-hidden />
          Pinned by {t.author.name}
          {t.session ? ` · Session ${t.session}` : ""}
        </span>
        <span className="font-semibold tracking-normal text-muted normal-case">Posted {ago(t.createdAt)}</span>
      </p>
      <h2 className="mt-2 font-display text-xl font-semibold text-maroon-950">{t.title}</h2>
      <PostText text={t.body} className="mt-2 text-sm text-ink/85" />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <p className="text-xs text-muted">
          <span className="font-bold text-ink">{t.replies} replied</span>
          {t.lastBy ? ` · last reply ${ago(t.lastActivityAt)} by ${t.lastBy}` : ""}
        </p>
        <span className="flex gap-2">
          {canEdit ? (
            <Button size="sm" variant="ghost" onClick={onEdit}>
              Edit message
            </Button>
          ) : null}
          <Button size="sm" variant="gold" onClick={() => void navigate(`/grow/classes/${courseId}/forum/${t.id}`)}>
            View all {t.replies} responses
          </Button>
        </span>
      </div>
    </motion.article>
  );
}

function threadColumns(courseId: string): Column<ThreadSummary>[] {
  return [
    {
      id: "thread",
      header: "Conversation",
      cell: (t) => (
        <span className="block max-w-xl">
          <span className="flex flex-wrap items-center gap-1.5">
            <Chip>{THREAD_KIND_LABEL[t.kind]}</Chip>
            {t.session ? <Chip>Session {t.session}</Chip> : null}
            {t.needsPastor ? <Chip tone="crit">Needs a pastor</Chip> : null}
            {t.shepherdDone ? <Chip tone="ok" icon={<ShieldCheck className="size-3" aria-hidden />}>Shepherded</Chip> : null}
            {t.locked ? <Chip icon={<Lock className="size-3" aria-hidden />}>Locked</Chip> : null}
            {t.hidden ? <Chip icon={<EyeOff className="size-3" aria-hidden />}>Hidden</Chip> : null}
          </span>
          <Link to={`/grow/classes/${courseId}/forum/${t.id}`} className="mt-1 block font-display text-base font-semibold text-maroon-950 hover:text-maroon-700">
            {t.title}
          </Link>
          <span className="line-clamp-1 text-sm text-ink/75">{t.excerpt}</span>
          {t.hidden ? <span className="block text-xs text-muted">Hidden by {t.hidden.by}: {t.hidden.reason}</span> : null}
        </span>
      ),
    },
    { id: "author", header: "Started by", hideBelow: "md", cell: (t) => <AuthorLine a={t.author} at={t.createdAt} /> },
    {
      id: "replies",
      header: "Replies",
      align: "right",
      hideBelow: "lg",
      className: "text-sm whitespace-nowrap text-muted tabular",
      cell: (t) => (
        <>
          {t.replies}
          <span className="block text-xs">
            <Heart className="inline size-3 text-crit" aria-hidden /> {t.amens}
          </span>
        </>
      ),
    },
  ];
}

/** Open, reply as pastor, shepherd done, pin, lock, hide / restore. */
function ThreadActions({ t, courseId, moderate, onHide }: { t: ThreadSummary; courseId: string; moderate: boolean; onHide: () => void }) {
  const flag = useThreadFlag();
  const restore = useSetHidden();
  const toast = useToast();
  const set = (f: "pinned" | "locked" | "shepherdDone", on: boolean, done: string) => flag.mutate({ id: t.id, flag: f, on }, { onSuccess: () => toast.show(done), onError: (e) => toast.show(errText(e), { tone: "crit" }) });
  return (
    <>
      <RowAction label="Open thread" icon={<Eye />} to={`/grow/classes/${courseId}/forum/${t.id}`} />
      {moderate && t.hidden ? (
        <IconAction
          label="Restore conversation"
          icon={<Undo2 />}
          tone="ok"
          onClick={() => restore.mutate({ kind: "threads", id: t.id, reason: null }, { onSuccess: () => toast.show("Restored"), onError: (e) => toast.show(errText(e), { tone: "crit" }) })}
        />
      ) : null}
      {moderate && !t.hidden ? (
        <>
          <RowAction label="Reply as pastor" icon={<Reply />} to={`/grow/classes/${courseId}/forum/${t.id}#reply`} tone="primary" />
          {t.needsPastor ? <IconAction label="Mark shepherd done" icon={<CircleCheck />} tone="ok" onClick={() => set("shepherdDone", true, "Marked as shepherded")} disabled={flag.isPending} /> : null}
          <IconAction label={t.pinned ? "Unpin" : "Pin to the top"} icon={t.pinned ? <PinOff /> : <Pin />} onClick={() => set("pinned", !t.pinned, t.pinned ? "Unpinned" : "Pinned to the top")} disabled={flag.isPending} />
          <IconAction label={t.locked ? "Unlock replies" : "Lock replies"} icon={t.locked ? <LockOpen /> : <Lock />} onClick={() => set("locked", !t.locked, t.locked ? "Unlocked" : "Locked: the cohort can't reply")} disabled={flag.isPending} />
          <IconAction label="Hide conversation" icon={<EyeOff />} tone="crit" onClick={onHide} />
        </>
      ) : null}
    </>
  );
}
