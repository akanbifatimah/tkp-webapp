import { FlaskConical } from "lucide-react";
import type { ReactNode } from "react";
import { Tooltip } from "@/components/ui/Tooltip";

/**
 * Marks a PLANNED Connect tab (TKP Connect UI-C4…C7) as a draft built from what
 * the repo agrees so far, and names the open questions it depends on. A small
 * chip (team feedback, Nov 2026: no description blocks); the detail is in its tooltip.
 */
export function DraftNotice({ questions, children }: { questions: string; children: ReactNode }) {
  const detail = typeof children === "string" ? children : undefined;
  return (
    <Tooltip label={detail ?? `Draft for sign-off (${questions})`} className="w-fit">
      <span role="note" className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-gold-400 bg-gold-100/50 px-3 py-1 text-xs font-bold text-gold-800">
        <FlaskConical className="size-3.5" aria-hidden />
        Draft for sign-off · {questions}
        {detail ? null : <span className="sr-only">{children}</span>}
      </span>
    </Tooltip>
  );
}
