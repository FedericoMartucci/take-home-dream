import {
  BoundaryInput,
  Door,
  LayoutViolation,
  Obstacle,
  Point,
  Rect,
  Room,
  RoomsToLayoutInput,
  RoomType,
  Wall
} from "@dream/shared";
import {
  approxEq,
  clamp,
  normalizeSegment,
  overlap1D,
  rectCenter,
  rectContainsRect,
  rectEdges,
  rectIntersects
} from "@dream/shared";

type WallIndex = {
  byOrientationCoord: Map<string, Wall[]>; // key = "H:y" or "V:x"
};

export function toRoomList(input: RoomsToLayoutInput): RoomType[] {
  if ("rooms" in input) {
    const out: RoomType[] = [];
    for (const r of input.rooms) {
      for (let i = 0; i < r.count; i++) out.push(r.type);
    }
    return out;
  }
  const out: RoomType[] = [];
  const pushN = (type: RoomType, n: number) => {
    for (let i = 0; i < n; i++) out.push(type);
  };
  pushN("bedroom", input.bedrooms);
  pushN("bathroom", input.bathrooms);
  pushN("living", input.living);
  pushN("kitchen", input.kitchen);
  pushN("study", input.study);
  return out;
}

function boundaryToPoints(boundary: BoundaryInput): Point[] {
  if ("points" in boundary) return boundary.points;
  // segments -> points (best effort)
  const pts: Point[] = [];
  for (const s of boundary.segments) {
    pts.push(s.a, s.b);
  }
  // dedupe rough
  const key = (p: Point) => `${p.x},${p.y}`;
  const m = new Map<string, Point>();
  for (const p of pts) m.set(key(p), p);
  return [...m.values()];
}

export function normalizeBoundaryToRect(boundary: BoundaryInput): { rect: Rect; warnings: string[] } {
  const pts = boundaryToPoints(boundary);
  const warnings: string[] = [];
  if (pts.length < 4) {
    warnings.push("Boundary has <4 points; using default 25x25.");
    return { rect: { x: 0, y: 0, w: 25, h: 25 }, warnings };
  }
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const rect: Rect = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };

  // Heuristic: consider "rectangle" if points lie on bbox corners (best effort)
  const cornerSet = new Set([
    `${minX},${minY}`,
    `${maxX},${minY}`,
    `${maxX},${maxY}`,
    `${minX},${maxY}`
  ]);
  const hasAllCorners = [...cornerSet].every((c) => pts.some((p) => `${p.x},${p.y}` === c));
  if (!hasAllCorners) warnings.push("Non-rectangular boundary: using bounding box approximation.");

  return { rect, warnings };
}

function segKey(a: Point, b: Point): string {
  const n = normalizeSegment(a, b);
  const ax = n.a.x.toFixed(6);
  const ay = n.a.y.toFixed(6);
  const bx = n.b.x.toFixed(6);
  const by = n.b.y.toFixed(6);
  return `${ax},${ay}->${bx},${by}`;
}

function stableWallId(kind: "exterior" | "interior", seg: { a: Point; b: Point }): string {
  const n = normalizeSegment(seg.a, seg.b);
  const ax = n.a.x.toFixed(6);
  const ay = n.a.y.toFixed(6);
  const bx = n.b.x.toFixed(6);
  const by = n.b.y.toFixed(6);
  return `W_${kind}_${ax}_${ay}_${bx}_${by}`;
}

function isOnBoundary(seg: { a: Point; b: Point }, boundary: Rect): boolean {
  const { a, b } = seg;
  // axis-aligned only
  if (approxEq(a.x, b.x)) {
    return approxEq(a.x, boundary.x) || approxEq(a.x, boundary.x + boundary.w);
  }
  if (approxEq(a.y, b.y)) {
    return approxEq(a.y, boundary.y) || approxEq(a.y, boundary.y + boundary.h);
  }
  return false;
}

