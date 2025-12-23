export type Point = { x: number; y: number };

export type BoundaryInput =
  | { points: Point[] } // polygon (expected rectangle for this take-home)
  | { segments: { a: Point; b: Point }[] };

export type RoomsToLayoutInput =
  | {
      bedrooms: number;
      bathrooms: number;
      living: number;
      kitchen: number;
      study: number;
    }
  | { rooms: { type: RoomType; count: number }[] };

export type RoomType = "bedroom" | "bathroom" | "living" | "kitchen" | "study";

export type Rect = { x: number; y: number; w: number; h: number };

export type RoomSpec = {
  id?: string;
  type: RoomType;
  count?: number;
  minArea?: number;
  maxArea?: number;
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
  aspectRatio?: { min: number; max: number };
  priority?: number;
  fixed?: boolean;
  rotatable?: boolean;
};

export type AdjacencyRule = {
  a: RoomType;
  b: RoomType;
  strength: "must" | "prefer" | "avoid";
  weight?: number;
};

export type LayoutConstraints = {
  adjacency?: AdjacencyRule[];
  privacy?: number; // 0..1 higher is more privacy
  circulation?: number; // 0..1 higher is smoother flow
  compactness?: number; // 0..1 higher is tighter packing
  daylight?: number; // 0..1 higher favors exterior exposure
  symmetry?: number; // 0..1 higher favors symmetry
  gridSize?: number;
};

export type LayoutStrategy = "slicing" | "grid" | "hybrid";

export type Obstacle = {
  id: string;
  rect: Rect;
  kind?: "column" | "shaft" | "no-build";
};

export type LayoutViolation = {
  code: "overlap" | "out_of_bounds" | "min_size" | "obstacle" | "door" | "coherence" | "circulation";
  message: string;
  roomIds?: string[];
  data?: Record<string, number | string>;
};

export type Room = {
  id: string;
  type: RoomType;
  rect: Rect;
  label: string;
  meta?: {
    baseBoundaryW: number;
    baseBoundaryH: number;
    baseRect: Rect; // coordinates in base-boundary space
  };
};

export type WallKind = "exterior" | "interior";

export type Wall = {
  id: string;
  kind: WallKind;
  a: Point;
  b: Point;
};

export type Door = {
  id: string;
  wallId: string;
  roomAId: string;
  roomBId: string | null; // null means exterior door
  t: number; // position parameter along wall [0..1]
  width: number; // in model units
};

export type ScoreBreakdown = {
  total: number;
  areaFit: number;
  adjacency: number;
  circulation: number;
  privacy: number;
  daylight: number;
  compactness: number;
  notes: string[];
};

export type LayoutVariant = {
  id: string;
  rooms: Room[];
  walls: Wall[];
  doors: Door[];
  score: ScoreBreakdown;
  warnings: string[];
  explanations: string[];
  violations?: LayoutViolation[];
  boundary: BoundaryInput;
  boundaryRect: Rect;
  obstacles?: Obstacle[];
  strategy: LayoutStrategy;
  seed?: number;
};

export type LayoutDraft = {
  rooms: Room[];
  boundary: BoundaryInput;
  boundaryRect?: Rect;
  walls?: Wall[];
  doors?: Door[];
  obstacles?: Obstacle[];
  constraints?: LayoutConstraints;
  strategy?: LayoutStrategy;
  seed?: number;
};

export type GenerateLayoutRequest = {
  exterior_walls: BoundaryInput;
  rooms_to_layout?: RoomsToLayoutInput;
  room_specs?: RoomSpec[];
  obstacles?: Obstacle[];
  constraints?: LayoutConstraints;
  strategy?: LayoutStrategy;
  seed?: number;
  variantCount?: number;
};

export type GenerateLayoutResponse = {
  variants: LayoutVariant[];
};

export type ValidateLayoutResponse = {
  ok: boolean;
  violations: LayoutViolation[];
};

export type ScoreLayoutResponse = {
  score: ScoreBreakdown;
};

export type RepairLayoutResponse = {
  layout: LayoutVariant;
};
