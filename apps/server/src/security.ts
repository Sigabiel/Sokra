import type { MiddlewareHandler } from "hono";

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The hostname of a Host header or URL host (`example.org:8787` → `example.org`), lower case. */
function hostname(host: string): string {
  const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0];
  return (name ?? "").toLowerCase();
}

/**
 * The server listens on 127.0.0.1 by default, but any web page open in the browser can still send
 * requests to it. This guard keeps those pages out:
 * - Host must be local (or explicitly allowed), which defeats DNS rebinding (a foreign domain resolving
 *   to 127.0.0.1).
 * - An Origin, when the browser sends one, must be local (or allowed) too.
 * - Writes must be JSON (or a PDF upload), which a foreign page cannot send without a CORS preflight
 *   that we never allow.
 */
export function hostGuard(extraHosts: string[] = []): MiddlewareHandler {
  const allowed = new Set([...LOCAL_HOSTNAMES, ...extraHosts]);
  return async (c, next) => {
    const host = c.req.header("host");
    if (host && !allowed.has(hostname(host))) return c.json({ error: "forbidden_host" }, 403);

    const origin = c.req.header("origin");
    if (origin && origin !== "null") {
      let originHost = "";
      try {
        originHost = new URL(origin).host;
      } catch {}
      if (!allowed.has(hostname(originHost))) return c.json({ error: "forbidden_origin" }, 403);
    }

    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      const type = c.req.header("content-type") ?? "";
      const upload =
        type === "application/pdf" && c.req.method === "POST" && c.req.path.endsWith("/documents");
      if (!type.startsWith("application/json") && !upload) return c.json({ error: "json_required" }, 415);
    }
    await next();
  };
}

/** The guard with localhost only. */
export const localOnly = hostGuard();
