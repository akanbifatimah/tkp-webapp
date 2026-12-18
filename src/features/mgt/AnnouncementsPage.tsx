import { Eye, Megaphone, Paperclip, Pencil, Pin, Plus, Trash2 } from "lucide-react";
import { AttachmentList, AttachmentsInput } from "@/components/ui/Attachments";
import { RichText, RichTextEditor } from "@/components/ui/RichText";
import { plainText } from "@/lib/richtext";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip, type ChipTone } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/auth";
import { Field, inputClass } from "@/features/admin/parts";
import { fieldError, useDepartments } from "@/features/people/people-queries";
import { PillTabs } from "@/features/people/parts";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ROLE_LABEL, ROLES } from "@/lib/permissions";
import { formatStamp, fromChurchLocal, toChurchLocal } from "@/lib/time";
import { useAnnouncements, useMgtMutation } from "./mgt-queries";
import type { Announcement, AnnouncementForm, Audience } from "./mgt-types";

/**
 * Announcements for church staff in Management 360. Admins post to everyone,
 * to departments or to roles, now or at a set time, optionally pinned and
 * taken down on a date. People are told when one goes live.
 */
const STATE_TONE: Record<Announcement["state"], ChipTone> = { live: "ok", scheduled: "gold", expired: "neutral" };
const STATE_LABEL: Record<Announcement["state"], string> = { live: "Live", scheduled: "Scheduled", expired: "Taken down" };
const STAFF_ROLES = ROLES.filter((r) => r !== "tkp_member" && r !== "hop_member");

