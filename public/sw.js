if (!self.atlasAssets) throw new Error("Offline access requires the exported atlas.");

const shellPrefix = "lupain-shell-";
const shell = shellPrefix + self.atlasVersion;
const paths = new Set(self.atlasAssets.map(([path]) => path));
const terrain = "lupain-terrain-v1";
const limit = 256;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    // addAll commits atomically. A partial rollout must leave the previous atlas usable.
    const cache = await caches.open(shell);
    try {
      await cache.addAll(self.atlasAssets.map(([path, integrity]) =>
        new Request(path, { integrity, cache: "reload", redirect: "error" })
      ));
    } catch (error) {
      if (!(await cache.match("/"))) await caches.delete(shell);
      throw error;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(shellPrefix) && name !== shell) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

async function navigate(request) {
  try {
    const response = await fetch(request);
    if (response.status < 500) return response;
    return await caches.match("/", { cacheName: shell }) || response;
  } catch {
    return await caches.match("/", { cacheName: shell }) || Response.error();
  }
}

async function saveTile(request, response) {
  if (response.status !== 200 || response.redirected || response.type !== "cors" ||
      !response.headers.get("content-type")?.startsWith("image/png") ||
      /no-store|private/i.test(response.headers.get("cache-control") || "")) return;
  const bytes = await response.blob();
  if (bytes.size > 512 * 1024) return;

  // Zooming can finish dozens of requests together. Serialize eviction with writes.
  await navigator.locks.request(terrain, async () => {
    if (!(await caches.has(shell))) return;
    const cache = await caches.open(terrain);
    const keys = await cache.keys();
    for (let i = 0; i <= keys.length - limit; i++) await cache.delete(keys[i]);
    await cache.put(request.url, new Response(bytes, { headers: { "Content-Type": "image/png" } }));
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.headers.has("range") ||
      request.headers.has("authorization")) return;
  const url = new URL(request.url);
  if (url.origin === location.origin && url.pathname === "/" && request.mode === "navigate") {
    event.respondWith(navigate(request));
    return;
  }
  // Turbopack passes worker boot parameters in the fragment. Only the path
  // identifies the static script, and fragments never reach the server.
  if (url.search) return;
  if (url.origin === location.origin && paths.has(url.pathname) && url.pathname !== "/") {
    event.respondWith(caches.match(url.pathname, { cacheName: shell })
      .catch(() => undefined)
      .then(hit => {
        if (!hit) return fetch(request);
        // A cached response carries its original URL without the fragment.
        // A fresh response inherits the worker request URL, including its configuration.
        if (request.destination === "worker") return new Response(hit.body, { headers: hit.headers });
        return hit;
      }));
  } else if (url.origin === "https://s3.amazonaws.com" &&
             /^\/elevation-tiles-prod\/terrarium\/\d{1,2}\/\d{1,6}\/\d{1,6}\.png$/.test(url.pathname)) {
    event.respondWith((async () => {
      const hit = await caches.match(request, { cacheName: terrain }).catch(() => undefined);
      if (hit) return hit;
      const response = await fetch(request);
      event.waitUntil(saveTile(request, response.clone()).catch(() => {}));
      return response;
    })());
  }
});
