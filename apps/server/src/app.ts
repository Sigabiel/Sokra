import { API_PREFIX, type HealthResponse } from "@sokra/shared";
import { Hono } from "hono";
import type { AiContext } from "./ai/run.ts";
import { ConceptExtractor } from "./concepts/extract.ts";
import type { IngestQueue } from "./ingest/queue.ts";
import { cardRoutes } from "./routes/cards.ts";
import { conceptRoutes } from "./routes/concepts.ts";
import { documentRoutes, searchRoutes, sectionRoutes } from "./routes/documents.ts";
import { moduleRoutes } from "./routes/modules.ts";
import { semanticRoutes } from "./routes/semantic.ts";
import { sessionRoutes } from "./routes/sessions.ts";
import { settingsRoutes, usageRoutes } from "./routes/settings.ts";
import { localOnly } from "./security.ts";

export const VERSION = "0.0.0";

/** The API as a Hono app, separate from the Node listener so tests can call it directly. */
export function createApp(ctx: AiContext, queue: IngestQueue, extractor = new ConceptExtractor(ctx)) {
  const api = new Hono()
    .use(localOnly)
    // Any change may touch material or concepts: let semantic search catch up (debounced, cheap
    // when nothing changed, because it compares text hashes).
    .use(async (c, next) => {
      await next();
      if (c.req.method !== "GET") ctx.semantic?.schedule();
    })
    .get("/health", (c) => c.json<HealthResponse>({ status: "ok", version: VERSION }))
    .route("/modules", moduleRoutes(ctx, extractor))
    .route("/documents", documentRoutes(ctx, queue))
    .route("/sections", sectionRoutes(ctx))
    .route("/search", searchRoutes(ctx))
    .route("/sessions", sessionRoutes(ctx))
    .route("/cards", cardRoutes(ctx))
    .route("/concepts", conceptRoutes(ctx))
    .route("/settings", settingsRoutes(ctx))
    .route("/semantic", semanticRoutes(ctx))
    .route("/usage", usageRoutes(ctx));

  return new Hono().route(API_PREFIX, api);
}
