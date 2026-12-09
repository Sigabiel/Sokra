import { fileURLToPath } from "node:url";
import { API_PREFIX, DEFAULT_SERVER_PORT } from "@sokra/shared";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const serverPort = Number(process.env.SOKRA_PORT ?? DEFAULT_SERVER_PORT);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    port: Number(process.env.SOKRA_WEB_PORT ?? 5173),
    strictPort: true,
    // API calls go to the local Node server, which holds the keys and the database.
    proxy: { [API_PREFIX]: `http://127.0.0.1:${serverPort}` },
  },
  build: {
    // Served from the local machine, so bundle size costs no network time; splitting comes with real views.
    chunkSizeWarningLimit: 1500,
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
