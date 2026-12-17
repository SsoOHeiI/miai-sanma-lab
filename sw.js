// 三麻研究室 Service Worker
// バージョンを上げると新しいキャッシュを作り、古いキャッシュ（sanma-lab-*）を削除する。
const VERSION = '0.2.1';
const CACHE = 'sanma-lab-v' + VERSION;
const CORE = [
  './', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png',
  './css/app.css',
  './js/model.js', './js/review.js', './models/MODEL-LICENSE.txt', './models/NOTICE.txt', './vendor/mikiri/LICENSE', './js/app.js', './js/ui.js', './js/tiles.js', './js/rules.js', './js/state.js', './js/shanten.js',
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
  if (!url.href.startsWith(self.registration.scope)) return;
  // モデル等の大きなファイルは SW でキャッシュしない（IndexedDB/OPFS 側で管理）
  if (/\.(mikiri|safetensors)$/i.test(url.pathname)) return;
  // Keep HTML and modules on a single release, including the first reload after an update.
  const shell = new URL('./index.html', self.registration.scope);
  const navigation = req.mode==='navigate' && [shell.pathname,new URL('./',shell).pathname].includes(url.pathname);
  const target = navigation ? shell.href : url.href;
  e.respondWith(caches.open(CACHE).then(async c => (await c.match(target,{ignoreSearch:true})) || fetch(req)));
});
