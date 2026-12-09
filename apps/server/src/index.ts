import { serve } from "@hono/node-server";
import { DEFAULT_SERVER_PORT } from "@sokra/shared";
import { createApp } from "./app.ts";

const port = Number(process.env.SOKRA_PORT ?? DEFAULT_SERVER_PORT);

// Bind to localhost only: the server holds API keys and learning data and must not be reachable from the network.
serve({ fetch: createApp().fetch, port, hostname: "127.0.0.1" }, (info) => {
  console.log(`Sokra server listening on http://127.0.0.1:${info.port}`);
});
