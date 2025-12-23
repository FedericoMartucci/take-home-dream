"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import type { LayoutConstraints, LayoutDraft, LayoutStrategy, LayoutVariant, Room, RoomType } from "@dream/shared";
import { store, useAppDispatch, useAppSelector } from "../store/store";
import { addRoom, removeRoom, renumberRoomLabels, replaceVariant, resetLayout, setSelectedRoom, setVariants, updateRoomLabel } from "../store/layoutSlice";
import { useGenerateLayoutMutation, useRepairLayoutMutation } from "../store/layoutApi";
import type { SavedFloorplan } from "../lib/floorplansStorage";
import { useSavedFloorplans } from "./useSavedFloorplans";
import { baseLabel, buildDraftFromVariant, clamp, draftToVariant, findFreePlacement, mergeDoorProps, mergeRoomProps, snap } from "../lib/layoutModel";

export type View = { kind: "library" } | { kind: "builder"; floorplanId: string };

export const DEFAULT_CONSTRAINTS: LayoutConstraints = {
  privacy: 0.6,
  circulation: 0.55,
  compactness: 0.5,
  daylight: 0.7,
  gridSize: 0.5
};

export const DEFAULT_STRATEGY: LayoutStrategy = "hybrid";
export const DEFAULT_SEED = 1337;

export function useFloorplanApp() {
  const dispatch = useAppDispatch();
  const { variants, activeVariantId, selectedRoomId } = useAppSelector((s) => s.layout);
  const [generateLayout, generateState] = useGenerateLayoutMutation();
  const [repairLayout] = useRepairLayoutMutation();
  const { saved, upsert, remove, refresh } = useSavedFloorplans();

  const [view, setView] = useState<View>({ kind: "library" });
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

    upsert(next);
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

    const variant = draftToVariant(fp.id, fp.draft, { constraints: DEFAULT_CONSTRAINTS, strategy: DEFAULT_STRATEGY, seed: DEFAULT_SEED });
    dispatch(setVariants({ variants: [variant], activeVariantId: fp.id }));
    dispatch(setSelectedRoom(null));

    if (!variant.rooms.length) return;
    try {
      const response = await repairLayout({
        layout: buildDraftFromVariant(variant, fp.draft.constraints ?? DEFAULT_CONSTRAINTS, fp.draft.strategy ?? DEFAULT_STRATEGY, fp.draft.seed ?? DEFAULT_SEED)
      }).unwrap();

      const mergedRooms = mergeRoomProps(variant.rooms, response.layout.rooms, response.layout.boundaryRect);
      const mergedDoors = mergeDoorProps(variant.doors, response.layout.doors, response.layout.walls);
      dispatch(replaceVariant({ variantId: fp.id, next: { ...response.layout, id: fp.id, rooms: mergedRooms, doors: mergedDoors } }));
    } catch {
      // ignore failures
    }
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
    upsert(fp);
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
      const mergedDoors = mergeDoorProps(activeNow.doors, response.layout.doors, response.layout.walls);
      dispatch(replaceVariant({ variantId: activeNow.id, next: { ...response.layout, id: activeNow.id, rooms: mergedRooms, doors: mergedDoors } }));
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
        rooms: mergeRoomProps(activeNow.rooms, variant.rooms, variant.boundaryRect),
        doors: mergeDoorProps(activeNow.doors, variant.doors, variant.walls)
      };
      dispatch(replaceVariant({ variantId: activeNow.id, next: merged }));
      if (autosave) await persistCurrent();
    } catch {
      // ignore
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

  const requestDeleteFloorplan = (fp: SavedFloorplan) => {
    setDeleteOpen(fp);
    setDeleteText("");
    setDeleteAck(false);
  };

  const closeDeleteModal = () => {
    setDeleteOpen(null);
    setDeleteText("");
    setDeleteAck(false);
  };

  const confirmDeleteFloorplan = () => {
    if (!deleteOpen) return;
    const typed = deleteText.trim();
    const ok = typed === deleteOpen.name.trim() || typed.toUpperCase() === "DELETE";
    if (!ok || !deleteAck) return;
    remove(deleteOpen.id);
    closeDeleteModal();
  };

  const updateSelectedLabel = (value: string) => {
    if (!active || !selectedRoom) return;
    dispatch(updateRoomLabel({ variantId: active.id, roomId: selectedRoom.id, label: value }));
    if (autosave) persistCurrent();
  };

  return {
    view,
    setView,
    autosave,
    setAutosave,
    createOpen,
    setCreateOpen,
    addRoomOpen,
    setAddRoomOpen,
    addError,
    setAddError,
    deleteOpen,
    deleteText,
    deleteAck,
    setDeleteText,
    setDeleteAck,
    closeDeleteModal,
    confirmDeleteFloorplan,
    requestDeleteFloorplan,
    currentName,
    setCurrentName,
    constraints,
    setConstraints,
    strategy,
    setStrategy,
    seed,
    setSeed,
    viewport,
    setViewport,
    saved,
    refreshSaved: refresh,
    active,
    selectedRoom,
    selectedRoomId,
    stats,
    generateState,
    openFloorplan,
    createNew,
    persistCurrent,
    recomputeDerived,
    autoGenerateLayout,
    handleAddRoom,
    handleDeleteRoom,
    updateSelectedLabel,
    resetToLibrary: () => {
      setView({ kind: "library" });
      dispatch(resetLayout());
    },
    selectRoom: (id: string | null) => dispatch(setSelectedRoom(id))
  };
}

