/**
 * Entry point of the Docker image: apply pending migrations, then start the server, in one Node
 * process (the image has no shell). Bundled by scripts/bundle.ts into dist/serve.mjs; migrations are
 * read from ../prisma/migrations either way.
 */
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { resolveDataDir } from "../src/config.ts";
import { applyMigrations } from "../src/migrate.ts";

const dataDir = resolveDataDir();
mkdirSync(dataDir, { recursive: true });
const applied = applyMigrations(
  join(dataDir, "sokra.db"),
  resolve(import.meta.dirname, "../prisma/migrations"),
);
if (applied.length) console.log(`Applied ${applied.length} database migration(s): ${applied.join(", ")}`);

await import("../src/index.ts");
