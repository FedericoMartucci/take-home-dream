export function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value));
}

export function snap(value: number, grid: number): number {
  return Math.round(value / grid) * grid;
}

