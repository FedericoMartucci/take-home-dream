import { BadRequestException, Injectable } from "@nestjs/common";
import { v4 as uuidv4 } from "uuid";
import {
  GenerateLayoutRequest,
  GenerateLayoutResponse,
  LayoutDraft,
  LayoutVariant,
  RepairLayoutResponse,
  ScoreLayoutResponse,
  ValidateLayoutResponse
} from "@dream/shared";
import { generateVariants } from "./engine/generator";
import { buildWallsFromRooms, computeDoorMST, normalizeBoundaryToRect, repairLayout, validateLayout } from "./engine/layout";
import { scoreVariant } from "./engine/scoring";

@Injectable()
export class LayoutService {
  sample(): GenerateLayoutRequest {
    return {
      exterior_walls: {
        points: [
          { x: 0, y: 0 },
          { x: 25, y: 0 },
          { x: 25, y: 25 },
          { x: 0, y: 25 }
        ]
      },
      rooms_to_layout: {
        bedrooms: 2,
        bathrooms: 2,
        living: 1,
        kitchen: 1,
        study: 1
      },
      constraints: {
        privacy: 0.6,
        circulation: 0.55,
        compactness: 0.5,
        daylight: 0.7,
        gridSize: 0.5,
        adjacency: [{ a: "living", b: "kitchen", strength: "must", weight: 1 }]
      },
      strategy: "hybrid",
      seed: 1337,
      variantCount: 3
    };
  }

  generate(req: GenerateLayoutRequest): GenerateLayoutResponse {
    if (!req.rooms_to_layout && !req.room_specs) {
      throw new BadRequestException("Provide rooms_to_layout or room_specs.");
    }
    const variantCount = Math.min(Math.max(req.variantCount ?? 3, 1), 6);

    const variants: LayoutVariant[] = generateVariants(req, variantCount).map((v) => ({
      ...v,
      id: v.id || uuidv4()
    }));

    return { variants };
  }

  validate(layout: LayoutDraft): ValidateLayoutResponse {
    const boundaryRect = layout.boundaryRect ?? normalizeBoundaryToRect(layout.boundary).rect;
    let doors = layout.doors;
    if (!doors) {
      const built = buildWallsFromRooms(layout.rooms, boundaryRect);
      doors = computeDoorMST(layout.rooms, built.walls, built.wallIndex);
    }
    const violations = validateLayout(layout.rooms, boundaryRect, layout.obstacles ?? [], doors);
    return { ok: violations.length === 0, violations };
  }

  score(layout: LayoutDraft): ScoreLayoutResponse {
    const boundaryRect = layout.boundaryRect ?? normalizeBoundaryToRect(layout.boundary).rect;
    let walls = layout.walls;
    let doors = layout.doors;
    if (!walls || !doors) {
      const built = buildWallsFromRooms(layout.rooms, boundaryRect);
      walls = built.walls;
      doors = computeDoorMST(layout.rooms, built.walls, built.wallIndex);
    }
    const score = scoreVariant(layout.rooms, boundaryRect, doors, layout.constraints);
    return { score };
  }

  repair(layout: LayoutDraft): RepairLayoutResponse {
    const boundaryRect = layout.boundaryRect ?? normalizeBoundaryToRect(layout.boundary).rect;
    const repaired = repairLayout(layout.rooms, boundaryRect, layout.obstacles ?? [], 10);
    const { walls, wallIndex } = buildWallsFromRooms(repaired.rooms, boundaryRect);
    const doors = computeDoorMST(repaired.rooms, walls, wallIndex);
    const score = scoreVariant(repaired.rooms, boundaryRect, doors, layout.constraints);

    return {
      layout: {
        id: uuidv4(),
        rooms: repaired.rooms,
        walls,
        doors,
        score,
        warnings: [],
        explanations: ["Applied repair pass to resolve overlaps."],
        violations: validateLayout(repaired.rooms, boundaryRect, layout.obstacles ?? [], doors),
        boundary: layout.boundary,
        boundaryRect,
        obstacles: layout.obstacles,
        strategy: layout.strategy ?? "hybrid",
        seed: layout.seed
      }
    };
  }
}
