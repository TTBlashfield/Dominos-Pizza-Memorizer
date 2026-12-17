/* Pay Tracker service worker: caches the app so it opens offline. Your hours and payslips
 * live in localStorage on the device, never in this cache. */
'use strict';

const VERSION = '1.0.0';
const PREFIX = 'paytracker-shell-';
const CACHE = PREFIX + VERSION;

// tests/unit/repo.test.mjs checks this list is complete.
const SHELL_FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/pay.css',
  'js/app.js',
  'js/pay.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL_FILES.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    return fetch(req);
  }));
});
