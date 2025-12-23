import { v4 as uuidv4 } from "uuid";
import {
  GenerateLayoutRequest,
  LayoutConstraints,
  LayoutStrategy,
  LayoutVariant,
  Obstacle,
  Rect,
  Room,
  RoomSpec,
  RoomType
} from "@dream/shared";
import {
  buildWallsFromRooms,
  computeDoorMST,
  normalizeBoundaryToRect,
  sharedWallBetween,
  toRoomList,
  repairLayout,
  validateLayout
} from "./layout";
import { scoreVariant } from "./scoring";

const DEFAULT_WEIGHTS: Record<RoomType, number> = {
  living: 0.24,
  kitchen: 0.12,
  study: 0.12,
  bedroom: 0.16,
  bathroom: 0.08
};

type SpecInstance = RoomSpec & { instanceId: string };

type Grid = {
  width: number;
  height: number;
  cell: number;
  origin: { x: number; y: number };
  occ: Uint8Array;
  prefix: Uint32Array;
};

function mulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace<T>(arr: T[], rng: () => number) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function randBetween(rng: () => number, min: number, max: number): number {
  return min + (max - min) * rng();
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function snap(value: number, grid: number): number {
  return Math.round(value / grid) * grid;
}

function centerOfRect(r: Rect) {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

function buildAdjacencyRules(constraints: LayoutConstraints | undefined) {
  const defaults = [
    { a: "living" as RoomType, b: "kitchen" as RoomType, strength: "prefer" as const, weight: 1 },
    { a: "bedroom" as RoomType, b: "bathroom" as RoomType, strength: "prefer" as const, weight: 1.2 },
    { a: "bedroom" as RoomType, b: "bedroom" as RoomType, strength: "prefer" as const, weight: 0.8 },
    { a: "bathroom" as RoomType, b: "bathroom" as RoomType, strength: "avoid" as const, weight: 3 },
    { a: "bathroom" as RoomType, b: "kitchen" as RoomType, strength: "avoid" as const, weight: 0.9 },
    { a: "bathroom" as RoomType, b: "living" as RoomType, strength: "avoid" as const, weight: 0.6 },
    { a: "study" as RoomType, b: "living" as RoomType, strength: "avoid" as const, weight: 0.6 }
  ];

  const key = (r: { a: RoomType; b: RoomType }) => {
    const a = r.a < r.b ? r.a : r.b;
    const b = r.a < r.b ? r.b : r.a;
    return `${a}|${b}`;
  };

  const merged = new Map<string, { a: RoomType; b: RoomType; strength: "must" | "prefer" | "avoid"; weight: number }>();
  for (const r of defaults) merged.set(key(r), { ...r, weight: r.weight ?? 1 });
  for (const r of constraints?.adjacency ?? []) merged.set(key(r), { ...r, weight: r.weight ?? 1 });
  return [...merged.values()];
}

function pairRuleWeight(
  rules: ReturnType<typeof buildAdjacencyRules>,
  a: RoomType,
  b: RoomType
): { weight: number; strength: "must" | "prefer" | "avoid" } | null {
  const x = a < b ? a : b;
  const y = a < b ? b : a;
  const found = rules.find((r) => (r.a === x && r.b === y) || (r.a === y && r.b === x));
  if (!found) return null;
  return { weight: found.weight ?? 1, strength: found.strength };
}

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
  const clampRatio = (r: number) => clamp(r, minSpan / (orient === "V" ? zone.w : zone.h), 1 - minSpan / (orient === "V" ? zone.w : zone.h));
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

function labelFor(type: RoomType, idx: number): string {
  const base: Record<RoomType, string> = {
    living: "Living / Dining",
    kitchen: "Kitchen",
    bedroom: "Bedroom",
    bathroom: "Bathroom",
    study: "Study"
  };
  const n = idx > 1 ? ` ${idx}` : "";
  return `${base[type]}${n}`;
}

function expandRoomSpecs(req: GenerateLayoutRequest): { specs: SpecInstance[]; warnings: string[] } {
  const warnings: string[] = [];
  const specs: SpecInstance[] = [];

  if (req.room_specs && req.room_specs.length) {
    for (const spec of req.room_specs) {
      const count = spec.count ?? 1;
      for (let i = 0; i < count; i++) {
        const baseId = spec.id ?? `${spec.type}`;
        const suffix = count > 1 ? `_${i + 1}` : "";
        specs.push({ ...spec, instanceId: `${baseId}${suffix}` });
      }
    }
  } else if (req.rooms_to_layout) {
    const types = toRoomList(req.rooms_to_layout);
    types.forEach((type, idx) => {
      specs.push({ type, instanceId: `${type}_${idx + 1}` });
    });
  } else {
    warnings.push("No rooms_to_layout provided; returning empty layout.");
  }

  return { specs, warnings };
}

function targetAreaForSpec(spec: SpecInstance, specs: SpecInstance[], boundaryArea: number): number {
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

function deriveRoomSize(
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

  let aspect = spec.aspectRatio
    ? randBetween(rng, spec.aspectRatio.min, spec.aspectRatio.max)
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

function splitIntoSlices(zone: Rect, count: number, orient: "V" | "H", rng: () => number): Rect[] {
  if (count <= 0) return [];
  const out: Rect[] = [];
  let remaining = { ...zone };
  for (let i = 0; i < count; i++) {
    const base = 1 / (count - i);
    const jitter = (rng() - 0.5) * 0.08;
    const ratio = clamp(base + jitter, 0.15, 0.85);
    const [part, rest] = orient === "V" ? splitVertical(remaining, ratio) : splitHorizontal(remaining, ratio);
    out.push(part);
    remaining = rest;
  }
  return out;
}

function buildRoomsSlicing(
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
    const k = clamp(Math.round(randBetween(rng, n * 0.35, n * 0.65)), 1, n - 1);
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
      depth === 0 ? orient : zone.w / Math.max(zone.h, 1e-6) > 1.25 ? "V" : zone.h / Math.max(zone.w, 1e-6) > 1.25 ? "H" : rng() < 0.5 ? "V" : "H";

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

function gridIndex(grid: Grid, x: number, y: number): number {
  return y * grid.width + x;
}

function boundingRectFromRooms(rooms: Room[]): Rect {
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

function unionBounds(a: Rect, b: Rect): Rect {
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxX = Math.max(a.x + a.w, b.x + b.w);
  const maxY = Math.max(a.y + a.h, b.y + b.h);
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function sharedLength(a: Rect, b: Rect): number {
  const shared = sharedWallBetween(a, b);
  if (!shared) return 0;
  return Math.max(0, shared.hi - shared.lo);
}

function buildPrefix(grid: Grid) {
  const w = grid.width;
  const h = grid.height;
  const prefix = grid.prefix;
  prefix.fill(0);
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    for (let x = 1; x <= w; x++) {
      rowSum += grid.occ[gridIndex(grid, x - 1, y - 1)];
      prefix[y * (w + 1) + x] = prefix[(y - 1) * (w + 1) + x] + rowSum;
    }
  }
}

function areaSum(grid: Grid, x0: number, y0: number, x1: number, y1: number): number {
  const w = grid.width + 1;
  const xa = clamp(x0, 0, grid.width);
  const xb = clamp(x1, 0, grid.width);
  const ya = clamp(y0, 0, grid.height);
  const yb = clamp(y1, 0, grid.height);
  return (
    grid.prefix[yb * w + xb] -
    grid.prefix[ya * w + xb] -
    grid.prefix[yb * w + xa] +
    grid.prefix[ya * w + xa]
  );
}

function rectToGrid(grid: Grid, rect: Rect): { x0: number; y0: number; x1: number; y1: number } {
  const x0 = Math.floor((rect.x - grid.origin.x) / grid.cell);
  const y0 = Math.floor((rect.y - grid.origin.y) / grid.cell);
  const x1 = Math.ceil((rect.x + rect.w - grid.origin.x) / grid.cell);
  const y1 = Math.ceil((rect.y + rect.h - grid.origin.y) / grid.cell);
  return { x0, y0, x1, y1 };
}

function pointInPolygon(point: { x: number; y: number }, polygon: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect = yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function buildGrid(boundary: Rect, gridSize: number, boundaryPoints?: { x: number; y: number }[], obstacles?: Obstacle[]): Grid {
  const width = Math.max(1, Math.ceil(boundary.w / gridSize));
  const height = Math.max(1, Math.ceil(boundary.h / gridSize));
  const occ = new Uint8Array(width * height);
  const prefix = new Uint32Array((width + 1) * (height + 1));

  const grid: Grid = {
    width,
    height,
    cell: gridSize,
    origin: { x: boundary.x, y: boundary.y },
    occ,
    prefix
  };

  if (boundaryPoints && boundaryPoints.length >= 3) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const cx = boundary.x + (x + 0.5) * gridSize;
        const cy = boundary.y + (y + 0.5) * gridSize;
        if (!pointInPolygon({ x: cx, y: cy }, boundaryPoints)) {
          occ[gridIndex(grid, x, y)] = 1;
        }
      }
    }
  }

  if (obstacles) {
    for (const obs of obstacles) {
      const { x0, y0, x1, y1 } = rectToGrid(grid, obs.rect);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          if (x >= 0 && x < width && y >= 0 && y < height) {
            occ[gridIndex(grid, x, y)] = 1;
          }
        }
      }
    }
  }

  buildPrefix(grid);
  return grid;
}

function isRectFree(grid: Grid, rect: Rect): boolean {
  const { x0, y0, x1, y1 } = rectToGrid(grid, rect);
  return areaSum(grid, x0, y0, x1, y1) === 0;
}

function occupyRect(grid: Grid, rect: Rect) {
  const { x0, y0, x1, y1 } = rectToGrid(grid, rect);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (x >= 0 && x < grid.width && y >= 0 && y < grid.height) {
        grid.occ[gridIndex(grid, x, y)] = 1;
      }
    }
  }
  buildPrefix(grid);
}

