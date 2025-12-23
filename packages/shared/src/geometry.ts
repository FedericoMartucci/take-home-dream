import { Point, Rect } from "./types";

export function rectCenter(r: Rect): Point {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function approxEq(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

export function normalizeSegment(a: Point, b: Point): { a: Point; b: Point } {
  if (approxEq(a.x, b.x)) {
    // vertical: order by y
    return a.y <= b.y ? { a, b } : { a: b, b: a };
  }
  if (approxEq(a.y, b.y)) {
    // horizontal: order by x
    return a.x <= b.x ? { a, b } : { a: b, b: a };
  }
  // non-axis aligned: order lexicographically for determinism
  if (a.x < b.x || (a.x === b.x && a.y <= b.y)) return { a, b };
  return { a: b, b: a };
}

export function rectEdges(r: Rect): { a: Point; b: Point }[] {
  const p1 = { x: r.x, y: r.y };
  const p2 = { x: r.x + r.w, y: r.y };
  const p3 = { x: r.x + r.w, y: r.y + r.h };
  const p4 = { x: r.x, y: r.y + r.h };
  return [
    { a: p1, b: p2 },
    { a: p2, b: p3 },
    { a: p3, b: p4 },
    { a: p4, b: p1 }
  ];
}

export function rectArea(r: Rect): number {
  return r.w * r.h;
}

export function rectIntersection(a: Rect, b: Rect): Rect | null {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  if (x2 <= x1 || y2 <= y1) return null;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function rectIntersects(a: Rect, b: Rect): boolean {
  return !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
}

export function rectContainsRect(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

export function overlap1D(a1: number, a2: number, b1: number, b2: number): [number, number] | null {
  const lo = Math.max(Math.min(a1, a2), Math.min(b1, b2));
  const hi = Math.min(Math.max(a1, a2), Math.max(b1, b2));
  if (hi <= lo) return null;
  return [lo, hi];
}
