import { v4 as uuidv4 } from "uuid";
import type {
  GenerateLayoutRequest,
  LayoutConstraints,
  LayoutStrategy,
  LayoutVariant,
  Obstacle,
  Rect,
  Room,
  RoomSpec
} from "@dream/shared";
import { buildWallsFromRooms, computeDoorMST, normalizeBoundaryToRect, repairLayout, validateLayout, sharedWallBetween } from "./layout";
import { scoreVariant } from "./scoring";
import { mulberry32 } from "./rng";
import { expandRoomSpecs } from "./spec";
import { buildRoomsGrid } from "./placementGrid";
import { buildRoomsSlicing } from "./placementSlicing";

function refineRoomsBySwap(
  rooms: Room[],
  boundary: Rect,
  constraints: LayoutConstraints | undefined,
  roomSpecs: RoomSpec[] | undefined,
  rng: () => number
): Room[] {
  let best = rooms.map((r) => ({ ...r, rect: { ...r.rect } }));
  let current = best.map((r) => ({ ...r, rect: { ...r.rect } }));

  let { walls: baseWalls, wallIndex } = buildWallsFromRooms(current, boundary);
  let baseDoors = computeDoorMST(current, baseWalls, wallIndex);
  let currentScore = scoreVariant(current, boundary, baseDoors, constraints, roomSpecs).total;
  let bestScore = currentScore;

  const iterations = Math.max(600, rooms.length * 250);
  for (let i = 0; i < iterations; i++) {
    const a = Math.floor(rng() * current.length);
    let b = Math.floor(rng() * current.length);
    if (a === b) b = (b + 1) % best.length;

    const candidate = current.map((r) => ({ ...r, rect: { ...r.rect } }));
    const temp = candidate[a].rect;
    candidate[a].rect = candidate[b].rect;
    candidate[b].rect = temp;

    const { walls, wallIndex: wi } = buildWallsFromRooms(candidate, boundary);
    const doors = computeDoorMST(candidate, walls, wi);
    const score = scoreVariant(candidate, boundary, doors, constraints, roomSpecs).total;

    const progress = iterations <= 1 ? 1 : i / (iterations - 1);
    const tempK = 2.5 * (1 - progress) + 0.15;
    const delta = score - currentScore;
    const accept = delta >= 0 || Math.exp(delta / tempK) > rng();
    if (accept) {
      current = candidate;
      baseWalls = walls;
      wallIndex = wi;
      baseDoors = doors;
      currentScore = score;
    }

    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }

  return best;
}

function hasBathroomAdjacency(rooms: Room[]): boolean {
  const baths = rooms.filter((r) => r.type === "bathroom");
  for (let i = 0; i < baths.length; i++) {
    for (let j = i + 1; j < baths.length; j++) {
      if (sharedWallBetween(baths[i].rect, baths[j].rect)) return true;
    }
  }
  return false;
}

function dryConnectedFromLiving(rooms: Room[], doors: ReturnType<typeof computeDoorMST>): boolean {
  if (!rooms.length) return true;
  const living = rooms.find((r) => r.type === "living") ?? rooms[0];
  const core = rooms.filter((r) => r.type !== "bathroom");
  const graph = new Map<string, string[]>();
  for (const r of core) graph.set(r.id, []);

  for (const d of doors) {
    if (!d.roomBId) continue;
    if (!graph.has(d.roomAId) || !graph.has(d.roomBId)) continue;
    graph.get(d.roomAId)?.push(d.roomBId);
    graph.get(d.roomBId)?.push(d.roomAId);
  }

  const seen = new Set<string>();
  const q: string[] = [];
  if (!graph.has(living.id)) return false;
  seen.add(living.id);
  q.push(living.id);
  while (q.length) {
    const cur = q.shift();
    if (!cur) break;
    for (const nxt of graph.get(cur) ?? []) {
      if (!seen.has(nxt)) {
        seen.add(nxt);
        q.push(nxt);
      }
    }
  }

  return core.every((r) => seen.has(r.id));
}

