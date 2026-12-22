// Keeps the app and the sound model and recordings on the device, so it also works offline after the first visit.
const APP = 'cat-app-v7', LIB = 'cat-lib-v1';
const FILES = ['./', 'index.html', 'styles.css', 'texts.js', 'texts-parrot.js', 'engine.js', 'voice.js', 'app.js', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'];
const HOSTS = ['cdn.jsdelivr.net', 'storage.googleapis.com', 'fonts.googleapis.com', 'fonts.gstatic.com', 'upload.wikimedia.org'];

self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('cat-') && k !== APP && k !== LIB).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const save = async (name, res) => {
    if (res.ok || res.type === 'opaque') await (await caches.open(name)).put(e.request, res.clone());
    return res;
  };
  if (HOSTS.includes(url.hostname)) { // versioned files never change: saved copy first
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => save(LIB, r))));
  } else if (url.origin === location.origin) { // own files: newest first, saved copy when offline
    e.respondWith(fetch(e.request).then(r => save(APP, r)).catch(() => caches.match(e.request)));
  }
});
