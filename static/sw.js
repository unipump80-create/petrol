// Service worker: офлайн-оболочка + кэш данных.
// __VERSION__ подставляет сервер (git-хеш деплоя) — бампать руками не нужно.
const VERSION = '__VERSION__';
const CACHE = 'petrol-' + VERSION;
const SHELL = [
  '/',
  '/static/app.js',
  '/static/icons/icon-192.png',
  '/static/vendor/leaflet.css',
  '/static/vendor/leaflet.js',
];

self.addEventListener('install', e => {
  // НЕ вызываем skipWaiting автоматически — ждём команды от страницы,
  // чтобы показать пользователю баннер «доступно обновление».
  e.waitUntil(
    caches.open(CACHE).then(c =>
      Promise.allSettled(SHELL.map(url => c.add(url)))
        .then(results => results.forEach((r, i) => {
          if (r.status === 'rejected') console.warn('SW cache miss:', SHELL[i]);
        }))
    )
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Страница просит активировать новый SW немедленно.
self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // данные API: сеть, при ошибке — кэш
  if (url.pathname.startsWith('/stations') || url.pathname.startsWith('/prices')) {
    e.respondWith(
      fetch(e.request)
        .then(r => {
          const c = r.clone();
          caches.open(CACHE).then(ch => {
            ch.put(e.request, c);
            ch.keys().then(ks => { if (ks.length > 50) ch.delete(ks[0]); });
          });
          return r;
        })
        .catch(() => caches.match(e.request))
    );
    return;
  }
  // оболочка: кэш, при отсутствии — сеть
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
