import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { api, ApiError } from "@/lib/api";
import { eventKeys, musicKey, programmeKey } from "./event-queries";
import type { AskChange } from "./ChangeDialog";
import type { ParticipantInput, ProgrammeResponse, ProgrammeSlot, SlotPatch, SlotSaved } from "./event-types";
import type { ChangeInput } from "./publish-types";

/**
 * Saving programme slots (EV-11): each row saves on its own with its version
 * number; the newest version is read from the cache at save time. A 409 means
 * someone else changed the row, so the programme reloads.
 */
export type RowState = "saving" | "saved" | "error";
export type LastChange = { slotId: string; before: SlotPatch; label: string };

const NOTICED = new Set(["title", "type", "status", "isPublic", "publicNote"]);

/** On a published programme (EV-22), a change people would notice asks who to tell first. Null means cancelled. */
async function gate(p: ProgrammeResponse | undefined, slots: ProgrammeSlot[], keys: string[], what: string, ask?: AskChange): Promise<ChangeInput | undefined | null> {
  if (!p || p.event.visibility === "draft" || !ask || !keys.some((k) => NOTICED.has(k) || k === "people")) return undefined;
  return ask({ what, slotStarts: slots.map((s) => s.startsAt), people: new Set(slots.flatMap((s) => s.participants.map((x) => x.personId))).size, team: p.event.teamCount });
}

export function useSlotSaver(eventId: string, ask?: AskChange) {
  const qc = useQueryClient();
  const toast = useToast();
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [last, setLast] = useState<LastChange | null>(null);

  const current = useCallback((slotId: string) => qc.getQueryData<ProgrammeResponse>(programmeKey(eventId))?.slots.find((s) => s.id === slotId), [qc, eventId]);

  const merge = useCallback(
    (r: SlotSaved) => {
      qc.setQueryData<ProgrammeResponse>(programmeKey(eventId), (old) => (old ? { ...old, slots: old.slots.map((s) => (s.id === r.slot.id ? r.slot : s)), checks: r.checks, days: r.days } : old));
      void qc.invalidateQueries({ queryKey: eventKeys.one(eventId) });
      // The band board shares each slot's version number.
      void qc.invalidateQueries({ queryKey: musicKey(eventId) });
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
      const change = await gate(qc.getQueryData<ProgrammeResponse>(programmeKey(eventId)), [s], Object.keys(p).filter((k) => p[k as keyof SlotPatch] !== s[k as keyof SlotPatch]), opts.undo ? `Undo: ${label}` : label, ask);
      if (change === null) return false;
      setRows((r) => ({ ...r, [slotId]: "saving" }));
      try {
        merge(await api.events.patchSlot(eventId, slotId, { ...p, version: s.version, change }));
        setRows((r) => ({ ...r, [slotId]: "saved" }));
        setLast(opts.undo ? null : { slotId, before, label });
        return true;
      } catch (e) {
        fail(slotId, e);
        return false;
      }
    },
    [current, eventId, merge, fail, qc, ask],
  );

  const setPeople = useCallback(
    async (slotId: string, people: ParticipantInput[]) => {
      const s = current(slotId);
      if (!s) return false;
      const change = await gate(qc.getQueryData<ProgrammeResponse>(programmeKey(eventId)), [s], ["people"], "Who's in the slot", ask);
      if (change === null) return false;
      setRows((r) => ({ ...r, [slotId]: "saving" }));
      try {
        merge(await api.events.setPeople(eventId, slotId, people, s.version, change));
        setRows((r) => ({ ...r, [slotId]: "saved" }));
        setLast(null);
        return true;
      } catch (e) {
        fail(slotId, e);
        throw e;
      }
    },
    [current, eventId, merge, fail, qc, ask],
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
      void qc.invalidateQueries({ queryKey: musicKey(eventId) });
      void qc.invalidateQueries({ queryKey: ["events", "cover", eventId] });
      void qc.invalidateQueries({ queryKey: eventKeys.one(eventId) });
      void qc.invalidateQueries({ queryKey: ["admin", "audit"] });
    },
    [qc, eventId],
  );

  /** For bulk changes: ask once for all the slots. */
  const askFor = useCallback((slots: ProgrammeSlot[], keys: string[], what: string) => gate(qc.getQueryData<ProgrammeResponse>(programmeKey(eventId)), slots, keys, what, ask), [qc, eventId, ask]);

  return { rows, last, patch, setPeople, undo, replace, current, askFor };
}

export const slotFields = (s: ProgrammeSlot): SlotPatch => ({ title: s.title, type: s.type, status: s.status, isPublic: s.isPublic, internalNote: s.internalNote, publicNote: s.publicNote });
