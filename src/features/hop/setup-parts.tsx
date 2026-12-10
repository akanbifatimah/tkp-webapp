import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Card } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { Field, inputClass, selectClass } from "@/features/admin/parts";
import { api } from "@/lib/api";
import { useHopMembers, useHopMutation } from "./hop-queries";
import type { Band } from "./hop-types";
import { errText, Notice, useHop } from "./hop-ui";

type Row = { id?: string; key: string; label: string; active: boolean };
const keyOf = (label: string) => label.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "p_$1");

/** Positions are the Schedule CSV's band columns; a hidden one stays in past slots. */
export function PositionsCard() {
  const { event } = useHop();
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>(() => event.positions.map((p) => ({ id: p.id, key: p.key, label: p.label, active: p.active })));
  const [label, setLabel] = useState("");
  const m = useHopMutation(() => api.hop.positions(event.id, rows));
  const move = (i: number, d: number) => setRows((r) => { const x = [...r]; [x[i], x[i + d]] = [x[i + d]!, x[i]!]; return x; });
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-display text-xl font-semibold text-maroon-900">Band positions</h2>
      <ul className="divide-y divide-line">
        {rows.map((r, i) => (
          <li key={r.key} className="flex items-center gap-2 py-2">
            <input aria-label={`Name of ${r.label}`} value={r.label} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} className={inputClass()} />
            <code className="hidden text-xs text-muted sm:block">{r.key}</code>
            <label className="flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-ink">
              <input type="checkbox" checked={r.active} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, active: e.target.checked } : x)))} className="size-4 accent-maroon-700" /> In use
            </label>
            <RowAction label="Move up" icon={<ArrowUp />} disabled={i === 0} disabledReason="Already first" onClick={() => move(i, -1)} />
            <RowAction label="Move down" icon={<ArrowDown />} disabled={i === rows.length - 1} disabledReason="Already last" onClick={() => move(i, 1)} />
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <label htmlFor="np" className="sr-only">New position</label>
        <input id="np" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="New position, e.g. Saxophone" className={inputClass()} />
        <Button variant="ghost" icon={<Plus />} disabled={!keyOf(label) || rows.some((r) => r.key === keyOf(label))} onClick={() => { setRows([...rows, { key: keyOf(label), label: label.trim(), active: true }]); setLabel(""); }}>Add</Button>
      </div>
      {m.error ? <Notice tone="crit">{errText(m.error)}</Notice> : null}
      <Button loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: () => toast.show("Positions saved. The Schedule template now has these columns.") })}>Save positions</Button>
    </Card>
  );
}

export function BandsCard() {
  const { event } = useHop();
  const confirm = useConfirm();
  const toast = useToast();
  const [edit, setEdit] = useState<Band | "new" | null>(null);
  const del = useHopMutation((b: Band) => api.hop.deleteBand(event.id, b.id));
  const columns: Column<Band>[] = [
    { id: "code", header: "Code", value: (b) => b.code, cell: (b) => <span className="font-bold text-ink">{b.code}</span> },
    { id: "name", header: "Name", value: (b) => b.name, cell: (b) => b.name },
    { id: "lineup", header: "Default line-up", value: (b) => Object.keys(b.defaultLineup).length, cell: (b) => `${Object.keys(b.defaultLineup).length} players` },
  ];
  const onDelete = async (b: Band) => {
    if (await confirm({ title: `Delete the band ${b.name}?`, body: "Its default line-up is lost. Slots that use it must be changed first.", confirmLabel: "Delete band" }))
      del.mutate(b, { onSuccess: () => toast.show("Band deleted."), onError: (e) => toast.show(errText(e), { tone: "crit" }) });
  };
  return (
    <>
      <DataTable
        title="Bands"
        rows={event.bands}
        columns={columns}
        rowKey={(b) => b.id}
        search={false}
        print={false}
        itemLabel={["band", "bands"]}
        actions={<Button size="sm" icon={<Plus />} onClick={() => setEdit("new")}>Add band</Button>}
        rowActions={(b) => (
          <>
            <RowAction label="Edit" icon={<Pencil />} onClick={() => setEdit(b)} />
            <RowAction label="Delete" icon={<Trash2 />} tone="danger" onClick={() => void onDelete(b)} />
          </>
        )}
        empty={<p className="p-6 text-center text-sm text-muted">No bands yet. Bands fill a slot&apos;s line-up when you choose them.</p>}
      />
      {edit ? <BandDialog band={edit === "new" ? null : edit} onClose={() => setEdit(null)} /> : null}
    </>
  );
}

function BandDialog({ band, onClose }: { band: Band | null; onClose: () => void }) {
  const { event } = useHop();
  const toast = useToast();
  const players = (useHopMembers(event.id, { role: "band" }).data?.items ?? []).filter((m) => m.active);
  const [f, setF] = useState<Omit<Band, "id">>({ code: band?.code ?? "", name: band?.name ?? "", defaultLineup: { ...(band?.defaultLineup ?? {}) } });
  const m = useHopMutation(() => api.hop.saveBand(event.id, { ...f, id: band?.id }));
  const setSeat = (pid: string, v: string) => {
    const d = { ...f.defaultLineup };
    if (v) d[pid] = v;
    else delete d[pid];
    setF({ ...f, defaultLineup: d });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={band ? `Edit ${band.name}` : "Add a band"}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: () => { toast.show("Band saved."); onClose(); } })}>Save band</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
          <Field label="Code" htmlFor="bd-code"><input id="bd-code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} className={inputClass()} maxLength={8} /></Field>
          <Field label="Name" htmlFor="bd-name"><input id="bd-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputClass()} /></Field>
        </div>
        <p className="text-sm font-bold text-ink">Default line-up</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {event.positions.filter((p) => p.active).map((p) => (
            <Field key={p.id} label={p.label} htmlFor={`bd-${p.key}`}>
              <select id={`bd-${p.key}`} value={f.defaultLineup[p.id] ?? ""} onChange={(e) => setSeat(p.id, e.target.value)} className={selectClass(!!f.defaultLineup[p.id])}>
                <option value="">Nobody by default</option>
                {players.map((x) => <option key={x.id} value={x.id}>{x.shortName}</option>)}
              </select>
            </Field>
          ))}
        </div>
        {m.error ? <Notice tone="crit">{errText(m.error)}</Notice> : null}
      </div>
    </Dialog>
  );
}