export function buildWallsFromRooms(
  rooms: Room[],
  boundary: Rect
): { walls: Wall[]; wallIndex: WallIndex } {
  const counts = new Map<string, { seg: { a: Point; b: Point }; count: number }>();

  for (const room of rooms) {
    for (const e of rectEdges(room.rect)) {
      const n = normalizeSegment(e.a, e.b);
      const key = segKey(n.a, n.b);
      const prev = counts.get(key);
      if (prev) prev.count += 1;
      else counts.set(key, { seg: n, count: 1 });
    }
  }

  // Convert to walls, then merge colinear contiguous segments
  const raw: Wall[] = [];
  for (const { seg } of counts.values()) {
    const kind: "exterior" | "interior" = isOnBoundary(seg, boundary) ? "exterior" : "interior";
    raw.push({
      id: stableWallId(kind, seg),
      kind,
      a: seg.a,
      b: seg.b
    });
  }

  const merged = mergeWalls(raw);
  // Keep ids stable across recomputations (based on geometry).
  const walls = merged.map((w) => ({ ...w, id: stableWallId(w.kind, { a: w.a, b: w.b }) }));

  const wallIndex: WallIndex = { byOrientationCoord: new Map() };
  for (const w of walls) {
    const key =
      approxEq(w.a.x, w.b.x) ? `V:${w.a.x.toFixed(6)}` : `H:${w.a.y.toFixed(6)}`;
    const list = wallIndex.byOrientationCoord.get(key) ?? [];
    list.push(w);
    wallIndex.byOrientationCoord.set(key, list);
  }

  return { walls, wallIndex };
}

function mergeWalls(walls: Wall[]): Wall[] {
  // Merge axis-aligned walls that are colinear and overlapping/contiguous
  const vertical: Wall[] = [];
  const horizontal: Wall[] = [];
  for (const w of walls) {
    if (approxEq(w.a.x, w.b.x)) vertical.push(w);
    else if (approxEq(w.a.y, w.b.y)) horizontal.push(w);
    else {
      // ignore non-axis
    }
  }

  const mergeGroup = (ws: Wall[], orient: "V" | "H"): Wall[] => {
    // group by constant coordinate + kind
    const groups = new Map<string, Wall[]>();
    for (const w of ws) {
      const coord = orient === "V" ? w.a.x : w.a.y;
      const key = `${w.kind}:${coord.toFixed(6)}`;
      const arr = groups.get(key) ?? [];
      arr.push(w);
      groups.set(key, arr);
    }

    const out: Wall[] = [];
    for (const arr of groups.values()) {
      // sort by start coordinate
      const sorted = arr
        .map((w) => {
          const n = normalizeSegment(w.a, w.b);
          return { ...w, a: n.a, b: n.b };
        })
        .sort((a, b) => (orient === "V" ? a.a.y - b.a.y : a.a.x - b.a.x));

      let cur = sorted[0];
      for (let i = 1; i < sorted.length; i++) {
        const nxt = sorted[i];
        if (orient === "V") {
          if (approxEq(cur.a.x, nxt.a.x) && (nxt.a.y <= cur.b.y || approxEq(nxt.a.y, cur.b.y))) {
            // overlap/contiguous
            cur = { ...cur, b: { x: cur.b.x, y: Math.max(cur.b.y, nxt.b.y) } };
          } else {
            out.push(cur);
            cur = nxt;
          }
        } else {
          if (approxEq(cur.a.y, nxt.a.y) && (nxt.a.x <= cur.b.x || approxEq(nxt.a.x, cur.b.x))) {
            cur = { ...cur, b: { x: Math.max(cur.b.x, nxt.b.x), y: cur.b.y } };
          } else {
            out.push(cur);
            cur = nxt;
          }
        }
      }
      out.push(cur);
    }
    return out;
  };

  return [...mergeGroup(vertical, "V"), ...mergeGroup(horizontal, "H")];
}