function candidateScore(
  rect: Rect,
  placed: Room[],
  boundary: Rect,
  constraints: LayoutConstraints | undefined
): number {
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
    const shareX = Math.abs(room.rect.x + room.rect.w - rect.x) < 1e-3 ||
      Math.abs(rect.x + rect.w - room.rect.x) < 1e-3;
    const shareY = Math.abs(room.rect.y + room.rect.h - rect.y) < 1e-3 ||
      Math.abs(rect.y + rect.h - room.rect.y) < 1e-3;
    if (shareX || shareY) score += 0.15;
  }

  return score;
}

function packedCandidateScore(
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
  const sumArea =
    placed.reduce((acc, r) => acc + r.rect.w * r.rect.h, 0) + rect.w * rect.h;
  const packingEfficiency = clamp01(sumArea / unionArea);

  const aspect = Math.max(union.w, union.h) / Math.max(1e-6, Math.min(union.w, union.h));
  const clusterAspect = Math.max(cluster.w, cluster.h) / Math.max(1e-6, Math.min(cluster.w, cluster.h));
  // Prefer clusters that are not thin strips; strongly penalize elongation as the cluster grows.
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

  // Lightweight clustering heuristics (kept generic, driven by types not hard-coded layouts):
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

  // Strongly favor compact packing + adjacency; keep a mild center pull; daylight only as a tie-breaker.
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

function candidateOffsetsAlong(valueA: number, spanA: number, spanB: number, grid: number): number[] {
  // align start/center/end
  const starts = [valueA, valueA + (spanA - spanB) / 2, valueA + spanA - spanB];
  const out: number[] = [];
  for (const s of starts) out.push(snap(s, grid));
  // de-dupe small set
  return [...new Set(out.map((x) => x.toFixed(6)))].map((k) => Number(k));
}

function pickAmongTop(
  scored: { rect: Rect; score: number }[],
  rng: () => number,
  topN = 6,
  temp = 0.35
): Rect {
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

function buildRoomsGrid(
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
  scoredSpecs.sort((a, b) => (b.area - a.area) || (a.noise - b.noise));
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

    // Also consider corners/sides for the first anchor to avoid always starting in the middle.
    if (!rooms.length) {
      const corners = [
        { x: boundary.x, y: boundary.y },
        { x: boundary.x, y: maxY },
        { x: maxX, y: boundary.y },
        { x: maxX, y: maxY }
      ];
      for (const c of corners) candidates.push({ x: snap(c.x, gridSize), y: snap(c.y, gridSize), w: size.w, h: size.h });
      // sample a few random edge points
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

      // Frontier placements: attach new room to a small set of likely anchors (reduces striping).
      for (const r of anchors) {
        const ys = candidateOffsetsAlong(r.rect.y, r.rect.h, size.h, gridSize);
        const xs = candidateOffsetsAlong(r.rect.x, r.rect.w, size.w, gridSize);
        for (const y of ys) {
          candidates.push({ x: snap(r.rect.x - size.w, gridSize), y, w: size.w, h: size.h }); // left
          candidates.push({ x: snap(r.rect.x + r.rect.w, gridSize), y, w: size.w, h: size.h }); // right
        }
        for (const x of xs) {
          candidates.push({ x, y: snap(r.rect.y - size.h, gridSize), w: size.w, h: size.h }); // bottom
          candidates.push({ x, y: snap(r.rect.y + r.rect.h, gridSize), w: size.w, h: size.h }); // top
        }
      }
    }

    // Local random search around the current cluster to avoid scattering.
    const cluster = rooms.length ? boundingRectFromRooms(rooms) : { x: centerX, y: centerY, w: size.w, h: size.h };
    const focus = unionBounds(cluster, { x: centerX, y: centerY, w: size.w, h: size.h });

    // If the cluster is becoming a strip, bias candidates to expand in the thinner direction.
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
      if (
        rect.x < boundary.x - 1e-6 ||
        rect.y < boundary.y - 1e-6 ||
        rect.x > maxX + 1e-6 ||
        rect.y > maxY + 1e-6
      ) {
        continue;
      }
      if (!isRectFree(grid, rect)) continue;
      const score =
        spec.fixed || rooms.length
          ? packedCandidateScore(rect, spec.type, rooms, boundary, constraints)
          : candidateScore(rect, rooms, boundary, constraints);
      scoredCandidates.push({ rect, score });
      if (score > bestScore) {
        bestScore = score;
        bestRect = rect;
      }
    }

    if (scoredCandidates.length) {
      bestRect = pickAmongTop(scoredCandidates, rng, 6, 0.28 + (rng() * 0.08));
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
    const room: Room = {
      id: spec.instanceId ?? uuidv4(),
      type: spec.type,
      rect: bestRect,
      label: labelFor(spec.type, idx)
    };
    rooms.push(room);
    occupyRect(grid, bestRect);
  }

  explanations.push("Packed rooms using frontier placements and a compactness-biased grid search.");
  explanations.push(`Grid size ${gridSize.toFixed(2)} units.`);

  return { rooms, explanations };
}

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
  const violations = validateLayout(rooms, boundaryRect, obstacles ?? []);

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
