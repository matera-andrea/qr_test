/* --------------------------------------------------------------------------
   qr_test service worker — app-shell cache, offline-first
   -------------------------------------------------------------------------- */

'use strict';

var CACHE_NAME = 'qr_test-v1.0.0';
var CACHE_PREFIX = 'qr_test-';
var APP_SHELL = [
  './',
  './index.html',
  './css/styles.css',
  './js/app.js',
  './vendor/qrcode-generator.js',
  './manifest.webmanifest',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) {
        return cache.addAll(APP_SHELL);
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (key) {
          if (key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        }));
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;

  if (request.method !== 'GET') return;

  var url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }

  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.match(request).then(function (cached) {
        if (cached) return cached;

        return fetch(request).then(function (response) {
          if (response && response.ok) {
            cache.put(request, response.clone()).catch(function () {});
          }
          return response;
        }).catch(function () {
          if (request.mode === 'navigate') {
            var scopeRootUrl = new URL('./', self.registration.scope).href;
            if (url.href !== scopeRootUrl) {
              // Serve the shell at the scope root so relative asset URLs stay valid.
              return Response.redirect(scopeRootUrl, 302);
            }

            var fallbackUrl = new URL('index.html', self.registration.scope).href;
            return cache.match(fallbackUrl).then(function (fallback) {
              if (fallback) return fallback;
              return new Response(
                '<!doctype html><html lang="it"><meta charset="utf-8"><title>qr_test — offline</title><body style="font-family:sans-serif;padding:2rem"><h1>qr_test</h1><p>L\'app non è ancora disponibile offline. Apri questa pagina una volta con una connessione attiva.</p></body></html>',
                { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
              );
            });
          }

          return new Response('Risorsa non disponibile offline.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        });
      });
    })
  );
});
