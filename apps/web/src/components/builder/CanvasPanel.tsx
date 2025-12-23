"use client";

import type { CSSProperties } from "react";
import type { LayoutVariant } from "@dream/shared";
import { FloorPlanCanvas } from "../FloorPlanCanvas";
import { clamp } from "../../lib/layoutModel";

export type Viewport = { zoom: number; pan: { x: number; y: number } };

export function CanvasPanel({
  active,
  selectedRoomId,
  gridSize,
  viewport,
  onViewportChange,
  onSelectRoom,
  onEditCommit,
  onSave,
  onAutoGenerate,
  isGenerating,
  onAddRoom
}: {
  active: LayoutVariant | null;
  selectedRoomId: string | null;
  gridSize: number;
  viewport: Viewport;
  onViewportChange: (next: Viewport) => void;
  onSelectRoom: (id: string | null) => void;
  onEditCommit: () => void;
  onSave: () => void;
  onAutoGenerate: () => void;
  isGenerating: boolean;
  onAddRoom: () => void;
}) {
  return (
    <section className="panel canvasPanel" style={{ "--delay": "0.1s" } as CSSProperties}>
      <div className="panelHeader">
        <div className="panelTitle" style={{ marginBottom: 0 } as CSSProperties}>
          Canvas
        </div>
        <div className="panelHeaderActions">
          <button className="ghost" onClick={onSave} disabled={!active}>
            Save
          </button>
          <button className="magic" onClick={onAutoGenerate} disabled={!active || !active.rooms.length || isGenerating}>
            {isGenerating ? "Generating..." : "Auto Generate Layout"}
          </button>
          <button className="circle" onClick={onAddRoom} disabled={!active} aria-label="Add room">
            +
          </button>
        </div>
      </div>

      <div className="canvasToolbar">
        <button className="ghost" onClick={() => onViewportChange({ ...viewport, zoom: clamp(viewport.zoom / 1.1, 0.45, 3.2) })} aria-label="Zoom out">
          -
        </button>
        <div className="zoomValue">{Math.round(viewport.zoom * 100)}%</div>
        <button className="ghost" onClick={() => onViewportChange({ ...viewport, zoom: clamp(viewport.zoom * 1.1, 0.45, 3.2) })} aria-label="Zoom in">
          +
        </button>
        <button className="ghost" onClick={() => onViewportChange({ zoom: 1, pan: { x: 0, y: 0 } })}>
          Fit
        </button>
      </div>

      <div className="canvasWrap">
        <FloorPlanCanvas
          variant={active}
          selectedRoomId={selectedRoomId}
          gridSize={gridSize}
          viewport={viewport}
          onViewportChange={onViewportChange}
          onSelectRoom={onSelectRoom}
          onEditCommit={onEditCommit}
        />
      </div>
      <div className="canvasHint">Scroll no longer zooms; use pinch/ctrl+wheel or buttons. Drag doors along the boundary.</div>
    </section>
  );
}

