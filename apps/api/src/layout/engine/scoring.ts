import {
  Door,
  AdjacencyRule,
  LayoutConstraints,
  Rect,
  Room,
  RoomSpec,
  RoomType,
  ScoreBreakdown
} from "@dream/shared";
import { approxEq, rectArea, rectCenter } from "@dream/shared";
import { sharedWallBetween } from "./layout";

const DEFAULT_WEIGHTS: Record<RoomType, number> = {
  living: 0.24,
  kitchen: 0.12,
  study: 0.12,
  bedroom: 0.16,
  bathroom: 0.08
};

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function computeWeightBias(constraints?: LayoutConstraints) {
  const bias = {
    areaFit: 0.55,
    adjacency: 0.6,
    circulation: constraints?.circulation ?? 0.5,
    privacy: constraints?.privacy ?? 0.5,
    daylight: constraints?.daylight ?? 0.5,
    compactness: constraints?.compactness ?? 0.5
  };

  const total = Object.values(bias).reduce((acc, v) => acc + v, 0) || 1;
  return {
    areaFit: bias.areaFit / total,
    adjacency: bias.adjacency / total,
    circulation: bias.circulation / total,
    privacy: bias.privacy / total,
    daylight: bias.daylight / total,
    compactness: bias.compactness / total
  };
}

function targetAreaForRoom(
  room: Room,
  rooms: Room[],
  boundary: Rect,
  specs?: RoomSpec[]
): number {
  const base = DEFAULT_WEIGHTS[room.type] ?? 0.1;
  const priorityByType = new Map<RoomType, number>();
  if (specs && specs.length) {
    for (const spec of specs) {
      const priority = spec.priority ?? 1;
      const prev = priorityByType.get(spec.type) ?? 0;
      priorityByType.set(spec.type, prev + priority);
    }
  }

  const weightSum = rooms.reduce((acc, r) => {
    const priority = priorityByType.get(r.type) ?? 1;
    return acc + (DEFAULT_WEIGHTS[r.type] ?? base) * priority;
  }, 0);

  const priority = priorityByType.get(room.type) ?? 1;
  const weight = (DEFAULT_WEIGHTS[room.type] ?? base) * priority;
  const target = rectArea(boundary) * (weight / (weightSum || 1));

  if (specs) {
    const spec = specs.find((s) => s.type === room.type);
    if (spec?.minArea != null) return Math.max(spec.minArea, target);
    if (spec?.maxArea != null) return Math.min(spec.maxArea, target);
  }

  return target;
}

function areaFitScore(rooms: Room[], boundary: Rect, specs?: RoomSpec[]): number {
  if (!rooms.length) return 0;
  const avgDiff =
    rooms.reduce((acc, room) => {
      const target = targetAreaForRoom(room, rooms, boundary, specs);
      const actual = rectArea(room.rect);
      const diff = Math.abs(actual - target) / Math.max(target, 1e-6);
      return acc + diff;
    }, 0) / rooms.length;

  return clamp01(1 - avgDiff);
}

function adjacencyScore(rooms: Room[], boundary: Rect, constraints?: LayoutConstraints): { score: number; notes: string[] } {
  const notes: string[] = [];
  const coherenceDefaults: AdjacencyRule[] = [
    { a: "living", b: "kitchen", strength: "prefer", weight: 1 },
    { a: "bathroom", b: "bathroom", strength: "avoid", weight: 3 },
    { a: "bedroom", b: "bathroom", strength: "prefer", weight: 1.1 }
  ];

  const ruleKey = (r: AdjacencyRule) => {
    const a = r.a < r.b ? r.a : r.b;
    const b = r.a < r.b ? r.b : r.a;
    return `${a}|${b}`;
  };

  const merged = new Map<string, AdjacencyRule>();
  for (const r of coherenceDefaults) merged.set(ruleKey(r), r);
  for (const r of constraints?.adjacency ?? []) merged.set(ruleKey(r), r);

  const rules = [...merged.values()];

  const diag = Math.hypot(boundary.w, boundary.h) || 1;

  let total = 0;
  let weightSum = 0;

  for (const rule of rules) {
    const aRooms = rooms.filter((r) => r.type === rule.a);
    const bRooms = rooms.filter((r) => r.type === rule.b);
    if (!aRooms.length || !bRooms.length) continue;

    let adjacent = false;
    let minDist = Infinity;
    for (const ar of aRooms) {
      const ca = rectCenter(ar.rect);
      for (const br of bRooms) {
        const cb = rectCenter(br.rect);
        if (sharedWallBetween(ar.rect, br.rect)) adjacent = true;
        const dist = Math.hypot(ca.x - cb.x, ca.y - cb.y);
        if (dist < minDist) minDist = dist;
      }
    }

    let score = 0;
    if (rule.strength === "must") {
      score = adjacent ? 1 : 0;
    } else if (rule.strength === "avoid") {
      score = adjacent ? 0 : clamp01(minDist / diag);
    } else {
      score = adjacent ? 1 : clamp01(1 - minDist / diag);
    }

    if (!adjacent && rule.strength === "must") {
      notes.push(`Missing adjacency: ${rule.a}-${rule.b}.`);
    }

    const weight = rule.weight ?? 1;
    total += score * weight;
    weightSum += weight;
  }

  const score = weightSum ? total / weightSum : 1;
  if (score < 0.6) notes.push("Adjacency score is low.");
  return { score, notes };
}

function buildDoorGraph(rooms: Room[], doors: Door[]): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  for (const r of rooms) graph.set(r.id, []);
  for (const d of doors) {
    if (!d.roomBId) continue;
    graph.get(d.roomAId)?.push(d.roomBId);
    graph.get(d.roomBId)?.push(d.roomAId);
  }
  return graph;
}

