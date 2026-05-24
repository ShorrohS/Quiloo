const CACHE_NAME = 'quiloo-cache-v1';
const ASSETS_TO_CACHE = [
    '/',
    '/index.html',
    '/css/style.css',
    '/js/app.js',
    '/manifest.json',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Outfit:wght@400;500;600;700;800&display=swap',
    'https://cdn.jsdelivr.net/npm/chart.js'
];

// Perform install cache registration
self.addEventListener('install', (event) => {
    console.log('[Service Worker] Installation initiated...');
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            console.log('[Service Worker] Caching core static assets...');
            return cache.addAll(ASSETS_TO_CACHE);
        }).then(() => self.skipWaiting())
    );
});

// Perform cache activation and prune stale previous caches
self.addEventListener('activate', (event) => {
    console.log('[Service Worker] Activation initiated...');
    event.waitUntil(
        caches.keys().then((keys) => {
            return Promise.all(
                keys.map((key) => {
                    if (key !== CACHE_NAME) {
                        console.log(`[Service Worker] Pruning stale cache key: ${key}`);
                        return caches.delete(key);
                    }
                })
            );
        }).then(() => self.clients.claim())
    );
});

// Intercept fetch requests
self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);

    // Bypass caching completely for dynamic API requests (under /api) or non-GET requests
    if (url.pathname.startsWith('/api') || event.request.method !== 'GET') {
        return; // Network-First straight bypass
    }

    // Cache-First strategy for static assets
    event.respondWith(
        caches.match(event.request).then((cachedResponse) => {
            if (cachedResponse) {
                return cachedResponse;
            }

            // Fallback to fetching fresh network response
            return fetch(event.request).then((networkResponse) => {
                // Return fresh network response directly
                if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic') {
                    return networkResponse;
                }

                // Cache a clone of the fresh static response dynamically
                const responseToCache = networkResponse.clone();
                caches.open(CACHE_NAME).then((cache) => {
                    cache.put(event.request, responseToCache);
                });

                return networkResponse;
            }).catch((err) => {
                console.error('[Service Worker] Fetch failed offline fallback indicator:', err);
                // Return the cached index.html as offline visual SPA container if network fetch fails completely
                return caches.match('/');
            });
        })
    );
});
