import type { MiddlewareHandler } from "hono";

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * The server listens on 127.0.0.1 only, but any web page open in the browser can still send requests
 * to it. This guard keeps those pages out:
 * - Host must be local, which defeats DNS rebinding (a foreign domain resolving to 127.0.0.1).
 * - An Origin, when the browser sends one, must be local too.
 * - Writes must be JSON (or a PDF upload), which a foreign page cannot send without a CORS preflight
 *   that we never allow.
 */
export const localOnly: MiddlewareHandler = async (c, next) => {
  const host = c.req.header("host");
  if (host && !LOCAL_HOST.test(host)) return c.json({ error: "forbidden_host" }, 403);

  const origin = c.req.header("origin");
  if (origin && origin !== "null") {
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch {}
    if (!LOCAL_HOST.test(originHost)) return c.json({ error: "forbidden_origin" }, 403);
  }

  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    const type = c.req.header("content-type") ?? "";
    const upload = type === "application/pdf" && c.req.method === "POST" && c.req.path.endsWith("/documents");
    if (!type.startsWith("application/json") && !upload) return c.json({ error: "json_required" }, 415);
  }
  await next();
};
