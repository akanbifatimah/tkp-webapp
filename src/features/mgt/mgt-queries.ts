import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/Toast";
import { api, ApiError } from "@/lib/api";
import { errMessage } from "@/features/people/people-queries";
import { CHURCH, type ChurchDetails, type OffersQuery } from "./mgt-types";

export const mgtKeys = {
  overview: ["mgt", "overview"] as const,
  offers: (q: OffersQuery) => ["mgt", "offers", q] as const,
  mine: ["mgt", "give", "mine"] as const,
  stock: ["mgt", "stock"] as const,
  stores: ["mgt", "stores"] as const,
  places: ["mgt", "places"] as const,
  team: ["mgt", "burden-team"] as const,
  assets: ["mgt", "assets"] as const,
  incidents: ["mgt", "incidents"] as const,
  calendar: ["mgt", "calendar"] as const,
  tasks: ["mgt", "tasks"] as const,
  subadmins: ["mgt", "subadmins"] as const,
  transfers: ["mgt", "transfers"] as const,
  audits: ["mgt", "audits"] as const,
  schedules: ["mgt", "schedules"] as const,
  announcements: ["mgt", "announcements"] as const,
  statements: (year: number | null) => ["mgt", "statements", year] as const,
  facilities: ["mgt", "facilities"] as const,
  kpis: ["mgt", "kpis"] as const,
  processes: ["mgt", "processes"] as const,
  checks: ["mgt", "checks"] as const,
  imports: ["mgt", "imports"] as const,
  importJob: (id: string) => ["mgt", "imports", id] as const,
};

export const useOverview = () => useQuery({ queryKey: mgtKeys.overview, queryFn: ({ signal }) => api.mgt.overview(signal) });
export const useOffers = (q: OffersQuery) => useQuery({ queryKey: mgtKeys.offers(q), queryFn: ({ signal }) => api.mgt.offers(q, signal) });
export const useMyOffers = () => useQuery({ queryKey: mgtKeys.mine, queryFn: ({ signal }) => api.give.mine(signal) });
export const useStock = () => useQuery({ queryKey: mgtKeys.stock, queryFn: ({ signal }) => api.mgt.stock(signal) });
export const usePlaces = () => useQuery({ queryKey: mgtKeys.places, queryFn: ({ signal }) => api.mgt.places(signal), staleTime: 60_000 });
export const useStores = () => useQuery({ queryKey: mgtKeys.stores, queryFn: ({ signal }) => api.mgt.stores(signal) });
export const useBurdenTeam = () => useQuery({ queryKey: mgtKeys.team, queryFn: ({ signal }) => api.mgt.team(signal) });
export const useAssets = () => useQuery({ queryKey: mgtKeys.assets, queryFn: ({ signal }) => api.mgt.assets(signal) });
export const useIncidents = () => useQuery({ queryKey: mgtKeys.incidents, queryFn: ({ signal }) => api.mgt.incidents(signal) });
export const useCalendar = () => useQuery({ queryKey: mgtKeys.calendar, queryFn: ({ signal }) => api.mgt.calendar(signal) });
export const useTasks = () => useQuery({ queryKey: mgtKeys.tasks, queryFn: ({ signal }) => api.mgt.tasks(signal) });
export const useTransfers = () => useQuery({ queryKey: mgtKeys.transfers, queryFn: ({ signal }) => api.mgt.transfers(signal) });
export const useAudits = (opts: { enabled?: boolean } = {}) => useQuery({ queryKey: mgtKeys.audits, queryFn: ({ signal }) => api.mgt.audits(signal), enabled: opts.enabled ?? true });
export const useSchedules = () => useQuery({ queryKey: mgtKeys.schedules, queryFn: ({ signal }) => api.mgt.schedules(signal) });
export const useAnnouncements = (enabled = true) => useQuery({ queryKey: mgtKeys.announcements, queryFn: ({ signal }) => api.mgt.announcements(signal), enabled });
export const useStatements = (year: number | null) => useQuery({ queryKey: mgtKeys.statements(year), queryFn: ({ signal }) => api.mgt.statements(year, signal), placeholderData: (p) => p });
export const useFacilities = () => useQuery({ queryKey: mgtKeys.facilities, queryFn: ({ signal }) => api.mgt.facilities(signal) });
export const useKpis = () => useQuery({ queryKey: mgtKeys.kpis, queryFn: ({ signal }) => api.mgt.kpis(signal) });
export const useProcesses = () => useQuery({ queryKey: mgtKeys.processes, queryFn: ({ signal }) => api.mgt.processes(signal) });
export const useChecks = () => useQuery({ queryKey: mgtKeys.checks, queryFn: ({ signal }) => api.mgt.checks(signal) });
export const useMgtImports = () => useQuery({ queryKey: mgtKeys.imports, queryFn: ({ signal }) => api.mgt.imports(signal) });
export const useMgtImport = (id: string | undefined) => useQuery({ queryKey: mgtKeys.importJob(id ?? ""), queryFn: ({ signal }) => api.mgt.getImport(id!, signal), enabled: !!id, retry: false });
export const useSubAdmins = () => useQuery({ queryKey: mgtKeys.subadmins, queryFn: ({ signal }) => api.mgt.subadmins(signal) });

/** Refreshes Management 360 (and notifications); errors without field messages show as a toast. */
export function useMgtMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["mgt"] });
      void qc.invalidateQueries({ queryKey: ["people"] });
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (e) => {
      if (!(e instanceof ApiError && e.fields)) toast.show(errMessage(e), { tone: "crit", ms: 6000 });
    },
  });
}

/** The church's details from Admin › Settings, for statements and receipts. Falls back to the starting values while loading. */
export function useChurch(): ChurchDetails {
  const q = useQuery({ queryKey: ["settings", "public"], queryFn: api.settings.public, staleTime: 60_000 });
  return q.data?.church ?? CHURCH;
}
