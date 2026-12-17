import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { API_PREFIX, type HealthResponse, type UpdateStatus } from "@sokra/shared";
import { Hono } from "hono";
import type { AiContext } from "./ai/run.ts";
import { ConceptExtractor } from "./concepts/extract.ts";
import type { IngestQueue } from "./ingest/queue.ts";
import { Reminders } from "./push/reminders.ts";
import { cardRoutes } from "./routes/cards.ts";
import { conceptRoutes } from "./routes/concepts.ts";
import { documentRoutes, searchRoutes, sectionRoutes } from "./routes/documents.ts";
import { moduleRoutes } from "./routes/modules.ts";
import { pushRoutes } from "./routes/push.ts";
import { semanticRoutes } from "./routes/semantic.ts";
import { sessionRoutes } from "./routes/sessions.ts";
import { settingsRoutes, usageRoutes } from "./routes/settings.ts";
import { localOnly } from "./security.ts";
import { installKind, UpdateChecker } from "./updates.ts";

/**
 * The release version, kept in the root package.json; bump it there to publish a release. The
 * bundled server (Docker) gets it at build time as SOKRA_VERSION.
 */
export const VERSION: string =
  process.env.SOKRA_VERSION ??
  JSON.parse(readFileSync(join(import.meta.dirname, "../../../package.json"), "utf8")).version;

export interface AppOptions {
  /** Folder of the built web app (`apps/web/dist`). When set, the server also serves the app. */
  webDir?: string;
  /** Checks GitHub for newer releases; by default off, as in tests and dev checkouts. */
  updates?: UpdateChecker;
  /** Reminder notifications; by default without the timer, which index.ts starts. */
  reminders?: Reminders;
}

/** The API as a Hono app, separate from the Node listener so tests can call it directly. */
export function createApp(
  ctx: AiContext,
  queue: IngestQueue,
  extractor = new ConceptExtractor(ctx),
  options: AppOptions = {},
) {
  const updates = options.updates ?? new UpdateChecker(VERSION, installKind(), false);
  const reminders = options.reminders ?? new Reminders(ctx);
  const api = new Hono()
    .use(localOnly)
    // Any change may touch material or concepts: let semantic search catch up (debounced, cheap
    // when nothing changed, because it compares text hashes).
    .use(async (c, next) => {
      await next();
      if (c.req.method !== "GET") ctx.semantic?.schedule();
    })
    .get("/health", (c) => c.json<HealthResponse>({ status: "ok", version: VERSION }))
    .get("/updates", async (c) => c.json<UpdateStatus>(await updates.status()))
    .route("/modules", moduleRoutes(ctx, extractor))
    .route("/documents", documentRoutes(ctx, queue))
    .route("/sections", sectionRoutes(ctx))
    .route("/search", searchRoutes(ctx))
    .route("/sessions", sessionRoutes(ctx))
    .route("/cards", cardRoutes(ctx))
    .route("/concepts", conceptRoutes(ctx))
    .route("/settings", settingsRoutes(ctx))
    .route("/semantic", semanticRoutes(ctx))
    .route("/usage", usageRoutes(ctx))
    .route("/push", pushRoutes(ctx, reminders));

  const app = new Hono().route(API_PREFIX, api);
  const webDir = options.webDir;
  if (webDir && existsSync(join(webDir, "index.html"))) {
    // The installed app (`sokra`, Docker) runs one process: the API plus the built web app. Unknown
    // paths outside the API get index.html, so the client-side router can resolve deep links.
    app
      .use("*", serveStatic({ root: webDir }))
      .get("*", (c, next) =>
        c.req.path.startsWith(`${API_PREFIX}/`)
          ? next()
          : serveStatic({ root: webDir, path: "index.html" })(c, next),
      );
  }
  return app;
}
