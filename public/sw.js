// Offline support for the browser version (not used by the desktop window).
// The app keeps its data in the browser (IndexedDB); this only caches the app's own files
// so it opens and works with no internet after the first visit.
//
// - On install: cache the page, then every file it references (scripts, styles, fonts, icons).
// - Page loads: try the network first (to get updates), fall back to the cached page offline.
// - Other files: served from the cache, fetched and cached when missing.

const CACHE = 'nila-chit-v3';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './favicon-32.png', './apple-touch-icon.png', './brand/nila-chit-icon.svg', './brand/nila-chit-horizontal.svg'];

/** Files referenced by the page and its stylesheets (built names are hashed, so read them from the HTML). */
async function referencedFiles(cache) {
  const res = await cache.match('./index.html');
  if (!res) return [];
  const html = await res.text();
  const files = new Set([...html.matchAll(/(?:src|href)="(\.?\/?assets\/[^"]+)"/g)].map((m) => m[1]));
  for (const css of [...files].filter((f) => f.endsWith('.css'))) {
    try {
      const text = await (await fetch(css)).text();
      for (const m of text.matchAll(/url\((?:'|")?([^'")]+)(?:'|")?\)/g)) {
        if (!m[1].startsWith('data:')) files.add(new URL(m[1], new URL(css, self.registration.scope)).pathname);
      }
    } catch {
      /* offline during install: the files are cached later as they are used */
    }
  }
  return [...files];
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(SHELL);
      const files = await referencedFiles(cache);
      await Promise.all(files.map((f) => cache.add(f).catch(() => undefined)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Data always comes live from the office PC: never cache the API.
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        try {
          const fresh = await fetch(req);
          if (fresh.ok) {
            cache.put('./index.html', fresh.clone());
            // A new build has new file names: cache them now so the next offline visit works.
            referencedFiles(cache).then((files) => Promise.all(files.map((f) => cache.match(f).then((hit) => hit || cache.add(f).catch(() => undefined)))));
          }
          return fresh;
        } catch {
          return (await cache.match('./index.html')) || Response.error();
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    })(),
  );
});
