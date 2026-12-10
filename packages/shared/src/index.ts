/** Types and constants shared by the web app and the server. */

export * from "./api.ts";
export * from "./settings.ts";
export * from "./visualKit.ts";

/** Every API route lives under this prefix; the web dev server proxies it to the Node server. */
export const API_PREFIX = "/api";

/** Default port of the local API server (`SOKRA_PORT` overrides it). */
export const DEFAULT_SERVER_PORT = 8787;

export interface HealthResponse {
  status: "ok";
  version: string;
}
