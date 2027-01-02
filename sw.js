// NOTEKA — Service Worker (Offline Cache · v1.5.2)
const CACHE_NAME = 'noteka-v1.5.2';

const APP_SHELL = [
  './',
  './index.html',
  './style.css',
  './manifest.json',
  './icon-192.png?v=1',
  './icon-512.png?v=1',
  './apple-touch-icon.png',
  './favicon-32.png',
  './js/logic.js',
  './js/auth.js',
  './js/media.js',
  './js/store.js',
  './js/parser.js',
  './js/lookup.js',
  './js/theme.js',
  './js/catalog.js',
  './js/rewards.js',
  './js/sprite-loader.js',
  './js/pro5.js',
  './js/feed.js',
  './js/app.js'
];

const CACHEABLE_CDN_ORIGINS = new Set([
  'https://www.gstatic.com',
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com'
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        APP_SHELL.map((path) =>
          fetch(new Request(path, { cache: 'reload' }))
            .then((res) => (res && res.ok ? cache.put(path, res) : null))
            .catch(() => null)
        )
      )
    )
  );
  // Không gọi skipWaiting() tự động — chờ người dùng bấm thanh "Chạm để tải lại"
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Cache SDK Firebase & Font để hoạt động trơn tru khi bật chế độ máy bay
  if (CACHEABLE_CDN_ORIGINS.has(url.origin)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && (res.ok || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        });
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  const isAsset = /\.(?:png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(url.pathname);
  if (isAsset) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        });
      })
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
