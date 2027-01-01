import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ModelPrice, ProviderId } from "@sokra/shared";

/**
 * Current list prices from models.dev, the open model catalog that opencode (and so OpenChamber)
 * uses. Fetched at most once a day and cached in the data folder, so costs still work offline.
 * The built-in table in prices.ts is the fallback for models the catalog doesn't know.
 */
export const CATALOG_URL = "https://models.dev/api.json";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Sokra provider → models.dev provider ID. Local and custom servers have no list prices. */
const CATALOG_IDS: Partial<Record<ProviderId, string>> = {
  google: "google",
  anthropic: "anthropic",
  openai: "openai",
  "ollama-cloud": "ollama-cloud",
};

interface CatalogFile {
  fetchedAt: string;
  /** Keyed by `<provider>:<model>` spec. */
  prices: Record<string, ModelPrice>;
  /** Context windows in tokens, same keys. Missing in files written by older versions. */
  limits?: Record<string, number>;
}

type ApiJson = Record<
  string,
  {
    models?: Record<
      string,
      { cost?: { input?: number; output?: number; cache_read?: number }; limit?: { context?: number } }
    >;
  }
>;

export class PriceCatalog {
  private readonly file: string;
  private data: CatalogFile | null;
  private pending: Promise<void> | null = null;

  constructor(
    dataDir: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    this.file = join(dataDir, "price-catalog.json");
    this.data = existsSync(this.file) ? (JSON.parse(readFileSync(this.file, "utf8")) as CatalogFile) : null;
  }

  /** ISO date of the last successful fetch, or null if the catalog was never reached. */
  fetchedAt(): string | null {
    return this.data?.fetchedAt ?? null;
  }

  get(spec: string): ModelPrice | null {
    return this.data?.prices[spec] ?? null;
  }

  /** The model's context window in tokens, or null if the catalog doesn't know it. */
  contextLimit(spec: string): number | null {
    return this.data?.limits?.[spec] ?? null;
  }

  /** Fetches the catalog if it is older than a day. Never throws: costs fall back to the built-in table. */
  refresh(force = false): Promise<void> {
    const age = this.data?.limits ? Date.now() - Date.parse(this.data.fetchedAt) : Number.POSITIVE_INFINITY;
    if (!force && age < MAX_AGE_MS) return Promise.resolve();
    this.pending ??= this.load().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  private async load() {
    try {
      const res = await this.fetchFn(CATALOG_URL, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`models.dev answered HTTP ${res.status}`);
      const body = (await res.json()) as ApiJson;
      const prices: Record<string, ModelPrice> = {};
      const limits: Record<string, number> = {};
      for (const [sokraId, catalogId] of Object.entries(CATALOG_IDS)) {
        for (const [model, info] of Object.entries(body[catalogId]?.models ?? {})) {
          const window = info.limit?.context;
          if (typeof window === "number" && window > 0) limits[`${sokraId}:${model}`] = window;
          const cost = info.cost;
          if (typeof cost?.input !== "number" || typeof cost.output !== "number") continue;
          prices[`${sokraId}:${model}`] = {
            inputPerMTok: cost.input,
            outputPerMTok: cost.output,
            ...(typeof cost.cache_read === "number" ? { cacheReadPerMTok: cost.cache_read } : {}),
          };
        }
      }
      this.data = { fetchedAt: new Date().toISOString(), prices, limits };
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.data));
      renameSync(tmp, this.file);
    } catch (error) {
      console.warn(`Price catalog not updated: ${error instanceof Error ? error.message : error}`);
    }
  }
}
