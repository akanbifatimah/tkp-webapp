import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { EventDetail, EventsQuery } from "./event-types";

/** TanStack Query hooks for Events (docs/API.md §20). */

export const eventKeys = {
  all: ["events"] as const,
  list: (q: EventsQuery) => ["events", "list", q] as const,
  templates: ["events", "templates"] as const,
  one: (id: string) => ["events", "one", id] as const,
};

export const useEvents = (q: EventsQuery) => useQuery({ queryKey: eventKeys.list(q), queryFn: ({ signal }) => api.events.list(q, signal), placeholderData: (prev) => prev });
export const useTemplates = (enabled = true) => useQuery({ queryKey: eventKeys.templates, queryFn: ({ signal }) => api.events.templates(signal), enabled });
export const useEvent = (id: string | undefined) => useQuery({ queryKey: eventKeys.one(id ?? ""), queryFn: ({ signal }) => api.events.get(id!, signal), enabled: !!id });

/**
 * Mutations that return the event put it straight into the cache, so the
 * wizard's next autosave sends the new rowVer, then refresh the lists.
 */
function useEventMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      const e = r as unknown as EventDetail;
      if (e && typeof e === "object" && "rowVer" in e && "id" in e) qc.setQueryData(eventKeys.one(e.id), e);
    },
    onSettled: async () => {
      void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
      void qc.invalidateQueries({ queryKey: ["config", "services"] });
      await qc.invalidateQueries({ queryKey: ["events", "list"] });
    },
  });
}

type V<K extends keyof typeof api.events> = Parameters<(typeof api.events)[K]>;

export const useCreateEvent = () => useEventMutation((v: V<"create">[0]) => api.events.create(v));
export const useDeleteEvent = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; rowVer: number }) => api.events.remove(v.id, v.rowVer),
    onSuccess: (_r, v) => qc.removeQueries({ queryKey: eventKeys.one(v.id) }),
    onSettled: async () => {
      void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
      await qc.invalidateQueries({ queryKey: ["events", "list"] });
    },
  });
};
export const useSaveBasics = () => useEventMutation((v: { id: string; body: V<"basics">[1] }) => api.events.basics(v.id, v.body));
export const useSaveDates = () => useEventMutation((v: { id: string; body: V<"dates">[1] }) => api.events.dates(v.id, v.body));
export const useGenerateSlots = () => useEventMutation((v: { id: string; body: V<"generate">[1] }) => api.events.generate(v.id, v.body));
export const useSaveRoles = () => useEventMutation((v: { id: string; body: V<"roles">[1] }) => api.events.roles(v.id, v.body));
export const useAddGrant = () => useEventMutation((v: { id: string; body: V<"addGrant">[1] }) => api.events.addGrant(v.id, v.body));
export const useRemoveGrant = () => useEventMutation((v: { id: string; grantId: string; rowVer: number }) => api.events.removeGrant(v.id, v.grantId, v.rowVer));
export const useSaveAudience = () => useEventMutation((v: { id: string; body: V<"audience">[1] }) => api.events.audience(v.id, v.body));
export const useCreateEventService = () => useEventMutation((v: { id: string; rowVer: number }) => api.events.createService(v.id, v.rowVer));
export const useSaveProgramme = () => useEventMutation((v: { id: string; body: V<"programme">[1] }) => api.events.programme(v.id, v.body));
export const useFinishSetup = () => useEventMutation((v: { id: string; rowVer: number }) => api.events.finish(v.id, v.rowVer));
export const useSaveTemplate = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; name: string }) => api.events.saveTemplate(v.id, v.name),
    onSettled: async (_r, _e, v) => {
      void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
      void qc.invalidateQueries({ queryKey: eventKeys.templates });
      await qc.invalidateQueries({ queryKey: eventKeys.one(v.id) });
    },
  });
};

/* ------------------------------------------------------------ programme (M10 step 2) */

