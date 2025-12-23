import { Body, Controller, Get, Post } from "@nestjs/common";
import { LayoutService } from "./layout.service";
import { GenerateLayoutDto, LayoutPayloadDto } from "./dto";
import {
  GenerateLayoutRequest,
  GenerateLayoutResponse,
  RepairLayoutResponse,
  ScoreLayoutResponse,
  ValidateLayoutResponse
} from "@dream/shared";

@Controller()
export class LayoutController {
  constructor(private readonly service: LayoutService) {}

  @Get("/sample")
  sample(): GenerateLayoutRequest {
    return this.service.sample();
  }

  @Post("/layout/generate")
  generate(@Body() body: GenerateLayoutDto): GenerateLayoutResponse {
    // DTO validates structure; we still cast to shared request type for the engine.
    return this.service.generate(body as unknown as GenerateLayoutRequest);
  }

  @Post("/layout/validate")
  validate(@Body() body: LayoutPayloadDto): ValidateLayoutResponse {
    return this.service.validate(body.layout);
  }

  @Post("/layout/score")
  score(@Body() body: LayoutPayloadDto): ScoreLayoutResponse {
    return this.service.score(body.layout);
  }

  @Post("/layout/repair")
  repair(@Body() body: LayoutPayloadDto): RepairLayoutResponse {
    return this.service.repair(body.layout);
  }
}