function shortestPathLengths(graph: Map<string, string[]>, start: string): Map<string, number> {
  const dist = new Map<string, number>();
  const queue: string[] = [];
  dist.set(start, 0);
  queue.push(start);
  while (queue.length) {
    const id = queue.shift();
    if (!id) break;
    const d = dist.get(id) ?? 0;
    for (const nxt of graph.get(id) ?? []) {
      if (!dist.has(nxt)) {
        dist.set(nxt, d + 1);
        queue.push(nxt);
      }
    }
  }
  return dist;
}

function circulationScore(rooms: Room[], doors: Door[]): { score: number; notes: string[] } {
  const notes: string[] = [];
  if (!rooms.length) return { score: 0, notes };

  const living = rooms.find((r) => r.type === "living") ?? rooms[0];
  const graph = buildDoorGraph(rooms, doors);

  const typeById = new Map<string, RoomType>();
  for (const r of rooms) typeById.set(r.id, r.type);

  // "Dry" graph: remove bathrooms so they can't be the only circulation spine.
  const dryGraph = new Map<string, string[]>();
  for (const r of rooms) {
    if (r.type === "bathroom") continue;
    dryGraph.set(r.id, []);
  }
  for (const d of doors) {
    if (!d.roomBId) continue;
    const aType = typeById.get(d.roomAId);
    const bType = typeById.get(d.roomBId);
    if (!aType || !bType) continue;
    if (aType === "bathroom" || bType === "bathroom") continue;
    dryGraph.get(d.roomAId)?.push(d.roomBId);
    dryGraph.get(d.roomBId)?.push(d.roomAId);
  }

  const dryDist = shortestPathLengths(dryGraph, living.id);
  const dryRooms = rooms.filter((r) => r.type !== "bathroom" && r.id !== living.id);

  const reachable = dryRooms.filter((r) => dryDist.has(r.id));
  const reachRatio = dryRooms.length ? reachable.length / dryRooms.length : 1;

  if (reachRatio < 1) {
    notes.push("Some rooms are only reachable by passing through a bathroom.");
  }

  let sum = 0;
  for (const r of reachable) sum += dryDist.get(r.id) ?? 0;

  const avg = reachable.length ? sum / reachable.length : rooms.length;
  const max = Math.max(2, rooms.length / 1.6);
  const pathScore = clamp01(1 - avg / max);

  return { score: clamp01(reachRatio * pathScore), notes };
}

function privacyScore(rooms: Room[], doors: Door[]): number {
  const bedrooms = rooms.filter((r) => r.type === "bedroom");
  if (!bedrooms.length) return 1;
  const living = rooms.find((r) => r.type === "living") ?? rooms[0];
  const graph = buildDoorGraph(rooms, doors);
  const dist = shortestPathLengths(graph, living.id);

  let sum = 0;
  for (const b of bedrooms) {
    const d = dist.get(b.id) ?? rooms.length;
    sum += clamp01(d / 3);
  }
  return clamp01(sum / bedrooms.length);
}

function daylightScore(rooms: Room[], boundary: Rect): number {
  if (!rooms.length) return 0;
  let lit = 0;
  for (const room of rooms) {
    const r = room.rect;
    const touchesLeft = approxEq(r.x, boundary.x);
    const touchesRight = approxEq(r.x + r.w, boundary.x + boundary.w);
    const touchesBottom = approxEq(r.y, boundary.y);
    const touchesTop = approxEq(r.y + r.h, boundary.y + boundary.h);
    if (touchesLeft || touchesRight || touchesBottom || touchesTop) lit += 1;
  }
  return clamp01(lit / rooms.length);
}

function compactnessScore(rooms: Room[], boundary: Rect): number {
  const areaRooms = rooms.reduce((acc, r) => acc + rectArea(r.rect), 0);
  const ratio = areaRooms / Math.max(1, rectArea(boundary));
  return clamp01(ratio);
}

export function scoreVariant(
  rooms: Room[],
  boundary: Rect,
  doors: Door[],
  constraints?: LayoutConstraints,
  roomSpecs?: RoomSpec[]
): ScoreBreakdown {
  const notes: string[] = [];

  const areaFit = areaFitScore(rooms, boundary, roomSpecs);
  const adjacency = adjacencyScore(rooms, boundary, constraints);
  notes.push(...adjacency.notes);

  const circulation = circulationScore(rooms, doors);
  notes.push(...circulation.notes);
  const privacy = privacyScore(rooms, doors);
  const daylight = daylightScore(rooms, boundary);
  const compactness = compactnessScore(rooms, boundary);

  const weight = computeWeightBias(constraints);
  const total =
    100 *
    (areaFit * weight.areaFit +
      adjacency.score * weight.adjacency +
      circulation.score * weight.circulation +
      privacy * weight.privacy +
      daylight * weight.daylight +
      compactness * weight.compactness);

  if (privacy < 0.5) notes.push("Privacy is weak for bedrooms.");
  if (circulation.score < 0.5) notes.push("Circulation paths feel long.");
  if (daylight < 0.5) notes.push("Limited daylight exposure.");

  return {
    total: Math.round(total * 10) / 10,
    areaFit: Math.round(areaFit * 100) / 100,
    adjacency: Math.round(adjacency.score * 100) / 100,
    circulation: Math.round(circulation.score * 100) / 100,
    privacy: Math.round(privacy * 100) / 100,
    daylight: Math.round(daylight * 100) / 100,
    compactness: Math.round(compactness * 100) / 100,
    notes
  };
}
