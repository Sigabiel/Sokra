/**
 * Database tasks. Wraps the Prisma CLI so the data folder exists and the right database is used,
 * the same way on macOS, Linux and Windows.
 *
 *   tsx scripts/db.ts deploy           regenerate the Prisma client, then apply pending migrations to the real
 *                                      database (~/.sokra or SOKRA_DATA_DIR); `pnpm dev` runs this, so a pull
 *                                      with schema changes only needs a restart of `pnpm dev`
 *   tsx scripts/db.ts migrate <name>   create a migration after a schema change, against a scratch database
 *                                      in apps/server/.data, so authoring never touches your learning data
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { resolveDataDir } from "../src/config.ts";

const [command, name] = process.argv.slice(2);

function prisma(args: string[], dataDir: string, ...more: string[][]) {
  mkdirSync(dataDir, { recursive: true });
  for (const step of [args, ...more]) {
    const result = spawnSync("prisma", step, {
      stdio: "inherit",
      shell: process.platform === "win32",
      env: { ...process.env, SOKRA_DATA_DIR: dataDir },
    });
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
  process.exit(0);
}

switch (command) {
  case "deploy":
    // The client must match the schema, or queries fail after a pull that changed it.
    prisma(["generate"], resolveDataDir(), ["migrate", "deploy"]);
    break;
  case "migrate":
    if (!name) throw new Error("Usage: tsx scripts/db.ts migrate <name>");
    prisma(["migrate", "dev", "--name", name], resolve(import.meta.dirname, "../.data"));
    break;
  default:
    throw new Error(`Unknown command "${command ?? ""}". Use deploy or migrate.`);
}
