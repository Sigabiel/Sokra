import { API_PREFIX, type HealthResponse } from "@sokra/shared";
import { Hono } from "hono";

export const VERSION = "0.0.0";

/** The API as a Hono app, separate from the Node listener so tests can call it directly. */
export function createApp() {
  const api = new Hono();

  api.get("/health", (c) => c.json<HealthResponse>({ status: "ok", version: VERSION }));

  return new Hono().route(API_PREFIX, api);
}
