import "./demo.css";
import { API_PREFIX } from "@sokra/shared";
import { catalogs } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { THEME_KEY } from "@/lib/theme.ts";
import { BLOCKED_EVENT } from "./DemoBar.tsx";
import { answer, match } from "./routes.ts";
import { NotFound } from "./views.ts";

/**
 * The demo: the real app with a stand-in for its server in this tab. Every request to /api is
 * answered from sample data in memory (routes.ts, store.ts), so nothing leaves the browser and a
 * reload starts over. See docs/architecture.md (Demo).
 */
export function installDemo() {
  // Choices from an earlier visit are part of what a reload resets, except the theme, which is already on
  // screen by now. The demo always starts in English.
  for (const key of Object.keys(localStorage))
    if (key.startsWith("sokra.") && key !== THEME_KEY) localStorage.removeItem(key);
  localStorage.setItem("sokra.locale", "en");
  document.documentElement.dataset.demo = "";

  for (const catalog of Object.values(catalogs)) {
    for (const key of FAILURES) catalog[key] = catalog["demo.unavailable"];
  }

  const files = import.meta.glob<string>("./material/*.{webp,pdf}", {
    eager: true,
    query: "?url",
    import: "default",
  });
  const file = (name: string) => new URL(files[`./material/${name}`] ?? "", document.baseURI).href;
  api.pageImageUrl = (documentId, page) => file(`${documentId}-${page}.webp`);
  api.documentFileUrl = (documentId) => file(`${documentId}.pdf`);

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    const { origin, pathname, search } = new URL(request.url);
    if (origin !== new URL(document.baseURI).origin || !pathname.startsWith(`${API_PREFIX}/`)) {
      return realFetch(input, init);
    }
    const text = await request.text();
    const body = request.headers.get("content-type")?.includes("json") && text ? JSON.parse(text) : undefined;
    return respond(request.method, pathname.slice(API_PREFIX.length) + search, body, request.signal);
  };
}

/** Messages that say a change went wrong. In the demo, the reason is always the same. */
const FAILURES = [
  "provider.dialog.error",
  "module.saveError",
  "session.voice.error",
  "cards.error.unreadable",
  "cards.error.noModel",
  "material.upload.error",
  "material.actionFailed",
  "auth.error.generic",
  "auth.error.network",
  "sources.error.failed",
  "research.dictate.failed",
  "research.error.generic",
  "research.error.noModel",
] as const;

async function respond(method: string, path: string, body: unknown, signal: AbortSignal): Promise<Response> {
  const chat = /^\/sessions\/([^/]+)\/(messages|aside)$/.exec(path);
  if (method === "POST" && chat) {
    return stream(answer(chat[1] ?? "", chat[2] === "aside", body as { text?: string }), signal);
  }
  const route = match(method, path, body);
  if (!route) {
    if (method === "GET") return Response.json({ error: "not_found" }, { status: 404 });
    window.dispatchEvent(new Event(BLOCKED_EVENT));
    return Response.json({ error: "demo", message: catalogs.en["demo.unavailable"] }, { status: 403 });
  }
  try {
    const result = route.run();
    return result === undefined ? new Response(null, { status: 204 }) : Response.json(result);
  } catch (error) {
    if (error instanceof NotFound) return Response.json({ error: error.message }, { status: 404 });
    throw error;
  }
}

/** One JSON event per line, as the server streams a tutor's answer. Stopping it ends the stream. */
function stream(events: AsyncGenerator<unknown>, signal: AbortSignal): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      async pull(controller) {
        if (signal.aborted) return controller.error(signal.reason);
        const { done, value } = await events.next();
        if (done) controller.close();
        else controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
      },
      async cancel() {
        await events.return(undefined);
      },
    }),
  );
}
