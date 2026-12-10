/**
 * Service Worker приложения «В унисон».
 *
 * Стратегии:
 *  • навигация и собственные JS/CSS — network-first с офлайн-фолбэком;
 *  • иконка/manifest — cache-first;
 *  • Firebase SDK и SheetJS — stale-while-revalidate.
 *
 * Данные Firebase (Realtime Database) Service Worker не перехватывает:
 * ими управляет Firebase SDK и его офлайн-очередь.
 */

const CACHE_VERSION = "v-unison-v1.0.0";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon.png",
  "./icon-192.png",
  "./css/styles.css",
  "./js/app.js",
  "./js/utils.js",
  "./js/cycle.js",
  "./js/stats.js",
  "./js/demo-data.js",
  "./js/firebase-config.js",
  "./js/firebase-service.js",
  "./js/excel.js",
  "./js/install.js",
  "./js/ui.js",
];

const CDN_ASSETS = [
  "https://www.gstatic.com/firebasejs/10.12.5/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth-compat.js",
  "https://www.gstatic.com/firebasejs/10.12.5/firebase-database-compat.js",
  "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js",
];

const CDN_HOSTS = new Set([
  "www.gstatic.com",
  "cdn.sheetjs.com",
]);

async function precache(cache, url) {
  try {
    await cache.add(new Request(url, { cache: "reload" }));
    return;
  } catch {
    /* Пробуем ниже как opaque-запрос для CDN без CORS. */
  }

  const target = new URL(url, self.location.href);
  if (!CDN_HOSTS.has(target.hostname)) return;

  try {
    const request = new Request(url, {
      cache: "reload",
      mode: "no-cors",
    });
    const response = await fetch(request);
    if (response.ok || response.type === "opaque") {
      await cache.put(request, response);
    }
  } catch {
    /* Один недоступный файл не должен ломать установку SW. */
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await Promise.allSettled(
        [...APP_SHELL, ...CDN_ASSETS].map((url) => precache(cache, url)),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (key) => key !== STATIC_CACHE && key !== RUNTIME_CACHE,
          )
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

async function cachePut(cacheName, request, response) {
  if (!response) return;
  if (response.ok || response.type === "opaque") {
    const cache = await caches.open(cacheName);
    await cache.put(request, response.clone());
  }
}

async function networkFirst(request, fallbackUrl) {
  try {
    const response = await fetch(request);
    await cachePut(STATIC_CACHE, request, response);
    return response;
  } catch {
    const cached =
      (await caches.match(request, { ignoreSearch: true })) ||
      (await caches.match(fallbackUrl, { ignoreSearch: true }));
    return cached || new Response("Офлайн — нет сохранённой страницы.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const response = await fetch(request);
    await cachePut(STATIC_CACHE, request, response);
    return response;
  } catch {
    return new Response("", { status: 503 });
  }
}

async function staleWhileRevalidate(request) {
  const cached = await caches.match(request, { ignoreSearch: true });
  const network = fetch(request)
    .then(async (response) => {
      await cachePut(RUNTIME_CACHE, request, response);
      return response;
    })
    .catch(() => null);

  if (cached) {
    // Обновление кэша происходит в фоне.
    return cached;
  }
  const response = await network;
  return (
    response ||
    new Response("", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    })
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  if (url.origin === self.location.origin) {
    if (request.mode === "navigate") {
      event.respondWith(networkFirst(request, "./index.html"));
      return;
    }

    const path = url.pathname;
    if (
      path.endsWith(".js") ||
      path.endsWith(".css") ||
      path.endsWith(".html") ||
      path === "/" ||
      path.endsWith("/")
    ) {
      event.respondWith(networkFirst(request, "./index.html"));
      return;
    }

    event.respondWith(cacheFirst(request));
    return;
  }

  if (CDN_HOSTS.has(url.hostname)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});
