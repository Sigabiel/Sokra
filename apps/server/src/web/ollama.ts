import type { AiContext } from "../ai/run.ts";
import { stripInlineHtml } from "./html.ts";

/**
 * Ollama's hosted web search and page reader (https://docs.ollama.com/capabilities/web-search).
 * Both need an ollama.com key, the same one the Ollama Cloud provider uses.
 */
const BASE = "https://ollama.com/api";

export class WebError extends Error {
  constructor(
    readonly code: "no_search" | "fetch_failed" | "not_allowed" | "not_readable" | "blocked",
    message: string,
  ) {
    super(message);
  }
}

export const webFetch = (ctx: AiContext) => ctx.fetch ?? fetch;

export function ollamaKey(ctx: AiContext): string | undefined {
  return ctx.settings.getKey("ollama-cloud");
}

async function call<T>(ctx: AiContext, path: string, body: unknown): Promise<T> {
  const key = ollamaKey(ctx);
  if (!key) throw new WebError("no_search", "Web search needs an Ollama Cloud key");
  const res = await webFetch(ctx)(`${BASE}/${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new WebError("fetch_failed", `Ollama ${path} answered ${res.status}`);
  return (await res.json()) as T;
}

export interface SearchResult {
  title: string;
  url: string;
  /** A snippet of the page. */
  content: string;
}

export async function ollamaSearch(ctx: AiContext, query: string, max = 8): Promise<SearchResult[]> {
  const data = await call<{ results?: SearchResult[] }>(ctx, "web_search", {
    query,
    max_results: Math.min(10, Math.max(1, max)),
  });
  return (data.results ?? []).filter((r) => typeof r.url === "string");
}

export async function ollamaRead(
  ctx: AiContext,
  url: string,
): Promise<{ title: string; content: string; links: string[] }> {
  const data = await call<{ title?: string; content?: string; links?: string[] }>(ctx, "web_fetch", { url });
  return { title: data.title ?? "", content: stripInlineHtml(data.content ?? ""), links: data.links ?? [] };
}
