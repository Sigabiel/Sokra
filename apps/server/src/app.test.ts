import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HealthResponse, ModuleDetail, ModuleSummary } from "@sokra/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, VERSION } from "./app.ts";
import { loadDeviceId } from "./db.ts";
import { IngestQueue } from "./ingest/queue.ts";
import { EXAMPLE_MODULE_ID, seedExample } from "./seed.ts";
import { testContext } from "./test/context.ts";

let data: ReturnType<typeof testContext>;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  data = testContext();
  app = createApp(data, new IngestQueue(data));
  await seedExample(data);
});

afterAll(() => data.db.$disconnect());

describe("GET /api/health", () => {
  it("reports ok with the server version", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect((await res.json()) as HealthResponse).toEqual({ status: "ok", version: VERSION });
  });

  it("returns 404 for unknown routes", async () => {
    expect((await app.request("/api/nope")).status).toBe(404);
  });
});

describe("local-only guard", () => {
  it("rejects requests for foreign hosts (DNS rebinding)", async () => {
    const res = await app.request("/api/health", { headers: { host: "evil.example" } });
    expect(res.status).toBe(403);
  });

  it("rejects writes from foreign origins", async () => {
    const res = await app.request("/api/settings/budget", {
      method: "PUT",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: JSON.stringify({ monthlyLimitUsd: 1, warnAtPercent: 50 }),
    });
    expect(res.status).toBe(403);
  });

  it("rejects writes that are not JSON (no CORS-free form posts)", async () => {
    const res = await app.request("/api/settings/budget", { method: "PUT", body: "x" });
    expect(res.status).toBe(415);
  });
});

describe("modules", () => {
  it("lists the seeded example module", async () => {
    const res = await app.request("/api/modules");
    const modules = (await res.json()) as ModuleSummary[];
    expect(modules.map((m) => m.name)).toContain("Analysis II");
  });

  it("returns the outline as a tree with terms in order", async () => {
    const res = await app.request(`/api/modules/${EXAMPLE_MODULE_ID}`);
    expect(res.status).toBe(200);
    const module = (await res.json()) as ModuleDetail;
    expect(module.outline.map((n) => n.title)).toEqual([
      "Metric spaces",
      "Differentiation in ℝⁿ",
      "Implicit functions",
    ]);
    const gradient = module.outline[1]?.children[1];
    expect(gradient?.terms.map((t) => t.label)).toEqual(["Gradient ∇f", "Jacobian matrix"]);
    expect(gradient?.terms[0]?.conceptId).not.toBeNull();
    expect(module).toMatchObject({ lecturer: "Prof. Kessler", examDate: "2027-02-18", chapterCount: 3 });
    expect(module.goals).toEqual({ long_term: 4, until_exam: 2, reference: 1, unassigned: 1 });
    expect(module.outline[2]?.terms[0]?.goal).toBeNull();
  });

  it("hides soft-deleted modules", async () => {
    const deleted = await data.db.module.create({
      data: { name: "Deleted module", deletedAt: new Date(), deviceId: data.deviceId },
    });
    const list = (await (await app.request("/api/modules")).json()) as ModuleSummary[];
    expect(list.some((m) => m.id === deleted.id)).toBe(false);
    expect((await app.request(`/api/modules/${deleted.id}`)).status).toBe(404);
  });

  it("seeding twice does not duplicate the example", async () => {
    await seedExample(data);
    const count = await data.db.module.count({ where: { name: "Analysis II" } });
    expect(count).toBe(1);
  });
});

describe("data rules", () => {
  it("generates time-ordered UUIDv7 IDs", async () => {
    const a = await data.db.module.create({ data: { name: "A", deviceId: data.deviceId } });
    const b = await data.db.module.create({ data: { name: "B", deviceId: data.deviceId } });
    expect(a.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a.id < b.id).toBe(true);
  });

  it("keeps the same device ID across restarts", () => {
    expect(loadDeviceId(data.dataDir)).toBe(data.deviceId);
  });
});

describe("serving the built web app", () => {
  let web: ReturnType<typeof createApp>;

  beforeAll(() => {
    const dir = mkdtempSync(join(tmpdir(), "sokra-web-"));
    mkdirSync(join(dir, "assets"));
    writeFileSync(join(dir, "index.html"), "<!doctype html><title>Sokra</title>");
    writeFileSync(join(dir, "assets", "app.js"), "console.log(1)");
    web = createApp(data, new IngestQueue(data), undefined, { webDir: dir });
  });

  it("serves index.html at the root and for client-side routes", async () => {
    for (const path of ["/", "/modules/abc"]) {
      const res = await web.request(path);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("<title>Sokra</title>");
    }
  });

  it("serves built assets", async () => {
    const res = await web.request("/assets/app.js");
    expect(await res.text()).toBe("console.log(1)");
  });

  it("keeps API 404s as 404s", async () => {
    expect((await web.request("/api/nope")).status).toBe(404);
  });

  it("does not serve the app without a build", async () => {
    expect((await app.request("/")).status).toBe(404);
  });
});
