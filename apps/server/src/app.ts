import { API_PREFIX, type HealthResponse } from "@sokra/shared";
import { Hono } from "hono";
import type { AiContext } from "./ai/run.ts";
import { moduleRoutes } from "./routes/modules.ts";
import { settingsRoutes, usageRoutes } from "./routes/settings.ts";
import { localOnly } from "./security.ts";

export const VERSION = "0.0.0";

/** The API as a Hono app, separate from the Node listener so tests can call it directly. */
export function createApp(ctx: AiContext) {
  const api = new Hono()
    .use(localOnly)
    .get("/health", (c) => c.json<HealthResponse>({ status: "ok", version: VERSION }))
    .route("/modules", moduleRoutes(ctx))
    .route("/settings", settingsRoutes(ctx))
    .route("/usage", usageRoutes(ctx));

  return new Hono().route(API_PREFIX, api);
}
