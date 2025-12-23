"use client";

import { useCallback, useState } from "react";
import type { LayoutDraft } from "@dream/shared";
import type { SavedFloorplan } from "../lib/floorplansStorage";
import { deleteFloorplan, loadFloorplans, upsertFloorplan } from "../lib/floorplansStorage";

export function useSavedFloorplans() {
  const [saved, setSaved] = useState<SavedFloorplan[]>(() =>
    loadFloorplans().sort((a, b) => b.updatedAt - a.updatedAt)
  );

  const refresh = useCallback(() => {
    setSaved(loadFloorplans().sort((a, b) => b.updatedAt - a.updatedAt));
  }, []);

  const upsert = useCallback((next: SavedFloorplan) => {
    upsertFloorplan(next);
    refresh();
  }, [refresh]);

  const remove = useCallback((id: string) => {
    deleteFloorplan(id);
    refresh();
  }, [refresh]);

  const findById = useCallback((id: string) => saved.find((s) => s.id === id) ?? null, [saved]);

  const updateDraft = useCallback((id: string, name: string, createdAt: number, draft: LayoutDraft) => {
    upsert({ id, name, createdAt, updatedAt: Date.now(), draft });
  }, [upsert]);

  return { saved, refresh, upsert, remove, findById, updateDraft };
}
