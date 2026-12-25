import { fileURLToPath } from "node:url";
import { API_PREFIX, DEFAULT_SERVER_PORT } from "@sokra/shared";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

const serverPort = Number(process.env.SOKRA_PORT ?? DEFAULT_SERVER_PORT);

/** The page around the demo: its own title, and no manifest, since the demo is not installable. */
const demoPage: Plugin = {
  name: "sokra-demo-page",
  transformIndexHtml: (html) =>
    html.replace(/\s*<link rel="manifest"[^>]*>/, "").replace(
      "<title>Sokra</title>",
      `<title>Sokra demo</title>
    <meta name="description" content="Click through Sokra with sample data: modules, sessions with the tutor, flashcards and concepts." />`,
    ),
};

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), mode === "demo" && demoPage],
  // The demo runs from any folder of a static host, next to the landing page.
  base: mode === "demo" ? "./" : "/",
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
    ...(mode === "demo" && { outDir: "../../site/demo", emptyOutDir: true }),
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
  },
}));
