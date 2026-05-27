const CACHE_NAME = 'harvestmind-v1';
const urlsToCache = [
  '/',
  '/index.html',
  '/dashboard.html',
  '/css/style.css',
  '/css/mobile.css',
  '/js/main.js',
  '/js/dashboard.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(urlsToCache))
  );
});

self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request)
      .then(response => {
        if (response) {
          return response;
        }
        return fetch(event.request);
      })
  );
});
