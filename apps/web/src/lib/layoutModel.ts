"use client";

import type { Door, LayoutConstraints, LayoutDraft, LayoutStrategy, LayoutVariant, Rect, Room, RoomType, ScoreBreakdown, Wall } from "@dream/shared";
import { rectIntersects } from "@dream/shared";

export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export function snap(value: number, grid: number) {
  if (!grid) return value;
  return Math.round(value / grid) * grid;
}

export function baseLabel(type: RoomType) {
  const base: Record<RoomType, string> = {
    living: "Living / Dining",
    kitchen: "Kitchen",
    bedroom: "Bedroom",
    bathroom: "Bathroom",
    study: "Study"
  };
  return base[type];
}

export function draftBoundaryRect(draft: LayoutDraft): Rect {
  if (draft.boundaryRect) return draft.boundaryRect;
  if ("points" in draft.boundary) {
    const xs = draft.boundary.points.map((p) => p.x);
    const ys = draft.boundary.points.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of draft.boundary.segments) {
    xs.push(s.a.x, s.b.x);
    ys.push(s.a.y, s.b.y);
  }
  const minX = xs.length ? Math.min(...xs) : 0;
  const maxX = xs.length ? Math.max(...xs) : 25;
  const minY = ys.length ? Math.min(...ys) : 0;
  const maxY = ys.length ? Math.max(...ys) : 25;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function emptyScore(): ScoreBreakdown {
  return { total: 0, areaFit: 0, adjacency: 0, circulation: 0, privacy: 0, daylight: 0, compactness: 0, notes: [] };
}

export function ensureRoomMeta(rooms: Room[], boundaryRect: Rect): Room[] {
  return rooms.map((r) => {
    if (r.meta) return r;
    return {
      ...r,
      meta: {
        baseBoundaryW: boundaryRect.w,
        baseBoundaryH: boundaryRect.h,
        baseRect: { ...r.rect }
      }
    };
  });
}

export function mergeRoomProps(prevRooms: Room[], nextRooms: Room[], boundaryRect: Rect): Room[] {
  const prevById = new Map(prevRooms.map((r) => [r.id, r]));
  return ensureRoomMeta(nextRooms, boundaryRect).map((r) => {
    const prev = prevById.get(r.id);
    if (!prev) return r;

    const baseBoundaryW = prev.meta?.baseBoundaryW ?? boundaryRect.w;
    const baseBoundaryH = prev.meta?.baseBoundaryH ?? boundaryRect.h;

    const sx = baseBoundaryW > 1e-6 ? Math.min(1, boundaryRect.w / baseBoundaryW) : 1;
    const sy = baseBoundaryH > 1e-6 ? Math.min(1, boundaryRect.h / baseBoundaryH) : 1;
    const invX = sx <= 1e-6 ? 1 : 1 / sx;
    const invY = sy <= 1e-6 ? 1 : 1 / sy;

    return {
      ...r,
      label: prev.label,
      meta: {
        baseBoundaryW,
        baseBoundaryH,
        baseRect: { x: r.rect.x * invX, y: r.rect.y * invY, w: r.rect.w * invX, h: r.rect.h * invY }
      }
    };
  });
}

export function mergeDoorProps(prevDoors: Door[], nextDoors: Door[], nextWalls: Wall[]): Door[] {
  const prevById = new Map(prevDoors.map((d) => [d.id, d]));
  const wallIds = new Set(nextWalls.map((w) => w.id));
  return nextDoors.map((d) => {
    const prev = prevById.get(d.id);
    if (!prev) return d;
    return {
      ...d,
      t: clamp(prev.t, 0, 1),
      wallId: wallIds.has(prev.wallId) ? prev.wallId : d.wallId
    };
  });
}

export function draftToVariant(
  id: string,
  draft: LayoutDraft,
  defaults: { constraints: LayoutConstraints; strategy: LayoutStrategy; seed: number }
): LayoutVariant {
  const boundaryRect = draftBoundaryRect(draft);
  return {
    id,
    rooms: ensureRoomMeta(draft.rooms ?? [], boundaryRect),
    walls: draft.walls ?? [],
    doors: draft.doors ?? [],
    score: emptyScore(),
    warnings: [],
    explanations: [],
    violations: [],
    boundary: draft.boundary,
    boundaryRect,
    obstacles: draft.obstacles ?? [],
    strategy: draft.strategy ?? defaults.strategy,
    seed: draft.seed ?? defaults.seed
  };
}

export function buildDraftFromVariant(
  variant: LayoutVariant,
  constraints: LayoutConstraints,
  strategy: LayoutStrategy,
  seed: number
): LayoutDraft {
  return {
    rooms: variant.rooms,
    boundary: variant.boundary,
    boundaryRect: variant.boundaryRect,
    obstacles: variant.obstacles,
    constraints,
    strategy,
    seed,
    walls: variant.walls,
    doors: variant.doors
  };
}

export function findFreePlacement(
  boundaryRect: Rect,
  rooms: Room[],
  obstacles: { rect: Rect }[],
  size: { w: number; h: number },
  grid: number
): { x: number; y: number } | null {
  const maxX = boundaryRect.x + boundaryRect.w - size.w;
  const maxY = boundaryRect.y + boundaryRect.h - size.h;
  for (let y = boundaryRect.y; y <= maxY + 1e-6; y += grid) {
    for (let x = boundaryRect.x; x <= maxX + 1e-6; x += grid) {
      const rect = { x: snap(x, grid), y: snap(y, grid), w: size.w, h: size.h };
      const outOfBounds =
        rect.x < boundaryRect.x - 1e-6 ||
        rect.y < boundaryRect.y - 1e-6 ||
        rect.x + rect.w > boundaryRect.x + boundaryRect.w + 1e-6 ||
        rect.y + rect.h > boundaryRect.y + boundaryRect.h + 1e-6;
      if (outOfBounds) continue;

      if (rooms.some((r) => rectIntersects(rect, r.rect))) continue;
      if (obstacles.some((o) => rectIntersects(rect, o.rect))) continue;
      return { x: rect.x, y: rect.y };
    }
  }
  return null;
}

