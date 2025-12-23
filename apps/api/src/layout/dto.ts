import { Type } from "class-transformer";
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
  ValidateNested
} from "class-validator";
import { LayoutDraft, RoomType } from "@dream/shared";

const roomTypes: RoomType[] = ["bedroom", "bathroom", "living", "kitchen", "study"];

class PointDto {
  @IsNumber()
  x!: number;

  @IsNumber()
  y!: number;
}

class RectDto {
  @IsNumber()
  x!: number;

  @IsNumber()
  y!: number;

  @IsNumber()
  w!: number;

  @IsNumber()
  h!: number;
}

class AspectRatioDto {
  @IsNumber()
  min!: number;

  @IsNumber()
  max!: number;
}

class SegmentDto {
  @ValidateNested()
  @Type(() => PointDto)
  a!: PointDto;

  @ValidateNested()
  @Type(() => PointDto)
  b!: PointDto;
}

class BoundaryPointsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PointDto)
  points!: PointDto[];
}

class BoundarySegmentsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SegmentDto)
  segments!: SegmentDto[];
}

class ObstacleDto {
  @IsString()
  id!: string;

  @ValidateNested()
  @Type(() => RectDto)
  rect!: RectDto;

  @IsOptional()
  @IsString()
  kind?: string;
}

export class RoomsToLayoutCountsDto {
  @IsInt()
  @Min(0)
  bedrooms!: number;

  @IsInt()
  @Min(0)
  bathrooms!: number;

  @IsInt()
  @Min(0)
  living!: number;

  @IsInt()
  @Min(0)
  kitchen!: number;

  @IsInt()
  @Min(0)
  study!: number;
}

class RoomsListEntryDto {
  @IsIn(roomTypes)
  type!: RoomType;

  @IsInt()
  @Min(1)
  count!: number;
}

export class RoomsToLayoutListDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RoomsListEntryDto)
  rooms!: RoomsListEntryDto[];
}

class RoomSpecDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsIn(roomTypes)
  type!: RoomType;

  @IsOptional()
  @IsInt()
  @Min(1)
  count?: number;

  @IsOptional()
  @IsNumber()
  minArea?: number;

  @IsOptional()
  @IsNumber()
  maxArea?: number;

  @IsOptional()
  @IsNumber()
  minWidth?: number;

  @IsOptional()
  @IsNumber()
  minHeight?: number;

  @IsOptional()
  @IsNumber()
  maxWidth?: number;

  @IsOptional()
  @IsNumber()
  maxHeight?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => AspectRatioDto)
  aspectRatio?: AspectRatioDto;

  @IsOptional()
  @IsNumber()
  priority?: number;

  @IsOptional()
  @IsBoolean()
  fixed?: boolean;

  @IsOptional()
  @IsBoolean()
  rotatable?: boolean;
}

class AdjacencyRuleDto {
  @IsIn(roomTypes)
  a!: RoomType;

  @IsIn(roomTypes)
  b!: RoomType;

  @IsIn(["must", "prefer", "avoid"])
  strength!: "must" | "prefer" | "avoid";

  @IsOptional()
  @IsNumber()
  weight?: number;
}

class LayoutConstraintsDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AdjacencyRuleDto)
  adjacency?: AdjacencyRuleDto[];

  @IsOptional()
  @IsNumber()
  privacy?: number;

  @IsOptional()
  @IsNumber()
  circulation?: number;

  @IsOptional()
  @IsNumber()
  compactness?: number;

  @IsOptional()
  @IsNumber()
  daylight?: number;

  @IsOptional()
  @IsNumber()
  symmetry?: number;

  @IsOptional()
  @IsNumber()
  minCorridorWidth?: number;

  @IsOptional()
  @IsNumber()
  gridSize?: number;
}

export class GenerateLayoutDto {
  @IsObject()
  exterior_walls!: BoundaryPointsDto | BoundarySegmentsDto;

  @IsOptional()
  @IsObject()
  rooms_to_layout?: RoomsToLayoutCountsDto | RoomsToLayoutListDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RoomSpecDto)
  room_specs?: RoomSpecDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ObstacleDto)
  obstacles?: ObstacleDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => LayoutConstraintsDto)
  constraints?: LayoutConstraintsDto;

  @IsOptional()
  @IsIn(["slicing", "grid", "hybrid"])
  strategy?: "slicing" | "grid" | "hybrid";

  @IsOptional()
  @IsInt()
  seed?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  variantCount?: number;
}

export class LayoutPayloadDto {
  @IsObject()
  layout!: LayoutDraft;
}
