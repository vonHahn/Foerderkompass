// Service Worker für den P0-Test: alle Dateien beim Installieren speichern,
// danach immer zuerst aus dem Speicher liefern (offline-fähig).
const CACHE = "fk-p0-v1";
const FILES = [
  "./", "./index.html", "./app.js", "./jsQR.js", "./manifest.json",
  "./icon-180.png", "./icon-512.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; // Heimnetz-Test nicht abfangen
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request))
  );
});
