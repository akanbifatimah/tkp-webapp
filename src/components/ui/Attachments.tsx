import { Download, FileText, Paperclip, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ATTACHMENT_ACCEPT, ATTACHMENT_HINT, ATTACHMENT_LIMITS, attachmentProblem, fileSizeLabel, readAttachment, type Attachment } from "@/lib/attachments";

/** Pick files to attach. Each is checked for type and size before it is added; problems show under the button. */
export function AttachmentsInput({ value, onChange, max = ATTACHMENT_LIMITS.maxFiles, error }: { value: Attachment[]; onChange: (v: Attachment[]) => void; max?: number; error?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files];
    if (value.length + list.length > max) return setProblem(`Up to ${max} files.`);
    const bad = list.map((f) => attachmentProblem({ name: f.name, size: f.size })).find(Boolean);
    if (bad) return setProblem(bad);
    setProblem(null);
    onChange([...value, ...(await Promise.all(list.map(readAttachment)))]);
  };
  return (
    <div>
      {value.length ? (
        <ul className="mb-2 space-y-1.5">
          {value.map((a, i) => (
            <li key={`${a.name}-${i}`} className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm">
              <FileText className="size-4 shrink-0 text-maroon-700" aria-hidden />
              <span className="min-w-0 flex-1 truncate font-semibold text-ink">{a.name}</span>
              <span className="text-xs text-muted">{fileSizeLabel(a.size)}</span>
              <button type="button" aria-label={`Remove ${a.name}`} onClick={() => onChange(value.filter((_, k) => k !== i))} className="grid size-7 cursor-pointer place-items-center rounded-lg text-muted hover:bg-cream-100 hover:text-crit">
                <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Button variant="ghost" size="sm" icon={<Paperclip className="size-4" />} disabled={value.length >= max} onClick={() => input.current?.click()}>
        {max === 1 ? "Choose a file" : "Attach files"}
      </Button>
      <input
        ref={input}
        type="file"
        multiple={max > 1}
        accept={ATTACHMENT_ACCEPT}
        className="sr-only"
        aria-label={max === 1 ? "Choose a file" : "Attach files"}
        onChange={(e) => {
          void add(e.target.files);
          e.target.value = "";
        }}
      />
      <p className="mt-1 text-xs text-muted">
        {ATTACHMENT_HINT}
        {max > 1 ? ` Up to ${max} files.` : ""}
      </p>
      {problem || error ? <p className="mt-1 text-sm font-semibold text-crit">{problem ?? error}</p> : null}
    </div>
  );
}

/** Attached files, each opening in a new tab or downloading. */
export function AttachmentList({ items }: { items: Attachment[] }) {
  if (!items.length) return null;
  return (
    <ul className="space-y-1.5">
      {items.map((a, i) => (
        <li key={`${a.name}-${i}`}>
          <a href={a.url} download={a.name} className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm hover:border-maroon-200">
            <Paperclip className="size-4 shrink-0 text-maroon-700" aria-hidden />
            <span className="min-w-0 flex-1 truncate font-semibold text-ink">{a.name}</span>
            <span className="text-xs text-muted">{fileSizeLabel(a.size)}</span>
            <Download className="size-4 text-muted" aria-hidden />
          </a>
        </li>
      ))}
    </ul>
  );
}
