const CACHE = 'pathok-v7';
const CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icons/app.ico', 'icons/icon-192.png', 'icons/icon-512.png',
  CDN + 'legacy/build/pdf.min.mjs', CDN + 'legacy/build/pdf.worker.min.mjs', 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('pathok-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const fresh = () => fetch(r).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); } return res; });
  if (r.url.startsWith('https://cdn.jsdelivr.net/')) e.respondWith(caches.match(r, { ignoreVary: true }).then(hit => hit || fresh()));
  else if (r.url.startsWith(self.location.origin)) e.respondWith(fresh().catch(() => caches.match(r, { ignoreSearch: true })));
});
