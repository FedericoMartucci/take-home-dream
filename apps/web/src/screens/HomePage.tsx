"use client";

import type { CSSProperties } from "react";
import { AddRoomModal } from "../components/modals/AddRoomModal";
import { ConfirmDeleteModal } from "../components/modals/ConfirmDeleteModal";
import { CreateFloorplanModal } from "../components/modals/CreateFloorplanModal";
import { CanvasPanel } from "../components/builder/CanvasPanel";
import { SelectedRoomPanel } from "../components/builder/SelectedRoomPanel";
import { StatsPanel } from "../components/builder/StatsPanel";
import { TerrainRoomsPanel } from "../components/builder/TerrainRoomsPanel";
import { LibraryView } from "../components/library/LibraryView";
import { clamp } from "../lib/layoutModel";
import { useFloorplanApp } from "../hooks/useFloorplanApp";

export default function HomePage() {
  const app = useFloorplanApp();

  const topActions =
    app.view.kind === "builder" ? (
      <div className="topActions">
        <label className="check" style={{ marginRight: 6 } as CSSProperties}>
          <input type="checkbox" checked={app.autosave} onChange={(e) => app.setAutosave(e.target.checked)} />
          Autosave
        </label>
        <button className="ghost" onClick={() => app.persistCurrent()} disabled={!app.active}>
          Save
        </button>
        <button className="ghost" onClick={app.resetToLibrary}>
          Back
        </button>
      </div>
    ) : (
      <div className="topActions">
        <button className="primary" onClick={() => app.setCreateOpen(true)}>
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
            {app.view.kind === "library"
              ? "Manage your saved floorplans or create a new one."
              : "Build your custom floorplan room-by-room."}
          </div>
        </div>
        {topActions}
      </header>

      {app.view.kind === "library" ? (
        <LibraryView
          saved={app.saved}
          onCreate={() => app.setCreateOpen(true)}
          onOpen={app.openFloorplan}
          onDeleteRequest={app.requestDeleteFloorplan}
        />
      ) : (
        <main className="appGrid">
          <TerrainRoomsPanel
            active={app.active}
            currentName={app.currentName}
            onNameChange={app.setCurrentName}
            onNameCommit={() => app.autosave && app.persistCurrent()}
            gridSize={app.constraints.gridSize ?? 0.5}
            onGridChange={(g) => app.setConstraints((prev) => ({ ...prev, gridSize: clamp(g, 0.25, 5) }))}
            onAddRoom={() => app.setAddRoomOpen(true)}
            onSave={() => app.persistCurrent()}
            addError={app.addError}
            rooms={app.active?.rooms ?? []}
            selectedRoomId={app.selectedRoomId}
            onSelectRoom={(id) => app.selectRoom(id)}
            onDeleteRoom={app.handleDeleteRoom}
          />

          <CanvasPanel
            active={app.active}
            selectedRoomId={app.selectedRoomId}
            gridSize={app.constraints.gridSize ?? 0.5}
            viewport={app.viewport}
            onViewportChange={app.setViewport}
            onSelectRoom={(id) => app.selectRoom(id)}
            onEditCommit={app.recomputeDerived}
            onSave={() => app.persistCurrent()}
            onAutoGenerate={app.autoGenerateLayout}
            isGenerating={app.generateState.isLoading}
            onAddRoom={() => app.setAddRoomOpen(true)}
          />

          <div className="rightStack">
            <StatsPanel stats={app.stats} />
            <SelectedRoomPanel
              active={app.active}
              selectedRoom={app.selectedRoom}
              onUpdateLabel={app.updateSelectedLabel}
              onDeleteRoom={() => app.selectedRoom && app.handleDeleteRoom(app.selectedRoom.id)}
            />
          </div>
        </main>
      )}

      {app.createOpen ? (
        <CreateFloorplanModal
          onClose={() => app.setCreateOpen(false)}
          onCreate={async (name, w, h) => {
            app.setCreateOpen(false);
            await app.createNew(name, w, h);
          }}
        />
      ) : null}

      {app.addRoomOpen ? (
        <AddRoomModal
          grid={Math.max(0.25, app.constraints.gridSize ?? 0.5)}
          onClose={() => {
            app.setAddRoomOpen(false);
            app.setAddError(null);
          }}
          onAdd={async (payload) => {
            await app.handleAddRoom(payload);
            app.setAddRoomOpen(false);
          }}
        />
      ) : null}

      {app.deleteOpen ? (
        <ConfirmDeleteModal
          name={app.deleteOpen.name}
          typed={app.deleteText}
          ack={app.deleteAck}
          onTypedChange={app.setDeleteText}
          onAckChange={app.setDeleteAck}
          onCancel={app.closeDeleteModal}
          onConfirm={app.confirmDeleteFloorplan}
        />
      ) : null}
    </div>
  );
}
