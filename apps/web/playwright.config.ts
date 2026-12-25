import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

// E2E runs against its own server, ports and data folder, never against your dev server or ~/.sokra.
const webPort = 5174;
const demoPort = 5175;
const env = {
  SOKRA_DATA_DIR: join(tmpdir(), "sokra-e2e"),
  SOKRA_PORT: "8788",
  SOKRA_WEB_PORT: String(webPort),
  // Scripted model and web pages, so the research flow runs without keys (see architecture, Fake mode).
  SOKRA_FAKE_AI: "1",
  SOKRA_FAKE_DELAY_MS: "400",
};

// Start from an empty data folder: lectures and reviews from an earlier run would change what is due.
if (!process.env.TEST_WORKER_INDEX) rmSync(env.SOKRA_DATA_DIR, { recursive: true, force: true });

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${webPort}`, trace: "off" },
  projects: [
    {
      name: "chromium",
      testIgnore: /(lecture|demo)\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    // Lectures unlock concepts, which puts cards due; the other tests count due cards, so this runs after them.
    {
      name: "lectures",
      testMatch: /lecture\.spec\.ts/,
      dependencies: ["chromium"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    // The static demo of the app (src/demo), built and served without any server behind it.
    {
      name: "demo",
      testMatch: /demo\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        baseURL: `http://localhost:${demoPort}`,
      },
    },
  ],
  webServer: [
    {
      // Migrate and seed the e2e database, then start web app and API server as `pnpm dev` does.
      command: "pnpm --filter @sokra/server db:deploy && pnpm --filter @sokra/server db:seed && pnpm dev",
      cwd: "../..",
      env,
      // Wait for the API through the web proxy (502 until the server is up), not just for Vite.
      url: `http://localhost:${webPort}/api/health`,
      reuseExistingServer: false,
      timeout: 90_000,
    },
    {
      command: `pnpm build:demo && pnpm exec vite preview --mode demo --port ${demoPort} --strictPort`,
      url: `http://localhost:${demoPort}/`,
      reuseExistingServer: false,
      timeout: 90_000,
    },
  ],
});
