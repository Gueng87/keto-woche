// Service Worker: legt alle App-Dateien beim ersten Besuch ab, damit die App ohne Netz startet.
// Es werden nur Dateien der eigenen Herkunft vorab geladen, nichts wird verschickt.
// Ausnahme: Produktfotos von Migros (mit CORS) werden beim ersten Anzeigen in einem eigenen Cache
// (PHOTO_CACHE) abgelegt. Er ueberlebt CACHE_VERSION-Wechsel; die Fotos gehoeren nicht zur App.
// Coop-Fotos (ohne CORS) fasst der Service Worker nicht an; der HTTP-Cache des Browsers genuegt.
// Wichtig: Die App-Dateien kommen zuerst aus dem Cache. Jede Aenderung an einer Datei unter app/
// (Code oder Daten) wird erst ausgeliefert, wenn CACHE_VERSION erhoeht wird.
const CACHE_VERSION = "2026-12-06-22";
const PRECACHE = ["./","apple-touch-icon.png","data/ingredients.json","data/pause-products.json","data/recipes.json","icon-512.png","icon.svg","index.html","manifest.webmanifest","src/dates.js","src/evening-out.js","src/main.js","src/model.js","src/nutrition.js","src/pause-basket.js","src/pause-ops.js","src/plan-factors.js","src/planner.js","src/rules.js","src/shopping.js","src/stale.js","src/state-ops.js","src/storage.js","src/ui.js","styles.css"];
const PHOTO_CACHE = "keto-woche-fotos";
const PHOTO_PREFIX = "https://image.migros.ch/";
const CACHE_NAME = `keto-woche-${CACHE_VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("keto-woche-") && k !== CACHE_NAME && k !== PHOTO_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function staleWhileRevalidate(event) {
  const request = event.request;
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreSearch: true });
  const refresh = fetch(request)
    .then(async (res) => {
      if (res.ok) await cache.put(request, res.clone()).catch(() => {});
      return res;
    })
    .catch(() => null);
  event.waitUntil(refresh);
  if (cached) return cached;
  return (await refresh) || Response.error();
}

// Migros-Fotos: zuerst aus dem Foto-Cache; sonst laden und ablegen (nur echte, lesbare Antworten).
// Ohne Netz und ohne Cache schlaegt die Anfrage einfach fehl.
async function photoCacheFirst(event) {
  const request = event.request;
  const cache = await caches.open(PHOTO_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok && res.type !== "opaque") event.waitUntil(cache.put(request, res.clone()).catch(() => {}));
  return res;
}

async function cacheFirst(event) {
  const request = event.request;
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const res = await fetch(request);
    if (res.ok) event.waitUntil(cache.put(request, res.clone()).catch(() => {}));
    return res;
  } catch {
    if (request.mode === "navigate") {
      const start = await cache.match("./");
      if (start) return start;
    }
    return Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  if (request.url.startsWith(PHOTO_PREFIX)) {
    event.respondWith(photoCacheFirst(event));
    return;
  }
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/data/ingredients.json") || url.pathname.endsWith("/data/recipes.json") || url.pathname.endsWith("/data/pause-products.json")) {
    event.respondWith(staleWhileRevalidate(event));
  } else {
    event.respondWith(cacheFirst(event));
  }
});
