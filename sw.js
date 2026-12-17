// 三麻研究室 Service Worker
// バージョンを上げると新しいキャッシュを作り、古いキャッシュ（sanma-lab-*）を削除する。
const VERSION = '0.2.0';
const CACHE = 'sanma-lab-v' + VERSION;
const CORE = [
  './', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png',
  './css/app.css',
  './js/app.js', './js/ui.js', './js/tiles.js', './js/rules.js', './js/state.js', './js/shanten.js',
  './js/score.js', './js/analysis.js', './js/mjai.js', './js/recorder.js', './js/ai.js',
  './vendor/mikiri/dist/index.js', './vendor/mikiri/dist/worker.js', './vendor/mikiri/dist/worker_protocol.js',
  './vendor/mikiri/dist/safetensors.js', './vendor/mikiri/dist/opfs_cache.js', './vendor/mikiri/dist/webgpu_backend.js',
  './vendor/mikiri/dist/reference_backend.js', './vendor/mikiri/dist/mikiri.mjs', './vendor/mikiri/dist/mikiri.wasm',
  './vendor/mikiri/dist/mikiri.json', './vendor/mikiri/wgsl/mikiri_v1.wgsl',
  ...['Man1', 'Man9', 'Pin1', 'Pin2', 'Pin3', 'Pin4', 'Pin5', 'Pin5-Dora', 'Pin6', 'Pin7', 'Pin8', 'Pin9',
    'Sou1', 'Sou2', 'Sou3', 'Sou4', 'Sou5', 'Sou5-Dora', 'Sou6', 'Sou7', 'Sou8', 'Sou9',
    'Ton', 'Nan', 'Shaa', 'Pei', 'Haku', 'Hatsu', 'Chun'].map(n => './assets/tiles/' + n + '.svg'),
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // HTTP キャッシュを経由せず最新を取得
    await c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('sanma-lab-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // モデル等の大きなファイルは SW でキャッシュしない（IndexedDB/OPFS 側で管理）
  if (/\.(mikiri|safetensors)$/i.test(url.pathname)) return;
  if (req.mode === 'navigate') {
    // ページはネットワーク優先、オフライン時はキャッシュ
    e.respondWith(fetch(req).then(r => r).catch(async () => (await caches.match(req, { ignoreSearch: true })) || caches.match('./index.html')));
    return;
  }
  e.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const r = await fetch(req);
      if (r.ok && r.type === 'basic') { const c = await caches.open(CACHE); c.put(req, r.clone()); }
      return r;
    } catch (err) {
      return new Response('offline', { status: 503 });
    }
  })());
});