export function sharedWallBetween(
  a: Rect,
  b: Rect
): { orientation: "V" | "H"; coord: number; lo: number; hi: number } | null {
  // vertical adjacency
  if (approxEq(a.x + a.w, b.x) || approxEq(b.x + b.w, a.x)) {
    const x = approxEq(a.x + a.w, b.x) ? b.x : a.x;
    const o = overlap1D(a.y, a.y + a.h, b.y, b.y + b.h);
    if (!o) return null;
    return { orientation: "V", coord: x, lo: o[0], hi: o[1] };
  }
  // horizontal adjacency
  if (approxEq(a.y + a.h, b.y) || approxEq(b.y + b.h, a.y)) {
    const y = approxEq(a.y + a.h, b.y) ? b.y : a.y;
    const o = overlap1D(a.x, a.x + a.w, b.x, b.x + b.w);
    if (!o) return null;
    return { orientation: "H", coord: y, lo: o[0], hi: o[1] };
  }
  return null;
}

function findCoveringWall(
  wallIndex: WallIndex,
  info: { orientation: "V" | "H"; coord: number; lo: number; hi: number }
): Wall | null {
  const key = `${info.orientation}:${info.coord.toFixed(6)}`;
  const candidates = wallIndex.byOrientationCoord.get(key) ?? [];
  for (const w of candidates) {
    if (info.orientation === "V") {
      const lo = Math.min(w.a.y, w.b.y);
      const hi = Math.max(w.a.y, w.b.y);
      if (info.lo >= lo - 1e-6 && info.hi <= hi + 1e-6) return w;
    } else {
      const lo = Math.min(w.a.x, w.b.x);
      const hi = Math.max(w.a.x, w.b.x);
      if (info.lo >= lo - 1e-6 && info.hi <= hi + 1e-6) return w;
    }
  }
  return null;
}

