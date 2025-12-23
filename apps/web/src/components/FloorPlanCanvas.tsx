"use client";

import type { LayoutVariant, RoomType, Wall } from "@dream/shared";
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from "react";
import { useMemo, useRef, useState } from "react";
import { useAppDispatch } from "../store/store";
import { rectIntersects } from "@dream/shared";
import { moveDoor, updateDoor, updateRoomRect } from "../store/layoutSlice";

type DragState =
  | { kind: "door"; doorId: string; wallId: string }
  | { kind: "room"; roomId: string; offset: { x: number; y: number } }
  | { kind: "resize"; roomId: string; origin: { x: number; y: number } }
  | { kind: "pan"; start: { x: number; y: number }; panStart: { x: number; y: number } };

type Viewport = {
  zoom: number;
  pan: { x: number; y: number };
};

type FloorPlanCanvasProps = {
  variant: LayoutVariant | null;
  compareVariant?: LayoutVariant | null;
  selectedRoomId?: string | null;
  gridSize?: number;
  viewport?: Viewport;
  onViewportChange?: (next: Viewport) => void;
  panMode?: boolean;
  onSelectRoom?: (roomId: string | null) => void;
  onEditStart?: () => void;
  onEditCommit?: () => void;
};

const ROOM_STYLES: Record<RoomType, { fill: string; stroke: string }> = {
  living: { fill: "rgba(46,196,182,0.18)", stroke: "rgba(46,196,182,0.8)" },
  kitchen: { fill: "rgba(242,165,65,0.18)", stroke: "rgba(242,165,65,0.9)" },
  bedroom: { fill: "rgba(58,134,255,0.16)", stroke: "rgba(58,134,255,0.8)" },
  bathroom: { fill: "rgba(255,107,107,0.16)", stroke: "rgba(255,107,107,0.85)" },
  study: { fill: "rgba(138,201,38,0.18)", stroke: "rgba(138,201,38,0.8)" }
};

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function wallLength(w: Wall) {
  return Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function snap(value: number, grid: number) {
  if (!grid) return value;
  return Math.round(value / grid) * grid;
}

function doorSegment(w: Wall, d: { t: number; width: number }) {
  const len = wallLength(w) || 1;
  const cx = lerp(w.a.x, w.b.x, d.t);
  const cy = lerp(w.a.y, w.b.y, d.t);

  const dx = (w.b.x - w.a.x) / len;
  const dy = (w.b.y - w.a.y) / len;

  const half = d.width / 2;
  const ax = cx - dx * half;
  const ay = cy - dy * half;
  const bx = cx + dx * half;
  const by = cy + dy * half;

  return { ax, ay, bx, by, cx, cy, dx, dy };
}

export function FloorPlanCanvas({
  variant,
  compareVariant,
  selectedRoomId,
  gridSize = 0.5,
  viewport,
  onViewportChange,
  panMode = false,
  onSelectRoom,
  onEditStart,
  onEditCommit
}: FloorPlanCanvasProps) {
  const fallbackBoundary = useMemo(() => ({ x: 0, y: 0, w: 25, h: 25 }), []);
  const dispatch = useAppDispatch();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const initialRectRef = useRef<{ roomId: string; rect: { x: number; y: number; w: number; h: number } } | null>(
    null
  );

  const boundaryRect = variant?.boundaryRect ?? fallbackBoundary;
  const gridStep = Math.max(0.25, gridSize || 0.5);
  const majorStep = gridStep * 5;
  const zoom = viewport?.zoom ?? 1;
  const pan = viewport?.pan ?? { x: 0, y: 0 };

  const bounds = useMemo(() => {
    if (!variant) return { minX: 0, minY: 0, maxX: 25, maxY: 25 };
    const pad = Math.max(1.2, Math.min(boundaryRect.w, boundaryRect.h) * 0.12);
    return {
      minX: boundaryRect.x - pad,
      minY: boundaryRect.y - pad,
      maxX: boundaryRect.x + boundaryRect.w + pad,
      maxY: boundaryRect.y + boundaryRect.h + pad
    };
  }, [variant, boundaryRect]);

  const boundsSize = useMemo(() => {
    return {
      width: bounds.maxX - bounds.minX,
      height: bounds.maxY - bounds.minY
    };
  }, [bounds]);

  const wallById = useMemo(() => {
    const m = new Map<string, Wall>();
    if (!variant) return m;
    for (const w of variant.walls) m.set(w.id, w);
    return m;
  }, [variant]);

  const violationRooms = useMemo(() => {
    const set = new Set<string>();
    if (!variant?.violations) return set;
    for (const v of variant.violations) {
      for (const id of v.roomIds ?? []) set.add(id);
    }
    return set;
  }, [variant]);

  const boundaryPoints = useMemo(() => {
    if (!variant) return null;
    if ("points" in variant.boundary) return variant.boundary.points;
    return null;
  }, [variant]);

  const boundarySegments = useMemo(() => {
    if (!variant) return [];
    if ("segments" in variant.boundary) return variant.boundary.segments;
    return [];
  }, [variant]);

  const isPlacementValid = useMemo(() => {
    return (roomId: string, rect: { x: number; y: number; w: number; h: number }) => {
      if (!variant) return false;
      if (
        rect.x < boundaryRect.x - 1e-6 ||
        rect.y < boundaryRect.y - 1e-6 ||
        rect.x + rect.w > boundaryRect.x + boundaryRect.w + 1e-6 ||
        rect.y + rect.h > boundaryRect.y + boundaryRect.h + 1e-6
      ) {
        return false;
      }

      for (const other of variant.rooms) {
        if (other.id === roomId) continue;
        if (rectIntersects(rect, other.rect)) return false;
      }

      for (const obs of variant.obstacles ?? []) {
        if (rectIntersects(rect, obs.rect)) return false;
      }

      return true;
    };
  }, [variant, boundaryRect]);

  function clampPan(nextPan: { x: number; y: number }, nextZoom: number) {
    const viewW = boundsSize.width / nextZoom;
    const viewH = boundsSize.height / nextZoom;
    const maxPanX = Math.max(0, boundsSize.width - viewW);
    const maxPanY = Math.max(0, boundsSize.height - viewH);
    return {
      x: clamp(nextPan.x, 0, maxPanX),
      y: clamp(nextPan.y, 0, maxPanY)
    };
  }

  function clientToModel(evt: ReactPointerEvent) {
    const svg = svgRef.current;
    if (!svg) return null;
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const inv = ctm.inverse();
    const p = pt.matrixTransform(inv);
    return { x: p.x, y: p.y };
  }

  function handleWheel(evt: ReactWheelEvent) {
    if (!variant || !onViewportChange) return;
    // Only zoom with pinch/ctrl/cmd to avoid hijacking page scroll.
    if (!evt.ctrlKey && !evt.metaKey) return;
    evt.preventDefault();
    const delta = evt.deltaY;
    const factor = delta > 0 ? 0.9 : 1.1;
    const nextZoom = clamp(zoom * factor, 0.45, 3.2);
    const p = clientToModel(evt as unknown as ReactPointerEvent);
    if (!p) return;

    const viewW = boundsSize.width / zoom;
    const viewH = boundsSize.height / zoom;
    const viewX = bounds.minX + pan.x;
    const viewY = bounds.minY + pan.y;
    const relX = (p.x - viewX) / viewW;
    const relY = (p.y - viewY) / viewH;

    const nextViewW = boundsSize.width / nextZoom;
    const nextViewH = boundsSize.height / nextZoom;
    const nextViewX = p.x - relX * nextViewW;
    const nextViewY = p.y - relY * nextViewH;
    const nextPanRaw = { x: nextViewX - bounds.minX, y: nextViewY - bounds.minY };
    const nextPan = clampPan(nextPanRaw, nextZoom);

    onViewportChange({ zoom: nextZoom, pan: nextPan });
  }

  function onPointerMove(evt: ReactPointerEvent) {
    if (!variant || !drag) return;
    evt.preventDefault();
    const p = clientToModel(evt);
    if (!p) return;

    if (drag.kind === "door") {
      const door = variant.doors.find((d) => d.id === drag.doorId);
      if (!door) return;

      const candidates = door.roomBId
        ? [wallById.get(drag.wallId)].filter(Boolean) as Wall[]
        : variant.walls.filter((w) => w.kind === "exterior");

      if (!candidates.length) return;

      let best: { wall: Wall; t: number; dist: number } | null = null;
      for (const w of candidates) {
        const len = wallLength(w) || 1;
        const dx = (w.b.x - w.a.x) / len;
        const dy = (w.b.y - w.a.y) / len;

        const vx = p.x - w.a.x;
        const vy = p.y - w.a.y;
        const proj = vx * dx + vy * dy;
        const unclampedT = proj / len;
        const t0 = Math.max(0, Math.min(1, unclampedT));
        const px = w.a.x + (w.b.x - w.a.x) * t0;
        const py = w.a.y + (w.b.y - w.a.y) * t0;
        const dist = Math.hypot(p.x - px, p.y - py);
        if (!best || dist < best.dist) best = { wall: w, t: t0, dist };
      }

      if (!best) return;
      const len = wallLength(best.wall) || 1;
      const half = (door.width ?? 1) / 2;
      const minT = Math.min(0.5, half / len);
      const t = Math.max(minT, Math.min(1 - minT, best.t));

      if (best.wall.id !== door.wallId) {
        dispatch(moveDoor({ variantId: variant.id, doorId: door.id, wallId: best.wall.id, t }));
      } else {
        dispatch(updateDoor({ variantId: variant.id, doorId: door.id, t }));
      }
      return;
    }

    if (drag.kind === "pan") {
      if (!onViewportChange) return;
      const deltaX = p.x - drag.start.x;
      const deltaY = p.y - drag.start.y;
      const nextPan = clampPan(
        { x: drag.panStart.x - deltaX, y: drag.panStart.y - deltaY },
        zoom
      );
      onViewportChange({ zoom, pan: nextPan });
      return;
    }

    const room = variant.rooms.find((r) => r.id === drag.roomId);
    if (!room) return;

    if (drag.kind === "resize") {
      const maxW = boundaryRect.x + boundaryRect.w - drag.origin.x;
      const maxH = boundaryRect.y + boundaryRect.h - drag.origin.y;
      const minSize = Math.max(gridStep * 2, 0.6);
      const nextW = clamp(snap(p.x - drag.origin.x, gridStep), minSize, maxW);
      const nextH = clamp(snap(p.y - drag.origin.y, gridStep), minSize, maxH);
      const candidate = { x: drag.origin.x, y: drag.origin.y, w: nextW, h: nextH };
      dispatch(updateRoomRect({ variantId: variant.id, roomId: room.id, rect: candidate }));
      return;
    }

    const maxX = boundaryRect.x + boundaryRect.w - room.rect.w;
    const maxY = boundaryRect.y + boundaryRect.h - room.rect.h;

    const nextX = clamp(snap(p.x - drag.offset.x, gridStep), boundaryRect.x, maxX);
    const nextY = clamp(snap(p.y - drag.offset.y, gridStep), boundaryRect.y, maxY);

    const candidate = { x: nextX, y: nextY, w: room.rect.w, h: room.rect.h };
    dispatch(updateRoomRect({ variantId: variant.id, roomId: room.id, rect: candidate }));
  }

  function onPointerUp(evt?: ReactPointerEvent) {
    let shouldCommit = Boolean(drag && drag.kind !== "pan" && drag.kind !== "door");

    if (variant && drag && (drag.kind === "room" || drag.kind === "resize")) {
      const roomId = drag.roomId;
      const room = variant.rooms.find((r) => r.id === roomId);
      if (room && !isPlacementValid(roomId, room.rect) && initialRectRef.current?.roomId === roomId) {
        dispatch(updateRoomRect({ variantId: variant.id, roomId, rect: initialRectRef.current.rect }));
        shouldCommit = false;
      }
    }

    if (shouldCommit) onEditCommit?.();
    if (svgRef.current && evt) {
      try {
        svgRef.current.releasePointerCapture(evt.pointerId);
      } catch {
        // ignore
      }
    }
    setDrag(null);
    initialRectRef.current = null;
  }

  if (!variant) {
    return <div className="small">Generating...</div>;
  }

  const viewW = boundsSize.width / zoom;
  const viewH = boundsSize.height / zoom;
  const clampedPan = clampPan(pan, zoom);
  const viewX = bounds.minX + clampedPan.x;
  const viewY = bounds.minY + clampedPan.y;

  return (
    <svg
      ref={svgRef}
      viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
      className="canvas"
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={handleWheel}
      onPointerDown={(evt) => {
        if (!variant || !onViewportChange) {
          if (evt.target === svgRef.current) onSelectRoom?.(null);
          return;
        }
        const p = clientToModel(evt);
        if (!p) return;
        if (evt.target === svgRef.current) {
          onSelectRoom?.(null);
          if (panMode) {
            svgRef.current?.setPointerCapture(evt.pointerId);
            setDrag({ kind: "pan", start: p, panStart: { ...pan } });
          }
        }
      }}
    >
      <defs>
        <pattern id="gridMinor" width={gridStep} height={gridStep} patternUnits="userSpaceOnUse">
          <path d={`M ${gridStep} 0 L 0 0 0 ${gridStep}`} fill="none" stroke="rgba(15,23,42,0.08)" strokeWidth={0.04} />
        </pattern>
        <pattern id="gridMajor" width={majorStep} height={majorStep} patternUnits="userSpaceOnUse">
          <path d={`M ${majorStep} 0 L 0 0 0 ${majorStep}`} fill="none" stroke="rgba(15,23,42,0.12)" strokeWidth={0.08} />
        </pattern>
        <pattern id="hatch" width="0.6" height="0.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="0.6" stroke="rgba(231,111,81,0.35)" strokeWidth="0.12" />
        </pattern>
        <filter id="roomGlow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="0.15" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <rect
        x={bounds.minX}
        y={bounds.minY}
        width={bounds.maxX - bounds.minX}
        height={bounds.maxY - bounds.minY}
        fill="url(#gridMajor)"
      />
      <rect
        x={bounds.minX}
        y={bounds.minY}
        width={bounds.maxX - bounds.minX}
        height={bounds.maxY - bounds.minY}
        fill="url(#gridMinor)"
      />

      {boundaryPoints ? (
        <polygon
          points={boundaryPoints.map((p) => `${p.x},${p.y}`).join(" ")}
          fill="rgba(31,157,139,0.06)"
          stroke="rgba(31,157,139,0.5)"
          strokeWidth={0.18}
        />
      ) : (
        <rect
          x={boundaryRect.x}
          y={boundaryRect.y}
          width={boundaryRect.w}
          height={boundaryRect.h}
          fill="rgba(31,157,139,0.06)"
          stroke="rgba(31,157,139,0.5)"
          strokeWidth={0.18}
        />
      )}

      {boundarySegments.map((seg, idx) => (
        <line
          key={`seg-${idx}`}
          x1={seg.a.x}
          y1={seg.a.y}
          x2={seg.b.x}
          y2={seg.b.y}
          stroke="rgba(31,157,139,0.6)"
          strokeWidth={0.18}
        />
      ))}

      {compareVariant?.rooms.map((r) => (
        <rect
          key={`compare-${r.id}`}
          x={r.rect.x}
          y={r.rect.y}
          width={r.rect.w}
          height={r.rect.h}
          fill="none"
          stroke="rgba(45,55,72,0.35)"
          strokeDasharray="0.35 0.25"
          strokeWidth={0.08}
        />
      ))}

      {variant.rooms.map((r) => {
        const style = ROOM_STYLES[r.type];
        const isSelected = selectedRoomId === r.id;
        const isViolation = violationRooms.has(r.id);
        const stroke = isViolation ? "rgba(230,57,70,0.9)" : style.stroke;
        const fill = isViolation ? "rgba(230,57,70,0.12)" : style.fill;
        return (
          <g key={r.id}>
            <rect
              x={r.rect.x}
              y={r.rect.y}
              width={r.rect.w}
              height={r.rect.h}
              fill={fill}
              stroke={stroke}
              strokeWidth={isSelected ? 0.18 : 0.12}
              filter={isSelected ? "url(#roomGlow)" : undefined}
              style={{ cursor: "grab" }}
              onPointerDown={(e) => {
                e.preventDefault();
                svgRef.current?.setPointerCapture(e.pointerId);
                onSelectRoom?.(r.id);
                onEditStart?.();
                const p = clientToModel(e);
                if (!p) return;
                initialRectRef.current = { roomId: r.id, rect: { ...r.rect } };
                setDrag({
                  kind: "room",
                  roomId: r.id,
                  offset: { x: p.x - r.rect.x, y: p.y - r.rect.y }
                });
              }}
            />
            <text x={r.rect.x + 0.35} y={r.rect.y + 0.85} fontSize={0.75} fill="rgba(20,30,35,0.9)">
              {r.label}
            </text>
            {r.rect.w > 2.2 && r.rect.h > 1.2 ? (
              <text x={r.rect.x + 0.35} y={r.rect.y + 1.6} fontSize={0.55} fill="rgba(20,30,35,0.6)">
                {r.rect.w.toFixed(1)} x {r.rect.h.toFixed(1)}
              </text>
            ) : null}
            {isSelected ? (
              <circle
                cx={r.rect.x + r.rect.w}
                cy={r.rect.y + r.rect.h}
                r={0.22}
                fill="rgba(31,157,139,0.7)"
                stroke="rgba(15,23,42,0.4)"
                strokeWidth={0.08}
                style={{ cursor: "nwse-resize" }}
                onPointerDown={(e) => {
                  e.preventDefault();
                  svgRef.current?.setPointerCapture(e.pointerId);
                  onEditStart?.();
                  initialRectRef.current = { roomId: r.id, rect: { ...r.rect } };
                  setDrag({ kind: "resize", roomId: r.id, origin: { x: r.rect.x, y: r.rect.y } });
                }}
              />
            ) : null}
          </g>
        );
      })}

      {variant.obstacles?.map((o) => (
        <g key={`obs-${o.id}`}>
          <rect
            x={o.rect.x}
            y={o.rect.y}
            width={o.rect.w}
            height={o.rect.h}
            fill="url(#hatch)"
            stroke="rgba(231,111,81,0.6)"
            strokeWidth={0.14}
          />
          <text x={o.rect.x + 0.2} y={o.rect.y + 0.8} fontSize={0.55} fill="rgba(231,111,81,0.9)">
            {o.kind ?? "obstacle"}
          </text>
        </g>
      ))}

      {variant.walls.map((w) => (
        <line
          key={w.id}
          x1={w.a.x}
          y1={w.a.y}
          x2={w.b.x}
          y2={w.b.y}
          stroke={w.kind === "exterior" ? "rgba(20,30,35,0.9)" : "rgba(20,30,35,0.45)"}
          strokeWidth={w.kind === "exterior" ? 0.2 : 0.12}
          strokeLinecap="square"
        />
      ))}

      {variant.doors.map((d) => {
        const w = wallById.get(d.wallId);
        if (!w) return null;
        const seg = doorSegment(w, d);
        return (
          <g key={d.id}>
            <line
              x1={seg.ax}
              y1={seg.ay}
              x2={seg.bx}
              y2={seg.by}
              stroke="rgba(231,111,81,0.95)"
              strokeWidth={0.2}
              strokeLinecap="round"
            />
            <circle
              cx={seg.cx}
              cy={seg.cy}
              r={0.22}
              fill="rgba(231,111,81,0.25)"
              stroke="rgba(231,111,81,0.95)"
              strokeWidth={0.08}
              style={{ cursor: "grab" }}
              onPointerDown={(e) => {
                e.preventDefault();
                svgRef.current?.setPointerCapture(e.pointerId);
                onEditStart?.();
                setDrag({ kind: "door", doorId: d.id, wallId: d.wallId });
              }}
            />
          </g>
        );
      })}
    </svg>
  );
}
