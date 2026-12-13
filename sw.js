// Bump VERSION when any app file changes so installed copies refresh.
const VERSION = 'v4';
const CACHE = `spellen-${VERSION}`;

// Keep in sync with the files in the repo; tests/pwa.test.js checks this.
const APP_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/core/feedback.js',
  './js/core/generate-worker.js',
  './js/core/grid.js',
  './js/core/history.js',
  './js/core/progress.js',
  './js/core/rescue-request.js',
  './js/core/rescue-worker.js',
  './js/core/rng.js',
  './js/core/session.js',
  './js/core/settings.js',
  './js/core/storage.js',
  './js/games/binair.js',
  './js/games/kakuro.js',
  './js/games/registry.js',
  './js/games/spider/cards.js',
  './js/games/spider/level-deal.js',
  './js/games/spider/level-seeds.js',
  './js/games/spider/rescue.js',
  './js/games/spider/rules.js',
  './js/games/spider/solver.js',
  './js/games/sudoku.js',
  './js/games/suguru.js',
  './js/ui/game-host.js',
  './js/ui/home.js',
  './js/ui/icons.js',
  './js/ui/level-select.js',
  './js/ui/levels.js',
  './js/ui/nav.js',
  './js/ui/puzzle-view.js',
  './js/ui/renderers.js',
  './js/ui/settings-view.js',
  './js/ui/spider-anim.js',
  './js/ui/spider-render.js',
  './js/ui/spider-save.js',
  './js/ui/spider-view.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_FILES.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).catch(() => (
        request.mode === 'navigate' ? caches.match('./index.html') : Response.error()
      ));
    }),
  );
});
