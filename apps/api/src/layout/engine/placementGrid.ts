import { v4 as uuidv4 } from "uuid";
import type { LayoutConstraints, Obstacle, Rect, Room, RoomType } from "@dream/shared";
import { buildAdjacencyRules, pairRuleWeight } from "./adjacency";
import { buildGrid, isRectFree, occupyRect } from "./gridOccupancy";
import {
  boundingRectFromRooms,
  candidateOffsetsAlong,
  candidateScore,
  packedCandidateScore,
  pickAmongTop,
  unionBounds
} from "./placementHeuristics";
import { deriveRoomSize, targetAreaForSpec } from "./roomSizing";
import type { SpecInstance } from "./spec";
import { labelFor } from "./spec";
import { shuffleInPlace } from "./rng";
import { clamp, snap } from "./util";

export function buildRoomsGrid(
  specs: SpecInstance[],
  boundary: Rect,
  constraints: LayoutConstraints | undefined,
  obstacles: Obstacle[] | undefined,
  rng: () => number,
  boundaryPoints?: { x: number; y: number }[]
): { rooms: Room[]; explanations: string[] } {
  const explanations: string[] = [];
  const gridSize = Math.max(constraints?.gridSize ?? 0.5, 0.25);
  const grid = buildGrid(boundary, gridSize, boundaryPoints, obstacles);
  const rules = buildAdjacencyRules(constraints);

  const scoredSpecs = specs.map((spec) => ({
    spec,
    area: targetAreaForSpec(spec, specs, boundary.w * boundary.h),
    noise: rng() * 1e-3
  }));
  scoredSpecs.sort((a, b) => b.area - a.area || a.noise - b.noise);
  const byArea = scoredSpecs.map((x) => x.spec);

  const rooms: Room[] = [];
  const typeIndex = new Map<RoomType, number>();

  for (const spec of byArea) {
    const targetArea = targetAreaForSpec(spec, specs, boundary.w * boundary.h);
    const size = deriveRoomSize(spec, targetArea, boundary, gridSize, rng);
    const maxX = boundary.x + boundary.w - size.w;
    const maxY = boundary.y + boundary.h - size.h;

    let bestRect: Rect | null = null;
    let bestScore = -Infinity;
    const scoredCandidates: { rect: Rect; score: number }[] = [];

    const candidates: Rect[] = [];
    const centerX = snap(boundary.x + (boundary.w - size.w) / 2, gridSize);
    const centerY = snap(boundary.y + (boundary.h - size.h) / 2, gridSize);
    candidates.push({ x: clamp(centerX, boundary.x, maxX), y: clamp(centerY, boundary.y, maxY), w: size.w, h: size.h });

    if (!rooms.length) {
      const corners = [
        { x: boundary.x, y: boundary.y },
        { x: boundary.x, y: maxY },
        { x: maxX, y: boundary.y },
        { x: maxX, y: maxY }
      ];
      for (const c of corners) candidates.push({ x: snap(c.x, gridSize), y: snap(c.y, gridSize), w: size.w, h: size.h });
      for (let k = 0; k < 8; k++) {
        const side = Math.floor(rng() * 4);
        const t = rng();
        const x = side === 0 ? boundary.x : side === 1 ? maxX : snap(boundary.x + t * (boundary.w - size.w), gridSize);
        const y = side === 2 ? boundary.y : side === 3 ? maxY : snap(boundary.y + t * (boundary.h - size.h), gridSize);
        candidates.push({ x: snap(x, gridSize), y: snap(y, gridSize), w: size.w, h: size.h });
      }
    }

    if (rooms.length) {
      const scoredAnchors = rooms.map((r) => {
        const info = pairRuleWeight(rules, spec.type, r.type);
        let weight = 0;
        if (info) {
          weight =
            info.strength === "avoid"
              ? -1.2 * info.weight
              : info.strength === "must"
                ? 1.55 * info.weight
                : 1.0 * info.weight;
        }
        return { room: r, score: weight + (rng() - 0.5) * 0.05 };
      });
      scoredAnchors.sort((a, b) => b.score - a.score);
      const positive = scoredAnchors.filter((x) => x.score > 0.05).slice(0, 3).map((x) => x.room);
      const fallback = (() => {
        const copy = [...rooms];
        shuffleInPlace(copy, rng);
        return copy.slice(0, Math.min(2, copy.length));
      })();
      const anchors = positive.length ? positive : fallback;

      for (const r of anchors) {
        const ys = candidateOffsetsAlong(r.rect.y, r.rect.h, size.h, gridSize);
        const xs = candidateOffsetsAlong(r.rect.x, r.rect.w, size.w, gridSize);
        for (const y of ys) {
          candidates.push({ x: snap(r.rect.x - size.w, gridSize), y, w: size.w, h: size.h });
          candidates.push({ x: snap(r.rect.x + r.rect.w, gridSize), y, w: size.w, h: size.h });
        }
        for (const x of xs) {
          candidates.push({ x, y: snap(r.rect.y - size.h, gridSize), w: size.w, h: size.h });
          candidates.push({ x, y: snap(r.rect.y + r.rect.h, gridSize), w: size.w, h: size.h });
        }
      }
    }

    const cluster = rooms.length ? boundingRectFromRooms(rooms) : { x: centerX, y: centerY, w: size.w, h: size.h };
    const focus = unionBounds(cluster, { x: centerX, y: centerY, w: size.w, h: size.h });

    if (rooms.length) {
      const aspect = Math.max(cluster.w, cluster.h) / Math.max(1e-6, Math.min(cluster.w, cluster.h));
      if (aspect > 1.35) {
        const wide = cluster.w >= cluster.h;
        if (wide) {
          const yCandidates = [snap(cluster.y - size.h, gridSize), snap(cluster.y + cluster.h, gridSize)];
          for (const y of yCandidates) {
            for (let k = 0; k < 10; k++) {
              const x = snap(cluster.x + rng() * Math.max(0, cluster.w - size.w), gridSize);
              candidates.push({ x, y, w: size.w, h: size.h });
            }
          }
        } else {
          const xCandidates = [snap(cluster.x - size.w, gridSize), snap(cluster.x + cluster.w, gridSize)];
          for (const x of xCandidates) {
            for (let k = 0; k < 10; k++) {
              const y = snap(cluster.y + rng() * Math.max(0, cluster.h - size.h), gridSize);
              candidates.push({ x, y, w: size.w, h: size.h });
            }
          }
        }
      }
    }

    const tries = 120;
    for (let t = 0; t < tries; t++) {
      const rx = (rng() - 0.5) * 2;
      const ry = (rng() - 0.5) * 2;
      const x = snap(clamp(focus.x + focus.w / 2 + rx * focus.w * 0.65, boundary.x, maxX), gridSize);
      const y = snap(clamp(focus.y + focus.h / 2 + ry * focus.h * 0.65, boundary.y, maxY), gridSize);
      candidates.push({ x, y, w: size.w, h: size.h });
    }

    for (const rect of candidates) {
      if (rect.x < boundary.x - 1e-6 || rect.y < boundary.y - 1e-6 || rect.x > maxX + 1e-6 || rect.y > maxY + 1e-6) continue;
      if (!isRectFree(grid, rect)) continue;
      const score = spec.fixed || rooms.length ? packedCandidateScore(rect, spec.type, rooms, boundary, constraints) : candidateScore(rect, rooms, boundary, constraints);
      scoredCandidates.push({ rect, score });
      if (score > bestScore) {
        bestScore = score;
        bestRect = rect;
      }
    }

    if (scoredCandidates.length) {
      bestRect = pickAmongTop(scoredCandidates, rng, 6, 0.28 + rng() * 0.08);
    }

    if (!bestRect) {
      for (let y = boundary.y; y <= maxY; y += gridSize) {
        for (let x = boundary.x; x <= maxX; x += gridSize) {
          const rect = { x, y, w: size.w, h: size.h };
          if (isRectFree(grid, rect)) {
            bestRect = rect;
            break;
          }
        }
        if (bestRect) break;
      }
    }

    if (!bestRect) continue;

    const idx = (typeIndex.get(spec.type) ?? 0) + 1;
    typeIndex.set(spec.type, idx);
    rooms.push({ id: spec.instanceId ?? uuidv4(), type: spec.type, rect: bestRect, label: labelFor(spec.type, idx) });
    occupyRect(grid, bestRect);
  }

  explanations.push("Packed rooms using frontier placements and a compactness-biased grid search.");
  explanations.push(`Grid size ${gridSize.toFixed(2)} units.`);

  return { rooms, explanations };
}

