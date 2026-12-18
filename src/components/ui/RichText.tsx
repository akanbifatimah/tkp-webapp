import { Bold, Heading2, Italic, Link2, List, ListOrdered } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { parseRich, type Inline } from "@/lib/richtext";

/** Formatted text from the toolbar subset, drawn as React elements (never as HTML). */
export function RichText({ text, className }: { text: string; className?: string }) {
  const inl = (xs: Inline[]): ReactNode =>
    xs.map((x, i) =>
      x.kind === "bold" ? (
        <strong key={i}>{x.text}</strong>
      ) : x.kind === "italic" ? (
        <em key={i}>{x.text}</em>
      ) : x.kind === "link" ? (
        <a key={i} href={x.href} target="_blank" rel="noreferrer noopener" className="font-semibold text-maroon-700 underline">
          {x.text}
        </a>
      ) : (
        <span key={i} className="whitespace-pre-line">
          {x.text}
        </span>
      ),
    );
  return (
    <div className={cn("space-y-2.5 text-sm text-ink", className)}>
      {parseRich(text).map((b, i) =>
        b.kind === "h1" ? (
          <h3 key={i} className="font-display text-lg font-bold text-maroon-900">
            {inl(b.inlines)}
          </h3>
        ) : b.kind === "h2" ? (
          <h4 key={i} className="font-bold text-ink">
            {inl(b.inlines)}
          </h4>
        ) : b.kind === "ul" ? (
          <ul key={i} className="list-disc space-y-1 pl-5">
            {b.items.map((it, k) => (
              <li key={k}>{inl(it)}</li>
            ))}
          </ul>
        ) : b.kind === "ol" ? (
          <ol key={i} className="list-decimal space-y-1 pl-5">
            {b.items.map((it, k) => (
              <li key={k}>{inl(it)}</li>
            ))}
          </ol>
        ) : (
          <p key={i}>{"inlines" in b ? inl(b.inlines) : null}</p>
        ),
      )}
    </div>
  );
}

type Tool = { label: string; icon: ReactNode; apply: (sel: string) => { text: string; caret?: number } ; line?: boolean };

/** A text box with a formatting toolbar and a Preview tab. */
export function RichTextEditor({ id, value, onChange, invalid, rows = 8 }: { id: string; value: string; onChange: (v: string) => void; invalid?: boolean; rows?: number }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [tab, setTab] = useState<"write" | "preview">("write");

  const wrap = (before: string, after: string, placeholder: string) => (sel: string) => ({ text: `${before}${sel || placeholder}${after}` });
  const prefix = (mark: (n: number) => string) => (sel: string) => ({ text: (sel || "").split("\n").map((l, n) => `${mark(n)}${l.replace(/^(#{1,2}\s+|[-*]\s+|\d+[.)]\s+)/, "")}`).join("\n") });
  const tools: Tool[] = [
    { label: "Bold", icon: <Bold className="size-4" />, apply: wrap("**", "**", "bold text") },
    { label: "Italic", icon: <Italic className="size-4" />, apply: wrap("*", "*", "italic text") },
    { label: "Heading", icon: <Heading2 className="size-4" />, apply: prefix(() => "# "), line: true },
    { label: "Bulleted list", icon: <List className="size-4" />, apply: prefix(() => "- "), line: true },
    { label: "Numbered list", icon: <ListOrdered className="size-4" />, apply: prefix((n) => `${n + 1}. `), line: true },
    { label: "Link", icon: <Link2 className="size-4" />, apply: (sel) => ({ text: `[${sel || "link text"}](https://)` }) },
  ];

  const use = (t: Tool) => {
    const el = box.current;
    if (!el) return;
    let start = el.selectionStart;
    let end = el.selectionEnd;
    if (t.line) {
      // Line tools work on whole lines.
      start = value.lastIndexOf("\n", start - 1) + 1;
      const nl = value.indexOf("\n", end);
      end = nl === -1 ? value.length : nl;
    }
    const { text } = t.apply(value.slice(start, end));
    const next = value.slice(0, start) + text + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start, start + text.length);
    });
  };

  return (
    <div className={cn("overflow-hidden rounded-xl border bg-white", invalid ? "border-crit" : "border-line")}>
      <div className="flex flex-wrap items-center gap-1 border-b border-line bg-cream-50 px-2 py-1.5">
        <div role="tablist" aria-label="Write or preview" className="mr-2 flex gap-1">
          {(["write", "preview"] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold", tab === k ? "bg-maroon-700 text-cream-50" : "text-ink hover:bg-cream-200")}>
              {k === "write" ? "Write" : "Preview"}
            </button>
          ))}
        </div>
        {tab === "write"
          ? tools.map((t) => (
              <button key={t.label} type="button" title={t.label} aria-label={t.label} onMouseDown={(e) => e.preventDefault()} onClick={() => use(t)} className="grid size-8 cursor-pointer place-items-center rounded-lg text-ink hover:bg-cream-200">
                {t.icon}
              </button>
            ))
          : null}
      </div>
      {tab === "write" ? (
        <textarea id={id} ref={box} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined} className="block w-full resize-y border-0 p-3 text-sm outline-none" />
      ) : (
        <div className="min-h-40 p-3">{value.trim() ? <RichText text={value} /> : <p className="text-sm text-muted">Nothing to preview yet.</p>}</div>
      )}
    </div>
  );
}
