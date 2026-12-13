// Service worker: permite instalar la app y abrirla sin conexión.
// Los datos los maneja Firestore (con su propia copia local); acá solo se guarda la app en sí.
const CACHE = 'despensa-v10';
const SHELL = [
  './', './index.html', './styles.css', './app.js', './config.js', './icons.js',
  './firebase-data.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const put = (req, res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; };

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);

  // Archivos propios: primero la red (para recibir actualizaciones); sin conexión, la copia guardada.
  if (url.origin === self.location.origin) {
    e.respondWith(fetch(e.request).then((res) => put(e.request, res)).catch(() => caches.match(e.request, { ignoreSearch: true })));
    return;
  }

  // Librerías con versión fija (Firebase, lector de códigos): primero la copia guardada.
  if (url.hostname === 'www.gstatic.com' || url.hostname === 'esm.sh') {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => put(e.request, res))));
  }
});

// Tocar una notificación abre la app.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => (list[0] ? list[0].focus() : self.clients.openWindow('./'))));
});
