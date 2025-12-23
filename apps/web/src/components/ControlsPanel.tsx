"use client";

import type { LayoutStrategy } from "@dream/shared";

export type RoomCounts = {
  bedrooms: number;
  bathrooms: number;
  living: number;
  kitchen: number;
  study: number;
};

export type ConstraintValues = {
  privacy: number;
  circulation: number;
  compactness: number;
  daylight: number;
  gridSize: number;
  minCorridorWidth: number;
};

export type AdjacencyFlags = {
  livingKitchen: boolean;
  bedBath: boolean;
  studyAway: boolean;
};

export function ControlsPanel({
  program,
  constraints,
  adjacencyFlags,
  strategy,
  seed,
  variantCount,
  autoRepair,
  onProgramChange,
  onConstraintChange,
  onAdjacencyChange,
  onStrategyChange,
  onSeedChange,
  onVariantCountChange,
  onAutoRepairChange,
  onGenerate,
  onRepair,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  canRepair,
  isLoading,
  isRepairing,
  error
}: {
  program: RoomCounts;
  constraints: ConstraintValues;
  adjacencyFlags: AdjacencyFlags;
  strategy: LayoutStrategy;
  seed: number;
  variantCount: number;
  autoRepair: boolean;
  onProgramChange: (next: RoomCounts) => void;
  onConstraintChange: (next: ConstraintValues) => void;
  onAdjacencyChange: (next: AdjacencyFlags) => void;
  onStrategyChange: (next: LayoutStrategy) => void;
  onSeedChange: (next: number) => void;
  onVariantCountChange: (next: number) => void;
  onAutoRepairChange: (next: boolean) => void;
  onGenerate: () => void;
  onRepair: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  canRepair: boolean;
  isLoading: boolean;
  isRepairing: boolean;
  error: string | null;
}) {
  const updateProgram = (key: keyof RoomCounts, value: number) => {
    onProgramChange({ ...program, [key]: Math.max(0, Math.floor(value)) });
  };

  const updateConstraint = (key: keyof ConstraintValues, value: number) => {
    onConstraintChange({ ...constraints, [key]: value });
  };

  return (
    <div className="sectionStack">
      <div className="section">
        <div className="sectionTitle">Program</div>
        <div className="fieldRow">
          <label className="field small">
            <span>Bedrooms</span>
            <input
              type="number"
              min={0}
              step={1}
              value={program.bedrooms}
              onChange={(e) => updateProgram("bedrooms", Number(e.target.value))}
            />
          </label>
          <label className="field small">
            <span>Bathrooms</span>
            <input
              type="number"
              min={0}
              step={1}
              value={program.bathrooms}
              onChange={(e) => updateProgram("bathrooms", Number(e.target.value))}
            />
          </label>
        </div>
        <div className="fieldRow">
          <label className="field small">
            <span>Living</span>
            <input
              type="number"
              min={0}
              step={1}
              value={program.living}
              onChange={(e) => updateProgram("living", Number(e.target.value))}
            />
          </label>
          <label className="field small">
            <span>Kitchen</span>
            <input
              type="number"
              min={0}
              step={1}
              value={program.kitchen}
              onChange={(e) => updateProgram("kitchen", Number(e.target.value))}
            />
          </label>
          <label className="field small">
            <span>Study</span>
            <input
              type="number"
              min={0}
              step={1}
              value={program.study}
              onChange={(e) => updateProgram("study", Number(e.target.value))}
            />
          </label>
        </div>
      </div>

      <div className="section">
        <div className="sectionTitle">Preferences</div>
        <label className="slider">
          <span>Privacy</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={constraints.privacy}
            onChange={(e) => updateConstraint("privacy", Number(e.target.value))}
          />
          <em>{constraints.privacy.toFixed(2)}</em>
        </label>
        <label className="slider">
          <span>Circulation</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={constraints.circulation}
            onChange={(e) => updateConstraint("circulation", Number(e.target.value))}
          />
          <em>{constraints.circulation.toFixed(2)}</em>
        </label>
        <label className="slider">
          <span>Compactness</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={constraints.compactness}
            onChange={(e) => updateConstraint("compactness", Number(e.target.value))}
          />
          <em>{constraints.compactness.toFixed(2)}</em>
        </label>
        <label className="slider">
          <span>Daylight</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={constraints.daylight}
            onChange={(e) => updateConstraint("daylight", Number(e.target.value))}
          />
          <em>{constraints.daylight.toFixed(2)}</em>
        </label>
        <div className="fieldRow">
          <label className="field small">
            <span>Grid (ft)</span>
            <input
              type="number"
              step={0.1}
              min={0.2}
              value={constraints.gridSize}
              onChange={(e) => updateConstraint("gridSize", Number(e.target.value))}
            />
          </label>
          <label className="field small">
            <span>Min corridor</span>
            <input
              type="number"
              step={0.1}
              min={0.6}
              value={constraints.minCorridorWidth}
              onChange={(e) => updateConstraint("minCorridorWidth", Number(e.target.value))}
            />
          </label>
        </div>
        <div className="checkRow">
          <label className="check">
            <input
              type="checkbox"
              checked={adjacencyFlags.livingKitchen}
              onChange={(e) => onAdjacencyChange({ ...adjacencyFlags, livingKitchen: e.target.checked })}
            />
            Living ↔ Kitchen (must)
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={adjacencyFlags.bedBath}
              onChange={(e) => onAdjacencyChange({ ...adjacencyFlags, bedBath: e.target.checked })}
            />
            Bedrooms ↔ Bathrooms (prefer)
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={adjacencyFlags.studyAway}
              onChange={(e) => onAdjacencyChange({ ...adjacencyFlags, studyAway: e.target.checked })}
            />
            Study away from Living
          </label>
        </div>
      </div>

      <div className="section">
        <div className="sectionTitle">Generation</div>
        <div className="fieldRow">
          <label className="field">
            <span>Strategy</span>
            <select value={strategy} onChange={(e) => onStrategyChange(e.target.value as LayoutStrategy)}>
              <option value="hybrid">hybrid</option>
              <option value="slicing">slicing</option>
              <option value="grid">grid</option>
            </select>
          </label>
        </div>
        <div className="fieldRow">
          <label className="field small">
            <span>Seed</span>
            <input type="number" step={1} value={seed} onChange={(e) => onSeedChange(Number(e.target.value))} />
          </label>
          <label className="field small">
            <span>Variants</span>
            <input
              type="number"
              min={1}
              max={6}
              step={1}
              value={variantCount}
              onChange={(e) => onVariantCountChange(Number(e.target.value))}
            />
          </label>
        </div>
      </div>

      <div className="section">
        <div className="sectionTitle">Workflow</div>
        <label className="check">
          <input
            type="checkbox"
            checked={autoRepair}
            onChange={(e) => onAutoRepairChange(e.target.checked)}
          />
          Auto-repair on drop
        </label>
        <div className="btnRow">
          <button className="primary" onClick={onGenerate} disabled={isLoading}>
            {isLoading ? "Generating..." : "Generate"}
          </button>
          <button onClick={onRepair} disabled={!canRepair || isRepairing}>
            {isRepairing ? "Repairing..." : "Repair"}
          </button>
        </div>
        <div className="btnRow">
          <button className="ghost" onClick={onUndo} disabled={!canUndo}>
            Undo
          </button>
          <button className="ghost" onClick={onRedo} disabled={!canRedo}>
            Redo
          </button>
        </div>
        {error ? <div className="note error">{error}</div> : null}
      </div>
    </div>
  );
}
