import { serve } from "@hono/node-server";
import { DEFAULT_SERVER_PORT } from "@sokra/shared";
import { aiContext } from "./ai/run.ts";
import { createApp } from "./app.ts";
import { resolveDataDir } from "./config.ts";
import { openData } from "./db.ts";
import { SettingsStore } from "./settings/store.ts";

const port = Number(process.env.SOKRA_PORT ?? DEFAULT_SERVER_PORT);
const dataDir = resolveDataDir();
const ctx = aiContext(openData(dataDir), new SettingsStore(dataDir));

// Bind to localhost only: the server holds API keys and learning data and must not be reachable from the network.
serve({ fetch: createApp(ctx).fetch, port, hostname: "127.0.0.1" }, (info) => {
  console.log(`Sokra server listening on http://127.0.0.1:${info.port} (data: ${dataDir})`);
});
