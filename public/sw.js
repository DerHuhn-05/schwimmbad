// Service Worker: Startseite aus dem Netz (neue Versionen kommen sofort an), App-Dateien mit Fingerabdruck
// im Namen (assets/…-a1b2c3.js) dauerhaft auf dem Gerät, Kartenkacheln und Datenbank immer aus dem Netz.
const CACHE = 'bahnfrei-v1';
const ASSETS = 'bahnfrei-assets-v1';
const MAX_ASSETS = 40; // ältere Versionen fliegen raus
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './manifest.webmanifest'])));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== ASSETS).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Dateien mit Fingerabdruck ändern sich nie: erst vom Gerät, sonst laden und merken
  if (/\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(js|css|svg|png|woff2?)$/.test(url.pathname)) {
    e.respondWith(
      caches.open(ASSETS).then((c) =>
        c.match(e.request).then(
          (hit) =>
            hit ||
            fetch(e.request).then((res) => {
              if (res.ok) {
                c.put(e.request, res.clone());
                c.keys().then((keys) => keys.slice(0, Math.max(0, keys.length - MAX_ASSETS)).forEach((k) => c.delete(k)));
              }
              return res;
            }),
        ),
      ),
    );
    return;
  }
  // Alles andere (Startseite, Manifest, Icons, Ländergrenzen): aus dem Netz, ohne Netz vom Gerät
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match('./index.html'))),
  );
});
