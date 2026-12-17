import { serve } from "@hono/node-server";
import { DEFAULT_SERVER_PORT } from "@sokra/shared";
import { PriceCatalog } from "./ai/catalog.ts";
import { aiContext } from "./ai/run.ts";
import { createApp, VERSION } from "./app.ts";
import { syncDefinitionCards } from "./cards/definitions.ts";
import { resolveDataDir, resolveWebDir } from "./config.ts";
import { openData } from "./db.ts";
import { IngestQueue } from "./ingest/queue.ts";
import { ensureSearchIndex } from "./ingest/search.ts";
import { LocalEmbedder } from "./semantic/embedder.ts";
import { SemanticIndex } from "./semantic/index.ts";
import { VectorStore } from "./semantic/vectors.ts";
import { SettingsStore } from "./settings/store.ts";
import { installKind, UpdateChecker } from "./updates.ts";

// A long-running server: a stray rejected promise (e.g. a failed model download inside a library)
// is logged instead of taking the whole app down, which under Docker would mean a restart loop.
process.on("unhandledRejection", (reason) => console.error("Unhandled rejection:", reason));

const port = Number(process.env.SOKRA_PORT ?? DEFAULT_SERVER_PORT);
// 127.0.0.1 unless told otherwise. Docker sets 0.0.0.0 inside the container and publishes the port to
// the host's 127.0.0.1 only.
const hostname = process.env.SOKRA_HOST ?? "127.0.0.1";
const dataDir = resolveDataDir();
const prices = new PriceCatalog(dataDir);
const ctx = aiContext(openData(dataDir), new SettingsStore(dataDir), prices);
void prices.refresh();
await ensureSearchIndex(ctx.db);
const embedder = new LocalEmbedder(dataDir);
ctx.semantic = new SemanticIndex(ctx, embedder, new VectorStore(dataDir, embedder.model, embedder.dims));
ctx.semantic.start();
// Concepts chosen before definition cards existed get theirs.
await syncDefinitionCards(ctx);
const queue = new IngestQueue(ctx);
await queue.resume();

const webDir = resolveWebDir();
const install = installKind();
const updates = new UpdateChecker(
  VERSION,
  install,
  install !== "dev" && process.env.SOKRA_UPDATE_CHECK !== "0",
);
const app = createApp(ctx, queue, undefined, { webDir, updates });

// The server holds API keys and learning data and has no login yet: it must not be reachable from the
// network. The host guard in security.ts only lets localhost through.
serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.log(`Sokra ${VERSION} listening on ${hostname}:${info.port} (data: ${dataDir})`);
});
