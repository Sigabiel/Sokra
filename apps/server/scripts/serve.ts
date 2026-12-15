/**
 * Entry point of the Docker image: apply pending migrations, then start the server. The image has
 * no shell, so this runs as `node --import tsx scripts/serve.ts`; the Prisma CLI is started with the
 * same Node binary (its `#!/usr/bin/env node` line would need /usr/bin/env).
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { resolveDataDir } from "../src/config.ts";

mkdirSync(resolveDataDir(), { recursive: true });
const prisma = createRequire(import.meta.url).resolve("prisma/build/index.js");
const migrate = spawnSync(process.execPath, [prisma, "migrate", "deploy"], { stdio: "inherit" });
if (migrate.status !== 0) process.exit(migrate.status ?? 1);

await import("../src/index.ts");
