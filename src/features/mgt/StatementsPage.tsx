import { Eye, FileText, Mail, Send } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { DataTable, RowAction, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui/misc";
import { useToast } from "@/components/ui/Toast";
import { selectClass } from "@/features/admin/parts";
import { dateOnly } from "@/features/people/parts";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatStamp } from "@/lib/time";
import { useChurch, useMgtMutation, useStatements } from "./mgt-queries";
import { CONDITION_LABEL, DESTINATION_LABEL, EIN_PLACEHOLDER, type DonorStatement } from "./mgt-types";
import { printStatement, statementHtml } from "./statement";

/**
 * Giving statements and tax receipts (PRD §8.6). One statement a year per
 * giver, for the gifts in kind the church received. It names anonymous
 * givers, so only the Super Admin sends them. Email goes through Brevo.
 */
export function StatementsPage() {
  const [year, setYear] = useState<number | null>(null);
  const list = useStatements(year);
  const church = useChurch();
  const confirm = useConfirm();
  const toast = useToast();
  const [viewing, setViewing] = useState<DonorStatement | null>(null);
  const send = useMgtMutation(({ y, ids }: { y: number; ids?: string[] }) => api.mgt.sendStatements(y, ids));
  const d = list.data;

  const sendAll = async () => {
    if (!d) return;
    const ok = await confirm({
      title: `Email ${d.items.length} giving statements for ${d.year}?`,
      body: "Each giver gets their statement and tax receipt as a PDF, and a notification in TKP Hub. People already sent one get a fresh copy.",
      confirmLabel: `Send ${d.items.length} statements`,
      destructive: false,
    });
    if (ok) send.mutate({ y: d.year }, { onSuccess: (r) => toast.show(`${r.sent} statements sent`) });
  };

  const columns: Column<DonorStatement>[] = [
    {
      id: "donor",
      header: "Giver",
      value: (s) => s.donor,
      cell: (s) => (
        <span className="min-w-0">
          <span className="flex items-center gap-2 font-bold text-ink">
            {s.donor}
            {s.anonymous ? <Chip>Gave anonymously {s.anonymous === s.gifts.length ? "" : `(${s.anonymous})`}</Chip> : null}
          </span>
          <span className="block truncate text-xs text-muted">{s.email || "No email on file"}</span>
        </span>
      ),
    },
    { id: "gifts", header: "Gifts", value: (s) => s.gifts.length, align: "right", className: "tabular", cell: (s) => s.gifts.length },
    { id: "last", header: "Sent", value: (s) => s.lastSent ?? "", cell: (s) => (s.lastSent ? formatStamp(s.lastSent) : <span className="text-muted">Not yet</span>), hideBelow: "md", className: "whitespace-nowrap" },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Giving Statements"
        actions={
          d ? (
            <>
              <label className="block">
                <span className="sr-only">Year</span>
                <select value={d.year} onChange={(e) => setYear(Number(e.target.value))} className={cn(selectClass(true), "h-10 w-auto")}>
                  {d.years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
              <Button icon={<Send className="size-4" />} onClick={() => void sendAll()} disabled={!d.items.length} disabledReason="Nobody gave in this year" loading={send.isPending}>
                Email all statements
              </Button>
            </>
          ) : null
        }
      />
      {list.isError ? <ErrorBanner>{list.error.message}</ErrorBanner> : null}
      {church.ein === EIN_PLACEHOLDER ? (
        <p className="rounded-2xl border border-line bg-cream-50 px-4 py-3 text-sm text-muted">
          The church&apos;s EIN is not set yet, so statements show a placeholder. Add it in{" "}
          <Link to="/admin/settings" className="font-bold text-maroon-700 underline-offset-2 hover:underline">
            Settings
          </Link>
          .
        </p>
      ) : null}
      {!d ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <DataTable
          rows={d.items}
          columns={columns}
          rowKey={(s) => s.donorId}
          itemLabel={["giver", "givers"]}
          searchPlaceholder="Search givers"
          exportName={`giving-statements-${d.year}`}
          printTitle={`Giving statements ${d.year}`}
          numbered
          note="Gifts in kind only. The church doesn't put a value on them: the giver does."
          empty={<EmptyState icon={<FileText />} title={`No gifts received in ${d.year}`} />}
          rowActions={(s) => (
            <>
              <RowAction label="Preview statement" icon={<Eye />} onClick={() => setViewing(s)} />
              <RowAction label="Download PDF" icon={<FileText />} onClick={() => printStatement({ church, donor: s.donor, email: s.email, year: s.year, gifts: s.gifts })} />
              <RowAction label="Email statement" icon={<Mail />} onClick={() => send.mutate({ y: s.year, ids: [s.donorId] }, { onSuccess: () => toast.show(`Statement emailed to ${s.email}`) })} disabled={!s.email} disabledReason="No email on file" />
            </>
          )}
        />
      )}
      <Dialog
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing ? `${viewing.donor} · ${viewing.year}` : ""}
        className="max-w-3xl"
        footer={viewing ? <Button icon={<FileText className="size-4" />} onClick={() => printStatement({ church, donor: viewing.donor, email: viewing.email, year: viewing.year, gifts: viewing.gifts })}>Download PDF</Button> : null}
      >
        {viewing ? (
          <div className="p-5 sm:p-6">
            <iframe title="Statement preview" srcDoc={statementHtml({ church, donor: viewing.donor, email: viewing.email, year: viewing.year, gifts: viewing.gifts })} className="h-130 w-full rounded-xl border border-line bg-white" />
            <p className="sr-only">
              {viewing.gifts.map((g) => `${dateOnly(g.date)} ${g.item} ${g.quantity} ${g.unit} ${CONDITION_LABEL[g.condition]} ${DESTINATION_LABEL[g.destination]}`).join("; ")}
            </p>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
