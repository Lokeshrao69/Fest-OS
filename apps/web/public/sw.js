/*
 * FestOS service worker.
 * Caches exactly two things: the app shell, and GET /api/v1/public/* (schedule, map, announcements: no personal data).
 * Wallets, passes, orders and every other API call always go to the network and are never stored.
 */
const SHELL = 'festos-shell-v1';
const DATA = 'festos-public-v1';
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    const page = await fetch('/', { cache: 'reload' });
    const html = await page.clone().text();
    await cache.put('/', page);
    const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
    await Promise.allSettled(files.map((f) => cache.add(f)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => { for (const k of await caches.keys()) if (k !== SHELL && k !== DATA) await caches.delete(k); await self.clients.claim(); })());
});
self.addEventListener('fetch', (event) => {
  const { request } = event; const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/v1/public/')) return event.respondWith(networkFirst(request));
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/')) return;
  if (request.mode === 'navigate') return event.respondWith(fetch(request).then(async (r) => { if (r.ok) (await caches.open(SHELL)).put('/', r.clone()); return r; }).catch(() => caches.match('/')));
  if (url.pathname.startsWith('/assets/') || /\.(svg|webmanifest|js)$/.test(url.pathname)) event.respondWith(cacheFirst(request));
});
async function networkFirst(request) {
  const cache = await caches.open(DATA);
  try {
    const r = await fetch(request);
    if (r.ok) { const headers = new Headers(r.headers); headers.set('x-cached-at', String(Date.now())); const body = await r.clone().blob(); await cache.put(request, new Response(body, { status: 200, headers })); }
    return r;
  } catch (e) { const hit = await cache.match(request); if (hit) return hit; throw e; }
}
async function cacheFirst(request) {
  const hit = await caches.match(request); if (hit) return hit;
  const r = await fetch(request); if (r.ok) (await caches.open(SHELL)).put(request, r.clone()); return r;
}
