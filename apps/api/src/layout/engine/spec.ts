import { v4 as uuidv4 } from "uuid";
import type { GenerateLayoutRequest, RoomSpec, RoomType } from "@dream/shared";
import { toRoomList } from "./layout";

export type SpecInstance = RoomSpec & { instanceId: string };

export function labelFor(type: RoomType, idx: number): string {
  const base: Record<RoomType, string> = {
    living: "Living / Dining",
    kitchen: "Kitchen",
    bedroom: "Bedroom",
    bathroom: "Bathroom",
    study: "Study"
  };
  const n = idx > 1 ? ` ${idx}` : "";
  return `${base[type]}${n}`;
}

export function expandRoomSpecs(req: GenerateLayoutRequest): { specs: SpecInstance[]; warnings: string[] } {
  const warnings: string[] = [];
  const specs: SpecInstance[] = [];

  if (req.room_specs && req.room_specs.length) {
    for (const spec of req.room_specs) {
      const count = spec.count ?? 1;
      for (let i = 0; i < count; i++) {
        const baseId = spec.id ?? `${spec.type}`;
        const suffix = count > 1 ? `_${i + 1}` : "";
        specs.push({ ...spec, instanceId: `${baseId}${suffix}` });
      }
    }
  } else if (req.rooms_to_layout) {
    const types = toRoomList(req.rooms_to_layout);
    types.forEach((type, idx) => {
      specs.push({ type, instanceId: `${type}_${idx + 1}` });
    });
  } else {
    warnings.push("No rooms_to_layout provided; returning empty layout.");
  }

  // Ensure instance ids exist even if user didn't pass ids.
  for (let i = 0; i < specs.length; i++) {
    if (!specs[i].instanceId) specs[i].instanceId = uuidv4();
  }

  return { specs, warnings };
}

