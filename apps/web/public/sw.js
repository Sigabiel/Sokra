// Sokra's service worker: makes the app installable, opens it without the server's round trip for
// assets, and shows reminder notifications. Plain JavaScript in public/, served as /sw.js at the root
// so its scope is the whole app. See docs/architecture.md (Installable app and reminders).

const ASSETS = "sokra-assets-v1";
const SHELL = "sokra-shell-v1";
const MAX_ASSETS = 150;

// The first visit loads the page before this worker controls it: cache the shell and the assets it
// names right away, so the installed app opens even when the server is down.
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const response = await fetch("/");
        if (response.ok) {
          const html = await response.clone().text();
          await (await caches.open(SHELL)).put("/", response);
          const assets = [...new Set(html.match(/\/assets\/[^"'\s)]+/g) ?? [])];
          await (await caches.open(ASSETS)).addAll(assets);
        }
      } catch {
        // Offline at install: the caches fill on the next visits.
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key !== ASSETS && key !== SHELL) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // The API is never cached: learning data and keys stay with the server.
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(navigation(request));
  } else if (url.pathname.startsWith("/assets/")) {
    event.respondWith(asset(request));
  }
});

/** Pages: always from the server; the last good copy only when it cannot be reached. */
async function navigation(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(SHELL);
      await cache.put("/", response.clone());
    }
    return response;
  } catch (error) {
    const cached = await caches.match("/", { cacheName: SHELL });
    if (cached) return cached;
    throw error;
  }
}

/** Built assets have a content hash in their name, so a cached copy is never stale. */
async function asset(request) {
  const cache = await caches.open(ASSETS);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    const keys = await cache.keys();
    // Old versions' assets pile up across updates; drop the oldest beyond a limit.
    for (const key of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(key);
  }
  return response;
}

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "Sokra", {
      body: message.body || "",
      tag: message.tag || "sokra",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      data: { url: message.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (open) {
        await open.focus();
        // navigate() only works on windows this worker controls.
        if (open.url !== url) await open.navigate(url).catch(() => self.clients.openWindow(url));
        return;
      }
      return self.clients.openWindow(url);
    })(),
  );
});
