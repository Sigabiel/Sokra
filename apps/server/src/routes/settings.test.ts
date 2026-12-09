import type { ModelChoices, ModelOption, ModelTestResult, ProviderStatus, UsageSummary } from "@sokra/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { estimateCost } from "../ai/prices.ts";
import type { AiContext } from "../ai/run.ts";
import { createApp } from "../app.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { testContext } from "../test/context.ts";

let ctx: AiContext;
let app: ReturnType<typeof createApp>;

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

beforeAll(() => {
  ctx = testContext();
  app = createApp(ctx, new IngestQueue(ctx));
});
afterAll(() => ctx.db.$disconnect());

describe("providers", () => {
  it("stores a key without ever returning it", async () => {
    const res = await app.request(
      "/api/settings/providers/anthropic",
      json("PUT", { apiKey: "sk-test-secret-a1b2" }),
    );
    const status = (await res.json()) as ProviderStatus;
    expect(status).toMatchObject({ id: "anthropic", ready: true, keyHint: "a1b2" });
    const list = await (await app.request("/api/settings/providers")).text();
    expect(list).not.toContain("sk-test-secret");
  });

  it("removes a key", async () => {
    await app.request("/api/settings/providers/openai", json("PUT", { apiKey: "sk-x-1234" }));
    const res = await app.request("/api/settings/providers/openai", json("PUT", { apiKey: null }));
    expect(((await res.json()) as ProviderStatus).ready).toBe(false);
  });

  it("treats a local Ollama as ready without a key once its address is saved", async () => {
    const list = (await (await app.request("/api/settings/providers")).json()) as ProviderStatus[];
    expect(list.find((p) => p.id === "ollama")).toMatchObject({ ready: false, local: true });
    const res = await app.request(
      "/api/settings/providers/ollama",
      json("PUT", { baseURL: "http://localhost:11434/v1" }),
    );
    expect((await res.json()) as ProviderStatus).toMatchObject({ ready: true, local: true });
  });

  it("lists Ollama Cloud models with the key as bearer token", async () => {
    const before = (await (await app.request("/api/settings/providers")).json()) as ProviderStatus[];
    expect(before.find((p) => p.id === "ollama-cloud")).toMatchObject({ ready: false, local: false });
    await app.request("/api/settings/providers/ollama-cloud", json("PUT", { apiKey: "oc-key-9z9z" }));

    const fetchMock = vi.fn(async () => Response.json({ data: [{ id: "kimi-k3:cloud" }] }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const res = await app.request("/api/settings/providers/ollama-cloud/models");
      expect(await res.json()).toEqual<ModelOption[]>([
        { spec: "ollama-cloud:kimi-k3:cloud", label: "kimi-k3:cloud", price: null },
      ]);
      expect(fetchMock).toHaveBeenCalledWith("https://ollama.com/v1/models", {
        headers: { Authorization: "Bearer oc-key-9z9z" },
        signal: expect.anything(),
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects unknown providers and invalid base URLs", async () => {
    expect((await app.request("/api/settings/providers/nope", json("PUT", {}))).status).toBe(404);
    const res = await app.request("/api/settings/providers/ollama", json("PUT", { baseURL: "file:///etc" }));
    expect(res.status).toBe(400);
  });
});

describe("model choice and test call", () => {
  it("saves a model per purpose", async () => {
    const res = await app.request(
      "/api/settings/models",
      json("PUT", { purpose: "chat", spec: "anthropic:claude-sonnet-5-5" }),
    );
    expect(((await res.json()) as ModelChoices).chat).toBe("anthropic:claude-sonnet-5-5");
  });

  it("rejects specs without a known provider", async () => {
    const res = await app.request("/api/settings/models", json("PUT", { purpose: "chat", spec: "foo:bar" }));
    expect(res.status).toBe(400);
  });

  it("runs a test call, logs it and prices it", async () => {
    const res = await app.request("/api/settings/models/chat/test", json("POST", {}));
    expect(res.status).toBe(200);
    const result = (await res.json()) as ModelTestResult;
    // Mock usage: 1M input, 0.1M output tokens at $2 / $10 per million.
    expect(result).toMatchObject({ text: "OK", inputTokens: 1_000_000, outputTokens: 100_000, costUsd: 3 });

    const usage = (await (await app.request("/api/usage?range=week")).json()) as UsageSummary;
    expect(usage.groups.text.costUsd).toBeGreaterThanOrEqual(3);
    expect(usage.byModel.find((m) => m.model === "claude-sonnet-5-5")?.purposes).toContain("chat");
    expect(usage.perDay).toHaveLength(7);
  });

  it("reports a missing model choice instead of calling anything", async () => {
    const res = await app.request("/api/settings/models/vision/test", json("POST", {}));
    expect(res.status).toBe(400);
  });
});

describe("budget", () => {
  it("validates and stores the monthly limit", async () => {
    const ok = await app.request(
      "/api/settings/budget",
      json("PUT", { monthlyLimitUsd: 10, warnAtPercent: 80 }),
    );
    expect(ok.status).toBe(200);
    const bad = await app.request(
      "/api/settings/budget",
      json("PUT", { monthlyLimitUsd: -1, warnAtPercent: 80 }),
    );
    expect(bad.status).toBe(400);
  });
});

describe("prices", () => {
  it("prices tokens, minutes, local and unknown models", () => {
    const tokens = { inputTokens: 2_000_000, outputTokens: 1_000_000, audioSeconds: 0 };
    expect(estimateCost("anthropic:claude-haiku-5-5", tokens, false)).toBeCloseTo(0.7);
    expect(
      estimateCost("google:gemini-4-live", { inputTokens: 0, outputTokens: 0, audioSeconds: 600 }, false),
    ).toBeCloseTo(0.13);
    expect(estimateCost("ollama:qwen3", tokens, true)).toBe(0);
    expect(estimateCost("openai:unknown-model", tokens, false)).toBeNull();
  });
});
