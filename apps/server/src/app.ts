import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { API_PREFIX, type HealthResponse, type UpdateStatus } from "@sokra/shared";
import { Hono } from "hono";
import type { AiContext } from "./ai/run.ts";
import { type Access, accountRoutes, clientIp, currentUser } from "./auth/access.ts";
import { ConceptExtractor } from "./concepts/extract.ts";
import type { IngestQueue } from "./ingest/queue.ts";
import { SectionLinker } from "./ingest/relink.ts";
import { Reminders } from "./push/reminders.ts";
import { ResearchRunner } from "./research/runner.ts";
import { cardRoutes } from "./routes/cards.ts";
import { conceptRoutes } from "./routes/concepts.ts";
import { documentRoutes, searchRoutes, sectionRoutes } from "./routes/documents.ts";
import { moduleRoutes } from "./routes/modules.ts";
import { progressRoutes } from "./routes/progress.ts";
import { pushRoutes } from "./routes/push.ts";
import { researchRoutes } from "./routes/research.ts";
import { semanticRoutes } from "./routes/semantic.ts";
import { sessionRoutes } from "./routes/sessions.ts";
import { settingsRoutes, usageRoutes } from "./routes/settings.ts";
import { streakRoutes } from "./routes/streak.ts";
import { hostGuard } from "./security.ts";
import { installKind, UpdateChecker } from "./updates.ts";

/**
 * The release version, kept in the root package.json; bump it there to publish a release. The
 * bundled server (Docker) gets it at build time as SOKRA_VERSION.
 */
export const VERSION: string =
  process.env.SOKRA_VERSION ??
  JSON.parse(readFileSync(join(import.meta.dirname, "../../../package.json"), "utf8")).version;

/**
 * One user's API: their modules, material, sessions, cards, concepts, settings and usage, all read
 * from and written to their own workspace (see workspaces.ts). Mounted under /api.
 */
export function workspaceApi(
  ctx: AiContext,
  queue: IngestQueue,
  extractor = new ConceptExtractor(ctx),
  reminders = new Reminders(ctx),
  research = new ResearchRunner(ctx),
) {
  const linker = new SectionLinker(ctx);
  const routes = new Hono()
    // Any change may touch material or concepts: let semantic search catch up (debounced, cheap
    // when nothing changed, because it compares text hashes).
    .use(async (c, next) => {
      await next();
      if (c.req.method !== "GET") ctx.semantic?.schedule();
    })
    .route("/modules", moduleRoutes(ctx, extractor, linker))
    .route("/documents", documentRoutes(ctx, queue, linker))
    .route("/sections", sectionRoutes(ctx))
    .route("/search", searchRoutes(ctx))
    .route("/sessions", sessionRoutes(ctx))
    .route("/research", researchRoutes(ctx, research))
    .route("/cards", cardRoutes(ctx))
    .route("/concepts", conceptRoutes(ctx))
    .route("/settings", settingsRoutes(ctx))
    .route("/streak", streakRoutes(ctx))
    .route("/progress", progressRoutes(ctx))
    .route("/semantic", semanticRoutes(ctx))
    .route("/usage", usageRoutes(ctx))
    .route("/push", pushRoutes(ctx, reminders));
  return new Hono().route(API_PREFIX, routes);
}

export interface ServerOptions {
  /** Folder of the built web app (`apps/web/dist`). When set, the server also serves the app. */
  webDir?: string;
  /** Checks GitHub for newer releases; by default off, as in tests and dev checkouts. */
  updates?: UpdateChecker;
  /** Behind a reverse proxy: take the client address for rate limits from X-Forwarded-For. */
  trustProxy?: boolean;
}

/**
 * The whole server: guard, health and updates, accounts, then each request handed to the API of the
 * user it belongs to. Separate from the Node listener so tests can call it directly.
 */
export function createServer(access: Access, options: ServerOptions = {}) {
  const updates = options.updates ?? new UpdateChecker(VERSION, installKind(), false);
  const api = new Hono<{ Variables: { userId: string } }>()
    .use(hostGuard(access.publicUrl ? [access.publicUrl.hostname.toLowerCase()] : []))
    .get("/health", (c) => c.json<HealthResponse>({ status: "ok", version: VERSION }))
    .route(
      "/",
      accountRoutes(access, (c) => clientIp(c, options.trustProxy ?? false)),
    )
    // Everything below needs a user: in local mode always the local user, online the signed-in one.
    .use(async (c, next) => {
      const user = await currentUser(access, c.req.raw.headers);
      if (!user) return c.json({ error: "unauthorized" }, 401);
      c.set("userId", user.id);
      await next();
    })
    .get("/updates", async (c) => c.json<UpdateStatus>(await updates.status()))
    .all("*", async (c) => {
      const workspace = await access.workspaces.get(c.get("userId"));
      return workspace.api.fetch(c.req.raw, c.env);
    });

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

/**
 * A server for one workspace with no accounts, as in local mode: what most tests need.
 */
export function createApp(
  ctx: AiContext,
  queue: IngestQueue,
  extractor = new ConceptExtractor(ctx),
  options: ServerOptions & { reminders?: Reminders; research?: ResearchRunner } = {},
) {
  const api = workspaceApi(ctx, queue, extractor, options.reminders, options.research);
  const access: Access = {
    service: null,
    publicUrl: null,
    localUserId: "local",
    workspaces: { get: async () => ({ api }) },
  };
  return createServer(access, options);
}
