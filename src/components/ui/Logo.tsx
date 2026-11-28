import { LOGO_SRC, WORDMARK } from "@/lib/brand";
import { cn } from "@/lib/cn";

/** RCCG The King's Palace logo (dark backgrounds). Compact: the round emblem only, for the collapsed rail. */
export function Logo({ compact, large, className }: { compact?: boolean; large?: boolean; className?: string }) {
  if (compact) {
    return (
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl bg-cream-50 shadow-[0_6px_18px_-6px_rgb(0_0_0/0.5)]", className)}>
        <img src={LOGO_SRC} alt="RCCG The King's Palace" width={30} height={33} className="h-8 w-auto" />
      </span>
    );
  }
  return (
    <img
      src={WORDMARK.src}
      alt="Redeemed Christian Church of God, The King's Palace"
      width={WORDMARK.width}
      height={WORDMARK.height}
      className={cn(large ? "h-12 sm:h-14" : "h-9", "w-auto max-w-full min-w-0 object-contain object-left", className)}
    />
  );
}
