"use client";

import type { CSSProperties } from "react";
import type { RoomType } from "@dream/shared";
import { Fragment } from "react";

type LayoutStats = {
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

const ROOM_TYPE_LABELS: Record<RoomType, string> = {
  living: "Living",
  kitchen: "Kitchen",
  bedroom: "Bedroom",
  bathroom: "Bathroom",
  study: "Study"
};

function fmtInt(n: number) {
  return Math.round(n).toLocaleString();
}

export function StatsPanel({ stats }: { stats: LayoutStats | null }) {
  return (
    <section className="panel" style={{ "--delay": "0.14s" } as CSSProperties}>
      <div className="panelTitle">Stats</div>
      {stats ? (
        <div className="sectionStack">
          <div className="section">
            <div className="scoreGrid">
              {[
                { label: "Building size", value: `${stats.buildingW.toFixed(0)}×${stats.buildingH.toFixed(0)}` },
                { label: "Building area", value: `${fmtInt(stats.buildingArea)} sq ft` },
                { label: "Rooms", value: `${stats.roomsCount}` },
                { label: "Rooms area", value: `${fmtInt(stats.roomsArea)} sq ft` },
                { label: "Doors", value: `${stats.doorsCount}` },
                { label: "Occupied", value: `${stats.occupiedPct.toFixed(1)}%` },
                { label: "Free", value: `${stats.freePct.toFixed(1)}%` }
              ].map((row) => (
                <Fragment key={row.label}>
                  <div>{row.label}</div>
                  <div>{row.value}</div>
                </Fragment>
              ))}
            </div>
          </div>

          <div className="section">
            <div className="sectionTitle">Room types</div>
            <div className="scoreGrid">
              {(Object.keys(ROOM_TYPE_LABELS) as RoomType[]).map((t) => (
                <Fragment key={t}>
                  <div>{ROOM_TYPE_LABELS[t]}</div>
                  <div>{stats.counts[t] ?? 0}</div>
                </Fragment>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="small">No stats yet.</div>
      )}
    </section>
  );
}
