"use client";

import type { LayoutDraft, RoomType } from "@dream/shared";
import { draftBoundaryRect } from "../../lib/layoutModel";

const ROOM_STYLES: Record<RoomType, { fill: string; stroke: string }> = {
  living: { fill: "rgba(46,196,182,0.18)", stroke: "rgba(46,196,182,0.8)" },
  kitchen: { fill: "rgba(242,165,65,0.18)", stroke: "rgba(242,165,65,0.9)" },
  bedroom: { fill: "rgba(58,134,255,0.16)", stroke: "rgba(58,134,255,0.8)" },
  bathroom: { fill: "rgba(255,107,107,0.16)", stroke: "rgba(255,107,107,0.85)" },
  study: { fill: "rgba(138,201,38,0.18)", stroke: "rgba(138,201,38,0.8)" }
};

export function MiniPreview({ draft }: { draft: LayoutDraft }) {
  const rect = draftBoundaryRect(draft);
  const pad = Math.max(2, Math.min(rect.w, rect.h) * 0.08);
  const viewBox = `${rect.x - pad} ${rect.y - pad} ${rect.w + pad * 2} ${rect.h + pad * 2}`;
  return (
    <svg viewBox={viewBox} className="fpPreview">
      <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} fill="rgba(31,157,139,0.06)" stroke="rgba(31,157,139,0.5)" strokeWidth={0.6} />
      {(draft.rooms ?? []).map((r) => {
        const style = ROOM_STYLES[r.type];
        return (
          <rect
            key={r.id}
            x={r.rect.x}
            y={r.rect.y}
            width={r.rect.w}
            height={r.rect.h}
            fill={style.fill}
            stroke={style.stroke}
            strokeWidth={0.4}
          />
        );
      })}
    </svg>
  );
}

