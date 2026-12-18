/* Pay Tracker has moved out of Makeline. This replaces its old service worker. The next time
 * someone opens the old app, the browser fetches this file, sees it has changed, and runs it:
 * it deletes the old app's offline copy, removes itself, and reloads the page, which then
 * shows "Pay Tracker has moved". Only Pay Tracker's caches are touched, never Makeline's.
 * Keep this file. Without it, phones that installed the old app would keep showing it.
 * tests/unit/repo.test.mjs runs this file. */
'use strict';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('paytracker-')).map((k) => caches.delete(k)));
    await self.registration.unregister();
    const windows = await self.clients.matchAll({ type: 'window' });
    await Promise.all(windows.map((w) => w.navigate(w.url).catch(() => null)));
  })());
});
