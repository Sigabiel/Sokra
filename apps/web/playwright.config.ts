import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.SOKRA_WEB_PORT ?? 5173);

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${port}`, trace: "off" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  ],
  // Starts web app and API server together, as `pnpm dev` does. Reuses a running dev server locally.
  webServer: {
    command: "pnpm --dir ../.. dev",
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
