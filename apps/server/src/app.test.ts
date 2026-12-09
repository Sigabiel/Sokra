import type { HealthResponse } from "@sokra/shared";
import { describe, expect, it } from "vitest";
import { createApp, VERSION } from "./app.ts";

describe("GET /api/health", () => {
  it("reports ok with the server version", async () => {
    const res = await createApp().request("/api/health");
    expect(res.status).toBe(200);
    expect((await res.json()) as HealthResponse).toEqual({ status: "ok", version: VERSION });
  });

  it("returns 404 for unknown routes", async () => {
    const res = await createApp().request("/api/nope");
    expect(res.status).toBe(404);
  });
});
