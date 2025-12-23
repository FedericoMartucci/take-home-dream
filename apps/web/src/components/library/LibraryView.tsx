"use client";

import type { CSSProperties } from "react";
import type { SavedFloorplan } from "../../lib/floorplansStorage";
import { draftBoundaryRect } from "../../lib/layoutModel";
import { MiniPreview } from "./MiniPreview";

export function LibraryView({
  saved,
  onCreate,
  onOpen,
  onDeleteRequest
}: {
  saved: SavedFloorplan[];
  onCreate: () => void;
  onOpen: (fp: SavedFloorplan) => void;
  onDeleteRequest: (fp: SavedFloorplan) => void;
}) {
  return (
    <main className="libraryWrap">
      {saved.length ? (
        <div className="libraryGrid">
          {saved.map((fp) => (
            <div key={fp.id} className="fpCard">
              <div className="fpCardPreview">
                <MiniPreview draft={fp.draft} />
              </div>
              <div className="fpCardBody">
                <div className="fpCardTitle">{fp.name}</div>
                <div className="fpCardMeta">
                  {fp.draft.rooms.length} rooms · {Math.round(draftBoundaryRect(fp.draft).w)}×{Math.round(draftBoundaryRect(fp.draft).h)}
                </div>
                <div className="fpCardActions">
                  <button className="primary" onClick={() => onOpen(fp)}>
                    Open
                  </button>
                  <button className="ghost" onClick={() => onDeleteRequest(fp)}>
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="panel" style={{ maxWidth: 720, margin: "26px auto" } as CSSProperties}>
          <div className="panelTitle">No floorplans yet</div>
          <p className="panelSubtext">Create a new floorplan by choosing a preset size or entering custom dimensions.</p>
          <button className="primary" onClick={onCreate}>
            + Create New Floorplan
          </button>
        </div>
      )}
    </main>
  );
}

