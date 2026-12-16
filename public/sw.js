// Minimal Mentorr Service Worker for PWA installability.
// Never caches /api/*, /register*, POST requests, or student registration data.
const CACHE_NAME = 'mentorr-shell-v1';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API calls or registration/success routes
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/register') ||
    url.pathname.startsWith('/success')
  ) {
    return;
  }

  // Network-first for HTML navigations so the app shell is always fresh
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request));
    return;
  }

  // Cache-first only for immutable hashed build assets and icons
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          cache.put(request, response.clone());
        }
        return response;
      }),
    );
  }
});
