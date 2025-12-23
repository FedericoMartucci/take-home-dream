"use client";

import type { LayoutDraft } from "@dream/shared";

export type SavedFloorplan = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  draft: LayoutDraft;
};

const STORAGE_KEY = "dream.floorplans.v1";

function safeParse<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

export function loadFloorplans(): SavedFloorplan[] {
  if (typeof window === "undefined") return [];
  const parsed = safeParse<SavedFloorplan[]>(window.localStorage.getItem(STORAGE_KEY));
  if (!parsed || !Array.isArray(parsed)) return [];
  return parsed.filter((x) => x && typeof x.id === "string" && x.draft && x.draft.boundary);
}

export function saveFloorplans(list: SavedFloorplan[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function upsertFloorplan(next: SavedFloorplan) {
  const list = loadFloorplans();
  const idx = list.findIndex((x) => x.id === next.id);
  if (idx >= 0) list[idx] = next;
  else list.unshift(next);
  saveFloorplans(list);
}

export function deleteFloorplan(id: string) {
  const list = loadFloorplans().filter((x) => x.id !== id);
  saveFloorplans(list);
}