export const programmeKey = (id: string) => ["events", "programme", id] as const;
export const useProgramme = (id: string | undefined) => useQuery({ queryKey: programmeKey(id ?? ""), queryFn: ({ signal }) => api.events.getProgramme(id!, signal), enabled: !!id });
export const usePeople = (q: { q: string; tag: string; inactive: boolean }, enabled = true) =>
  useQuery({ queryKey: ["events", "people", q], queryFn: ({ signal }) => api.events.people(q, signal), placeholderData: (prev) => prev, enabled });

export const listsKey = ["events", "people", "lists"] as const;
/** The directory's managed tags and titles. */
export const useDirectoryLists = () => useQuery({ queryKey: listsKey, queryFn: ({ signal }) => api.events.lists(signal), staleTime: 60_000 });

/* ------------------------------------------------------------ music and cover (M10 step 3) */

export const musicKey = (id: string) => ["events", "music", id] as const;
export const coverKey = (id: string) => ["events", "cover", id] as const;
export const useMusic = (id: string | undefined) => useQuery({ queryKey: musicKey(id ?? ""), queryFn: ({ signal }) => api.events.music(id!, signal), enabled: !!id });
export const useCover = (id: string | undefined) => useQuery({ queryKey: coverKey(id ?? ""), queryFn: ({ signal }) => api.events.cover(id!, signal), enabled: !!id });

/* ------------------------------------------------------------ imports, editions and duplicates (M10 step 4) */

export const importsKey = (id: string) => ["events", "imports", id] as const;
export const importJobKey = (jid: string) => ["events", "import-job", jid] as const;
export const useImports = (id: string | undefined) => useQuery({ queryKey: importsKey(id ?? ""), queryFn: ({ signal }) => api.events.imports(id!, signal), enabled: !!id });
export const useImportJob = (jid: string | undefined) => useQuery({ queryKey: importJobKey(jid ?? ""), queryFn: ({ signal }) => api.events.getImport(jid!, signal), enabled: !!jid, retry: false });
export const useEditions = (id: string, enabled: boolean) => useQuery({ queryKey: ["events", "editions", id], queryFn: ({ signal }) => api.events.editions(id, signal), enabled });
export const useDuplicates = () => useQuery({ queryKey: ["events", "people", "duplicates"], queryFn: ({ signal }) => api.events.duplicates(signal) });

/* ------------------------------------------------------------ publishing, confirmations and exports (M10 step 5) */

export const confirmationsKey = (id: string) => ["events", "confirmations", id] as const;
export const exportsKey = (id: string) => ["events", "exports", id] as const;
export const useConfirmations = (id: string | undefined) => useQuery({ queryKey: confirmationsKey(id ?? ""), queryFn: ({ signal }) => api.events.confirmations(id!, signal), enabled: !!id });
export const useExports = (id: string | undefined) => useQuery({ queryKey: exportsKey(id ?? ""), queryFn: ({ signal }) => api.events.exports(id!, signal), enabled: !!id });
export const usePublicPreview = (id: string | undefined) => useQuery({ queryKey: ["events", "public-preview", id ?? ""], queryFn: ({ signal }) => api.events.publicPreview(id!, signal), enabled: !!id });

/* ------------------------------------------------------------ live view, now and next, summary (M10 step 6) */

export const liveKey = (id: string, at: string) => ["events", "live", id, at] as const;
/** Refreshed every 30 seconds (EV-17). */
export const useLive = (id: string | undefined, at: string) =>
  useQuery({ queryKey: liveKey(id ?? "", at), queryFn: ({ signal }) => api.events.live(id!, at || undefined, signal), enabled: !!id, refetchInterval: 30_000, retry: 1 });
export const useNow = (id: string | undefined, enabled = true) => useQuery({ queryKey: ["events", "now", id ?? ""], queryFn: ({ signal }) => api.events.now(id!, undefined, signal), enabled: !!id && enabled, refetchInterval: 60_000 });
export const useSummary = (id: string | undefined, at: string) => useQuery({ queryKey: ["events", "summary", id ?? "", at], queryFn: ({ signal }) => api.events.summary(id!, at || undefined, signal), enabled: !!id, refetchInterval: 60_000 });
