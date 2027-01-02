/* Keeps the whole app on the device so it opens without a connection. A new release replaces every file together. */
const V = 'chess-8', FILES = ['./', 'engine.js', 'openings.js', 'model.js', 'tactics.js', 'compose.js', 'maker.js', 'worker.js', 'stockfish.js', 'stockfish.wasm', 'stockfish-license.txt', 'font.woff2', 'font-license.txt', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const old = (await caches.keys()).filter(k => k !== V); await Promise.all(old.map(k => caches.delete(k))); await self.clients.claim(); if (!old.length) return;
  /* Pages from version 6 on answer this and choose their own moment to reload. Older ones can't, and would go on
     showing the old app until it was closed and opened twice, so they are reloaded from here. */
  const mute = await Promise.all((await self.clients.matchAll({ type: 'window' })).map(c => new Promise(done => { const ch = new MessageChannel(); ch.port1.onmessage = () => done(null); c.postMessage('hello', [ch.port2]); setTimeout(() => done(c), 1500); })));
  for (const c of mute) if (c && c.navigate) c.navigate(c.url).catch(() => {});      /* not awaited: the reload waits for this to finish */
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const key = u.pathname.endsWith('/') ? './' : e.request;
  e.respondWith(caches.open(V).then(c => c.match(key, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
