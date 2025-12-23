"use client";

import type { CSSProperties } from "react";
import { useMemo, useState } from "react";
import { Modal } from "../common/Modal";
import { PRESETS } from "../../lib/presets";
import { clamp } from "../../lib/layoutModel";

export function CreateFloorplanModal({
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
                {p.width} ft × {p.height} ft · {p.meta}
              </div>
            </button>
          );
        })}
      </div>

      <div className="divider" />
      <div className="modalSectionTitle">Custom size</div>

      <label className="field">
        <span>Floorplan name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. My Remodel" />
      </label>

      <div className="fieldRow">
        <label className="field small">
          <span>Width (ft)</span>
          <input type="number" min={5} max={200} value={width} onChange={(e) => setWidth(clamp(Number(e.target.value), 5, 200))} />
        </label>
        <label className="field small">
          <span>Height (ft)</span>
          <input type="number" min={5} max={200} value={height} onChange={(e) => setHeight(clamp(Number(e.target.value), 5, 200))} />
        </label>
      </div>

      <div className="modalSummary">
        <div>
          Building dimensions <strong>{width} ft × {height} ft</strong>
        </div>
        <div>
          Total area <strong>{Math.round(area).toLocaleString()} sq ft</strong>
        </div>
      </div>

      <div className="btnRow" style={{ justifyContent: "flex-end" } as CSSProperties}>
        <button className="ghost" onClick={onClose}>
          Cancel
        </button>
        <button className="primary" onClick={() => onCreate(name.trim() || "Untitled", width, height)}>
          Continue to Builder
        </button>
      </div>
    </Modal>
  );
}
