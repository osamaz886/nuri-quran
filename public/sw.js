// Service worker: caches only the app shell (pages, JS, CSS, fonts, icons).
// It NEVER touches audio: /api/* and cross-origin requests (everyayah, etc.)
// and any audio/range request go straight to the network, unchanged.
const CACHE = 'noori-quran-shell-v3';
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Leave audio and anything outside our own origin completely alone.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.searchParams.has('_v')) return; // update checks always go to the network
  const ownClip = (url.pathname.includes('/audio/harakat/') || url.pathname.includes('/audio/madd/'));
  if (!ownClip) {
    if (req.headers.has('range')) return;
    if (req.destination === 'audio' || req.destination === 'video') return;
    if (/\.(mp3|wav|ogg|m4a|aac)$/i.test(url.pathname)) return;
  }

  // Pages: network first, fall back to cache when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('/', copy));
          return res;
        })
        .catch(() => caches.match('/').then((r) => r || caches.match(req)))
    );
    return;
  }

  // Static files: cache first, then network (and save for next time).
  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
