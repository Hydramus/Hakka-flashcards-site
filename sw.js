// Service worker: lets the site open and work offline.
//
// - Site files (page, script, styles, font, icons, word lists): network first, so a
//   new deploy shows up straight away; the cached copy is used when offline or when
//   the network takes more than 4 s. They're cached on install, so the first visit
//   is enough for offline use.
// - Audio clips (audio/*.mp3): cache first. A clip's name is a hash of its
//   pronunciation, so it never changes. Clips are cached as they're played, or all
//   at once with "Save audio for offline" in Settings (src/ts/pwa.ts).
// - Requests to other sites (the live TTS server) are left alone.
//
// Bump SHELL_CACHE when the list below changes. AUDIO_CACHE must match pwa.ts.

const SHELL_CACHE = 'shell-v3';
const AUDIO_CACHE = 'audio-v1';
const NETWORK_TIMEOUT_MS = 4000;

const SHELL_FILES = [
  './', // not 'index.html': Cloudflare Pages redirects that to ./, and a redirected
        // response can't be used to load a page offline
  'style.css',
  'app.js',
  'favicon.svg',
  'manifest.webmanifest',
  'fonts/bricolage-grotesque.woff2',
  'icons/icon-192.png',
  'audio/index.json',
  'Hakka%20Dictionary/manifest.json',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(SHELL_FILES);
    // The word lists are named in the data manifest.
    try {
      const res = await fetch('Hakka%20Dictionary/manifest.json');
      const { sets } = await res.json();
      await cache.addAll(sets.map(s => 'Hakka%20Dictionary/' + encodeURIComponent(s.file)));
    } catch { /* cached when first fetched instead */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('shell-') && name !== SHELL_CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (/\/audio\/[0-9a-f]{8}\.mp3$/.test(url.pathname)) event.respondWith(cacheFirst(req));
  else event.respondWith(networkFirst(req));
});

async function cacheFirst(req) {
  const cache = await caches.open(AUDIO_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (isClip(res)) cache.put(req, res.clone());
  return res;
}

// A host can answer a missing file with an HTML page (Cloudflare Pages does, without a
// 404.html). Never keep that as a clip: it would be served as "audio" forever.
function isClip(res) {
  return res.ok && !/text\/html/i.test(res.headers.get('content-type') || '');
}

async function networkFirst(req) {
  const cache = await caches.open(SHELL_CACHE);
  const network = fetch(req).then(res => {
    if (res.ok && res.type === 'basic') cache.put(req, res.clone());
    return res;
  });
  network.catch(() => { /* handled below; avoids an unhandled rejection after a timeout */ });
  const cached = () => cache.match(req, { ignoreSearch: true })
    .then(hit => hit || (req.mode === 'navigate' ? cache.match('./') : undefined));
  try {
    // Slow network: use the cached copy after a few seconds (the fetch still finishes and updates the cache).
    const timeout = new Promise(resolve => setTimeout(resolve, NETWORK_TIMEOUT_MS)).then(cached);
    const res = await Promise.race([network, timeout]);
    if (res) return res;
    return await network;
  } catch {
    const hit = await cached();
    if (hit) return hit;
    throw new Error('offline and not cached');
  }
}
