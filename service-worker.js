const CACHE = 'worddrop-v23';
const ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './js/audio.js',
  './js/records.js',
  './js/profiles.js',
  './users/profiles.example.yaml',
  './js/word-loader.js',
  './js/word-engine.js',
  './js/input.js',
  './js/renderer.js',
  './js/ui.js',
  './js/game.js',
  './js/round-preview.js',
  './words/manifest.json',
  './words/year-4/week-1.yaml',
  './words/year-4/week-2.yaml',
  './words/year-4/week-3.yaml',
  './words/year-4/week-4.yaml',
  './words/year-4/week-5.yaml',
  './words/year-4/week-6.yaml',
  './words/year-6/week-1.yaml',
  './words/year-6/week-2.yaml',
  './words/year-6/week-3.yaml',
  './words/year-6/week-4.yaml',
  './words/year-6/week-5.yaml',
  './words/year-6/week-6.yaml',
  'https://cdnjs.cloudflare.com/ajax/libs/js-yaml/4.1.0/js-yaml.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/howler/2.2.4/howler.min.js',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  /* External GIF requests (Giphy) — network only, no cache */
  if (e.request.url.includes('giphy.com') || e.request.url.includes('media.giphy')) {
    e.respondWith(fetch(e.request).catch(() => new Response('', { status: 503 })));
    return;
  }

  const url = new URL(e.request.url);
  // Local profile changes should not be hidden behind an old cached copy.
  const profilesRoot = new URL('users/', self.registration.scope);
  if (url.href.startsWith(profilesRoot.href)) {
    e.respondWith(fetch(e.request).catch(() => new Response(null, {status:503})));
    return;
  }
  const audioRoot = new URL('words/audio/', self.registration.scope);
  if (url.href.startsWith(audioRoot.href) && url.pathname.endsWith('.mp3')) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      // Fetch a complete file even when the media element requests a byte range.
      let response = await cache.match(url.href);
      if (!response) {
        response = await fetch(url.href);
        if (response.ok && response.status === 200) await cache.put(url.href, response.clone()).catch(() => {});
      }
      const range = e.request.headers.get('range');
      if (!range || response.status !== 200) return response;
      const bytes = await response.arrayBuffer();
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416 });
      const start = match[1] ? Number(match[1]) : Math.max(0, bytes.byteLength - Number(match[2]));
      const end = match[1] && match[2] ? Math.min(Number(match[2]), bytes.byteLength - 1) : bytes.byteLength - 1;
      if (start > end || start >= bytes.byteLength) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${bytes.byteLength}` } });
      }
      return new Response(bytes.slice(start, end + 1), {
        status: 206,
        headers: {
          'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes',
          'Content-Length': String(end - start + 1),
          'Content-Range': `bytes ${start}-${end}/${bytes.byteLength}`,
        },
      });
    })().catch(() => new Response(null, { status: 503 })));
    return;
  }

  /* Cache-first for everything else */
  e.respondWith(
    caches.match(e.request).then(cached => cached || fetch(e.request).then(res => {
      if (res.ok && res.status === 200 && e.request.method === 'GET') {
        const clone = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone)).catch(() => {});
      }
      return res;
    }))
  );
});
