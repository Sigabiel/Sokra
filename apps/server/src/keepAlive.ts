import type { Context } from "hono";
import { stream } from "hono/streaming";

/**
 * Reverse proxies cut a response that stays silent for too long (nginx after 60 s by default), and a
 * visual can take longer than that to draw. Slow answers therefore send an empty line this often,
 * which readers of JSON and of JSON lines skip.
 */
export const KEEP_ALIVE_MS = 10_000;

/** Headers for a response that is written bit by bit, so proxies pass each bit on at once. */
export function streamingHeaders(c: Context, contentType: string) {
  c.header("content-type", contentType);
  // no-transform: a proxy that compresses would hold text back to fill its blocks.
  c.header("cache-control", "no-store, no-transform");
  // nginx collects responses before sending them on unless told otherwise.
  c.header("x-accel-buffering", "no");
}

/** Runs `work` and calls `write` with an empty line at every interval until it settles. */
export async function withKeepAlive<T>(write: (text: string) => unknown, work: Promise<T>): Promise<T> {
  const timer = setInterval(() => void write("\n"), KEEP_ALIVE_MS);
  try {
    return await work;
  } finally {
    clearInterval(timer);
  }
}

/**
 * Answers with the JSON of `work`. Quick results and errors get a normal response; when it takes
 * longer, the response starts with empty lines, which are valid before a JSON value. The status is
 * 200 by then, so an error after that point ends the response without a body.
 */
export async function slowJson<T>(c: Context, work: Promise<T>): Promise<Response> {
  let timer: NodeJS.Timeout | undefined;
  const waited = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), KEEP_ALIVE_MS);
  });
  const quick = await Promise.race([work.then((value) => ({ value })), waited]).finally(() =>
    clearTimeout(timer),
  );
  if (quick) return c.json(quick.value as object);
  streamingHeaders(c, "application/json; charset=utf-8");
  return stream(c, async (out) => {
    await out.write("\n");
    const value = await withKeepAlive((text) => out.write(text), work);
    await out.write(JSON.stringify(value));
  });
}