function buildVariant(
  rooms: Room[],
  boundaryRect: Rect,
  boundary: GenerateLayoutRequest["exterior_walls"],
  constraints: LayoutConstraints | undefined,
  roomSpecs: RoomSpec[] | undefined,
  warnings: string[],
  explanations: string[],
  strategy: LayoutStrategy,
  seed: number | undefined,
  obstacles: Obstacle[] | undefined
): LayoutVariant {
  const { walls, wallIndex } = buildWallsFromRooms(rooms, boundaryRect);
  const doors = computeDoorMST(rooms, walls, wallIndex);
  const score = scoreVariant(rooms, boundaryRect, doors, constraints, roomSpecs);
  const violations = validateLayout(rooms, boundaryRect, obstacles ?? [], doors);

  return {
    id: uuidv4(),
    rooms,
    walls,
    doors,
    score,
    warnings,
    explanations,
    violations,
    boundary,
    boundaryRect,
    obstacles,
    strategy,
    seed
  };
}

export function generateVariants(req: GenerateLayoutRequest, variantCount: number): LayoutVariant[] {
  const { rect: boundaryRect, warnings: boundaryWarnings } = normalizeBoundaryToRect(req.exterior_walls);
  const { specs, warnings: specWarnings } = expandRoomSpecs(req);
  const warnings = [...boundaryWarnings, ...specWarnings];

  const strategy: LayoutStrategy = req.strategy ?? "hybrid";
  const seed = req.seed ?? 1337;
  const obstacles = req.obstacles ?? [];

  const boundaryPoints = "points" in req.exterior_walls ? req.exterior_walls.points : undefined;

  const variants: LayoutVariant[] = [];
  for (let i = 0; i < variantCount; i++) {
    const attempts = strategy === "grid" ? 6 : 14;
    let best: { rooms: Room[]; explanations: string[]; score: number; coherent: boolean } | null = null;

    for (let attempt = 0; attempt < attempts; attempt++) {
      const rng = mulberry32(seed + i * 101 + attempt * 17);
      const explanations: string[] = [];

      let rooms: Room[] = [];
      if (strategy === "grid") {
        const result = buildRoomsGrid(specs, boundaryRect, req.constraints, obstacles, rng, boundaryPoints);
        rooms = result.rooms;
        explanations.push(...result.explanations);
      } else {
        const result = buildRoomsSlicing(specs, boundaryRect, i + attempt, req.constraints, rng);
        rooms = result.rooms;
        explanations.push(...result.explanations);
        if (strategy === "hybrid") {
          rooms = refineRoomsBySwap(rooms, boundaryRect, req.constraints, req.room_specs, rng);
          explanations.push("Refined layout with swap-based local search.");
        }
      }

      if (!rooms.length && specs.length) continue;

      const repaired = repairLayout(rooms, boundaryRect, obstacles, 6);
      if (repaired.moved) {
        rooms = repaired.rooms;
        explanations.push("Applied overlap repair pass.");
      }

      const { walls, wallIndex } = buildWallsFromRooms(rooms, boundaryRect);
      const doors = computeDoorMST(rooms, walls, wallIndex);
      const score = scoreVariant(rooms, boundaryRect, doors, req.constraints, req.room_specs).total;
      const coherent = !hasBathroomAdjacency(rooms) && dryConnectedFromLiving(rooms, doors);

      if (!best) {
        best = { rooms, explanations, score, coherent };
        continue;
      }

      if (coherent && !best.coherent) {
        best = { rooms, explanations, score, coherent };
        continue;
      }

      if (coherent === best.coherent && score > best.score) {
        best = { rooms, explanations, score, coherent };
      }
    }

    const chosen = best ?? { rooms: [], explanations: ["Unable to place rooms given constraints."], score: 0, coherent: false };
    if (chosen.coherent) chosen.explanations.push("Coherence checks passed (no bath-bath adjacency; dry connectivity).");

    variants.push(
      buildVariant(
        chosen.rooms,
        boundaryRect,
        req.exterior_walls,
        req.constraints,
        req.room_specs,
        warnings,
        chosen.explanations,
        strategy,
        seed + i * 101,
        obstacles
      )
    );
  }

  return variants;
}

