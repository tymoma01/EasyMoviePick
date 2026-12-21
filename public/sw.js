// Service worker minimal : rend l'app installable et garde l'interface dispo hors ligne.
// Réseau d'abord pour éviter de servir une vieille version ; /api jamais mis en cache ici.
const CACHE = 'shell-v1';
const SHELL = ['/', '/icon.svg', '/manifest.webmanifest']; // les assets Vite (hashés) sont mis en cache au fil de l'eau

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request)),
  );
});
