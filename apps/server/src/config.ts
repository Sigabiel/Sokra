import { homedir } from "node:os";
import { join, resolve } from "node:path";

/**
 * Where Sokra keeps its data on this device: database, blobs and keys.
 * `SOKRA_DATA_DIR` overrides the default `~/.sokra`. Never inside the repository.
 */
export function resolveDataDir(env: NodeJS.ProcessEnv = process.env): string {
  return resolve(env.SOKRA_DATA_DIR ?? join(homedir(), ".sokra"));
}

export function databaseUrl(dataDir: string): string {
  return `file:${join(dataDir, "sokra.db")}`;
}

export function blobDir(dataDir: string): string {
  return join(dataDir, "blobs");
}

/**
 * The built web app (`apps/web/dist`) that the server serves next to the API: set by the `sokra`
 * launcher and the Docker image. Unset in development, where Vite serves the app.
 */
export function resolveWebDir(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.SOKRA_WEB_DIR ? resolve(env.SOKRA_WEB_DIR) : undefined;
}
