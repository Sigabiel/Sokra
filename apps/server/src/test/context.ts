import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MockLanguageModelV4 } from "ai/test";
import { inject } from "vitest";
import { PriceCatalog } from "../ai/catalog.ts";
import type { AiContext } from "../ai/run.ts";
import { openData } from "../db.ts";
import { SettingsStore } from "../settings/store.ts";

/** A mock model that answers "OK" and reports fixed token counts. */
export function mockModel(inputTokens = 1_000_000, outputTokens = 100_000) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: "OK" }],
      finishReason: { unified: "stop", raw: "stop" },
      usage: {
        inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: outputTokens, text: outputTokens, reasoning: 0 },
      },
      warnings: [],
    }),
  });
}

/**
 * Test context on its own copy of the migrated scratch database (test files run in parallel, and
 * SQLite allows one writer at a time), with its own settings folder (so keys and model choices don't
 * leak between test files) and a mock model instead of real providers.
 */
export function testContext(): AiContext {
  const dataDir = mkdtempSync(join(tmpdir(), "sokra-test-"));
  copyFileSync(join(inject("dataDir"), "sokra.db"), join(dataDir, "sokra.db"));
  const data = openData(dataDir);
  const settings = new SettingsStore(mkdtempSync(join(tmpdir(), "sokra-settings-")));
  // Never reaches models.dev: the catalog stays empty unless a test refreshes it with its own fetch.
  const prices = new PriceCatalog(dataDir, () => Promise.reject(new Error("offline in tests")));
  return {
    ...data,
    settings,
    prices,
    model: () => mockModel(),
    liveToken: async (_store, spec) => ({
      token: "test-token",
      apiVersion: "v1alpha",
      model: spec.slice(spec.indexOf(":") + 1),
    }),
  };
}
