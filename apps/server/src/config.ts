import { existsSync, readFileSync } from "node:fs";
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

/** The server's own settings in the data folder, written by `sokra config set`. */
interface ServerConfigFile {
  publicUrl?: string;
}

function readConfigFile(dataDir: string): ServerConfigFile {
  const file = join(dataDir, "config.json");
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as ServerConfigFile;
  } catch {
    throw new Error(`${file} is not valid JSON. Fix or delete it, then start Sokra again.`);
  }
}

/**
 * The address Sokra is reachable at from outside, such as `https://sokra.example.org`, or null when
 * it only runs on this device. With an address Sokra asks everyone to sign in; without one there is
 * no sign-in and every request belongs to the local user. From `SOKRA_PUBLIC_URL`, else from
 * `config.json` in the data folder (`sokra config set url …`). HTTPS comes from a reverse proxy.
 */
export function resolvePublicUrl(dataDir: string, env: NodeJS.ProcessEnv = process.env): URL | null {
  const value = env.SOKRA_PUBLIC_URL?.trim() || readConfigFile(dataDir).publicUrl?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`Public address "${value}" is not a URL. Use one like https://sokra.example.org`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new Error(`Public address "${value}" must start with https:// (or http:// for a local test).`);
  if (url.pathname !== "/" || url.search || url.hash)
    throw new Error(`Public address "${value}" must be the bare origin, without a path.`);
  return new URL(url.origin);
}

/**
 * Whether a reverse proxy sits in front of Sokra, so `X-Forwarded-For` holds the client's address
 * (used to rate-limit sign-in attempts). Off by default: without a proxy anyone could set that header.
 */
export function trustsProxy(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.SOKRA_TRUST_PROXY === "1" || env.SOKRA_TRUST_PROXY === "true";
}
