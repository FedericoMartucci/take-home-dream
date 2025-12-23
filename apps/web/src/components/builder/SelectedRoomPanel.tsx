"use client";

import type { CSSProperties } from "react";
import type { LayoutVariant, Room } from "@dream/shared";

export function SelectedRoomPanel({
  active,
  selectedRoom,
  onUpdateLabel,
  onDeleteRoom
}: {
  active: LayoutVariant | null;
  selectedRoom: Room | null;
  onUpdateLabel: (value: string) => void;
  onDeleteRoom: () => void;
}) {
  return (
    <section className="panel" style={{ "--delay": "0.15s" } as CSSProperties}>
      <div className="panelTitle">Selected Room</div>
      {selectedRoom ? (
        <div className="sectionStack">
          <div className="section">
            <label className="field">
              <span>Label</span>
              <input value={selectedRoom.label} onChange={(e) => onUpdateLabel(e.target.value)} />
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
              <button className="ghost" onClick={onDeleteRoom} disabled={!active}>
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
  );
}