export function AnnouncementsPage({ tab }: { tab: "board" | "manage" }) {
  const { has } = useAuth();
  const list = useAnnouncements();
  const [editing, setEditing] = useState<Announcement | "new" | null>(null);
  const canPost = has("mgt.announce");
  return (
    <div className="space-y-5">
      <PageHeader
        title="Announcements"
        actions={
          canPost ? (
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
              New announcement
            </Button>
          ) : null
        }
      />
      {canPost ? (
        <PillTabs
          label="Announcements"
          tabs={[
            { to: "/mgt/announcements", label: "Noticeboard", end: true },
            { to: "/mgt/announcements/manage", label: "Manage" },
          ]}
        />
      ) : null}
      {list.isError ? <ErrorBanner>{list.error.message}</ErrorBanner> : null}
      {!list.data ? <Skeleton className="h-64 w-full" /> : tab === "manage" && list.data.manage ? <ManageTab items={list.data.manage} onEdit={setEditing} /> : <Board items={list.data.feed} />}
      {editing ? <AnnouncementDialog a={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

/** The noticeboard: pinned first, then newest. Opening one marks it read. */
export function Board({ items, limit }: { items: Announcement[]; limit?: number }) {
  const [open, setOpen] = useState<Announcement | null>(null);
  const read = useMgtMutation((id: string) => api.mgt.readAnnouncement(id));
  const shown = limit ? items.slice(0, limit) : items;
  if (!items.length) return <EmptyState icon={<Megaphone />} title="No announcements">Nothing new for you right now.</EmptyState>;
  return (
    <>
      <div className="space-y-3">
        {shown.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => {
              setOpen(a);
              if (!a.read) read.mutate(a.id);
            }}
            className={cn("block w-full rounded-2xl border bg-white p-4 text-left shadow-card hover:border-maroon-200", a.read ? "border-line" : "border-gold-400")}
          >
            <span className="flex flex-wrap items-center gap-2">
              {a.pinned ? <Pin className="size-4 text-maroon-700" aria-label="Pinned" /> : null}
              <span className="font-display text-base font-bold text-ink">{a.title}</span>
              {!a.read ? <Chip tone="gold">New</Chip> : null}
            </span>
            <span className="mt-1 line-clamp-2 block text-sm text-ink">{plainText(a.body)}</span>
            {a.attachments.length ? (
              <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-maroon-700">
                <Paperclip className="size-3.5" aria-hidden /> {a.attachments.length} {a.attachments.length === 1 ? "file" : "files"}
              </span>
            ) : null}
            <span className="mt-1.5 block text-xs text-muted">
              {a.author} · {formatStamp(a.publishAt)}
            </span>
          </button>
        ))}
      </div>
      <Dialog open={!!open} onClose={() => setOpen(null)} title={open?.title ?? ""} meta={open ? <p className="mt-1 text-xs text-muted">{open.author} · {formatStamp(open.publishAt)}</p> : null}>
        {open ? (
          <div className="space-y-4 p-5 sm:p-6">
            <RichText text={open.body} />
            <AttachmentList items={open.attachments} />
          </div>
        ) : null}
      </Dialog>
    </>
  );
}

function ManageTab({ items, onEdit }: { items: Announcement[]; onEdit: (a: Announcement) => void }) {
  const confirm = useConfirm();
  const toast = useToast();
  const [viewing, setViewing] = useState<Announcement | null>(null);
  const del = useMgtMutation((id: string) => api.mgt.deleteAnnouncement(id));
  const remove = async (a: Announcement) => {
    const ok = await confirm({ title: `Delete "${a.title}"?`, body: "It comes off everyone's noticeboard for good.", confirmLabel: "Delete announcement" });
    if (ok) del.mutate(a.id, { onSuccess: () => toast.show("Announcement deleted") });
  };
  const columns: Column<Announcement>[] = [
    { id: "title", header: "Announcement", value: (a) => a.title, cell: (a) => <span className="flex items-center gap-1.5 font-bold text-ink">{a.pinned ? <Pin className="size-3.5 text-maroon-700" aria-label="Pinned" /> : null}{a.title}</span> },
    { id: "to", header: "To", value: (a) => a.audienceLabel, cell: (a) => a.audienceLabel, hideBelow: "lg" },
    { id: "when", header: "Goes out", value: (a) => a.publishAt, cell: (a) => formatStamp(a.publishAt), hideBelow: "md", className: "whitespace-nowrap" },
    { id: "email", header: "Email", value: (a) => (a.emailedTo ?? (a.sendEmail ? "Pending" : "")), cell: (a) => (a.emailedAt ? `Sent to ${a.emailedTo}` : a.sendEmail ? <span className="text-muted">When live</span> : <span className="text-muted">No</span>), hideBelow: "xl" },
    { id: "reads", header: "Read by", value: (a) => a.readCount, align: "right", className: "tabular", cell: (a) => a.readCount, hideBelow: "xl" },
    { id: "state", header: "Status", value: (a) => STATE_LABEL[a.state], cell: (a) => <Chip tone={STATE_TONE[a.state]}>{STATE_LABEL[a.state]}</Chip> },
  ];
  return (
    <>
      <DataTable
        rows={items}
        columns={columns}
        rowKey={(a) => a.id}
        itemLabel={["announcement", "announcements"]}
        exportName="tkp-360-announcements"
        printTitle="Announcements"
        numbered
        empty={<EmptyState icon={<Megaphone />} title="No announcements yet" />}
        rowActions={(a) => (
          <>
            <RowAction label="View" icon={<Eye />} onClick={() => setViewing(a)} />
            <RowAction label="Edit" icon={<Pencil />} onClick={() => onEdit(a)} disabled={!a.canEdit} disabledReason="Only its author or a TKP 360 admin" />
            <RowAction label="Delete" icon={<Trash2 />} tone="danger" onClick={() => void remove(a)} disabled={!a.canEdit} disabledReason="Only its author or a TKP 360 admin" />
          </>
        )}
      />
      <Dialog open={!!viewing} onClose={() => setViewing(null)} title={viewing?.title ?? ""} meta={viewing ? <div className="mt-1.5"><Chip tone={STATE_TONE[viewing.state]}>{STATE_LABEL[viewing.state]}</Chip></div> : null}>
        {viewing ? (
          <div className="space-y-4 p-5 sm:p-6">
            <RichText text={viewing.body} />
            <AttachmentList items={viewing.attachments} />
            <DetailList
              items={[
                ["To", viewing.audienceLabel],
                ["Goes out", formatStamp(viewing.publishAt)],
                ["Taken down", viewing.expiresAt ? formatStamp(viewing.expiresAt) : "Stays up"],
                ["Pinned", viewing.pinned ? "Yes" : "No"],
                ["Read by", String(viewing.readCount)],
                ["By email", viewing.emailedAt ? `Sent to ${viewing.emailedTo} ${viewing.emailedTo === 1 ? "person" : "people"}, ${formatStamp(viewing.emailedAt)}` : viewing.sendEmail ? "Goes out by email when it goes live" : "No"],
                ["Attachments", viewing.attachments.length ? String(viewing.attachments.length) : "None"],
                ["Posted by", viewing.author],
              ]}
            />
          </div>
        ) : null}
      </Dialog>
    </>
  );
}

function AnnouncementDialog({ a, onClose }: { a: Announcement | null; onClose: () => void }) {
  const toast = useToast();
  const depts = useDepartments();
  const [f, setF] = useState({
    title: a?.title ?? "",
    body: a?.body ?? "",
    audience: a?.audience ?? ({ kind: "all", ids: [] } as Audience),
    pinned: a?.pinned ?? false,
    later: a ? a.state === "scheduled" : false,
    publishAt: toChurchLocal(a?.publishAt ?? new Date(Date.now() + 86400000)),
    expires: !!a?.expiresAt,
    expiresAt: toChurchLocal(a?.expiresAt ?? new Date(Date.now() + 14 * 86400000)),
    attachments: a?.attachments ?? [],
    sendEmail: a?.sendEmail ?? false,
  });
  const [preview, setPreview] = useState(false);
  const body = (): AnnouncementForm => ({
    title: f.title,
    body: f.body,
    audience: f.audience,
    pinned: f.pinned,
    publishAt: f.later ? fromChurchLocal(f.publishAt) : a && a.state !== "scheduled" ? a.publishAt : "",
    expiresAt: f.expires ? fromChurchLocal(f.expiresAt) : "",
    attachments: f.attachments,
    sendEmail: f.sendEmail,
  });
  const save = useMgtMutation(() => (a ? api.mgt.updateAnnouncement(a.id, body()) : api.mgt.createAnnouncement(body())));
  const err = (k: string) => fieldError(save.error, k);
  const toggleId = (id: string) => setF((x) => ({ ...x, audience: { ...x.audience, ids: x.audience.ids.includes(id) ? x.audience.ids.filter((y) => y !== id) : [...x.audience.ids, id] } }));
  const options = f.audience.kind === "departments" ? (depts.data?.items ?? []).filter((d) => d.status === "active").map((d) => [d.id, d.name] as const) : f.audience.kind === "roles" ? STAFF_ROLES.map((r) => [r, ROLE_LABEL[r]] as const) : [];
  return (
    <Dialog
      open
      onClose={onClose}
      title={a ? "Edit announcement" : "New announcement"}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="ghost" icon={<Eye className="size-4" />} onClick={() => setPreview(true)}>
            Preview
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: (r) => (toast.show(r.state === "scheduled" ? "Scheduled" : a ? "Saved" : r.emailedTo !== null ? `Posted and emailed to ${r.emailedTo} people.` : "Posted. Everyone it's for has been told."), onClose()) })}>
            {a ? "Save" : f.later ? "Schedule it" : "Post now"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 p-5 sm:p-6">
        <Field label="Title" htmlFor="an-title" error={err("title")}>
          <input id="an-title" data-autofocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className={inputClass(!!err("title"))} />
        </Field>
        <Field label="Announcement" htmlFor="an-body" error={err("body")}>
          <RichTextEditor id="an-body" value={f.body} onChange={(body) => setF((x) => ({ ...x, body }))} invalid={!!err("body")} />
        </Field>
        <Field label="Attachments (optional)" error={err("attachments")}>
          <AttachmentsInput value={f.attachments} onChange={(attachments) => setF((x) => ({ ...x, attachments }))} />
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-sm font-bold text-ink">Who sees it</legend>
          {err("audience") ? <p className="mb-1.5 text-xs font-bold text-crit">{err("audience")}</p> : null}
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["all", "Everyone"],
                ["departments", "Departments"],
                ["roles", "Roles"],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={f.audience.kind === k} onClick={() => setF({ ...f, audience: { kind: k, ids: [] } })} className={cn("rounded-full px-3.5 py-2 text-sm font-bold ring-1", f.audience.kind === k ? "bg-maroon-700 text-cream-50 ring-maroon-700" : "bg-white text-ink ring-line hover:bg-cream-100")}>
                {label}
              </button>
            ))}
          </div>
          {options.length ? (
            <div className="mt-2 grid max-h-48 gap-1 overflow-y-auto rounded-xl border border-line p-2 sm:grid-cols-2">
              {options.map(([id, label]) => (
                <label key={id} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-ink hover:bg-cream-50">
                  <input type="checkbox" checked={f.audience.ids.includes(id)} onChange={() => toggleId(id)} className="size-4 accent-maroon-700" />
                  {label}
                </label>
              ))}
            </div>
          ) : null}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label className="flex items-center gap-2.5 text-sm text-ink">
              <input type="checkbox" checked={f.later} onChange={(e) => setF({ ...f, later: e.target.checked })} className="size-4 accent-maroon-700" />
              Send it later
            </label>
            {f.later ? <input type="datetime-local" aria-label="Goes out at" value={f.publishAt} onChange={(e) => setF({ ...f, publishAt: e.target.value })} className={inputClass(!!err("publishAt"))} /> : null}
          </div>
          <div className="space-y-2">
            <label className="flex items-center gap-2.5 text-sm text-ink">
              <input type="checkbox" checked={f.expires} onChange={(e) => setF({ ...f, expires: e.target.checked })} className="size-4 accent-maroon-700" />
              Take it down on a date
            </label>
            {f.expires ? <input type="datetime-local" aria-label="Taken down at" value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} className={inputClass(!!err("expiresAt"))} /> : null}
            {err("expiresAt") ? <p className="text-xs font-bold text-crit">{err("expiresAt")}</p> : null}
          </div>
        </div>
        <label className="flex items-center gap-2.5 text-sm text-ink">
          <input type="checkbox" checked={f.pinned} onChange={(e) => setF({ ...f, pinned: e.target.checked })} className="size-4 accent-maroon-700" />
          Pin it to the top
        </label>
        <label className="flex items-start gap-2.5 text-sm text-ink">
          <input type="checkbox" checked={f.sendEmail} onChange={(e) => setF({ ...f, sendEmail: e.target.checked })} className="mt-0.5 size-4 accent-maroon-700" />
          <span>
            Also send it by email
            <span className="block text-xs text-muted">{a?.emailedAt ? `Already emailed ${formatStamp(a.emailedAt)}; it isn't sent again.` : "Everyone it's for gets it by email when it goes live, with the attachments."}</span>
          </span>
        </label>
      </div>
      <Dialog open={preview} onClose={() => setPreview(false)} title={f.title || "Untitled announcement"} meta={<p className="mt-1 text-xs text-muted">As people will see it on the noticeboard</p>} className="max-w-2xl">
        <div className="space-y-4 p-5 sm:p-6">
          {f.body.trim() ? <RichText text={f.body} /> : <p className="text-sm text-muted">Nothing written yet.</p>}
          <AttachmentList items={f.attachments} />
        </div>
      </Dialog>
    </Dialog>
  );
}

