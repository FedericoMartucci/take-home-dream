"use client";

import type { CSSProperties } from "react";
import type { LayoutVariant, Room, RoomType } from "@dream/shared";

export type LayoutStats = {
  buildingW: number;
  buildingH: number;
  buildingArea: number;
  roomsArea: number;
  occupiedPct: number;
  freePct: number;
  roomsCount: number;
  doorsCount: number;
  counts: Record<RoomType, number>;
};

export function TerrainRoomsPanel({
  active,
  currentName,
  onNameChange,
  onNameCommit,
  gridSize,
  onGridChange,
  onAddRoom,
  onSave,
  addError,
  rooms,
  selectedRoomId,
  onSelectRoom,
  onDeleteRoom,
  stats
}: {
  active: LayoutVariant | null;
  currentName: string;
  onNameChange: (name: string) => void;
  onNameCommit: () => void;
  gridSize: number;
  onGridChange: (grid: number) => void;
  onAddRoom: () => void;
  onSave: () => void;
  addError: string | null;
  rooms: Room[];
  selectedRoomId: string | null;
  onSelectRoom: (id: string) => void;
  onDeleteRoom: (id: string) => void;
  stats: LayoutStats | null;
}) {
  return (
    <section className="panel" style={{ "--delay": "0.05s" } as CSSProperties}>
      <div className="panelTitle">Terrain & Rooms</div>
      <p className="panelSubtext">Building size is fixed at creation time. Add rooms progressively; placement is overlap-safe.</p>

      <div className="sectionStack">
        <div className="section">
          <div className="sectionTitle">Floorplan</div>
          <label className="field">
            <span>Name</span>
            <input value={currentName} onChange={(e) => onNameChange(e.target.value)} onBlur={onNameCommit} placeholder="e.g. My Renovation" />
          </label>
          <div className="fieldRow">
            <label className="field small">
              <span>Width (ft)</span>
              <input readOnly value={active ? Math.round(active.boundaryRect.w).toString() : ""} placeholder="—" />
            </label>
            <label className="field small">
              <span>Height (ft)</span>
              <input readOnly value={active ? Math.round(active.boundaryRect.h).toString() : ""} placeholder="—" />
            </label>
          </div>
          <div className="fieldRow">
            <label className="field small">
              <span>Grid (ft)</span>
              <input type="number" min={0.25} step={0.25} value={gridSize} onChange={(e) => onGridChange(Number(e.target.value))} />
            </label>
          </div>
        </div>

        <div className="section">
          <div className="sectionTitle">Rooms</div>
          <div className="btnRow">
            <button className="primary" onClick={onAddRoom} disabled={!active}>
              + Add Room
            </button>
            <button className="ghost" onClick={onSave} disabled={!active}>
              Save
            </button>
          </div>
          {addError ? <div className="note warning">{addError}</div> : null}
          <div className="divider" />
          {rooms.length ? (
            <div className="roomsScroll">
              <div className="variantList">
                {rooms.map((r) => (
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
                      <button className="ghost" onClick={() => onSelectRoom(r.id)}>
                        Select
                      </button>
                      <button className="ghost" onClick={() => onDeleteRoom(r.id)}>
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
  );
}