export function computeDoorMST(rooms: Room[], walls: Wall[], wallIndex: WallIndex): Door[] {
  // Build adjacency graph based on shared boundaries
  const n = rooms.length;
  const edges: { i: number; j: number; w: number; shared: ReturnType<typeof sharedWallBetween> }[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const shared = sharedWallBetween(rooms[i].rect, rooms[j].rect);
      if (!shared) continue;
      const ci = rectCenter(rooms[i].rect);
      const cj = rectCenter(rooms[j].rect);
      const dist = Math.hypot(ci.x - cj.x, ci.y - cj.y);
      edges.push({ i, j, w: dist, shared });
    }
  }

  const livingIndex = rooms.findIndex((r) => r.type === "living");
  const start = livingIndex >= 0 ? livingIndex : 0;

  const allNodes = Array.from({ length: n }, (_, i) => i);
  const coreNodes = allNodes.filter((i) => rooms[i].type !== "bathroom");
  const bathNodes = allNodes.filter((i) => rooms[i].type === "bathroom");

  const prim = (
    nodes: number[],
    costFn: (e: (typeof edges)[number]) => number,
    allow: (e: (typeof edges)[number]) => boolean,
    startNode: number
  ) => {
    const nodeSet = new Set(nodes);
    const inTree = new Set<number>();
    inTree.add(startNode);
    const picked: (typeof edges)[number][] = [];

    for (let step = 0; step < nodes.length - 1; step++) {
      let best: { e: (typeof edges)[number]; cost: number } | null = null;
      for (const e of edges) {
        if (!allow(e)) continue;
        const aIn = inTree.has(e.i);
        const bIn = inTree.has(e.j);
        if (aIn === bIn) continue;
        if (!nodeSet.has(e.i) || !nodeSet.has(e.j)) continue;
        const cost = costFn(e);
        if (!best || cost < best.cost) best = { e, cost };
      }
      if (!best) break;
      picked.push(best.e);
      inTree.add(best.e.i);
      inTree.add(best.e.j);
    }

    return { picked, connected: inTree.size === nodes.length };
  };

  const edgePenalty = (a: Room, b: Room) => {
    if (a.type === "bathroom" && b.type === "bathroom") return 500;
    if (a.type === "bathroom" || b.type === "bathroom") return 30;
    return 0;
  };

  const fullCost = (e: (typeof edges)[number]) => e.w + edgePenalty(rooms[e.i], rooms[e.j]);

  // Prefer a circulation tree that keeps bathrooms as leaves when possible:
  // 1) Connect all non-bathroom rooms together, 2) attach each bathroom to the closest non-bathroom neighbor.
  const startCore = coreNodes.includes(start) ? start : coreNodes[0] ?? start;
  const coreMst = coreNodes.length
    ? prim(
        coreNodes,
        (e) => e.w,
        (e) => rooms[e.i].type !== "bathroom" && rooms[e.j].type !== "bathroom",
        startCore
      )
    : { picked: [] as (typeof edges)[number][], connected: true };

  let pickedEdges: (typeof edges)[number][] = [];
  if (!coreMst.connected) {
    // Fallback: connect everything with a penalty for bathroom bridges.
    const fullMst = prim(allNodes, fullCost, () => true, start);
    pickedEdges = fullMst.picked;
  } else {
    pickedEdges.push(...coreMst.picked);
    for (const bi of bathNodes) {
      let best: { e: (typeof edges)[number]; cost: number } | null = null;
      for (const e of edges) {
        if (e.i !== bi && e.j !== bi) continue;
        const other = e.i === bi ? e.j : e.i;
        const otherRoom = rooms[other];
        if (otherRoom.type === "bathroom") continue;
        const cost = fullCost(e);
        if (!best || cost < best.cost) best = { e, cost };
      }
      if (!best) {
        for (const e of edges) {
          if (e.i !== bi && e.j !== bi) continue;
          const cost = fullCost(e);
          if (!best || cost < best.cost) best = { e, cost };
        }
      }
      if (best) pickedEdges.push(best.e);
    }
  }

  const doors: Door[] = [];
  const doorWidth = 1.0; // model units

  const stableDoorId = (aId: string, bId: string | null) => {
    if (!bId) return `D_${aId}_EXT`;
    const lo = aId < bId ? aId : bId;
    const hi = aId < bId ? bId : aId;
    return `D_${lo}_${hi}`;
  };

  for (const picked of pickedEdges) {
    const a = picked.i;
    const b = picked.j;

    const shared = picked.shared;
    if (!shared) continue;
    const wall = findCoveringWall(wallIndex, shared);
    if (!wall) continue;

    // Place door at center of overlap
    const mid = (shared.lo + shared.hi) / 2;

    let t = 0.5;
    const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
    if (approxEq(wall.a.x, wall.b.x)) {
      const y0 = Math.min(wall.a.y, wall.b.y);
      t = clamp((mid - y0) / (length || 1), 0.05, 0.95);
    } else {
      const x0 = Math.min(wall.a.x, wall.b.x);
      t = clamp((mid - x0) / (length || 1), 0.05, 0.95);
    }

    const aId = rooms[a].id;
    const bId = rooms[b].id;
    doors.push({
      id: stableDoorId(aId, bId),
      wallId: wall.id,
      roomAId: aId,
      roomBId: bId,
      t,
      width: Math.min(doorWidth, Math.max(0.5, Math.min(doorWidth, shared.hi - shared.lo)))
    });
  }

  // Add an exterior door for the living room if possible
  const living = rooms.find((r) => r.type === "living") ?? rooms[0];
  const exteriorWall = pickExteriorWallForRoom(living, walls);
  if (exteriorWall) {
    doors.push({
      id: stableDoorId(living.id, null),
      wallId: exteriorWall.id,
      roomAId: living.id,
      roomBId: null,
      t: 0.15,
      width: 1.1
    });
  }

  // Ensure each room has at least one door (fallback: connect to any adjacent)
  const doorCountByRoom = new Map<string, number>();
  for (const d of doors) {
    doorCountByRoom.set(d.roomAId, (doorCountByRoom.get(d.roomAId) ?? 0) + 1);
    if (d.roomBId) doorCountByRoom.set(d.roomBId, (doorCountByRoom.get(d.roomBId) ?? 0) + 1);
  }

  for (const r of rooms) {
    if ((doorCountByRoom.get(r.id) ?? 0) > 0) continue;
    const idx = rooms.findIndex((x) => x.id === r.id);
    const candidates = edges
      .filter((e) => e.i === idx || e.j === idx)
      .map((e) => {
        const other = e.i === idx ? e.j : e.i;
        const otherRoom = rooms[other];
        const priority = otherRoom.type === "bathroom" ? 1 : 0;
        return { e, priority, cost: fullCost(e) };
      })
      .sort((a, b) => a.priority - b.priority || a.cost - b.cost);

    const candidate = candidates[0]?.e;
    if (!candidate || !candidate.shared) continue;
    const other = candidate.i === idx ? candidate.j : candidate.i;
    const wall = findCoveringWall(wallIndex, candidate.shared);
    if (!wall) continue;

    const mid = (candidate.shared.lo + candidate.shared.hi) / 2;
    const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
    let t = 0.5;
    if (approxEq(wall.a.x, wall.b.x)) {
      const y0 = Math.min(wall.a.y, wall.b.y);
      t = clamp((mid - y0) / (length || 1), 0.05, 0.95);
    } else {
      const x0 = Math.min(wall.a.x, wall.b.x);
      t = clamp((mid - x0) / (length || 1), 0.05, 0.95);
    }
    doors.push({
      id: stableDoorId(r.id, rooms[other].id),
      wallId: wall.id,
      roomAId: r.id,
      roomBId: rooms[other].id,
      t,
      width: 0.9
    });
  }

  return doors;
}

