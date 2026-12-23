// Opens the app shell and visited plans without a connection. Searching always needs the network.
const VERSION = "v2";
const STATIC = `meetfair-static-${VERSION}`;
const PAGES = "meetfair-pages"; // components/plan-view.tsx adds to this one too
const ROUTES = "meetfair-routes"; // apart from the pages: one look at a place adds a route per person
const OFFLINE = "/offline.html";
const MAX_PAGES = 24;
const MAX_ROUTES = 120;
const MAX_STATIC = 160;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(STATIC).then((c) => c.addAll([OFFLINE, "/icon-192.png", "/ui/theme.js"])));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => ![STATIC, PAGES, ROUTES].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/**
 * Keeps a copy in the background. A full or blocked storage must never cost the user the answer that just arrived,
 * and the page must not wait for its own copy. Oldest first out: Cache Storage keeps insertion order.
 */
function keep(event, name, max, response) {
  const copy = response.clone();
  event.waitUntil(
    (async () => {
      const cache = await caches.open(name);
      await cache.put(event.request, copy);
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
    })().catch(() => {}),
  );
}

const kept = async (name, request, options) => {
  try {
    return await (await caches.open(name)).match(request, options);
  } catch {
    return undefined;
  }
};

async function page(event) {
  const { request } = event;
  let fresh;
  try {
    fresh = await fetch(request);
  } catch {
    // The search page reads everything from the address in the browser, so any copy of it will do.
    // A plan is written into its page: showing another one would be worse than showing none.
    const anyCopy = /^\/[a-z]{2}\/?$/.test(new URL(request.url).pathname);
    return (await kept(PAGES, request)) ?? (anyCopy ? await kept(PAGES, request, { ignoreSearch: true }) : undefined) ?? (await kept(STATIC, OFFLINE)) ?? Response.error();
  }
  if (fresh.ok && !fresh.redirected) keep(event, PAGES, MAX_PAGES, fresh);
  return fresh;
}

/** Hashed files never change: the copy is as good as the original. */
async function asset(event) {
  const hit = await kept(STATIC, event.request);
  if (hit) return hit;
  const fresh = await fetch(event.request);
  if (fresh.ok) keep(event, STATIC, MAX_STATIC, fresh);
  return fresh;
}

/** Everything else worth having offline: fresh when possible, else the last copy. */
async function freshOrKept(event, name, max) {
  let fresh;
  try {
    fresh = await fetch(event.request);
  } catch {
    return (await kept(name, event.request)) ?? Response.error();
  }
  if (fresh.ok) keep(event, name, max, fresh);
  return fresh;
}
/** Files without a hash in their name. */
const FILES = new Set(["/ui/theme.js", "/maplibre-gl-worker.mjs", "/mapbox-gl-rtl-text.js", "/icon.svg"]);

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (e.request.mode === "navigate") e.respondWith(page(e));
  else if (url.pathname.startsWith("/_next/static/")) e.respondWith(asset(e));
  else if (url.pathname === "/api/route") e.respondWith(freshOrKept(e, ROUTES, MAX_ROUTES));
  else if (FILES.has(url.pathname)) e.respondWith(freshOrKept(e, STATIC, MAX_STATIC));
});
