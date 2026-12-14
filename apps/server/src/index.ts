import { serve } from "@hono/node-server";
import { DEFAULT_SERVER_PORT } from "@sokra/shared";
import { PriceCatalog } from "./ai/catalog.ts";
import { aiContext } from "./ai/run.ts";
import { createApp } from "./app.ts";
import { resolveDataDir } from "./config.ts";
import { openData } from "./db.ts";
import { IngestQueue } from "./ingest/queue.ts";
import { ensureSearchIndex } from "./ingest/search.ts";
import { LocalEmbedder } from "./semantic/embedder.ts";
import { SemanticIndex } from "./semantic/index.ts";
import { VectorStore } from "./semantic/vectors.ts";
import { SettingsStore } from "./settings/store.ts";

const port = Number(process.env.SOKRA_PORT ?? DEFAULT_SERVER_PORT);
const dataDir = resolveDataDir();
const prices = new PriceCatalog(dataDir);
const ctx = aiContext(openData(dataDir), new SettingsStore(dataDir), prices);
void prices.refresh();
await ensureSearchIndex(ctx.db);
const embedder = new LocalEmbedder(dataDir);
ctx.semantic = new SemanticIndex(ctx, embedder, new VectorStore(dataDir, embedder.model, embedder.dims));
ctx.semantic.start();
const queue = new IngestQueue(ctx);
await queue.resume();

// Bind to localhost only: the server holds API keys and learning data and must not be reachable from the network.
serve({ fetch: createApp(ctx, queue).fetch, port, hostname: "127.0.0.1" }, (info) => {
  console.log(`Sokra server listening on http://127.0.0.1:${info.port} (data: ${dataDir})`);
});
