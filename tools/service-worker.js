// Served from /tools/, so its scope is /tools/: it only takes over the design
// tools' pages. The shared site files under /assets/ are cached too, so the
// tools keep their fonts and styling offline.
const CACHE_NAME = 'audio-mission-tools-v39';

const APP_SHELL = [
  '/tools/',
  '/tools/index.html',
  '/tools/manifest.json',
  '/tools/icons/icon.svg',
  '/tools/css/app.css',
  '/assets/site.css',
  '/assets/theme.js',
  '/assets/fonts/archivo-latin-variable.woff2',
  '/assets/fonts/public-sans-latin-variable.woff2',
  '/assets/fonts/public-sans-latin-variable-italic.woff2',
  '/assets/fonts/ibm-plex-mono-latin-400-normal.woff2',
  '/assets/fonts/ibm-plex-mono-latin-500-normal.woff2',
  '/assets/fonts/ibm-plex-mono-latin-600-normal.woff2',
  '/tools/vendor/redom/redom.es.min.js',
  '/tools/vendor/uplot/uPlot.esm.js',
  '/tools/vendor/uplot/uPlot.min.css',
  '/tools/src/register-sw.js',
  '/tools/src/import-old-address.js',
  '/tools/src/diffraction.js',
  '/tools/src/diffraction-project.js',
  '/tools/src/diffraction-link.js',
  '/tools/src/diffraction-sources.js',
  '/tools/src/box-baffle.js',
  '/tools/src/cabinet.js',
  '/tools/src/sheet-layout.js',
  '/tools/src/diffraction-explain.js',
  '/tools/src/sealed-box.js',
  '/tools/src/vented-box.js',
  '/tools/src/chart-theme.js',
  '/tools/src/complex.js',
  '/tools/src/measurement-import.js',
  '/tools/src/resample.js',
  '/tools/src/crossover-network.js',
  '/tools/src/driver-combine.js',
  '/tools/src/crossover-presets.js',
  '/tools/src/crossover-targets.js',
  '/tools/src/directivity.js',
  '/tools/src/project-library.js',
  '/tools/src/project-library-panel.js',
  '/tools/src/coil.js',
  '/tools/diffraction/',
  '/tools/diffraction/index.html',
  '/tools/diffraction/main.js',
  '/tools/diffraction/explain-view.js',
  '/tools/box/',
  '/tools/box/index.html',
  '/tools/box/main.js',
  '/tools/cabinet/',
  '/tools/cabinet/index.html',
  '/tools/cabinet/main.js',
  '/tools/crossover/',
  '/tools/crossover/index.html',
  '/tools/crossover/main.js',
  '/tools/coil/',
  '/tools/coil/index.html',
  '/tools/coil/main.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

// HTML documents (page navigations) are network-first, falling back to the
// cache only when offline: skipWaiting()/clients.claim() above make a new
// service worker take over promptly, but with a plain cache-first fetch
// handler that still isn't enough on its own, since a navigation already
// served from an old, still-controlling worker's cache would never see the
// new HTML until that worker itself updates - genuinely new content (like a
// new tool's card on the homepage) could sit behind a page's own in-app
// links indefinitely, only fixed by a hard reload. Everything else
// (JS/CSS/fonts/vendor libs) stays cache-first: those are already
// cache-busted by CACHE_NAME, so there's no staleness risk, and cache-first
// is what makes the app usable offline. Never intercept cross-origin
// requests.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        return response;
      });
    })
  );
});
