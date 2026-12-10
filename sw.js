/* WebForge service worker — offline app shell.
 * Bump CACHE when the app files change so phones pick up the new version.
 */
'use strict';

const CACHE = 'webforge-v0.2.0';
const ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './js/util.js',
  './js/materials.js',
  './js/solvers.js',
  './js/view3d.js',
  './js/charts.js',
  './js/ui.js',
  './js/app.js',
  './vendor/three.min.js',
  './manifest.webmanifest',
  './icon.svg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  // Network-first for the shell so updates arrive; fall back to cache offline.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((resp) => {
        const copy = resp.clone();
        caches.open(CACHE).then((c) => c.put('./index.html', copy));
        return resp;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Cache-first for static assets.
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((resp) => {
      if (resp && resp.ok) {
        const copy = resp.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return resp;
    }).catch(() => hit))
  );
});
