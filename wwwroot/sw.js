/* Stuffsus — offline shell & static asset caching */
const VERSION = 'stuffsus-v1.12.0';
const CORE = [
    '/',
    '/style.css',
    '/js/api.js',
    '/js/theme.js',
    '/js/consent.js',
    '/js/contact.js',
    '/js/track.js',
    '/contact.html',
    '/track.html',
    '/unsubscribe.html',
    '/js/unsubscribe.js',
    '/verify.html',
    '/js/verify.js',
    '/legal.html',
    '/img/favicon.svg',
    '/img/icon-192.png',
    '/img/icon-512.png',
    '/404.html'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(VERSION)
            .then((cache) => cache.addAll(CORE))
            .catch(() => undefined)
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

async function networkFirst(request, fallbackUrl) {
    const cache = await caches.open(VERSION);
    try {
        const response = await fetch(request);
        if (response && response.ok) cache.put(request, response.clone());
        return response;
    } catch (error) {
        const cached = await cache.match(request);
        if (cached) return cached;
        if (fallbackUrl) {
            const fallback = await cache.match(fallbackUrl);
            if (fallback) return fallback;
        }
        throw error;
    }
}

async function staleWhileRevalidate(request) {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(request);
    const network = fetch(request)
        .then((response) => {
            if (response && response.ok) cache.put(request, response.clone());
            return response;
        })
        .catch(() => cached);
    return cached || network;
}

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;

    if (request.mode === 'navigate') {
        event.respondWith(networkFirst(request, '/'));
        return;
    }

    if (request.destination === 'style' || request.destination === 'image' ||
        request.destination === 'font') {
        event.respondWith(staleWhileRevalidate(request));
        return;
    }

    if (request.destination === 'script') {
        event.respondWith(networkFirst(request));
    }
});

self.addEventListener('message', (event) => {
    if (event.data === 'skipWaiting') self.skipWaiting();
});
