import type { LayoutConstraints, Rect, Room, RoomType } from "@dream/shared";
import { sharedWallBetween } from "./layout";
import { buildAdjacencyRules, pairRuleWeight } from "./adjacency";
import { clamp01 } from "./roomSizing";
import { clamp, snap } from "./util";

export function centerOfRect(r: Rect) {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

export function boundingRectFromRooms(rooms: Room[]): Rect {
  if (!rooms.length) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rooms) {
    minX = Math.min(minX, r.rect.x);
    minY = Math.min(minY, r.rect.y);
    maxX = Math.max(maxX, r.rect.x + r.rect.w);
    maxY = Math.max(maxY, r.rect.y + r.rect.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function unionBounds(a: Rect, b: Rect): Rect {
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxX = Math.max(a.x + a.w, b.x + b.w);
  const maxY = Math.max(a.y + a.h, b.y + b.h);
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function sharedLength(a: Rect, b: Rect): number {
  const shared = sharedWallBetween(a, b);
  if (!shared) return 0;
  return Math.max(0, shared.hi - shared.lo);
}

export function candidateScore(rect: Rect, placed: Room[], boundary: Rect, constraints: LayoutConstraints | undefined): number {
  let score = 0;
  const center = { x: boundary.x + boundary.w / 2, y: boundary.y + boundary.h / 2 };
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const dist = Math.hypot(cx - center.x, cy - center.y);
  score += (1 - dist / Math.max(boundary.w, boundary.h)) * 0.2;

  const touchesBoundary =
    Math.abs(rect.x - boundary.x) < 1e-3 ||
    Math.abs(rect.y - boundary.y) < 1e-3 ||
    Math.abs(rect.x + rect.w - (boundary.x + boundary.w)) < 1e-3 ||
    Math.abs(rect.y + rect.h - (boundary.y + boundary.h)) < 1e-3;
  if (touchesBoundary) score += (constraints?.daylight ?? 0.5) * 0.4;

  for (const room of placed) {
    const shareX =
      Math.abs(room.rect.x + room.rect.w - rect.x) < 1e-3 ||
      Math.abs(rect.x + rect.w - room.rect.x) < 1e-3;
    const shareY =
      Math.abs(room.rect.y + room.rect.h - rect.y) < 1e-3 ||
      Math.abs(rect.y + rect.h - room.rect.y) < 1e-3;
    if (shareX || shareY) score += 0.15;
  }

  return score;
}

export function packedCandidateScore(
  rect: Rect,
  placingType: RoomType,
  placed: Room[],
  boundary: Rect,
  constraints: LayoutConstraints | undefined
): number {
  const compactnessBias = constraints?.compactness ?? 0.5;
  const daylightBias = constraints?.daylight ?? 0.5;
  const privacyBias = constraints?.privacy ?? 0.5;

  const center = { x: boundary.x + boundary.w / 2, y: boundary.y + boundary.h / 2 };
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const dist = Math.hypot(cx - center.x, cy - center.y);
  const distScore = 1 - dist / Math.max(boundary.w, boundary.h);

  const cluster = placed.length ? boundingRectFromRooms(placed) : rect;
  const union = unionBounds(cluster, rect);
  const unionArea = Math.max(1e-6, union.w * union.h);
  const sumArea = placed.reduce((acc, r) => acc + r.rect.w * r.rect.h, 0) + rect.w * rect.h;
  const packingEfficiency = clamp01(sumArea / unionArea);

  const aspect = Math.max(union.w, union.h) / Math.max(1e-6, Math.min(union.w, union.h));
  const clusterAspect = Math.max(cluster.w, cluster.h) / Math.max(1e-6, Math.min(cluster.w, cluster.h));
  const stripPenalty = clamp01(Math.pow((aspect - 1) / 1.35, 1.15));
  const shapeScore = 1 - stripPenalty;
  const aspectDelta = aspect - clusterAspect;
  const deltaPenalty = aspectDelta <= 0 ? -0.15 * clamp01(-aspectDelta / 0.9) : clamp01(aspectDelta / 0.9);

  let adjacency = 0;
  let maxAdj = 0;
  for (const r of placed) {
    const len = sharedLength(r.rect, rect);
    adjacency += len;
    maxAdj = Math.max(maxAdj, len);
  }
  const normAdj = clamp01(adjacency / Math.max(1e-6, rect.w + rect.h));

  const rules = buildAdjacencyRules(constraints);
  const diag = Math.hypot(boundary.w, boundary.h) || 1;
  const pc = centerOfRect(rect);
  let semantic = 0;
  for (const r of placed) {
    const info = pairRuleWeight(rules, placingType, r.type);
    if (!info) continue;
    const shared = sharedWallBetween(r.rect, rect);
    const distC = Math.hypot(centerOfRect(r.rect).x - pc.x, centerOfRect(r.rect).y - pc.y);
    const near = clamp01(1 - distC / diag);

    if (info.strength === "avoid") {
      semantic += shared ? -2.0 * info.weight : -0.65 * info.weight * near;
    } else if (info.strength === "must") {
      semantic += shared ? 1.8 * info.weight : 0.35 * info.weight * near;
    } else {
      semantic += shared ? 1.4 * info.weight : 0.45 * info.weight * near;
    }
  }

  const bedrooms = placed.filter((r) => r.type === "bedroom");
  const baths = placed.filter((r) => r.type === "bathroom");
  if (placingType === "bedroom" && bedrooms.length) {
    const d = Math.min(...bedrooms.map((b) => Math.hypot(centerOfRect(b.rect).x - pc.x, centerOfRect(b.rect).y - pc.y)));
    semantic += 0.6 * clamp01(1 - d / diag) * (0.6 + privacyBias);
  }
  if (placingType === "bathroom") {
    if (bedrooms.length) {
      const d = Math.min(...bedrooms.map((b) => Math.hypot(centerOfRect(b.rect).x - pc.x, centerOfRect(b.rect).y - pc.y)));
      semantic += 0.75 * clamp01(1 - d / diag);
    }
    if (baths.length) {
      const d = Math.min(...baths.map((b) => Math.hypot(centerOfRect(b.rect).x - pc.x, centerOfRect(b.rect).y - pc.y)));
      semantic -= 0.9 * clamp01(1 - d / diag);
    }
  }

  const touchesBoundary =
    Math.abs(rect.x - boundary.x) < 1e-3 ||
    Math.abs(rect.y - boundary.y) < 1e-3 ||
    Math.abs(rect.x + rect.w - (boundary.x + boundary.w)) < 1e-3 ||
    Math.abs(rect.y + rect.h - (boundary.y + boundary.h)) < 1e-3;
  const daylightScore = touchesBoundary ? 1 : 0;
  const typeDaylight: Record<RoomType, number> = {
    living: 1.0,
    kitchen: 0.85,
    bedroom: 0.75,
    study: 0.55,
    bathroom: 0.2
  };

  const boundaryArea = Math.max(1e-6, boundary.w * boundary.h);
  const unionTouchSides =
    (Math.abs(union.x - boundary.x) < 1e-3 ? 1 : 0) +
    (Math.abs(union.y - boundary.y) < 1e-3 ? 1 : 0) +
    (Math.abs(union.x + union.w - (boundary.x + boundary.w)) < 1e-3 ? 1 : 0) +
    (Math.abs(union.y + union.h - (boundary.y + boundary.h)) < 1e-3 ? 1 : 0);
  const envelopeScore = unionTouchSides / 4;
  const gapLeft = Math.max(0, union.x - boundary.x);
  const gapBottom = Math.max(0, union.y - boundary.y);
  const gapRight = Math.max(0, boundary.x + boundary.w - (union.x + union.w));
  const gapTop = Math.max(0, boundary.y + boundary.h - (union.y + union.h));
  const minGap = Math.min(gapLeft, gapRight, gapBottom, gapTop);
  const huggingScore = 1 - clamp01((minGap * minGap) / boundaryArea);

  const wCompact = 0.9 + compactnessBias * 1.7;
  const wAdj = 2.0;
  const wCenter = 0.25;
  const wDay = 0.22 * daylightBias * (typeDaylight[placingType] ?? 0.6);
  const wMaxAdj = 0.7;
  const wShape = 2.2;
  const wDeltaShape = 2.0;
  const wSemantic = 1.05;
  const wEnvelope = 0.9;
  const wHug = 0.55;

  return (
    packingEfficiency * wCompact +
    normAdj * wAdj +
    clamp01(maxAdj / Math.max(1e-6, Math.min(rect.w, rect.h))) * wMaxAdj +
    clamp01(distScore) * wCenter +
    daylightScore * wDay +
    (shapeScore * shapeScore) * wShape +
    (-deltaPenalty) * wDeltaShape +
    semantic * wSemantic +
    envelopeScore * wEnvelope +
    huggingScore * wHug
  );
}

export function candidateOffsetsAlong(valueA: number, spanA: number, spanB: number, grid: number): number[] {
  const starts = [valueA, valueA + (spanA - spanB) / 2, valueA + spanA - spanB];
  const out: number[] = [];
  for (const s of starts) out.push(snap(s, grid));
  return [...new Set(out.map((x) => x.toFixed(6)))].map((k) => Number(k));
}

export function pickAmongTop(scored: { rect: Rect; score: number }[], rng: () => number, topN = 6, temp = 0.35): Rect {
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, Math.min(topN, scored.length));
  const max = top[0]?.score ?? 0;
  const weights = top.map((x) => Math.exp((x.score - max) / Math.max(1e-6, temp)));
  const sum = weights.reduce((acc, w) => acc + w, 0) || 1;
  let r = rng() * sum;
  for (let i = 0; i < top.length; i++) {
    r -= weights[i];
    if (r <= 0) return top[i].rect;
  }
  return top[0].rect;
}

