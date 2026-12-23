// Offline support for the phone app. Pages, code and data: newest from the network, saved copy
// when offline. Stockfish and other hosts' files (fonts, chess.js) never change: saved copy first.
// Chess.com is never cached here.
const CACHE = 'chess-coach-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('chess-coach-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.hostname.endsWith('chess.com')) return;
  const fixed = url.origin !== location.origin || url.pathname.includes('/vendor/');
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), hit = await cache.match(e.request);
    if (fixed && hit) return hit;
    try {
      const r = await fetch(e.request);
      if (r.ok || r.type === 'opaque') e.waitUntil(cache.put(e.request, r.clone()));
      return r;
    } catch (err) { if (hit) return hit; throw err; }
  })());
});
