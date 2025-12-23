import type { LayoutConstraints, RoomType } from "@dream/shared";

export function buildAdjacencyRules(constraints: LayoutConstraints | undefined) {
  const defaults = [
    { a: "living" as RoomType, b: "kitchen" as RoomType, strength: "prefer" as const, weight: 1 },
    { a: "bedroom" as RoomType, b: "bathroom" as RoomType, strength: "prefer" as const, weight: 1.2 },
    { a: "bedroom" as RoomType, b: "bedroom" as RoomType, strength: "prefer" as const, weight: 0.8 },
    { a: "bathroom" as RoomType, b: "bathroom" as RoomType, strength: "avoid" as const, weight: 3 },
    { a: "bathroom" as RoomType, b: "kitchen" as RoomType, strength: "avoid" as const, weight: 0.9 },
    { a: "bathroom" as RoomType, b: "living" as RoomType, strength: "avoid" as const, weight: 0.6 },
    { a: "study" as RoomType, b: "living" as RoomType, strength: "avoid" as const, weight: 0.6 }
  ];

  const key = (r: { a: RoomType; b: RoomType }) => {
    const a = r.a < r.b ? r.a : r.b;
    const b = r.a < r.b ? r.b : r.a;
    return `${a}|${b}`;
  };

  const merged = new Map<
    string,
    { a: RoomType; b: RoomType; strength: "must" | "prefer" | "avoid"; weight: number }
  >();
  for (const r of defaults) merged.set(key(r), { ...r, weight: r.weight ?? 1 });
  for (const r of constraints?.adjacency ?? []) merged.set(key(r), { ...r, weight: r.weight ?? 1 });
  return [...merged.values()];
}

export function pairRuleWeight(
  rules: ReturnType<typeof buildAdjacencyRules>,
  a: RoomType,
  b: RoomType
): { weight: number; strength: "must" | "prefer" | "avoid" } | null {
  const x = a < b ? a : b;
  const y = a < b ? b : a;
  const found = rules.find((r) => (r.a === x && r.b === y) || (r.a === y && r.b === x));
  if (!found) return null;
  return { weight: found.weight ?? 1, strength: found.strength };
}

