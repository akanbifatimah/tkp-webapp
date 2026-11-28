import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { SaveStatus, type SaveState } from "./event-parts";
import { eventKeys } from "./event-queries";
import type { EventDetail } from "./event-types";

/** Pieces shared by the setup wizard's steps (EV-2). */

/** Back / save status / Continue, under each step. */
export function StepFooter({
  state,
  onBack,
  onNext,
  nextLabel = "Continue",
  busy,
  nextDisabled,
  disabledReason,
}: {
  state?: SaveState;
  onBack?: () => void;
  onNext?: () => void;
  nextLabel?: string;
  busy?: boolean;
  nextDisabled?: boolean;
  disabledReason?: string;
}) {
  return (
    <div className="flex flex-col-reverse gap-3 border-t border-line pt-5 first:border-t-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3">
        {onBack ? (
          <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={onBack}>
            Back
          </Button>
        ) : null}
        {state ? <SaveStatus state={state} /> : null}
      </div>
      {onNext ? (
        <Button onClick={onNext} loading={busy} disabled={nextDisabled} disabledReason={disabledReason}>
          {nextLabel} <ArrowRight className="size-4" aria-hidden />
        </Button>
      ) : null}
    </div>
  );
}

/** Reads the newest version number at save time (autosaves run one after another). */
export function useRowVer(id: string) {
  const qc = useQueryClient();
  return () => qc.getQueryData<EventDetail>(eventKeys.one(id))?.rowVer ?? 0;
}
