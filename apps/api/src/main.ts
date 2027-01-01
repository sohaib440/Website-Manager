import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { Module } from "@nestjs/common";
import { AuthController, authMiddleware } from "./auth.ts";
import { ErrorFilter } from "./http.ts";
import { text } from "express";
import { ActionsController } from "./actions.ts";
import { ViewsController } from "./views.ts";
import { DataController } from "./data.ts";
import { IntegrationsController } from "./integrations.ts";
import { WebsitesController } from "./websites.ts";

@Module({ controllers: [AuthController, WebsitesController, DataController, ActionsController, ViewsController, IntegrationsController] })
class AppModule {}

const app = await NestFactory.create(AppModule, { logger: ["error", "warn"] });
app.setGlobalPrefix("api");
app.use(authMiddleware);
app.use("/api/backup/restore", text({ type: "text/plain", limit: "300mb" }));
app.useGlobalFilters(new ErrorFilter());
await app.listen(Number(process.env.API_PORT ?? 4100), "127.0.0.1");
console.log("API ready");
