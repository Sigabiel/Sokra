import type { AiContext } from "../ai/run.ts";
import { ollamaKey, ollamaSearch, type SearchResult } from "./ollama.ts";
import { type ReadPage, readPage } from "./reader.ts";

/** Search and page reading as the research agents use them; tests and the fake mode swap them. */
export interface WebTools {
  search(query: string, max?: number): Promise<SearchResult[]>;
  read(url: string): Promise<ReadPage>;
  /** Search is set up (the first backend needs an Ollama Cloud key). */
  ready(): boolean;
}

export function webTools(ctx: AiContext): WebTools {
  return (
    ctx.web ?? {
      search: (query, max) => ollamaSearch(ctx, query, max),
      read: (url) => readPage(ctx, url),
      ready: () => Boolean(ollamaKey(ctx)),
    }
  );
}
