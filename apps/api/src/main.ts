import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import cors from "cors";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.use(
    cors({
      origin: ["http://localhost:3000"],
      credentials: false
    })
  );

  await app.listen(3001);
  console.log("API listening on http://localhost:3001");
}
bootstrap();
