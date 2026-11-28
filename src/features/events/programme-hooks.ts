import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { api, ApiError } from "@/lib/api";
import { eventKeys, programmeKey } from "./event-queries";
import type { ParticipantInput, ProgrammeResponse, ProgrammeSlot, SlotPatch, SlotSaved } from "./event-types";

/**
 * Saving programme slots (EV-11): each row saves on its own with its version
 * number; the newest version is read from the cache at save time. A 409 means
 * someone else changed the row, so the programme reloads.
 */
export type RowState = "saving" | "saved" | "error";
export type LastChange = { slotId: string; before: SlotPatch; label: string };

export function useSlotSaver(eventId: string) {
  const qc = useQueryClient();
  const toast = useToast();
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [last, setLast] = useState<LastChange | null>(null);

  const current = useCallback((slotId: string) => qc.getQueryData<ProgrammeResponse>(programmeKey(eventId))?.slots.find((s) => s.id === slotId), [qc, eventId]);

  const merge = useCallback(
    (r: SlotSaved) => {
      qc.setQueryData<ProgrammeResponse>(programmeKey(eventId), (old) => (old ? { ...old, slots: old.slots.map((s) => (s.id === r.slot.id ? r.slot : s)), checks: r.checks, days: r.days } : old));
      void qc.invalidateQueries({ queryKey: eventKeys.one(eventId) });
      void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
    },
    [qc, eventId],
  );

  const fail = useCallback(
    (slotId: string, e: unknown) => {
      setRows((r) => ({ ...r, [slotId]: "error" }));
      const msg = e instanceof ApiError ? (e.fields ? (Object.values(e.fields)[0]?.[0] ?? e.message) : e.message) : "That didn't save. Check your connection and try again.";
      toast.show(msg, { tone: "crit" });
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) void qc.invalidateQueries({ queryKey: programmeKey(eventId) });
    },
    [qc, eventId, toast],
  );

  /** Save one change to a slot. Unless it's an undo, it becomes the change Undo reverses. */
  const patch = useCallback(
    async (slotId: string, p: SlotPatch, label: string, opts: { undo?: boolean } = {}) => {
      const s = current(slotId);
      if (!s) return false;
      const before = Object.fromEntries(Object.keys(p).map((k) => [k, s[k as keyof SlotPatch]])) as SlotPatch;
      setRows((r) => ({ ...r, [slotId]: "saving" }));
      try {
        merge(await api.events.patchSlot(eventId, slotId, { ...p, version: s.version }));
        setRows((r) => ({ ...r, [slotId]: "saved" }));
        setLast(opts.undo ? null : { slotId, before, label });
        return true;
      } catch (e) {
        fail(slotId, e);
        return false;
      }
    },
    [current, eventId, merge, fail],
  );

  const setPeople = useCallback(
    async (slotId: string, people: ParticipantInput[]) => {
      const s = current(slotId);
      if (!s) return false;
      setRows((r) => ({ ...r, [slotId]: "saving" }));
      try {
        merge(await api.events.setPeople(eventId, slotId, people, s.version));
        setRows((r) => ({ ...r, [slotId]: "saved" }));
        setLast(null);
        return true;
      } catch (e) {
        fail(slotId, e);
        throw e;
      }
    },
    [current, eventId, merge, fail],
  );

  const undo = useCallback(async () => {
    if (!last) return;
    if (await patch(last.slotId, last.before, last.label, { undo: true })) toast.show(`Undone: ${last.label}`);
  }, [last, patch, toast]);

  /** Bulk changes, split and merge return the whole programme. */
  const replace = useCallback(
    (p: ProgrammeResponse) => {
      qc.setQueryData(programmeKey(eventId), p);
      setLast(null);
      void qc.invalidateQueries({ queryKey: eventKeys.one(eventId) });
      void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
    },
    [qc, eventId],
  );

  return { rows, last, patch, setPeople, undo, replace, current };
}

export const slotFields = (s: ProgrammeSlot): SlotPatch => ({ title: s.title, type: s.type, status: s.status, isPublic: s.isPublic, internalNote: s.internalNote, publicNote: s.publicNote });
