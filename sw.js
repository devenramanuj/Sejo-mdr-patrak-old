const CACHE = 'mdr-v1';
const FILES = ['./', 'index.html', 'style.css', 'script.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});

// ઇન્ટરનેટ હોય તો નવી ફાઇલ, ન હોય તો સેવ કરેલી
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  const ok = url.origin === location.origin || url.hostname.startsWith('fonts.');
  if (e.request.method !== 'GET' || !ok) return;
  e.respondWith(
    fetch(e.request).then(res => {
      const copy = res.clone();
      if (res.ok || res.type === 'opaque') caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
