import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/Toast";
import { api, ApiError } from "@/lib/api";
import type { UsersQuery } from "./people-types";

export const peopleKeys = {
  all: ["people"] as const,
  users: (q: UsersQuery) => ["people", "users", q] as const,
  roles: ["people", "roles"] as const,
  departments: ["people", "departments"] as const,
  department: (id: string) => ["people", "departments", id] as const,
  members: ["people", "members"] as const,
};

export const useUsersList = (q: UsersQuery) => useQuery({ queryKey: peopleKeys.users(q), queryFn: ({ signal }) => api.people.users(q, signal), placeholderData: (p) => p });
export const useRoleCards = () => useQuery({ queryKey: peopleKeys.roles, queryFn: ({ signal }) => api.people.roles(signal) });
export const useDepartments = (enabled = true) => useQuery({ queryKey: peopleKeys.departments, queryFn: ({ signal }) => api.people.departments(signal), enabled });
export const useDepartment = (id: string | null) => useQuery({ queryKey: peopleKeys.department(id ?? ""), queryFn: ({ signal }) => api.people.department(id!, signal), enabled: !!id });
export const useMembers = () => useQuery({ queryKey: peopleKeys.members, queryFn: ({ signal }) => api.people.members(signal) });

export const errMessage = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
export const fieldError = (e: unknown, k: string) => (e instanceof ApiError ? e.fields?.[k]?.[0] : undefined);

/** A mutation that refreshes everything under People (and notifications) and shows errors as a toast. */
export function usePeopleMutation<V, R>(fn: (v: V) => Promise<R>, opts: { toastErrors?: boolean } = {}) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: peopleKeys.all });
      void qc.invalidateQueries({ queryKey: ["mgt"] });
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (e) => {
      if (opts.toastErrors !== false && !(e instanceof ApiError && e.fields)) toast.show(errMessage(e), { tone: "crit", ms: 6000 });
    },
  });
}
