import { v4 as uuidv4 } from "uuid";
import type { LayoutConstraints, Rect, Room, RoomType } from "@dream/shared";
import type { SpecInstance } from "./spec";
import { labelFor } from "./spec";
import { targetAreaForSpec } from "./roomSizing";
import { shuffleInPlace } from "./rng";
import { clamp, snap } from "./util";

function splitVertical(rect: Rect, ratio: number): [Rect, Rect] {
  const w1 = rect.w * ratio;
  const r1 = { x: rect.x, y: rect.y, w: w1, h: rect.h };
  const r2 = { x: rect.x + w1, y: rect.y, w: rect.w - w1, h: rect.h };
  return [r1, r2];
}

function splitHorizontal(rect: Rect, ratio: number): [Rect, Rect] {
  const h1 = rect.h * ratio;
  const r1 = { x: rect.x, y: rect.y, w: rect.w, h: h1 };
  const r2 = { x: rect.x, y: rect.y + h1, w: rect.w, h: rect.h - h1 };
  return [r1, r2];
}

function splitWithSnap(zone: Rect, orient: "V" | "H", ratio: number, grid: number): [Rect, Rect] {
  const minSpan = Math.max(grid * 2, 0.6);
  const clampRatio = (r: number) =>
    clamp(r, minSpan / (orient === "V" ? zone.w : zone.h), 1 - minSpan / (orient === "V" ? zone.w : zone.h));
  const r = clampRatio(ratio);

  if (orient === "V") {
    const cutRaw = zone.x + zone.w * r;
    const cut = clamp(snap(cutRaw, grid), zone.x + minSpan, zone.x + zone.w - minSpan);
    const left = { x: zone.x, y: zone.y, w: cut - zone.x, h: zone.h };
    const right = { x: cut, y: zone.y, w: zone.x + zone.w - cut, h: zone.h };
    return [left, right];
  }

  const cutRaw = zone.y + zone.h * r;
  const cut = clamp(snap(cutRaw, grid), zone.y + minSpan, zone.y + zone.h - minSpan);
  const bottom = { x: zone.x, y: zone.y, w: zone.w, h: cut - zone.y };
  const top = { x: zone.x, y: cut, w: zone.w, h: zone.y + zone.h - cut };
  return [bottom, top];
}

export function buildRoomsSlicing(
  specs: SpecInstance[],
  boundary: Rect,
  variantIndex: number,
  constraints: LayoutConstraints | undefined,
  rng: () => number
): { rooms: Room[]; explanations: string[] } {
  const explanations: string[] = [];

  const grid = Math.max(constraints?.gridSize ?? 0.5, 0.25);
  const boundaryArea = boundary.w * boundary.h;
  const items = specs.map((spec) => ({
    spec,
    weight: Math.max(0.25, targetAreaForSpec(spec, specs, boundaryArea))
  }));
  type Leaf = { rect: Rect; spec: SpecInstance };

  const preferVertical = boundary.w / Math.max(boundary.h, 1e-6) >= 1.15;
  const rootOrient: "V" | "H" =
    preferVertical ? (variantIndex % 3 === 0 ? "V" : "H") : variantIndex % 3 === 0 ? "H" : "V";

  const splitItems = (list: typeof items) => {
    const next = [...list];
    shuffleInPlace(next, rng);
    const n = next.length;
    const lo = n * 0.35;
    const hi = n * 0.65;
    const k = clamp(Math.round(lo + (hi - lo) * rng()), 1, n - 1);
    return [next.slice(0, k), next.slice(k)];
  };

  const partition = (zone: Rect, list: typeof items, orient: "V" | "H", depth: number): Leaf[] => {
    if (list.length === 1) return [{ rect: zone, spec: list[0].spec }];
    const [a, b] = splitItems(list);

    const sumA = a.reduce((acc, x) => acc + x.weight, 0);
    const sumB = b.reduce((acc, x) => acc + x.weight, 0);
    const baseRatio = sumA / Math.max(1e-6, sumA + sumB);
    const jitter = (rng() - 0.5) * 0.18;
    const ratio = clamp(baseRatio + jitter, 0.22, 0.78);

    const nextOrient: "V" | "H" =
      depth === 0
        ? orient
        : zone.w / Math.max(zone.h, 1e-6) > 1.25
          ? "V"
          : zone.h / Math.max(zone.w, 1e-6) > 1.25
            ? "H"
            : rng() < 0.5
              ? "V"
              : "H";

    const [z1, z2] = splitWithSnap(zone, nextOrient, ratio, grid);
    const nextDepth = depth + 1;
    const left: Leaf[] = partition(z1, a, nextOrient === "V" ? "H" : "V", nextDepth);
    const right: Leaf[] = partition(z2, b, nextOrient === "V" ? "H" : "V", nextDepth);
    return [...left, ...right];
  };

  const leaves = partition(boundary, items, rootOrient, 0);
  explanations.push("Randomized BSP slicing based on target areas.");
  explanations.push(`Grid-aligned cuts at ${grid.toFixed(2)} units.`);

  const rooms: Room[] = [];
  const typeIndex = new Map<RoomType, number>();

  const pushRoom = (spec: SpecInstance, rect: Rect) => {
    const type = spec.type;
    const idx = (typeIndex.get(type) ?? 0) + 1;
    typeIndex.set(type, idx);
    rooms.push({ id: spec.instanceId ?? uuidv4(), type, rect, label: labelFor(type, idx) });
  };

  for (const leaf of leaves) pushRoom(leaf.spec, leaf.rect);

  return { rooms, explanations };
}

