import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestProject } from "vitest/node";
import { MIGRATIONS_DIR } from "../layout.ts";
import { applyMigrations } from "../migrate.ts";

/**
 * Regenerates the Prisma client the way `pnpm dev` does on start, then migrates one scratch database
 * that every test file copies.
 */
export default function setup(project: TestProject) {
  const dataDir = mkdtempSync(join(tmpdir(), "sokra-test-"));
  execFileSync("tsx", ["scripts/db.ts", "deploy"], {
    env: { ...process.env, SOKRA_DATA_DIR: dataDir },
    stdio: "pipe",
    shell: process.platform === "win32",
  });
  applyMigrations(join(dataDir, "sokra.db"), MIGRATIONS_DIR);
  project.provide("dataDir", dataDir);
  return () => rmSync(dataDir, { recursive: true, force: true });
}

declare module "vitest" {
  export interface ProvidedContext {
    dataDir: string;
  }
}
