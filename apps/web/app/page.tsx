"use client";

import type { CSSProperties } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import type {
  LayoutConstraints,
  LayoutDraft,
  LayoutStrategy,
  LayoutVariant,
  Rect,
  Room,
  RoomType,
  ScoreBreakdown
} from "@dream/shared";
import { rectIntersects } from "@dream/shared";
import { store, useAppDispatch, useAppSelector } from "../src/store/store";
import {
  addRoom,
  removeRoom,
  renumberRoomLabels,
  replaceVariant,
  resetLayout,
  setSelectedRoom,
  setVariants,
  updateRoomLabel,
  updateRoomRect
} from "../src/store/layoutSlice";
import { useGenerateLayoutMutation, useRepairLayoutMutation } from "../src/store/layoutApi";
import { FloorPlanCanvas } from "../src/components/FloorPlanCanvas";
import type { SavedFloorplan } from "../src/lib/floorplansStorage";
import { deleteFloorplan, loadFloorplans, upsertFloorplan } from "../src/lib/floorplansStorage";

type View = { kind: "library" } | { kind: "builder"; floorplanId: string };

const DEFAULT_CONSTRAINTS: LayoutConstraints = {
  privacy: 0.6,
  circulation: 0.55,
  compactness: 0.5,
  daylight: 0.7,
  gridSize: 0.5
};

const DEFAULT_STRATEGY: LayoutStrategy = "hybrid";
const DEFAULT_SEED = 1337;

const PRESETS: { label: string; width: number; height: number; meta: string }[] = [
  { label: "Small House", width: 24, height: 16, meta: "384 sq ft" },
  { label: "Medium House", width: 30, height: 20, meta: "600 sq ft" },
  { label: "Large House", width: 40, height: 30, meta: "1,200 sq ft" },
  { label: "Small Office", width: 25, height: 25, meta: "625 sq ft" },
  { label: "Medium Office", width: 35, height: 25, meta: "875 sq ft" },
  { label: "Large Office", width: 50, height: 35, meta: "1,750 sq ft" }
];

const ROOM_STYLES: Record<RoomType, { fill: string; stroke: string }> = {
  living: { fill: "rgba(46,196,182,0.18)", stroke: "rgba(46,196,182,0.8)" },
  kitchen: { fill: "rgba(242,165,65,0.18)", stroke: "rgba(242,165,65,0.9)" },
  bedroom: { fill: "rgba(58,134,255,0.16)", stroke: "rgba(58,134,255,0.8)" },
  bathroom: { fill: "rgba(255,107,107,0.16)", stroke: "rgba(255,107,107,0.85)" },
  study: { fill: "rgba(138,201,38,0.18)", stroke: "rgba(138,201,38,0.8)" }
};

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function snap(value: number, grid: number) {
  if (!grid) return value;
  return Math.round(value / grid) * grid;
}

function baseLabel(type: RoomType) {
  const base: Record<RoomType, string> = {
    living: "Living / Dining",
    kitchen: "Kitchen",
    bedroom: "Bedroom",
    bathroom: "Bathroom",
    study: "Study"
  };
  return base[type];
}

