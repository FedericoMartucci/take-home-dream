"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { LayoutDraft } from "@dream/shared";
import type { SavedFloorplan } from "../lib/floorplansStorage";
import { FLOORPLANS_CHANGED_EVENT, FLOORPLANS_STORAGE_KEY, deleteFloorplan, getFloorplansSnapshot, upsertFloorplan } from "../lib/floorplansStorage";

const EMPTY: SavedFloorplan[] = [];

function subscribe(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === FLOORPLANS_STORAGE_KEY) callback();
  };
  const onCustom = () => callback();
  window.addEventListener("storage", onStorage);
  window.addEventListener(FLOORPLANS_CHANGED_EVENT, onCustom);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(FLOORPLANS_CHANGED_EVENT, onCustom);
  };
}

export function useSavedFloorplans() {
  const refresh = useCallback(() => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new Event(FLOORPLANS_CHANGED_EVENT));
  }, []);

  const upsert = useCallback((next: SavedFloorplan) => {
    upsertFloorplan(next);
  }, []);

  const remove = useCallback((id: string) => {
    deleteFloorplan(id);
  }, []);

  const saved = useSyncExternalStore(subscribe, getFloorplansSnapshot, () => EMPTY);

  const findById = useCallback((id: string) => saved.find((s) => s.id === id) ?? null, [saved]);

  const updateDraft = useCallback((id: string, name: string, createdAt: number, draft: LayoutDraft) => {
    upsert({ id, name, createdAt, updatedAt: Date.now(), draft });
  }, [upsert]);

  return { saved, refresh, upsert, remove, findById, updateDraft };
}
