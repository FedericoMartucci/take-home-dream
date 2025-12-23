import type { Obstacle, Rect } from "@dream/shared";
import { clamp } from "./util";

export type Grid = {
  width: number;
  height: number;
  cell: number;
  origin: { x: number; y: number };
  occ: Uint8Array;
  prefix: Uint32Array;
};

function gridIndex(grid: Grid, x: number, y: number): number {
  return y * grid.width + x;
}

function buildPrefix(grid: Grid) {
  const w = grid.width;
  const h = grid.height;
  const prefix = grid.prefix;
  prefix.fill(0);
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    for (let x = 1; x <= w; x++) {
      rowSum += grid.occ[gridIndex(grid, x - 1, y - 1)];
      prefix[y * (w + 1) + x] = prefix[(y - 1) * (w + 1) + x] + rowSum;
    }
  }
}

function areaSum(grid: Grid, x0: number, y0: number, x1: number, y1: number): number {
  const w = grid.width + 1;
  const xa = clamp(x0, 0, grid.width);
  const xb = clamp(x1, 0, grid.width);
  const ya = clamp(y0, 0, grid.height);
  const yb = clamp(y1, 0, grid.height);
  return (
    grid.prefix[yb * w + xb] -
    grid.prefix[ya * w + xb] -
    grid.prefix[yb * w + xa] +
    grid.prefix[ya * w + xa]
  );
}

function rectToGrid(grid: Grid, rect: Rect): { x0: number; y0: number; x1: number; y1: number } {
  const x0 = Math.floor((rect.x - grid.origin.x) / grid.cell);
  const y0 = Math.floor((rect.y - grid.origin.y) / grid.cell);
  const x1 = Math.ceil((rect.x + rect.w - grid.origin.x) / grid.cell);
  const y1 = Math.ceil((rect.y + rect.h - grid.origin.y) / grid.cell);
  return { x0, y0, x1, y1 };
}

function pointInPolygon(point: { x: number; y: number }, polygon: { x: number; y: number }[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function buildGrid(
  boundary: Rect,
  gridSize: number,
  boundaryPoints?: { x: number; y: number }[],
  obstacles?: Obstacle[]
): Grid {
  const width = Math.max(1, Math.ceil(boundary.w / gridSize));
  const height = Math.max(1, Math.ceil(boundary.h / gridSize));
  const occ = new Uint8Array(width * height);
  const prefix = new Uint32Array((width + 1) * (height + 1));

  const grid: Grid = {
    width,
    height,
    cell: gridSize,
    origin: { x: boundary.x, y: boundary.y },
    occ,
    prefix
  };

  if (boundaryPoints && boundaryPoints.length >= 3) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const cx = boundary.x + (x + 0.5) * gridSize;
        const cy = boundary.y + (y + 0.5) * gridSize;
        if (!pointInPolygon({ x: cx, y: cy }, boundaryPoints)) {
          occ[gridIndex(grid, x, y)] = 1;
        }
      }
    }
  }

  if (obstacles) {
    for (const obs of obstacles) {
      const { x0, y0, x1, y1 } = rectToGrid(grid, obs.rect);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          if (x >= 0 && x < width && y >= 0 && y < height) {
            occ[gridIndex(grid, x, y)] = 1;
          }
        }
      }
    }
  }

  buildPrefix(grid);
  return grid;
}

export function isRectFree(grid: Grid, rect: Rect): boolean {
  const { x0, y0, x1, y1 } = rectToGrid(grid, rect);
  return areaSum(grid, x0, y0, x1, y1) === 0;
}

export function occupyRect(grid: Grid, rect: Rect) {
  const { x0, y0, x1, y1 } = rectToGrid(grid, rect);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (x >= 0 && x < grid.width && y >= 0 && y < grid.height) {
        grid.occ[gridIndex(grid, x, y)] = 1;
      }
    }
  }
  buildPrefix(grid);
}

