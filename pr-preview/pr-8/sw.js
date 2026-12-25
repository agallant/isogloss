// Service worker template; pwa/plugin.ts fills in the version and the file list at build time.
const VERSION = "f1ad605a6fa5";
const FILES = ["assets/index-C_-chPYk.css","assets/index-DtM5Iao-.js","assets/iso-sans-500-CaXYyclq.woff2","assets/iso-sans-700-CssdTFkW.woff2","assets/iso-serif-italic-B6h1Cgop.woff2","assets/iso-serif-normal-B9ijoiOa.woff2","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/icon.svg","icons/maskable-512.png","index.html","manifest.webmanifest"];

const scope = new URL(self.registration.scope);
// The scope is part of the name: PR previews share the origin, and so its caches, with the live
// app. Without it, activating one build would delete the other's files.
const PREFIX = `isogloss|${scope.pathname}|`;
const CACHE = PREFIX + VERSION;
const INDEX = new URL('index.html', scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(FILES.map((f) => new Request(new URL(f, scope), { cache: 'reload' }))),
    ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// The page asks for this once the person taps "Reload" on the update notice.
self.addEventListener('message', (event) => {
  if (event.origin !== scope.origin) return;
  if (event.data === 'activate') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== scope.origin) return;
  if (!url.pathname.startsWith(scope.pathname)) return;
  // Previews live inside the live site's scope but are separate apps.
  if (url.pathname.slice(scope.pathname.length).startsWith('pr-preview/')) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const key = request.mode === 'navigate' ? INDEX : request;
      const hit = await cache.match(key, { ignoreSearch: true, ignoreVary: true });
      return hit ?? fetch(request);
    }),
  );
});
