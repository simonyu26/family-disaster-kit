// 版本號由 index.html 的 APP_VERSION 帶進來（sw.js?v=…），這裡不再寫死（② #29）
const APP_VERSION = (() => {
  const v = new URL(self.location.href).searchParams.get('v') || '';
  return /^v[0-9A-Za-z.\-]{1,20}$/.test(v) ? v : 'dev';
})();
const APP_CACHE = 'disaster-app-' + APP_VERSION;
const TILE_CACHE = 'disaster-map-tiles-v1';
// 開頁最多等網路 3 秒，沒回應就先用手機裡的版本（訊號弱、基地台壅塞時也打得開，D-05、D-06；工程顧問 12/23 定 3000）
const NAV_TIMEOUT_MS = 3000;
// 圖磚最多存 3000 張（約 45～75MB），超過刪最舊的；太大時瀏覽器可能把整個網站的資料清掉（E-10，工程顧問 12/23 定）。只存瀏覽過的圖磚，App 已不提供批次下載（第 10 批 10-2）
const TILE_CACHE_MAX = 3000;
let tilePutsSinceTrim = 0;
function trimTileCache() {
  return caches.open(TILE_CACHE).then((cache) => cache.keys().then((keys) => {
    const extra = keys.length - TILE_CACHE_MAX;
    return extra > 0 ? Promise.all(keys.slice(0, extra).map((k) => cache.delete(k))) : null;
  }));
}


const APP_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  // v3.0 拆檔：樣式搬到 css/app.css。網址帶的 ?v= 要跟 index.html 的 <link> 一模一樣，caches.match 才找得到（工程顧問 (c)）
  './css/app.css?v=' + APP_VERSION,
  // v3.0 拆檔 PR C：程式依原本順序拆成 7 個檔，網址一樣帶 ?v=，少一個離線時就缺程式（D-05，CI 會檢查）
  './js/core.js?v=' + APP_VERSION,
  // v3.0 拆檔 PR D：緊急模式獨立成 js/emergency.js，緊接在 core.js 後面；原本 core.js 裡的平時功能搬到 js/app.js
  './js/emergency.js?v=' + APP_VERSION,
  './js/app.js?v=' + APP_VERSION,
  './js/snapshots.js?v=' + APP_VERSION,
  './js/map.js?v=' + APP_VERSION,
  './js/alerts.js?v=' + APP_VERSION,
  './js/plan.js?v=' + APP_VERSION,
  './js/extras.js?v=' + APP_VERSION,
  './js/ui.js?v=' + APP_VERSION,
  // Leaflet 自行託管（② #28，S-07）；預設標記圖示也要預存，離線才看得到
  './vendor/leaflet-1.9.4/leaflet.css',
  './vendor/leaflet-1.9.4/leaflet.js',
  './vendor/leaflet-1.9.4/images/marker-icon.png',
  './vendor/leaflet-1.9.4/images/marker-icon-2x.png',
  './vendor/leaflet-1.9.4/images/marker-shadow.png',
  // QR 碼套件自行託管（② #44，S-07）；預存清單不再有跨網域檔案
  // 平安 QR 第 2 步：qrcodejs 算錯中文長度，換成 qrcode-generator
  './vendor/qrcode-generator-1.4.4/qrcode.js'
];


self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => cache.addAll(
      // 同網站檔案繞過瀏覽器 HTTP 快取，避免裝進舊的 index.html（工程顧問）
      APP_ASSETS.map((url) => url.startsWith('http') ? url : new Request(url, { cache: 'reload' }))
    ))
  );
  self.skipWaiting();
});


self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== APP_CACHE && key !== TILE_CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});


self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);


  if (
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('script.googleusercontent.com') ||
    url.hostname.includes('nominatim.openstreetmap.org') ||
    url.hostname.includes('router.project-osrm.org') ||
    url.hostname.includes('api.open-meteo.com')
  ) {
    return;
  }


  if (url.hostname.includes('tile.openstreetmap.org')) {
    event.respondWith(
      caches.open(TILE_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((networkRes) => {
            if (networkRes && networkRes.ok) {
              const saved = cache.put(event.request, networkRes.clone());
              // 每存 50 張檢查一次上限，避免每張都列出整個快取
              if (++tilePutsSinceTrim >= 50) { tilePutsSinceTrim = 0; event.waitUntil(saved.then(trimTileCache).catch(() => {})); }
            }
            return networkRes;
          }).catch(() => new Response('', { status: 404 }));
        })
      )
    );
    return;
  }


  const isHtmlNav =
    event.request.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('/index.html');


  // 開頁：先等網路，最多 NAV_TIMEOUT_MS；逾時或斷網就用快取裡的首頁，網路請求留在背景（A6）。
  // 執行時不再把首頁寫進快取：首頁只在 install 時和同一版的程式整包寫入，
  // 避免舊快取裡出現新首頁配舊程式，更新到一半斷網時緊急模式失效（A7，工程顧問）。
  if (isHtmlNav) {
    const net = fetch(event.request);
    event.waitUntil(net.then(() => {}, () => {}));
    const fromCache = () => caches.match(event.request).then((c) => c || caches.match('./index.html'));
    event.respondWith(new Promise((resolve) => {
      let settled = false;
      const finish = (res) => { if (!settled && res) { settled = true; resolve(res); } };
      const timer = setTimeout(() => { fromCache().then(finish); }, NAV_TIMEOUT_MS);
      net.then((res) => { clearTimeout(timer); finish(res); })
        .catch(() => { clearTimeout(timer); fromCache().then((c) => finish(c || Response.error())); });
    }));
    return;
  }


  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((res) => {
        // 只存同網站的檔案：外部查詢（例如 AED）不存，免得快取無限長大、一直拿到舊結果（E-10）
        if (res && res.ok && event.request.method === 'GET' && url.origin === self.location.origin) {
          const clone = res.clone();
          caches.open(APP_CACHE).then((cache) => cache.put(event.request, clone));
        }
        return res;
      });
    })
  );
});