"use client";

import type { LayoutDraft } from "@dream/shared";

export type SavedFloorplan = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  draft: LayoutDraft;
};

export const FLOORPLANS_STORAGE_KEY = "dream.floorplans.v1";
export const FLOORPLANS_CHANGED_EVENT = "dream:floorplans";

let cachedRaw: string | null = null;
let cachedSnapshot: SavedFloorplan[] = [];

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
  const parsed = safeParse<SavedFloorplan[]>(window.localStorage.getItem(FLOORPLANS_STORAGE_KEY));
  if (!parsed || !Array.isArray(parsed)) return [];
  return parsed.filter((x) => x && typeof x.id === "string" && x.draft && x.draft.boundary);
}

export function getFloorplansSnapshot(): SavedFloorplan[] {
  if (typeof window === "undefined") return [];
  const raw = window.localStorage.getItem(FLOORPLANS_STORAGE_KEY);
  if (raw === cachedRaw) return cachedSnapshot;
  cachedRaw = raw;
  const parsed = safeParse<SavedFloorplan[]>(raw);
  if (!parsed || !Array.isArray(parsed)) {
    cachedSnapshot = [];
    return cachedSnapshot;
  }
  cachedSnapshot = parsed
    .filter((x) => x && typeof x.id === "string" && x.draft && x.draft.boundary)
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return cachedSnapshot;
}

export function saveFloorplans(list: SavedFloorplan[]) {
  if (typeof window === "undefined") return;
  const raw = JSON.stringify(list);
  window.localStorage.setItem(FLOORPLANS_STORAGE_KEY, raw);
  cachedRaw = raw;
  cachedSnapshot = list.slice().sort((a, b) => b.updatedAt - a.updatedAt);
  window.dispatchEvent(new Event(FLOORPLANS_CHANGED_EVENT));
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