function pickExteriorWallForRoom(room: Room, walls: Wall[]): Wall | null {
  // Pick an exterior wall that overlaps the room edges
  const edges = rectEdges(room.rect).map((e) => normalizeSegment(e.a, e.b));
  const exterior = walls.filter((w) => w.kind === "exterior");
  for (const e of edges) {
    for (const w of exterior) {
      // match orientation + colinear
      if (approxEq(e.a.x, e.b.x) && approxEq(w.a.x, w.b.x) && approxEq(e.a.x, w.a.x)) {
        const o = overlap1D(e.a.y, e.b.y, w.a.y, w.b.y);
        if (o) return w;
      }
      if (approxEq(e.a.y, e.b.y) && approxEq(w.a.y, w.b.y) && approxEq(e.a.y, w.a.y)) {
        const o = overlap1D(e.a.x, e.b.x, w.a.x, w.b.x);
        if (o) return w;
      }
    }
  }
  return null;
}

function clampRoomToBoundary(room: Room, boundary: Rect): Room {
  const maxX = boundary.x + boundary.w - room.rect.w;
  const maxY = boundary.y + boundary.h - room.rect.h;
  return {
    ...room,
    rect: {
      ...room.rect,
      x: clamp(room.rect.x, boundary.x, maxX),
      y: clamp(room.rect.y, boundary.y, maxY)
    }
  };
}

