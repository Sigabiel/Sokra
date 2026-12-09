import { API_PREFIX, type HealthResponse } from "@sokra/shared";
import { Hono } from "hono";
import type { DataContext } from "./db.ts";
import { moduleRoutes } from "./routes/modules.ts";

export const VERSION = "0.0.0";

/** The API as a Hono app, separate from the Node listener so tests can call it directly. */
export function createApp(data: DataContext) {
  const api = new Hono()
    .get("/health", (c) => c.json<HealthResponse>({ status: "ok", version: VERSION }))
    .route("/modules", moduleRoutes(data));

  return new Hono().route(API_PREFIX, api);
}
