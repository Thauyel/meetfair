// Opens the app shell and visited plans without a connection. Searching always needs the network.
const VERSION = "v2";
const STATIC = `meetfair-static-${VERSION}`;
const PAGES = "meetfair-pages"; // components/plan-view.tsx adds to this one too
const OFFLINE = "/offline.html";
const MAX_PAGES = 24;
const MAX_STATIC = 160;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(STATIC).then((c) => c.addAll([OFFLINE, "/icon-192.png", "/ui/theme.js"])));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== STATIC && k !== PAGES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Oldest first out: Cache Storage keeps insertion order. */
async function trim(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
}

async function page(request) {
  const url = new URL(request.url);
  try {
    const fresh = await fetch(request);
    if (fresh.ok && !fresh.redirected) {
      const cache = await caches.open(PAGES);
      await cache.put(request, fresh.clone());
      await trim(PAGES, MAX_PAGES);
    }
    return fresh;
  } catch {
    const cache = await caches.open(PAGES);
    const exact = await cache.match(request);
    if (exact) return exact;
    // The search page reads everything from the address in the browser, so any copy of it will do.
    // A plan is written into its page: showing another one would be worse than showing none.
    if (/^\/[a-z]{2}\/?$/.test(url.pathname)) {
      const shell = await cache.match(request, { ignoreSearch: true });
      if (shell) return shell;
    }
    return (await caches.match(OFFLINE)) ?? Response.error();
  }
}

/** Hashed files never change: the copy is as good as the original. */
async function asset(request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const fresh = await fetch(request);
  if (fresh.ok) {
    const cache = await caches.open(STATIC);
    await cache.put(request, fresh.clone());
    void trim(STATIC, MAX_STATIC);
  }
  return fresh;
}

/** Files without a hash in their name: fresh when possible, else the kept copy. */
const FILES = new Set(["/ui/theme.js", "/maplibre-gl-worker.mjs", "/mapbox-gl-rtl-text.js", "/icon.svg"]);
async function file(request) {
  const cache = await caches.open(STATIC);
  try {
    const fresh = await fetch(request);
    if (fresh.ok) await cache.put(request, fresh.clone());
    return fresh;
  } catch {
    return (await cache.match(request)) ?? Response.error();
  }
}

/** Routes: fresh when possible, else the last known one. */
async function route(request) {
  const cache = await caches.open(PAGES);
  try {
    const fresh = await fetch(request);
    if (fresh.ok) await cache.put(request, fresh.clone());
    return fresh;
  } catch {
    return (await cache.match(request)) ?? Response.error();
  }
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (e.request.mode === "navigate") e.respondWith(page(e.request));
  else if (url.pathname.startsWith("/_next/static/")) e.respondWith(asset(e.request));
  else if (url.pathname === "/api/route") e.respondWith(route(e.request));
  else if (FILES.has(url.pathname)) e.respondWith(file(e.request));
});
