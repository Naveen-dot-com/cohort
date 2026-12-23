/* Cohort — Service Worker (App-Shell Caching + Safe Network-Only API) */

const CACHE_NAME = 'cohort-shell-v4';

const APP_SHELL = [
  './',
  './index.html',
  './404.html',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './css/tokens.css',
  './css/base.css',
  './css/auth.css',
  './css/dashboard.css',
  './css/motion.css',
  './js/config.js',
  './js/api.js',
  './js/a11y.js',
  './js/ui.js',
  './js/pdf.js',
  './js/charts.js',
  './js/app.js',
  './js/views/auth.js',
  './js/views/overview.js',
  './js/views/results.js',
  './js/views/leaderboard.js',
  './js/views/compare.js',
  './js/views/curriculum.js',
  './js/views/analytics.js',
  './js/views/admin.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never cache authenticated API calls or cross-origin backend data
  if (url.origin !== self.location.origin || url.pathname.includes('/api/')) {
    return;
  }

  // Navigation requests: network-first with cached app-shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Static app-shell assets: stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