function draftBoundaryRect(draft: LayoutDraft): Rect {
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
  // segments: best effort bbox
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

function emptyScore(): ScoreBreakdown {
  return { total: 0, areaFit: 0, adjacency: 0, circulation: 0, privacy: 0, daylight: 0, compactness: 0, notes: [] };
}

function ensureRoomMeta(rooms: Room[], boundaryRect: Rect): Room[] {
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

function mergeRoomProps(prevRooms: Room[], nextRooms: Room[], boundaryRect: Rect): Room[] {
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

function draftToVariant(id: string, draft: LayoutDraft): LayoutVariant {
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
    strategy: draft.strategy ?? DEFAULT_STRATEGY,
    seed: draft.seed ?? DEFAULT_SEED
  };
}

function buildDraftFromVariant(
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

function findFreePlacement(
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

function MiniPreview({ draft }: { draft: LayoutDraft }) {
  const rect = draftBoundaryRect(draft);
  const pad = Math.max(2, Math.min(rect.w, rect.h) * 0.08);
  const viewBox = `${rect.x - pad} ${rect.y - pad} ${rect.w + pad * 2} ${rect.h + pad * 2}`;
  return (
    <svg viewBox={viewBox} className="fpPreview">
      <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} fill="rgba(31,157,139,0.06)" stroke="rgba(31,157,139,0.5)" strokeWidth={0.6} />
      {(draft.rooms ?? []).map((r) => {
        const style = ROOM_STYLES[r.type];
        return (
          <rect
            key={r.id}
            x={r.rect.x}
            y={r.rect.y}
            width={r.rect.w}
            height={r.rect.h}
            fill={style.fill}
            stroke={style.stroke}
            strokeWidth={0.4}
          />
        );
      })}
    </svg>
  );
}

function Modal({
  title,
  children,
  onClose
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="modalOverlay" role="presentation" onMouseDown={onClose}>
      <div className="modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modalHeader">
          <div className="modalTitle">{title}</div>
          <button className="ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function HomePage() {
  const dispatch = useAppDispatch();
  const { variants, activeVariantId, selectedRoomId } = useAppSelector((s) => s.layout);
  const [generateLayout, generateState] = useGenerateLayoutMutation();
  const [repairLayout, repairState] = useRepairLayoutMutation();

  const [view, setView] = useState<View>({ kind: "library" });
  const [saved, setSaved] = useState<SavedFloorplan[]>([]);

  const [autosave, setAutosave] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [addRoomOpen, setAddRoomOpen] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState<SavedFloorplan | null>(null);
  const [deleteText, setDeleteText] = useState("");
  const [deleteAck, setDeleteAck] = useState(false);

  const [currentName, setCurrentName] = useState("Untitled");
  const [constraints, setConstraints] = useState<LayoutConstraints>(DEFAULT_CONSTRAINTS);
  const [strategy, setStrategy] = useState<LayoutStrategy>(DEFAULT_STRATEGY);
  const [seed, setSeed] = useState(DEFAULT_SEED);

  const active = variants.find((v) => v.id === activeVariantId) ?? null;
  const selectedRoom = active?.rooms.find((r) => r.id === selectedRoomId) ?? null;

  const stats = useMemo(() => {
    if (!active) return null;
    const buildingW = active.boundaryRect.w;
    const buildingH = active.boundaryRect.h;
    const buildingArea = Math.max(1e-6, buildingW * buildingH);
    const roomsArea = active.rooms.reduce((acc, r) => acc + r.rect.w * r.rect.h, 0);
    const occupiedPct = (roomsArea / buildingArea) * 100;
    const counts: Record<RoomType, number> = { living: 0, kitchen: 0, bedroom: 0, bathroom: 0, study: 0 };
    for (const r of active.rooms) counts[r.type] += 1;
    return {
      buildingW,
      buildingH,
      buildingArea,
      roomsArea,
      occupiedPct,
      freePct: Math.max(0, 100 - occupiedPct),
      roomsCount: active.rooms.length,
      doorsCount: active.doors.length,
      counts
    };
  }, [active]);

  const viewportRef = useRef({ zoom: 1, pan: { x: 0, y: 0 } });
  const [viewport, setViewport] = useState(viewportRef.current);
  useEffect(() => {
    viewportRef.current = viewport;
  }, [viewport]);

  useEffect(() => {
    setSaved(loadFloorplans().sort((a, b) => b.updatedAt - a.updatedAt));
  }, []);

  const getActiveFromStore = () => {
    const state = store.getState().layout;
    return state.variants.find((v) => v.id === state.activeVariantId) ?? null;
  };

  const persistCurrent = async (override?: Partial<SavedFloorplan>) => {
    const activeNow = getActiveFromStore();
    if (!activeNow || view.kind !== "builder") return;

    const now = Date.now();
    const existing = saved.find((s) => s.id === view.floorplanId);
    const draft = buildDraftFromVariant(activeNow, constraints, strategy, seed);

    const next: SavedFloorplan = {
      id: view.floorplanId,
      name: override?.name ?? currentName,
      createdAt: override?.createdAt ?? existing?.createdAt ?? now,
      updatedAt: now,
      draft: override?.draft ?? draft
    };

    upsertFloorplan(next);
    setSaved(loadFloorplans().sort((a, b) => b.updatedAt - a.updatedAt));
  };

  const openFloorplan = async (fp: SavedFloorplan) => {
    dispatch(resetLayout());
    setView({ kind: "builder", floorplanId: fp.id });
    setCurrentName(fp.name);
    setConstraints(fp.draft.constraints ?? DEFAULT_CONSTRAINTS);
    setStrategy(fp.draft.strategy ?? DEFAULT_STRATEGY);
    setSeed(fp.draft.seed ?? DEFAULT_SEED);
    setViewport({ zoom: 1, pan: { x: 0, y: 0 } });
    setAddError(null);

    const variant = draftToVariant(fp.id, fp.draft);
    dispatch(setVariants({ variants: [variant], activeVariantId: fp.id }));
    dispatch(setSelectedRoom(null));

    if (!variant.rooms.length) return;
    try {
      const response = await repairLayout({ layout: buildDraftFromVariant(variant, fp.draft.constraints ?? DEFAULT_CONSTRAINTS, fp.draft.strategy ?? DEFAULT_STRATEGY, fp.draft.seed ?? DEFAULT_SEED) }).unwrap();
      const mergedRooms = mergeRoomProps(variant.rooms, response.layout.rooms, response.layout.boundaryRect);
      dispatch(replaceVariant({ variantId: fp.id, next: { ...response.layout, id: fp.id, rooms: mergedRooms } }));
    } catch {
      // ignore failures
    }
  };

  const closeDeleteModal = () => {
    setDeleteOpen(null);
    setDeleteText("");
    setDeleteAck(false);
  };

  const createNew = async (name: string, width: number, height: number) => {
    const now = Date.now();
    const id = uuidv4();
    const boundary = { points: [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }] };
    const draft: LayoutDraft = {
      rooms: [],
      boundary,
      boundaryRect: { x: 0, y: 0, w: width, h: height },
      obstacles: [],
      constraints: DEFAULT_CONSTRAINTS,
      strategy: DEFAULT_STRATEGY,
      seed: DEFAULT_SEED
    };
    const fp: SavedFloorplan = { id, name, createdAt: now, updatedAt: now, draft };
    upsertFloorplan(fp);
    setSaved(loadFloorplans().sort((a, b) => b.updatedAt - a.updatedAt));
    await openFloorplan(fp);
  };

  const recomputeDerived = async () => {
    const activeNow = getActiveFromStore();
    if (!activeNow || view.kind !== "builder") return;
    if (!activeNow.rooms.length) {
      if (autosave) await persistCurrent();
      return;
    }
    try {
      const response = await repairLayout({ layout: buildDraftFromVariant(activeNow, constraints, strategy, seed) }).unwrap();
      const mergedRooms = mergeRoomProps(activeNow.rooms, response.layout.rooms, response.layout.boundaryRect);
      dispatch(replaceVariant({ variantId: activeNow.id, next: { ...response.layout, id: activeNow.id, rooms: mergedRooms } }));
    } catch {
      // ignore
    } finally {
      if (autosave) await persistCurrent();
    }
  };

  const autoGenerateLayout = async () => {
    const activeNow = getActiveFromStore();
    if (!activeNow || view.kind !== "builder") return;
    if (!activeNow.rooms.length) return;

    const grid = Math.max(0.25, constraints.gridSize ?? 0.5);
    const room_specs = activeNow.rooms.map((r) => ({
      id: r.id,
      type: r.type,
      fixed: true,
      minWidth: snap(r.rect.w, grid),
      maxWidth: snap(r.rect.w, grid),
      minHeight: snap(r.rect.h, grid),
      maxHeight: snap(r.rect.h, grid),
      minArea: snap(r.rect.w, grid) * snap(r.rect.h, grid),
      maxArea: snap(r.rect.w, grid) * snap(r.rect.h, grid)
    }));

    const nextSeed = Math.floor((Date.now() + Math.random() * 1e9) % 1000000000);

    try {
      const response = await generateLayout({
        exterior_walls: activeNow.boundary,
        room_specs,
        obstacles: activeNow.obstacles ?? [],
        constraints: {
          ...constraints,
          compactness: Math.max(constraints.compactness ?? 0.5, 0.85),
          daylight: Math.min(constraints.daylight ?? 0.7, 0.35)
        },
        strategy: "grid",
        seed: nextSeed,
        variantCount: 4
      }).unwrap();

      const ranked = [...response.variants].sort((a, b) => (b.score.total ?? 0) - (a.score.total ?? 0));
      const pickFrom = ranked.slice(0, Math.min(3, ranked.length));
      const variant = pickFrom.length ? pickFrom[Math.floor(Math.random() * pickFrom.length)] : ranked[0];
      if (!variant) return;

      setSeed(nextSeed);
      const merged: LayoutVariant = {
        ...variant,
        id: activeNow.id,
        rooms: mergeRoomProps(activeNow.rooms, variant.rooms, variant.boundaryRect)
      };
      dispatch(replaceVariant({ variantId: activeNow.id, next: merged }));
      if (autosave) await persistCurrent();
    } catch {
      // ignore generate failures
    }
  };

  const handleAddRoom = async (payload: { type: RoomType; label?: string; w: number; h: number }) => {
    const activeNow = getActiveFromStore();
    if (!activeNow || view.kind !== "builder") return;
    const grid = Math.max(0.25, constraints.gridSize ?? 0.5);
    const w = Math.max(grid, snap(payload.w, grid));
    const h = Math.max(grid, snap(payload.h, grid));

    const pos = findFreePlacement(activeNow.boundaryRect, activeNow.rooms, activeNow.obstacles ?? [], { w, h }, grid);
    if (!pos) {
      setAddError("No hay espacio disponible para esa habitación en el terreno.");
      return;
    }

    const count = activeNow.rooms.filter((r) => r.type === payload.type).length;
    const autoLabel = `${baseLabel(payload.type)}${count > 0 ? ` ${count + 1}` : ""}`;
    const label = (payload.label ?? "").trim() || autoLabel;

    const room: Room = {
      id: uuidv4(),
      type: payload.type,
      rect: { x: pos.x, y: pos.y, w, h },
      label,
      meta: {
        baseBoundaryW: activeNow.boundaryRect.w,
        baseBoundaryH: activeNow.boundaryRect.h,
        baseRect: { x: pos.x, y: pos.y, w, h }
      }
    };

    setAddError(null);
    dispatch(addRoom({ variantId: activeNow.id, room }));
    if (!payload.label?.trim()) dispatch(renumberRoomLabels({ variantId: activeNow.id, type: payload.type }));
    await recomputeDerived();
  };

  const handleDeleteRoom = async (roomId: string) => {
    const activeNow = getActiveFromStore();
    if (!activeNow || view.kind !== "builder") return;
    const room = activeNow.rooms.find((r) => r.id === roomId);
    dispatch(removeRoom({ variantId: activeNow.id, roomId }));
    if (room) dispatch(renumberRoomLabels({ variantId: activeNow.id, type: room.type }));
    await recomputeDerived();
  };

  const topActions =
    view.kind === "builder" ? (
      <div className="topActions">
        <label className="check" style={{ marginRight: 6 } as CSSProperties}>
          <input type="checkbox" checked={autosave} onChange={(e) => setAutosave(e.target.checked)} />
          Autosave
        </label>
        <button className="ghost" onClick={() => persistCurrent()}>
          Save
        </button>
        <button
          className="ghost"
          onClick={() => {
            setView({ kind: "library" });
            dispatch(resetLayout());
          }}
        >
          Back
        </button>
      </div>
    ) : (
      <div className="topActions">
        <button className="primary" onClick={() => setCreateOpen(true)}>
          + Create New Floorplan
        </button>
      </div>
    );

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <div className="brand">Dream Studio</div>
          <div className="subtitle">
            {view.kind === "library" ? "Manage your saved floorplans or create a new one." : "Build your custom floorplan room-by-room."}
          </div>
        </div>
        {topActions}
      </header>

      {view.kind === "library" ? (
        <main className="libraryWrap">
          {saved.length ? (
            <div className="libraryGrid">
              {saved.map((fp) => (
                <div key={fp.id} className="fpCard">
                  <div className="fpCardPreview">
                    <MiniPreview draft={fp.draft} />
                  </div>
                  <div className="fpCardBody">
                    <div className="fpCardTitle">{fp.name}</div>
                    <div className="fpCardMeta">
                      {fp.draft.rooms.length} rooms · {Math.round(draftBoundaryRect(fp.draft).w)}×{Math.round(draftBoundaryRect(fp.draft).h)}
                    </div>
                    <div className="fpCardActions">
                      <button className="primary" onClick={() => openFloorplan(fp)}>
                        Open
                      </button>
                      <button
                        className="ghost"
                        onClick={() => {
                          setDeleteOpen(fp);
                          setDeleteText("");
                          setDeleteAck(false);
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="panel" style={{ maxWidth: 720, margin: "26px auto" }}>
              <div className="panelTitle">No floorplans yet</div>
              <p className="panelSubtext">Create a new floorplan by choosing a preset size or entering custom dimensions.</p>
              <button className="primary" onClick={() => setCreateOpen(true)}>
                + Create New Floorplan
              </button>
            </div>
          )}
        </main>
      ) : (
        <main className="appGrid">
          <section className="panel" style={{ "--delay": "0.05s" } as CSSProperties}>
            <div className="panelTitle">Terrain & Rooms</div>
            <p className="panelSubtext">Building size is fixed at creation time. Add rooms progressively; placement is overlap-safe.</p>

            <div className="sectionStack">
              <div className="section">
                <div className="sectionTitle">Floorplan</div>
                <label className="field">
                  <span>Name</span>
                  <input
                    value={currentName}
                    onChange={(e) => setCurrentName(e.target.value)}
                    onBlur={() => autosave && persistCurrent()}
                    placeholder="e.g. My Renovation"
                  />
                </label>
                <div className="fieldRow">
                  <label className="field small">
                    <span>Width (ft)</span>
                    <input
                      readOnly
                      value={active ? Math.round(active.boundaryRect.w).toString() : ""}
                      placeholder="—"
                    />
                  </label>
                  <label className="field small">
                    <span>Height (ft)</span>
                    <input
                      readOnly
                      value={active ? Math.round(active.boundaryRect.h).toString() : ""}
                      placeholder="—"
                    />
                  </label>
                </div>
                <div className="fieldRow">
                  <label className="field small">
                    <span>Grid (ft)</span>
                    <input
                      type="number"
                      min={0.25}
                      step={0.25}
                      value={constraints.gridSize ?? 0.5}
                      onChange={(e) => setConstraints((prev) => ({ ...prev, gridSize: Number(e.target.value) }))}
                    />
                  </label>
                </div>
              </div>

              <div className="section">
                <div className="sectionTitle">Rooms</div>
                <div className="btnRow">
                  <button className="primary" onClick={() => setAddRoomOpen(true)} disabled={!active}>
                    + Add Room
                  </button>
                  <button className="ghost" onClick={() => persistCurrent()} disabled={!active}>
                    Save
                  </button>
                </div>
                {addError ? <div className="note warning">{addError}</div> : null}
                <div className="divider" />
                {active?.rooms.length ? (
                  <div className="roomsScroll">
                    <div className="variantList">
                      {active.rooms.map((r) => (
                        <div key={r.id} className={r.id === selectedRoomId ? "variantItem active" : "variantItem"}>
                          <div className="variantHeader">
                            <div>
                              <div className="variantName">{r.label}</div>
                              <div className="variantMeta">
                                {r.type} · {r.rect.w.toFixed(1)}×{r.rect.h.toFixed(1)}
                              </div>
                            </div>
                          </div>
                          <div className="variantActions">
                            <button className="ghost" onClick={() => dispatch(setSelectedRoom(r.id))}>
                              Select
                            </button>
                            <button className="ghost" onClick={() => handleDeleteRoom(r.id)}>
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="small">Start by adding your first room.</div>
                )}
              </div>

              <div className="section">
                <div className="sectionTitle">Stats</div>
                {stats ? (
                  <>
                    <div className="scoreGrid">
                      <div>Building size</div><div>{stats.buildingW.toFixed(0)}×{stats.buildingH.toFixed(0)}</div>
                      <div>Building area</div><div>{Math.round(stats.buildingArea).toLocaleString()} sq ft</div>
                      <div>Rooms</div><div>{stats.roomsCount}</div>
                      <div>Doors</div><div>{stats.doorsCount}</div>
                      <div>Occupied</div><div>{stats.occupiedPct.toFixed(1)}%</div>
                      <div>Free</div><div>{stats.freePct.toFixed(1)}%</div>
                    </div>
                    <div className="divider" />
                    <div className="scoreGrid">
                      <div>Living</div><div>{stats.counts.living}</div>
                      <div>Kitchen</div><div>{stats.counts.kitchen}</div>
                      <div>Bedroom</div><div>{stats.counts.bedroom}</div>
                      <div>Bathroom</div><div>{stats.counts.bathroom}</div>
                      <div>Study</div><div>{stats.counts.study}</div>
                    </div>
                  </>
                ) : (
                  <div className="small">No stats yet.</div>
                )}
              </div>
            </div>
          </section>

          <section className="panel canvasPanel" style={{ "--delay": "0.1s" } as CSSProperties}>
            <div className="panelHeader">
              <div className="panelTitle" style={{ marginBottom: 0 } as CSSProperties}>Canvas</div>
              <div className="panelHeaderActions">
                <button className="ghost" onClick={() => persistCurrent()} disabled={!active}>
                  Save
                </button>
                <button
                  className="magic"
                  onClick={autoGenerateLayout}
                  disabled={!active || !active.rooms.length || generateState.isLoading}
                >
                  {generateState.isLoading ? "Generating..." : "Auto Generate Layout"}
                </button>
                <button className="circle" onClick={() => setAddRoomOpen(true)} disabled={!active} aria-label="Add room">
                  +
                </button>
              </div>
            </div>
            <div className="canvasToolbar">
              <button className="ghost" onClick={() => setViewport((p) => ({ ...p, zoom: clamp(p.zoom / 1.1, 0.45, 3.2) }))} aria-label="Zoom out">
                -
              </button>
              <div className="zoomValue">{Math.round(viewport.zoom * 100)}%</div>
              <button className="ghost" onClick={() => setViewport((p) => ({ ...p, zoom: clamp(p.zoom * 1.1, 0.45, 3.2) }))} aria-label="Zoom in">
                +
              </button>
              <button className="ghost" onClick={() => setViewport({ zoom: 1, pan: { x: 0, y: 0 } })}>
                Fit
              </button>
            </div>
            <div className="canvasWrap">
              <FloorPlanCanvas
                variant={active}
                selectedRoomId={selectedRoomId}
                gridSize={constraints.gridSize}
                viewport={viewport}
                onViewportChange={setViewport}
                onSelectRoom={(id) => dispatch(setSelectedRoom(id))}
                onEditCommit={recomputeDerived}
              />
            </div>
            <div className="canvasHint">Scroll no longer zooms; use pinch/ctrl+wheel or buttons. Drag doors along the boundary.</div>
          </section>

          <section className="panel" style={{ "--delay": "0.15s" } as CSSProperties}>
            <div className="panelTitle">Selected Room</div>
            {selectedRoom ? (
              <div className="sectionStack">
                <div className="section">
                  <label className="field">
                    <span>Label</span>
                    <input
                      value={selectedRoom.label}
                      onChange={(e) => {
                        if (!active) return;
                        dispatch(updateRoomLabel({ variantId: active.id, roomId: selectedRoom.id, label: e.target.value }));
                      }}
                      onBlur={() => autosave && persistCurrent()}
                    />
                  </label>
                  <div className="fieldRow">
                    <label className="field small">
                      <span>Width</span>
                      <input value={selectedRoom.rect.w.toFixed(1)} readOnly />
                    </label>
                    <label className="field small">
                      <span>Height</span>
                      <input value={selectedRoom.rect.h.toFixed(1)} readOnly />
                    </label>
                  </div>
                  <div className="btnRow">
                    <button className="ghost" onClick={() => handleDeleteRoom(selectedRoom.id)}>
                      Delete Room
                    </button>
                  </div>
                </div>
                <div className="small">Doors are recomputed from adjacency; drag exterior doors on the perimeter.</div>
              </div>
            ) : (
              <div className="small">Select a room to edit its label or delete it.</div>
            )}
          </section>
        </main>
      )}

      {createOpen ? (
        <CreateFloorplanModal
          onClose={() => setCreateOpen(false)}
          onCreate={async (name, w, h) => {
            setCreateOpen(false);
            await createNew(name, w, h);
          }}
        />
      ) : null}

      {addRoomOpen ? (
        <AddRoomModal
          grid={Math.max(0.25, constraints.gridSize ?? 0.5)}
          onClose={() => {
            setAddRoomOpen(false);
            setAddError(null);
          }}
          onAdd={async (payload) => {
            await handleAddRoom(payload);
            setAddRoomOpen(false);
          }}
        />
      ) : null}

      {deleteOpen ? (
        <Modal title="Delete floorplan" onClose={closeDeleteModal}>
          <div className="modalBody">
            <div className="note warning">
              This action is permanent. To confirm, type <strong>{deleteOpen.name}</strong> (or <strong>DELETE</strong>) and check the box.
            </div>
            <label className="field" style={{ marginTop: 12 } as CSSProperties}>
              <span>Confirmation</span>
              <input
                value={deleteText}
                onChange={(e) => setDeleteText(e.target.value)}
                placeholder="Type the floorplan name"
                autoFocus
              />
            </label>
            <label className="check" style={{ marginTop: 10 } as CSSProperties}>
              <input type="checkbox" checked={deleteAck} onChange={(e) => setDeleteAck(e.target.checked)} />
              I understand this cannot be undone
            </label>
            <div className="btnRow" style={{ justifyContent: "flex-end", marginTop: 12 } as CSSProperties}>
              <button className="ghost" onClick={closeDeleteModal}>
                Cancel
              </button>
              <button
                className="danger"
                onClick={() => {
                  const typed = deleteText.trim();
                  const ok = typed === deleteOpen.name.trim() || typed.toUpperCase() === "DELETE";
                  if (!ok || !deleteAck) return;
                  deleteFloorplan(deleteOpen.id);
                  setSaved(loadFloorplans().sort((a, b) => b.updatedAt - a.updatedAt));
                  closeDeleteModal();
                }}
                disabled={
                  !deleteAck ||
                  !(
                    deleteText.trim() === deleteOpen.name.trim() ||
                    deleteText.trim().toUpperCase() === "DELETE"
                  )
                }
              >
                Delete
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function CreateFloorplanModal({
  onClose,
  onCreate
}: {
  onClose: () => void;
  onCreate: (name: string, width: number, height: number) => void | Promise<void>;
}) {
  const [name, setName] = useState("Untitled");
  const [width, setWidth] = useState(PRESETS[2].width);
  const [height, setHeight] = useState(PRESETS[2].height);
  const [picked, setPicked] = useState(PRESETS[2].label);

  const area = useMemo(() => Math.max(1, width) * Math.max(1, height), [width, height]);

  return (
    <Modal title="Choose building size" onClose={onClose}>
      <div className="modalBody">
        <div className="modalSectionTitle">Preset sizes</div>
        <div className="presetGrid">
          {PRESETS.map((p) => {
            const active = picked === p.label;
            return (
              <button
                key={p.label}
                className={active ? "presetCard active" : "presetCard"}
                onClick={() => {
                  setPicked(p.label);
                  setWidth(p.width);
                  setHeight(p.height);
                }}
              >
                <div className="presetTitle">{p.label}</div>
                <div className="presetMeta">
                  {p.width}×{p.height} · {p.meta}
                </div>
              </button>
            );
          })}
        </div>

        <div className="divider" />

        <div className="modalSectionTitle">Custom size</div>
        <div className="fieldRow">
          <label className="field small">
            <span>Width (ft)</span>
            <input
              type="number"
              min={5}
              max={200}
              value={width}
              onChange={(e) => {
                setPicked("Custom");
                setWidth(Number(e.target.value));
              }}
            />
          </label>
          <label className="field small">
            <span>Height (ft)</span>
            <input
              type="number"
              min={5}
              max={200}
              value={height}
              onChange={(e) => {
                setPicked("Custom");
                setHeight(Number(e.target.value));
              }}
            />
          </label>
        </div>

        <label className="field" style={{ marginTop: 10 } as CSSProperties}>
          <span>Floorplan name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Large House Draft" />
        </label>

        <div className="modalSummary">
          <div>
            Building dimensions <strong>{Math.round(width)}×{Math.round(height)}</strong>
          </div>
          <div>
            Total area <strong>{Math.round(area).toLocaleString()} sq ft</strong>
          </div>
        </div>

        <div className="btnRow" style={{ justifyContent: "flex-end" } as CSSProperties}>
          <button className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" onClick={() => onCreate((name || "Untitled").trim(), clamp(width, 5, 200), clamp(height, 5, 200))}>
            Continue to builder
          </button>
        </div>
      </div>
    </Modal>
  );
}

function AddRoomModal({
  grid,
  onClose,
  onAdd
}: {
  grid: number;
  onClose: () => void;
  onAdd: (payload: { type: RoomType; label?: string; w: number; h: number }) => void | Promise<void>;
}) {
  const [type, setType] = useState<RoomType>("bedroom");
  const [label, setLabel] = useState("");
  const [w, setW] = useState(10);
  const [h, setH] = useState(10);

  const area = useMemo(() => Math.max(0, w) * Math.max(0, h), [w, h]);

  return (
    <Modal title="Add new room" onClose={onClose}>
      <div className="modalBody">
        <label className="field">
          <span>Room type</span>
          <select value={type} onChange={(e) => setType(e.target.value as RoomType)}>
            <option value="living">Living</option>
            <option value="kitchen">Kitchen</option>
            <option value="bedroom">Bedroom</option>
            <option value="bathroom">Bathroom</option>
            <option value="study">Study</option>
          </select>
        </label>

        <label className="field" style={{ marginTop: 10 } as CSSProperties}>
          <span>Room name (optional)</span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={`e.g. ${baseLabel(type)}`} />
        </label>

        <div className="fieldRow">
          <label className="field small">
            <span>Width (ft)</span>
            <input type="number" min={grid} step={grid} value={w} onChange={(e) => setW(Number(e.target.value))} />
          </label>
          <label className="field small">
            <span>Height (ft)</span>
            <input type="number" min={grid} step={grid} value={h} onChange={(e) => setH(Number(e.target.value))} />
          </label>
        </div>

        <div className="modalSummary">
          <div>Area: {area.toFixed(1)} sq ft</div>
          <div>Grid: {grid.toFixed(2)} ft</div>
        </div>

        <div className="btnRow" style={{ justifyContent: "flex-end" } as CSSProperties}>
          <button className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" onClick={() => onAdd({ type, label, w, h })}>
            Add room
          </button>
        </div>
      </div>
    </Modal>
  );
}
