import { Eye, ImagePlus, Plus, ShieldAlert, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, DetailList, DetailSection, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { fieldError, useDepartments } from "@/features/people/people-queries";
import { dateOnly } from "@/features/people/parts";
import { api } from "@/lib/api";
import { firstName } from "@/lib/names";
import { formatStamp } from "@/lib/time";
import { useIncidents, useMgtMutation } from "./mgt-queries";
import {
  FACILITIES,
  INCIDENT_CATEGORY_LABEL,
  INCIDENT_STATUS_LABEL,
  SEVERITY_LABEL,
  type Incident,
  type IncidentCategory,
  type IncidentForm,
  type IncidentStatus,
  type IncidentsList,
  type Severity,
} from "./mgt-types";
import { IncidentChip, SeverityChip, textareaClass, PlaceSelect } from "./parts";

/**
 * Incidents (Management 360 PRD §8.2). Any worker reports one, with photos;
 * admins triage it, give it to someone, and close it. Reporters and their
 * department follow what happens.
 */
export function IncidentsPage() {
  const list = useIncidents();
  const [reporting, setReporting] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const d = list.data;
  const open = d?.items.find((i) => i.id === openId) ?? null;

  const columns: Column<Incident>[] = [
    { id: "ref", header: "Ref", value: (i) => i.ref, cell: (i) => i.ref, className: "tabular whitespace-nowrap", hideBelow: "lg" },
    {
      id: "title",
      header: "Incident",
      value: (i) => i.title,
      cell: (i) => (
        <span className="min-w-0">
          <span className="block font-bold text-ink">{i.title}</span>
          <span className="block text-xs text-muted">
            {INCIDENT_CATEGORY_LABEL[i.category]} · {i.location}
          </span>
        </span>
      ),
    },
    { id: "sev", header: "Severity", value: (i) => ["low", "medium", "high", "critical"].indexOf(i.severity), exportValue: (i) => SEVERITY_LABEL[i.severity], cell: (i) => <SeverityChip s={i.severity} />, hideBelow: "md" },
    { id: "who", header: "With", value: (i) => i.assigneeNames.join(", "), cell: (i) => (i.assigneeNames.length ? i.assigneeNames.join(", ") : <span className="text-muted">Nobody yet</span>), hideBelow: "lg" },
    { id: "date", header: "Reported", value: (i) => i.createdAt, cell: (i) => dateOnly(i.createdAt), hideBelow: "md", className: "whitespace-nowrap" },
    { id: "status", header: "Status", value: (i) => i.status, exportValue: (i) => INCIDENT_STATUS_LABEL[i.status], cell: (i) => <IncidentChip s={i.status} /> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Incidents"
        actions={
          <Button icon={<Plus className="size-4" />} onClick={() => setReporting(true)}>
            Report an incident
          </Button>
        }
      />
      {list.isError ? <ErrorBanner>{list.error.message}</ErrorBanner> : null}
      {!d ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <DataTable
          rows={d.items}
          columns={columns}
          rowKey={(i) => i.id}
          itemLabel={["incident", "incidents"]}
          searchPlaceholder="Search incidents"
          exportName="tkp-incidents"
          printTitle="Incidents"
          numbered
          initialSort={{ id: "date", dir: "desc" }}
          rowClassName={(i) => i.status === "closed" && "text-muted"}
          empty={<EmptyState icon={<ShieldAlert />} title="No incidents">Nothing has been reported.</EmptyState>}
          rowActions={(i) => <RowAction label={d.canTriage ? "Open" : "View"} icon={<Eye />} onClick={() => setOpenId(i.id)} />}
        />
      )}
      {open && d ? <IncidentDialog incident={open} list={d} onClose={() => setOpenId(null)} /> : null}
      {reporting && d ? <ReportDialog assets={d.assets} onClose={() => setReporting(false)} /> : null}
    </div>
  );
}

const NEXT: Partial<Record<IncidentStatus, IncidentStatus>> = { new: "triaged", assigned: "resolved", resolved: "closed" };

function IncidentDialog({ incident: i, list, onClose }: { incident: Incident; list: IncidentsList; onClose: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [note, setNote] = useState("");
  const update = useMgtMutation((b: { status?: IncidentStatus; assigneeIds?: string[]; note?: string }) => api.mgt.updateIncident(i.id, b));
  const addPerson = (id: string) => {
    if (!id || i.assigneeIds.includes(id)) return;
    update.mutate({ assigneeIds: [...i.assigneeIds, id] }, { onSuccess: () => toast.show(`${list.assignees.find((a) => a.id === id)?.name ?? "They"} added. They've been told.`) });
  };
  const removePerson = async (id: string, name: string) => {
    const ok = await confirm({ title: `Take ${name} off ${i.ref}?`, body: `${name} stops dealing with this incident.${i.assigneeIds.length === 1 ? " Nobody will be dealing with it until you add someone." : ""}`, confirmLabel: `Take ${firstName(name)} off` });
    if (ok) update.mutate({ assigneeIds: i.assigneeIds.filter((a) => a !== id) }, { onSuccess: () => toast.show(`${name} taken off`) });
  };
  const next = NEXT[i.status];

  const move = async (status: IncidentStatus) => {
    if (status === "closed") {
      const ok = await confirm({ title: `Close ${i.ref}?`, body: "Closing ends the incident. The reporter is told, and it stays in the history.", confirmLabel: "Close incident" });
      if (!ok) return;
    }
    update.mutate({ status }, { onSuccess: () => toast.show(`${i.ref} is ${INCIDENT_STATUS_LABEL[status].toLowerCase()}`) });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={i.title}
      className="max-w-2xl"
      meta={
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <IncidentChip s={i.status} />
          <SeverityChip s={i.severity} />
        </div>
      }
      footer={
        list.canTriage && next ? (
          <Button variant={next === "closed" ? "danger" : "primary"} loading={update.isPending} onClick={() => void move(next)}>
            {next === "triaged" ? "Mark triaged" : next === "resolved" ? "Mark resolved" : "Close incident"}
          </Button>
        ) : null
      }
    >
      <div className="space-y-5 p-5 sm:p-6">
        <DetailList
          items={[
            ["Ref", i.ref],
            ["Category", INCIDENT_CATEGORY_LABEL[i.category]],
            ["Where", i.location],
            ["Asset", i.assetName ?? "None"],
            ["Department", i.departmentName ?? "None"],
            ["Reported by", i.reportedBy],
            ["Who deals with it", i.assigneeNames.length ? i.assigneeNames.join(", ") : "Nobody yet"],
            ["Reported", formatStamp(i.createdAt)],
            ["Closed", i.closedAt ? formatStamp(i.closedAt) : "Not yet"],
          ]}
        />
        <DetailSection title="What happened">
          <p className="text-sm whitespace-pre-line text-ink">{i.description}</p>
          {i.photos.length ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {i.photos.map((p, n) => (
                <a key={n} href={p} target="_blank" rel="noreferrer">
                  <img src={p} alt={`Photo ${n + 1}`} className="size-24 rounded-xl object-cover ring-1 ring-line" />
                </a>
              ))}
            </div>
          ) : null}
        </DetailSection>
        {list.canTriage && i.status !== "closed" ? (
          <Field label="Who deals with it" htmlFor="inc-who" hint="Add as many people as it needs. Each one is told.">
            {i.assigneeIds.length ? (
              <ul className="mb-2 flex flex-wrap gap-2">
                {i.assigneeIds.map((id, n) => (
                  <li key={id} className="inline-flex items-center gap-1.5 rounded-full bg-maroon-100 py-1 pr-1.5 pl-3 text-sm font-bold text-maroon-900">
                    {i.assigneeNames[n]}
                    <button type="button" aria-label={`Take ${i.assigneeNames[n]} off`} onClick={() => void removePerson(id, i.assigneeNames[n] ?? "them")} className="grid size-6 cursor-pointer place-items-center rounded-full hover:bg-maroon-200">
                      <X className="size-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <select id="inc-who" value="" disabled={update.isPending} onChange={(e) => addPerson(e.target.value)} className={selectClass()}>
              <option value="">{i.assigneeIds.length ? "Add another person" : "Choose who deals with it"}</option>
              {list.assignees
                .filter((a) => !i.assigneeIds.includes(a.id))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </Field>
        ) : null}
        <DetailSection title="Updates">
          {i.notes.length ? (
            <ul className="space-y-2.5">
              {i.notes.map((n, k) => (
                <li key={k} className="rounded-xl bg-cream-50 px-3.5 py-2.5 text-sm">
                  <p className="text-ink">{n.text}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {n.by} · {formatStamp(n.at)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No updates yet.</p>
          )}
          {i.status !== "closed" ? (
            <div className="mt-3 flex gap-2">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add an update" className={inputClass()} />
              <Button variant="ghost" disabled={!note.trim()} onClick={() => update.mutate({ note }, { onSuccess: () => setNote("") })}>
                Add
              </Button>
            </div>
          ) : null}
        </DetailSection>
      </div>
    </Dialog>
  );
}

const blank: IncidentForm = { title: "", category: "facility", location: FACILITIES[0]!, assetId: null, severity: "medium", description: "", photos: [], departmentId: null };

function shrinkPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 800 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

function ReportDialog({ assets, onClose }: { assets: { id: string; name: string }[]; onClose: () => void }) {
  const toast = useToast();
  const depts = useDepartments();
  const [f, setF] = useState<IncidentForm>(blank);
  const save = useMgtMutation((b: IncidentForm) => api.mgt.report(b));
  const set = <K extends keyof IncidentForm>(k: K, v: IncidentForm[K]) => setF((p) => ({ ...p, [k]: v }));
  const err = (k: string) => fieldError(save.error, k);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Report an incident"
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={() => save.mutate(f, { onSuccess: (r) => (toast.show(`${r.ref} reported. The admins have been told.`), onClose()) })}>
            Report incident
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <Field label="What happened, in a few words" htmlFor="i-title" error={err("title")} className="sm:col-span-2">
          <input id="i-title" data-autofocus value={f.title} onChange={(e) => set("title", e.target.value)} className={inputClass(!!err("title"))} placeholder="e.g. Leak in the kitchen ceiling" />
        </Field>
        <Field label="Category" htmlFor="i-cat" error={err("category")}>
          <select id="i-cat" value={f.category} onChange={(e) => set("category", e.target.value as IncidentCategory)} className={selectClass()}>
            {(Object.keys(INCIDENT_CATEGORY_LABEL) as IncidentCategory[]).map((c) => (
              <option key={c} value={c}>
                {INCIDENT_CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="How serious" htmlFor="i-sev" error={err("severity")}>
          <select id="i-sev" value={f.severity} onChange={(e) => set("severity", e.target.value as Severity)} className={selectClass()}>
            {(Object.keys(SEVERITY_LABEL) as Severity[]).map((s) => (
              <option key={s} value={s}>
                {SEVERITY_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Where" htmlFor="i-loc" error={err("location")} className="sm:col-span-2">
          <PlaceSelect id="i-loc" value={f.location} onChange={(v) => set("location", v)} />
        </Field>
        <Field label="Asset involved (optional)" htmlFor="i-asset">
          <select id="i-asset" value={f.assetId ?? ""} onChange={(e) => set("assetId", e.target.value || null)} className={selectClass(!!f.assetId)}>
            <option value="">None</option>
            {assets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Department (optional)" htmlFor="i-dept" className="sm:col-span-2">
          <select id="i-dept" value={f.departmentId ?? ""} onChange={(e) => set("departmentId", e.target.value || null)} className={selectClass(!!f.departmentId)}>
            <option value="">None</option>
            {(depts.data?.items ?? []).filter((d) => d.status === "active").map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Describe it" htmlFor="i-desc" error={err("description")} className="sm:col-span-2">
          <textarea id="i-desc" rows={4} value={f.description} onChange={(e) => set("description", e.target.value)} className={textareaClass} />
        </Field>
        <div className="sm:col-span-2">
          <p className="mb-1.5 text-sm font-bold text-ink">Photos (up to 4)</p>
          {err("photos") ? <p className="mb-1.5 text-xs font-bold text-crit">{err("photos")}</p> : null}
          <div className="flex flex-wrap gap-2">
            {f.photos.map((p, n) => (
              <span key={n} className="relative">
                <img src={p} alt={`Photo ${n + 1}`} className="size-20 rounded-xl object-cover ring-1 ring-line" />
                <button type="button" aria-label={`Remove photo ${n + 1}`} onClick={() => set("photos", f.photos.filter((_, k) => k !== n))} className="absolute -top-1.5 -right-1.5 grid size-6 place-items-center rounded-full bg-ink text-cream-50">
                  <X className="size-3.5" />
                </button>
              </span>
            ))}
            {f.photos.length < 4 ? (
              <label className="grid size-20 cursor-pointer place-items-center rounded-xl border border-dashed border-line text-muted hover:bg-cream-50">
                <ImagePlus className="size-5" />
                <span className="sr-only">Add a photo</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) set("photos", [...f.photos, await shrinkPhoto(file)]);
                  }}
                />
              </label>
            ) : null}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
