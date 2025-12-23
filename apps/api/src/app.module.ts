import { Module } from "@nestjs/common";
import { LayoutModule } from "./layout/layout.module";

@Module({
  imports: [LayoutModule]
})
export class AppModule {}
