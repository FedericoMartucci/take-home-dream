"use client";

import type { CSSProperties } from "react";
import { useMemo, useState } from "react";
import type { RoomType } from "@dream/shared";
import { Modal } from "../common/Modal";
import { baseLabel } from "../../lib/layoutModel";

export function AddRoomModal({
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
    </Modal>
  );
}

