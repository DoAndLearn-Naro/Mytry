/**
 * sw.js — Service Worker（離線快取）
 * ---------------------------------------------------------------------------
 * 策略：
 *   · 安裝時預先快取 App Shell（HTML / CSS / JS / catalog / icons）
 *   · 導覽請求：network-first（優先取線上最新，離線時退回快取）
 *   · 其他同源靜態資源：cache-first（快取優先，背景更新）
 *   · 舊版本快取在 activate 階段清除
 * ========================================================================= */

const CACHE_VERSION = 'home-v2';
const CORE_ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './data/catalog.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

/**
 * ★ 兄弟專案子路徑：**一律不攔截**。
 * 銀髮生活城市（/silver-city/）有自己的 Service Worker 與 App Shell，
 * 若被本 SW 的導覽 fallback 攔截，會把它的頁面存成 home 的 index.html，
 * 造成「點進去卻停留在首頁」。同理，也不碰 life-garden / warm-home。
 */
const SIBLING_PATHS = ['/silver-city/', '/life-garden/', '/warm-home/'];

/** 判斷某個 pathname 是否屬於兄弟專案（要放行） */
function isSiblingPath(pathname) {
  return SIBLING_PATHS.some((p) => pathname.includes(p));
}

// 安裝：預先快取核心資源
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      // 逐個 add，避免單一 404 導致整個安裝失敗
      .then((cache) => Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting()),
  );
});

// 啟用：清除舊快取
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

// 攔截請求
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // 只處理 GET
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 跨域資源（例如之後加上的 CDN 圖片）不攔截
  if (url.origin !== self.location.origin) return;

  // ★ 兄弟專案（silver-city / life-garden / warm-home）一律放行
  if (isSiblingPath(url.pathname)) return;

  // 導覽請求：network-first
  if (request.mode === 'navigate') {
    // ★ 只把「本專案自己的頁面」存成 App Shell，避免污染離線 fallback
    const isOwnPage = url.pathname.startsWith(self.registration.scope)
      || url.pathname === '/'
      || url.pathname.endsWith('/home/')
      || url.pathname.endsWith('/home');
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isOwnPage) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('./index.html').then((cached) => cached || caches.match('./'))),
    );
    return;
  }

  // 其他同源資源：cache-first + 背景更新
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || network;
    }),
  );
});

// 讓頁面可以主動要求立即啟用新版本
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});