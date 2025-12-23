import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import type { LayoutVariant, Room, RoomType } from "@dream/shared";
import { layoutApi } from "./layoutApi";

function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value));
}

function scaleForBoundary(current: number, base: number): number {
  if (base <= 1e-6) return 1;
  return Math.min(1, current / base);
}

type LayoutState = {
  variants: LayoutVariant[];
  activeVariantId: string | null;
  compareVariantId: string | null;
  selectedRoomId: string | null;
};

const initialState: LayoutState = {
  variants: [],
  activeVariantId: null,
  compareVariantId: null,
  selectedRoomId: null
};

export const layoutSlice = createSlice({
  name: "layout",
  initialState,
  reducers: {
    setVariants(state, action: PayloadAction<{ variants: LayoutVariant[]; activeVariantId?: string | null }>) {
      state.variants = action.payload.variants;
      state.activeVariantId = action.payload.activeVariantId ?? action.payload.variants[0]?.id ?? null;
      state.compareVariantId = null;
      state.selectedRoomId = null;
    },
    resetLayout(state) {
      state.variants = [];
      state.activeVariantId = null;
      state.compareVariantId = null;
      state.selectedRoomId = null;
    },
    setActiveVariant(state, action: PayloadAction<string>) {
      state.activeVariantId = action.payload;
      state.selectedRoomId = null;
    },
    setCompareVariant(state, action: PayloadAction<string | null>) {
      state.compareVariantId = action.payload;
    },
    setSelectedRoom(state, action: PayloadAction<string | null>) {
      state.selectedRoomId = action.payload;
    },
    updateDoor(state, action: PayloadAction<{ variantId: string; doorId: string; t: number }>) {
      const { variantId, doorId, t } = action.payload;
      const v = state.variants.find((x) => x.id === variantId);
      if (!v) return;
      const d = v.doors.find((x) => x.id === doorId);
      if (!d) return;
      d.t = Math.max(0, Math.min(1, t));
    },
    moveDoor(state, action: PayloadAction<{ variantId: string; doorId: string; wallId: string; t: number }>) {
      const { variantId, doorId, wallId, t } = action.payload;
      const v = state.variants.find((x) => x.id === variantId);
      if (!v) return;
      const d = v.doors.find((x) => x.id === doorId);
      if (!d) return;
      d.wallId = wallId;
      d.t = Math.max(0, Math.min(1, t));
    },
    updateRoomRect(
      state,
      action: PayloadAction<{ variantId: string; roomId: string; rect: { x: number; y: number; w: number; h: number } }>
    ) {
      const { variantId, roomId, rect } = action.payload;
      const v = state.variants.find((x) => x.id === variantId);
      if (!v) return;
      const r = v.rooms.find((x) => x.id === roomId);
      if (!r) return;
      r.rect = { ...r.rect, ...rect };

      const bw = v.boundaryRect.w || 1;
      const bh = v.boundaryRect.h || 1;
      if (!r.meta) {
        r.meta = { baseBoundaryW: bw, baseBoundaryH: bh, baseRect: { ...r.rect } };
        return;
      }

      const sx = scaleForBoundary(bw, r.meta.baseBoundaryW);
      const sy = scaleForBoundary(bh, r.meta.baseBoundaryH);
      const invX = sx <= 1e-6 ? 1 : 1 / sx;
      const invY = sy <= 1e-6 ? 1 : 1 / sy;
      r.meta.baseRect = {
        x: r.rect.x * invX,
        y: r.rect.y * invY,
        w: r.rect.w * invX,
        h: r.rect.h * invY
      };
    },
    addRoom(state, action: PayloadAction<{ variantId: string; room: Room }>) {
      const { variantId, room } = action.payload;
      const v = state.variants.find((x) => x.id === variantId);
      if (!v) return;
      if (!room.meta) {
        room.meta = { baseBoundaryW: v.boundaryRect.w, baseBoundaryH: v.boundaryRect.h, baseRect: { ...room.rect } };
      }
      v.rooms.push(room);
      state.selectedRoomId = room.id;
    },
    removeRoom(state, action: PayloadAction<{ variantId: string; roomId: string }>) {
      const { variantId, roomId } = action.payload;
      const v = state.variants.find((x) => x.id === variantId);
      if (!v) return;
      v.rooms = v.rooms.filter((r) => r.id !== roomId);
      v.doors = v.doors.filter((d) => d.roomAId !== roomId && d.roomBId !== roomId);
      if (state.selectedRoomId === roomId) state.selectedRoomId = null;
    },
    updateRoomLabel(state, action: PayloadAction<{ variantId: string; roomId: string; label: string }>) {
      const { variantId, roomId, label } = action.payload;
      const v = state.variants.find((x) => x.id === variantId);
      if (!v) return;
      const r = v.rooms.find((x) => x.id === roomId);
      if (!r) return;
      r.label = label;
    },
    setBoundarySize(state, action: PayloadAction<{ variantId: string; width: number; height: number }>) {
      const { variantId, width, height } = action.payload;
      const v = state.variants.find((x) => x.id === variantId);
      if (!v) return;
      const w = Math.max(1, width);
      const h = Math.max(1, height);
      v.boundary = { points: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }] };
      v.boundaryRect = { x: 0, y: 0, w, h };

      // Clamp rooms to boundary; their meta scaling is handled by callers.
      for (const r of v.rooms) {
        const maxX = v.boundaryRect.x + v.boundaryRect.w - r.rect.w;
        const maxY = v.boundaryRect.y + v.boundaryRect.h - r.rect.h;
        r.rect = {
          ...r.rect,
          x: clamp(r.rect.x, v.boundaryRect.x, maxX),
          y: clamp(r.rect.y, v.boundaryRect.y, maxY)
        };
      }
    },
    renumberRoomLabels(state, action: PayloadAction<{ variantId: string; type: RoomType }>) {
      const { variantId, type } = action.payload;
      const v = state.variants.find((x) => x.id === variantId);
      if (!v) return;
      const base: Record<RoomType, string> = {
        living: "Living / Dining",
        kitchen: "Kitchen",
        bedroom: "Bedroom",
        bathroom: "Bathroom",
        study: "Study"
      };
      const rooms = v.rooms.filter((r) => r.type === type);
      rooms.forEach((r, idx) => {
        r.label = `${base[type]}${idx > 0 ? ` ${idx + 1}` : ""}`;
      });
    },
    replaceVariant(state, action: PayloadAction<{ variantId: string; next: LayoutVariant }>) {
      const { variantId, next } = action.payload;
      const idx = state.variants.findIndex((x) => x.id === variantId);
      if (idx === -1) return;
      state.variants[idx] = { ...next, id: variantId };
    },
    setVariantScore(state, action: PayloadAction<{ variantId: string; score: LayoutVariant["score"] }>) {
      const { variantId, score } = action.payload;
      const v = state.variants.find((x) => x.id === variantId);
      if (!v) return;
      v.score = score;
    },
    setVariantViolations(state, action: PayloadAction<{ variantId: string; violations: LayoutVariant["violations"] }>) {
      const { variantId, violations } = action.payload;
      const v = state.variants.find((x) => x.id === variantId);
      if (!v) return;
      v.violations = violations;
    }
  },
  extraReducers: (builder) => {
    builder.addMatcher(layoutApi.endpoints.generateLayout.matchFulfilled, (state, action) => {
      state.variants = action.payload.variants;
      state.activeVariantId = action.payload.variants[0]?.id ?? null;
      state.compareVariantId = null;
      state.selectedRoomId = null;
    });
  }
});

export const {
  setVariants,
  resetLayout,
  setActiveVariant,
  setCompareVariant,
  setSelectedRoom,
  updateDoor,
  moveDoor,
  updateRoomRect,
  addRoom,
  removeRoom,
  updateRoomLabel,
  setBoundarySize,
  renumberRoomLabels,
  replaceVariant,
  setVariantScore,
  setVariantViolations
} = layoutSlice.actions;
