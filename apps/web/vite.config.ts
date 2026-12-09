import { API_PREFIX, DEFAULT_SERVER_PORT } from "@sokra/shared";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const serverPort = Number(process.env.SOKRA_PORT ?? DEFAULT_SERVER_PORT);

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.SOKRA_WEB_PORT ?? 5173),
    // API calls go to the local Node server, which holds the keys and the database.
    proxy: { [API_PREFIX]: `http://127.0.0.1:${serverPort}` },
  },
});