export function validateLayout(
  rooms: Room[],
  boundary: Rect,
  obstacles: Obstacle[] = [],
  doors?: Door[]
): LayoutViolation[] {
  const violations: LayoutViolation[] = [];

  for (const room of rooms) {
    if (!rectContainsRect(boundary, room.rect)) {
      violations.push({
        code: "out_of_bounds",
        message: `Room ${room.label} extends outside the boundary.`,
        roomIds: [room.id]
      });
    }

    for (const obs of obstacles) {
      if (rectIntersects(room.rect, obs.rect)) {
        violations.push({
          code: "obstacle",
          message: `Room ${room.label} overlaps obstacle ${obs.id}.`,
          roomIds: [room.id],
          data: { obstacleId: obs.id }
        });
      }
    }
  }

  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      if (rectIntersects(rooms[i].rect, rooms[j].rect)) {
        violations.push({
          code: "overlap",
          message: `Rooms ${rooms[i].label} and ${rooms[j].label} overlap.`,
          roomIds: [rooms[i].id, rooms[j].id]
        });
      }
    }
  }

  // Semantic coherence checks (lightweight but useful for UX).
  const baths = rooms.filter((r) => r.type === "bathroom");
  for (let i = 0; i < baths.length; i++) {
    for (let j = i + 1; j < baths.length; j++) {
      if (sharedWallBetween(baths[i].rect, baths[j].rect)) {
        violations.push({
          code: "coherence",
          message: `Bathrooms ${baths[i].label} and ${baths[j].label} are adjacent.`,
          roomIds: [baths[i].id, baths[j].id]
        });
      }
    }
  }

  // Circulation: ensure non-bathrooms can be reached without bathrooms being the only spine.
  const doorsToUse = doors ?? (() => {
    const built = buildWallsFromRooms(rooms, boundary);
    return computeDoorMST(rooms, built.walls, built.wallIndex);
  })();

  const living = rooms.find((r) => r.type === "living") ?? rooms[0];
  const typeById = new Map<string, RoomType>();
  for (const r of rooms) typeById.set(r.id, r.type);

  const graph = new Map<string, string[]>();
  for (const r of rooms) {
    if (r.type === "bathroom") continue;
    graph.set(r.id, []);
  }
  for (const d of doorsToUse) {
    if (!d.roomBId) continue;
    const aType = typeById.get(d.roomAId);
    const bType = typeById.get(d.roomBId);
    if (!aType || !bType) continue;
    if (aType === "bathroom" || bType === "bathroom") continue;
    graph.get(d.roomAId)?.push(d.roomBId);
    graph.get(d.roomBId)?.push(d.roomAId);
  }

  const seen = new Set<string>();
  const q: string[] = [];
  if (living && graph.has(living.id)) {
    seen.add(living.id);
    q.push(living.id);
  }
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

  for (const r of rooms) {
    if (r.type === "bathroom") continue;
    if (r.id === living.id) continue;
    if (!seen.has(r.id)) {
      violations.push({
        code: "circulation",
        message: `Room ${r.label} is only reachable by passing through a bathroom.`,
        roomIds: [r.id]
      });
    }
  }

  return violations;
}

export function repairLayout(
  rooms: Room[],
  boundary: Rect,
  obstacles: Obstacle[] = [],
  maxIterations = 18
): { rooms: Room[]; iterations: number; moved: boolean } {
  let moved = false;
  let current = rooms.map((r) => ({ ...r, rect: { ...r.rect } }));

  for (let iter = 0; iter < maxIterations; iter++) {
    let changed = false;

    for (let i = 0; i < current.length; i++) {
      for (let j = i + 1; j < current.length; j++) {
        const a = current[i];
        const b = current[j];
        if (!rectIntersects(a.rect, b.rect)) continue;

        const overlapX = Math.min(a.rect.x + a.rect.w, b.rect.x + b.rect.w) - Math.max(a.rect.x, b.rect.x);
        const overlapY = Math.min(a.rect.y + a.rect.h, b.rect.y + b.rect.h) - Math.max(a.rect.y, b.rect.y);

        if (overlapX <= 0 || overlapY <= 0) continue;

        if (overlapX < overlapY) {
          const shift = overlapX / 2;
          a.rect.x -= shift;
          b.rect.x += shift;
        } else {
          const shift = overlapY / 2;
          a.rect.y -= shift;
          b.rect.y += shift;
        }

        current[i] = clampRoomToBoundary(a, boundary);
        current[j] = clampRoomToBoundary(b, boundary);
        changed = true;
      }
    }

    for (let i = 0; i < current.length; i++) {
      const room = current[i];
      for (const obs of obstacles) {
        if (!rectIntersects(room.rect, obs.rect)) continue;

        const overlapX =
          Math.min(room.rect.x + room.rect.w, obs.rect.x + obs.rect.w) - Math.max(room.rect.x, obs.rect.x);
        const overlapY =
          Math.min(room.rect.y + room.rect.h, obs.rect.y + obs.rect.h) - Math.max(room.rect.y, obs.rect.y);
        if (overlapX <= 0 || overlapY <= 0) continue;

        if (overlapX < overlapY) {
          const shift = overlapX + 0.2;
          room.rect.x += room.rect.x < obs.rect.x ? -shift : shift;
        } else {
          const shift = overlapY + 0.2;
          room.rect.y += room.rect.y < obs.rect.y ? -shift : shift;
        }

        current[i] = clampRoomToBoundary(room, boundary);
        changed = true;
      }
    }

    if (!changed) break;
    moved = moved || changed;
  }

  return { rooms: current, iterations: maxIterations, moved };
}
