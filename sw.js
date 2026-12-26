/* Keeps the app on the device so it works offline. Raise the number with every release, or phones keep the old files. */
const V = 'openings-1', FILES = ['./', 'app.js', 'engine.js', 'book.json', 'lessons.json', 'stockfish.js', 'stockfish.wasm', 'font.woff2', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('openings-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(V).then(c => c.match(e.request, { ignoreSearch: true }).then(hit => hit || (e.request.mode === 'navigate' && u.pathname === '/' ? c.match('./').then(h => h || fetch(e.request)) : fetch(e.request)))));
});
