import type { LayoutConstraints, Rect, RoomSpec, RoomType } from "@dream/shared";
import { clamp, snap } from "./util";
import type { SpecInstance } from "./spec";
import { randBetween } from "./rng";

export const DEFAULT_WEIGHTS: Record<RoomType, number> = {
  living: 0.24,
  kitchen: 0.12,
  study: 0.12,
  bedroom: 0.16,
  bathroom: 0.08
};

export function targetAreaForSpec(spec: SpecInstance, specs: SpecInstance[], boundaryArea: number): number {
  const weightSum = specs.reduce((acc, s) => {
    const priority = s.priority ?? 1;
    return acc + (DEFAULT_WEIGHTS[s.type] ?? 0.1) * priority;
  }, 0);

  const priority = spec.priority ?? 1;
  const weight = (DEFAULT_WEIGHTS[spec.type] ?? 0.1) * priority;
  let target = boundaryArea * (weight / (weightSum || 1));

  if (spec.minArea != null) target = Math.max(target, spec.minArea);
  if (spec.maxArea != null) target = Math.min(target, spec.maxArea);

  return target;
}

export function deriveRoomSize(
  spec: SpecInstance,
  area: number,
  boundary: Rect,
  grid: number,
  rng: () => number
): { w: number; h: number } {
  if (spec.fixed) {
    const wFixed = spec.maxWidth ?? spec.minWidth;
    const hFixed = spec.maxHeight ?? spec.minHeight;
    if (wFixed != null && hFixed != null) {
      const w = Math.max(grid, snap(Math.min(wFixed, boundary.w), grid));
      const h = Math.max(grid, snap(Math.min(hFixed, boundary.h), grid));
      return { w, h };
    }
  }

  const aspectByType: Record<RoomType, number> = {
    living: 1.5,
    kitchen: 1.2,
    study: 1.1,
    bedroom: 1.3,
    bathroom: 1.0
  };

  let aspect = (spec as RoomSpec).aspectRatio
    ? randBetween(rng, (spec as RoomSpec).aspectRatio!.min, (spec as RoomSpec).aspectRatio!.max)
    : aspectByType[spec.type];
  aspect = clamp(aspect + (rng() - 0.5) * 0.25, 0.7, 2.2);

  let w = Math.sqrt(area * aspect);
  let h = area / Math.max(w, 1e-3);

  if (spec.minWidth != null && w < spec.minWidth) {
    w = spec.minWidth;
    h = area / w;
  }
  if (spec.minHeight != null && h < spec.minHeight) {
    h = spec.minHeight;
    w = area / h;
  }
  if (spec.maxWidth != null) w = Math.min(w, spec.maxWidth);
  if (spec.maxHeight != null) h = Math.min(h, spec.maxHeight);

  w = Math.min(w, boundary.w);
  h = Math.min(h, boundary.h);

  w = Math.max(grid, snap(w, grid));
  h = Math.max(grid, snap(h, grid));

  return { w, h };
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function buildConstraintsBias(constraints: LayoutConstraints | undefined) {
  return {
    compactness: constraints?.compactness ?? 0.5,
    daylight: constraints?.daylight ?? 0.5,
    privacy: constraints?.privacy ?? 0.5
  };
}

