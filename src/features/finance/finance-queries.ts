import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { useToast } from "@/components/ui/Toast";
import { errMessage } from "@/features/people/people-queries";
import { api, ApiError } from "@/lib/api";
import { periodFor, type ContributionsQuery, type Period } from "./finance-types";

export const financeKeys = {
  all: ["finance"] as const,
  overview: (p: Period) => ["finance", "overview", p] as const,
  contributions: (q: ContributionsQuery) => ["finance", "contributions", q] as const,
  givers: (p: Period) => ["finance", "givers", p] as const,
};

const today = () => new Date().toISOString().slice(0, 10);
const DAY = 86_400_000;
const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/** The period presets every Finance page offers. */
export const PRESETS: { id: string; label: string; period: () => Period }[] = [
  { id: "month", label: "This month", period: () => ({ ...periodFor("monthly", today()), to: today() }) },
  { id: "last-month", label: "Last month", period: () => periodFor("monthly", shift(periodFor("monthly", today()).from, -1)) },
  { id: "quarter", label: "This quarter", period: () => ({ ...periodFor("quarterly", today()), to: today() }) },
  { id: "year", label: "This year", period: () => ({ from: `${today().slice(0, 4)}-01-01`, to: today() }) },
  { id: "last-year", label: "Last year", period: () => periodFor("annual", `${Number(today().slice(0, 4)) - 1}-06-01`) },
  { id: "12m", label: "Last 12 months", period: () => ({ from: `${shift(today(), -365).slice(0, 7)}-01`, to: today() }) },
];

/** The period lives in the address bar (?from&to), so every tab and a shared link show the same one. Defaults to this year. */
export function usePeriod() {
  const [params, setParams] = useSearchParams();
  const fallback = PRESETS.find((p) => p.id === "year")!.period();
  const from = params.get("from") || fallback.from;
  const to = params.get("to") || fallback.to;
  const set = (p: Period) =>
    setParams(
      (x) => {
        x.set("from", p.from);
        x.set("to", p.to);
        return x;
      },
      { replace: true },
    );
  return { period: { from, to }, set, search: `?from=${from}&to=${to}` };
}

export const useFinanceOverview = (p: Period) => useQuery({ queryKey: financeKeys.overview(p), queryFn: ({ signal }) => api.finance.overview(p, signal), placeholderData: (x) => x });
export const useContributions = (q: ContributionsQuery, enabled = true) =>
  useQuery({ queryKey: financeKeys.contributions(q), queryFn: ({ signal }) => api.finance.contributions(q, signal), placeholderData: (x) => x, enabled });
export const useGivers = (p: Period) => useQuery({ queryKey: financeKeys.givers(p), queryFn: ({ signal }) => api.finance.givers(p, signal), placeholderData: (x) => x });

/** Saves, then reloads every Finance list and the audit log. Errors without field messages become a toast. */
export function useFinanceMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: financeKeys.all });
      void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
    },
    onError: (e) => {
      if (!(e instanceof ApiError && e.fields)) toast.show(errMessage(e), { tone: "crit" });
    },
  });
}
