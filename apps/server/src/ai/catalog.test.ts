import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CATALOG_URL, PriceCatalog } from "./catalog.ts";
import { estimateCost } from "./prices.ts";

const API_JSON = {
  "ollama-cloud": {
    models: {
      "kimi-k3:cloud": { cost: { input: 0.6, output: 2.5, cache_read: 0.15 } },
      "no-price": {},
    },
  },
  anthropic: {
    models: { "claude-haiku-5-5": { cost: { input: 0.2, output: 1 }, limit: { context: 1_000_000 } } },
  },
  "some-other-provider": { models: { x: { cost: { input: 9, output: 9 } } } },
};

const tokens = { inputTokens: 1_000_000, outputTokens: 1_000_000, audioSeconds: 0 };

function catalog(dir = mkdtempSync(join(tmpdir(), "sokra-catalog-"))) {
  const fetchFn = vi.fn(async () => Response.json(API_JSON));
  return { dir, fetchFn, prices: new PriceCatalog(dir, fetchFn as unknown as typeof fetch) };
}

describe("price catalog", () => {
  it("reads models.dev prices for the providers Sokra knows", async () => {
    const { prices, fetchFn } = catalog();
    expect(prices.fetchedAt()).toBeNull();
    await prices.refresh();
    expect(fetchFn).toHaveBeenCalledWith(CATALOG_URL, expect.anything());
    expect(prices.get("ollama-cloud:kimi-k3:cloud")).toEqual({
      inputPerMTok: 0.6,
      outputPerMTok: 2.5,
      cacheReadPerMTok: 0.15,
    });
    expect(prices.get("ollama-cloud:no-price")).toBeNull();
    expect(prices.get("some-other-provider:x")).toBeNull();
    expect(prices.contextLimit("anthropic:claude-haiku-5-5")).toBe(1_000_000);
    expect(prices.contextLimit("ollama-cloud:kimi-k3:cloud")).toBeNull();
  });

  it("prefers catalog prices over the built-in table and falls back to it", async () => {
    const { prices } = catalog();
    await prices.refresh();
    expect(estimateCost("ollama-cloud:kimi-k3:cloud", tokens, false, prices)).toBeCloseTo(3.1);
    expect(estimateCost("anthropic:claude-haiku-5-5", tokens, false, prices)).toBeCloseTo(1.2);
    expect(estimateCost("anthropic:claude-sonnet-5-5", tokens, false, prices)).toBeCloseTo(12);
    expect(estimateCost("ollama-cloud:unknown", tokens, false, prices)).toBeNull();
  });

  it("fetches at most once a day and keeps the cache across restarts", async () => {
    const first = catalog();
    await first.prices.refresh();
    await first.prices.refresh();
    expect(first.fetchFn).toHaveBeenCalledTimes(1);

    const restarted = catalog(first.dir);
    await restarted.prices.refresh();
    expect(restarted.fetchFn).not.toHaveBeenCalled();
    expect(restarted.prices.get("anthropic:claude-haiku-5-5")?.inputPerMTok).toBe(0.2);
  });

  it("keeps working when models.dev can't be reached", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sokra-catalog-"));
    const prices = new PriceCatalog(dir, (async () => new Response("", { status: 503 })) as typeof fetch);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(prices.refresh()).resolves.toBeUndefined();
    expect(prices.fetchedAt()).toBeNull();
    expect(estimateCost("anthropic:claude-sonnet-5-5", tokens, false, prices)).toBeCloseTo(12);
  });

  it("fetches again when the cached file is from before it held context windows", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sokra-catalog-"));
    writeFileSync(
      join(dir, "price-catalog.json"),
      JSON.stringify({ fetchedAt: new Date().toISOString(), prices: {} }),
    );
    const { prices, fetchFn } = catalog(dir);
    await prices.refresh();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
