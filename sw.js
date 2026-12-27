// Newest version from the network when there is one, the saved copy otherwise.
const CACHE = 'poker-night-2';
const FILES = ['./', 'index.html', 'style.css', 'logic.js', 'store.js', 'cloud.js', 'cloud-config.js', 'app.js', 'pwa.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-180.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const own = new URL(e.request.url).origin === location.origin, font = /fonts\.(googleapis|gstatic)\.com/.test(e.request.url);
  if (e.request.method !== 'GET' || !(own || font)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), saved = await c.match(e.request, { ignoreSearch: own });
    if (font && saved) return saved;
    try { const r = await fetch(e.request); if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; }
    catch (x) { return saved || Response.error(); }
  })());
});
