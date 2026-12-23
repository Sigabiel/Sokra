import { serve } from "@hono/node-server";
import { DEFAULT_SERVER_PORT } from "@sokra/shared";
import { PriceCatalog } from "./ai/catalog.ts";
import { createServer, VERSION } from "./app.ts";
import type { Access } from "./auth/access.ts";
import { AuthService } from "./auth/auth.ts";
import { Registrations, SetupCode } from "./auth/registration.ts";
import { resolveDataDir, resolveHost, resolvePublicUrl, resolveWebDir, trustsProxy } from "./config.ts";
import { loadDeviceId } from "./db.ts";
import { LocalEmbedder } from "./semantic/embedder.ts";
import { installKind, UpdateChecker } from "./updates.ts";
import { localUserId, Workspaces } from "./workspaces.ts";

// A long-running server: a stray rejected promise (e.g. a failed model download inside a library)
// is logged instead of taking the whole app down, which under Docker would mean a restart loop.
process.on("unhandledRejection", (reason) => console.error("Unhandled rejection:", reason));

const port = Number(process.env.SOKRA_PORT ?? DEFAULT_SERVER_PORT);
const dataDir = resolveDataDir();
const publicUrl = resolvePublicUrl(dataDir);
// 127.0.0.1 unless told otherwise. Docker sets 0.0.0.0 inside the container and publishes the port to
// the host's 127.0.0.1 only; a reverse proxy in front makes it reachable at the public address.
const hostname = resolveHost(dataDir, publicUrl);
const localUser = localUserId(dataDir);
const registrations = new Registrations(publicUrl, localUser);
const service = await AuthService.open({ dataDir, publicUrl }, localUser, registrations);
registrations.service = service;

const prices = new PriceCatalog(dataDir);
void prices.refresh();
const workspaces = new Workspaces({
  dataDir,
  deviceId: loadDeviceId(dataDir),
  prices,
  embedder: new LocalEmbedder(dataDir),
});
// Every workspace opens now, so ingestion that was cut off by a restart carries on.
await workspaces.get(localUser);
await workspaces.openAll();

const access: Access = { service, registrations, publicUrl, localUserId: localUser, workspaces };
if (publicUrl && (await registrations.setupRequired())) registrations.setup = new SetupCode(publicUrl);

const install = installKind();
const updates = new UpdateChecker(
  VERSION,
  install,
  install !== "dev" && process.env.SOKRA_UPDATE_CHECK !== "0",
);
const app = createServer(access, { webDir: resolveWebDir(), updates, trustProxy: trustsProxy(dataDir) });

serve({ fetch: app.fetch, port, hostname }, (info) => {
  const mode = publicUrl ? `online at ${publicUrl.origin}, sign-in required` : "local, no sign-in";
  console.log(`Sokra ${VERSION} listening on ${hostname}:${info.port} (${mode}; data: ${dataDir})`);
});
