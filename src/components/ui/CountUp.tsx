/** A formatted number. (It used to count up; the team asked for no animation.) */
export function CountUp({
  value,
  format = (n) => Math.round(n).toLocaleString("en-US"),
}: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
}) {
  return <span className="tabular">{format(value)}</span>;
}
