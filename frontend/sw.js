const cacheName = "taskflow-shell-" + __TASKFLOW_BUILD__;
const files = __TASKFLOW_FILES__;

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(files.map(path => new Request(path, { cache: "reload", credentials: "omit" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("taskflow-shell-") && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && url.pathname === "/") {
    event.respondWith(fetch(request).catch(async () =>
      (await (await caches.open(cacheName)).match("/")) ?? Response.error()));
    return;
  }

  // Only immutable build assets and public install assets are eligible.
  if (url.pathname === "/" || url.search || !files.includes(url.pathname)) return;
  event.respondWith((async () =>
    (await (await caches.open(cacheName)).match(request)) ?? fetch(request))());
});
