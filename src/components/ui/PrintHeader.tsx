import { CHURCH_TZ } from "@/lib/time";

const generated = () =>
  new Intl.DateTimeFormat("en-US", { timeZone: CHURCH_TZ, dateStyle: "long", timeStyle: "short" }).format(new Date());

/**
 * The TKP header on a printed or PDF report: logo, church name, report title,
 * the filters in use and when it was generated. Hidden on screen.
 */
export function PrintHeader({ title, filters }: { title: string; filters: string }) {
  return (
    <div className="mb-4 hidden items-center gap-4 border-b-2 border-maroon-800 pb-3 print:flex">
      <img src="/tkp-logo.png" alt="" className="size-14 object-contain" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-extrabold tracking-wide text-maroon-800 uppercase">RCCG The King’s Palace · TKP Hub</p>
        <h1 className="font-display text-xl font-bold text-ink">{title}</h1>
        <p className="text-xs text-muted">{filters}</p>
      </div>
      <p className="text-right text-xs text-muted">
        Generated on
        <br />
        <b className="text-ink">{generated()}</b>
      </p>
    </div>
  );
}
