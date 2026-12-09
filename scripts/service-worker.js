// The static export adds VERSION and FILES above this code.
const scope = self.registration.scope;
const cachePrefix = `bata2-pwa:${scope}:`;
const legacyPrefix = `bata-pwa:${scope}:`;
const cacheName = cachePrefix + VERSION;
const files = new Map(FILES.map(([path, integrity]) => [new URL(path, scope).href, integrity]));

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const requests = [...files].map(([url, integrity]) => new Request(url, { cache: "reload", integrity }));
    await cache.addAll(requests);

    // Replace the original cache-first worker even if its stale page is still open.
    const names = await caches.keys();
    if (names.some(name => name.startsWith(legacyPrefix))) await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const old = names.filter(name => name !== cacheName &&
      (name.startsWith(cachePrefix) || name.startsWith(legacyPrefix)));
    await Promise.all(old.map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  url.search = "";
  const navigation = request.mode === "navigate";
  if (navigation && !files.has(url.href)) {
    url.pathname = url.pathname.replace(/(?:\/index\.html|\/)?$/, "/");
  }
  if (!files.has(url.href)) return;

  // Next's static route data and HTML should both come from the live site when possible.
  const networkFirst = navigation || url.pathname.endsWith(".txt");
  event.respondWith(serve(request, url.href, networkFirst));
});

async function serve(request, cacheKey, networkFirst) {
  let response;
  if (networkFirst) {
    try {
      response = await fetch(request, { cache: "no-cache" });
      if (response.status < 500) return response;
    } catch {
      // The installed export is a complete offline snapshot.
    }
  }

  const cache = await caches.open(cacheName);
  return await cache.match(cacheKey) ?? response ?? (networkFirst ? Response.error() : fetch(request));
}
