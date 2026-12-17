import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

/**
 * TanStack Query hooks for 168HOP (docs/API.md §26). Every write refreshes
 * every 168HOP query: a slot edit changes the checks, the roster, the live
 * board and My schedule at once, and the lists are small.
 */

export const hopKeys = {
  all: ["hop"] as const,
  events: ["hop", "events"] as const,
  event: (id: string) => ["hop", "event", id] as const,
  me: (at?: string) => ["hop", "me", at ?? ""] as const,
  members: (id: string, q: object) => ["hop", "members", id, q] as const,
  deliveries: (id: string, status: string) => ["hop", "deliveries", id, status] as const,
  slots: (id: string, day: string) => ["hop", "slots", id, day] as const,
  checks: (id: string) => ["hop", "checks", id] as const,
  roster: (id: string, q: object) => ["hop", "roster", id, q] as const,
  live: (id: string, at?: string) => ["hop", "live", id, at ?? ""] as const,
  logs: (id: string, q: object) => ["hop", "logs", id, q] as const,
  report: (id: string) => ["hop", "report", id] as const,
};

const opt = { placeholderData: <T,>(prev: T | undefined) => prev };

export const useHopEvents = () => useQuery({ queryKey: hopKeys.events, queryFn: ({ signal }) => api.hop.events(signal) });
export const useHopEvent = (id: string | undefined) => useQuery({ queryKey: hopKeys.event(id ?? ""), queryFn: ({ signal }) => api.hop.event(id!, signal), enabled: !!id });
export const useHopMe = (at?: string, enabled = true) => useQuery({ queryKey: hopKeys.me(at), queryFn: ({ signal }) => api.hop.me(at, signal), enabled, ...opt });
export const useHopMembers = (id: string, q: { q?: string; role?: string; invite?: string; active?: boolean } = {}) =>
  useQuery({ queryKey: hopKeys.members(id, q), queryFn: ({ signal }) => api.hop.members(id, q, signal), ...opt });
export const useHopDeliveries = (id: string, status: string, enabled = true) =>
  useQuery({ queryKey: hopKeys.deliveries(id, status), queryFn: ({ signal }) => api.hop.deliveries(id, status, signal), enabled });
export const useHopSlots = (id: string, day = "") => useQuery({ queryKey: hopKeys.slots(id, day), queryFn: ({ signal }) => api.hop.slots(id, day, signal), ...opt });
export const useHopChecks = (id: string) => useQuery({ queryKey: hopKeys.checks(id), queryFn: ({ signal }) => api.hop.checks(id, signal) });
export const useHopRoster = (id: string, q: { day?: string; role?: string; bandId?: string } = {}) =>
  useQuery({ queryKey: hopKeys.roster(id, q), queryFn: ({ signal }) => api.hop.roster(id, q, signal), ...opt });
export const useHopLive = (id: string, at?: string) =>
  useQuery({ queryKey: hopKeys.live(id, at), queryFn: ({ signal }) => api.hop.live(id, at, signal), refetchInterval: 30_000, ...opt });
export const useHopLogs = (id: string, q: { status?: string; flag?: string; at?: string } = {}) =>
  useQuery({ queryKey: hopKeys.logs(id, q), queryFn: ({ signal }) => api.hop.logs(id, q, signal), ...opt });
export const useHopReport = (id: string) => useQuery({ queryKey: hopKeys.report(id), queryFn: ({ signal }) => api.hop.report(id, {}, signal) });

/** A write that refreshes every 168HOP view and the audit log when it settles. */
export function useHopMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: async () => {
      void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
      await qc.invalidateQueries({ queryKey: hopKeys.all });
    },
  });
}
