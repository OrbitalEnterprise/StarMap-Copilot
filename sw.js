/**
 * sw.js — Service Worker für StarMap Copilot (PWA & Offline-Support)
 * - JSON-Daten (data/world.json, data/custom-images.json): Network-First -> immer frisch nach Nacht-Sync!
 * - App-Shell (HTML, CSS, JS, Icons): Stale-While-Revalidate -> sofortiger Start + Hintergrund-Update
 */

const CACHE_NAME = 'starmap-copilot-v2.0';
const APP_SHELL = [
  './',
  './index.html',
  './starmap-design.css',
  './manifest.json',
  './js/main.js',
  './js/i18n.js',
  './js/audio.js',
  './js/media.js',
  './js/store.js',
  './js/map-engine.js',
  './js/ui.js',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Network-First for dynamic world & custom image JSON snapshots
  if (url.pathname.endsWith('.json')) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Let large audio streams pass straight to network (range requests)
  if (url.pathname.match(/\.(mp3|ogg|wav)$/i)) return;

  // Stale-While-Revalidate for static app shell & local assets
  event.respondWith(
    caches.match(req).then(cached => {
      const networkFetch = fetch(req)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
