import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestProject } from "vitest/node";

/** Applies all migrations to a fresh database, the same way `pnpm dev` does on start. */
export default function setup(project: TestProject) {
  const dataDir = mkdtempSync(join(tmpdir(), "sokra-test-"));
  execFileSync("tsx", ["scripts/db.ts", "deploy"], {
    env: { ...process.env, SOKRA_DATA_DIR: dataDir },
    stdio: "pipe",
    shell: process.platform === "win32",
  });
  project.provide("dataDir", dataDir);
  return () => rmSync(dataDir, { recursive: true, force: true });
}

declare module "vitest" {
  export interface ProvidedContext {
    dataDir: string;
  }
}
