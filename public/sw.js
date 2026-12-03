/*
 * Math24 Master Service Worker（PWA Phase 2A）
 *
 * 只做兩件事：
 * 1. 離線時，頁面導覽改顯示預先快取的離線頁（三語系）。
 * 2. 帶 hash 的靜態檔（/_next/static）與圖示用 Cache First，有容量與期限上限。
 *
 * 不處理：非 GET、跨網域、/api/**（含 Auth.js 與排行榜）、/socket.io/**、RSC payload、
 * HTML 本身（不快取，永遠向網路取最新版）。
 *
 * 更新：不會自動 skipWaiting / clientsClaim。新版本會等所有分頁關閉後才啟用，
 * 或由頁面在玩家回到首頁時送出 SKIP_WAITING（見 components/service-worker-registrar.tsx）。
 *
 * 規則說明與停用方式見 docs/pwa.md。改了這個檔案的快取行為時，要把 VERSION 加一。
 */

const VERSION = 'v1';
const CACHE_PREFIX = 'm24-pwa-';
const OFFLINE_CACHE = `${CACHE_PREFIX}offline-${VERSION}`;
const STATIC_CACHE = `${CACHE_PREFIX}static-${VERSION}`;
const CURRENT_CACHES = [OFFLINE_CACHE, STATIC_CACHE];

const STATIC_MAX_ENTRIES = 150;
const STATIC_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const CACHED_AT_HEADER = 'x-m24-sw-cached-at';

const LOCALES = ['zh-TW', 'en', 'zh-CN'];
const DEFAULT_LOCALE = 'zh-TW';
const offlineUrl = locale => `/${locale}/offline.html`;
const OFFLINE_URLS = LOCALES.map(offlineUrl);

/** 這個請求要不要交給 SW 處理；回傳 'navigate'、'static' 或 null（交給瀏覽器） */
function classifyRequest(request) {
  if (request.method !== 'GET') return null;
  if (request.headers.has('range')) return null;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return null;

  const path = url.pathname;
  if (path.startsWith('/api/') || path === '/api') return null;
  if (path.startsWith('/socket.io/')) return null;
  if (path === '/sw.js') return null;

  // App Router 的 RSC payload 與 prefetch：跟部署版本綁定，不快取
  if (
    request.headers.has('rsc') ||
    request.headers.has('next-router-prefetch') ||
    request.headers.has('next-router-state-tree') ||
    url.searchParams.has('_rsc')
  ) {
    return null;
  }

  if (request.mode === 'navigate') return 'navigate';

  if (
    path.startsWith('/_next/static/') ||
    path.startsWith('/icons/') ||
    path === '/favicon.ico'
  ) {
    return 'static';
  }
  return null;
}

/** 依網址的語系前綴挑離線頁；zh-TW 沒有前綴 */
function localeFromPath(pathname) {
  const first = pathname.split('/')[1];
  return LOCALES.includes(first) ? first : DEFAULT_LOCALE;
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(OFFLINE_CACHE)
      // cache: 'reload'：略過 HTTP 快取，確保存到的是這次部署的離線頁
      .then(cache =>
        cache.addAll(
          OFFLINE_URLS.map(url => new Request(url, { cache: 'reload' })),
        ),
      ),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      // 只清除自己舊版本的快取，不碰網站其他用途的 Cache Storage
      const names = await caches.keys();
      await Promise.all(
        names
          .filter(
            name =>
              name.startsWith(CACHE_PREFIX) && !CURRENT_CACHES.includes(name),
          )
          .map(name => caches.delete(name)),
      );
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable();
      }
    })(),
  );
});

self.addEventListener('message', event => {
  const type = event.data && event.data.type;
  // 只有頁面判斷安全時（玩家在首頁、不在遊戲中）才會送這個訊息
  if (type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const kind = classifyRequest(event.request);
  if (kind === 'navigate') {
    event.respondWith(handleNavigate(event));
  } else if (kind === 'static') {
    event.respondWith(handleStatic(event.request));
  }
  // 其他請求不呼叫 respondWith，瀏覽器照常處理
});

/** HTML 導覽：網路優先、不快取；網路失敗才顯示預先快取的離線頁 */
async function handleNavigate(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch (error) {
    const locale = localeFromPath(new URL(event.request.url).pathname);
    const cache = await caches.open(OFFLINE_CACHE);
    const offline =
      (await cache.match(offlineUrl(locale))) ||
      (await cache.match(offlineUrl(DEFAULT_LOCALE)));
    if (offline) return offline;
    throw error;
  }
}

/** 靜態檔：Cache First；過期或不存在才向網路取，並限制筆數 */
async function handleStatic(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached && !isExpired(cached)) return cached;

  try {
    const response = await fetch(request);
    // 只存同網域、完整的成功回應
    if (response.ok && response.status === 200 && response.type === 'basic') {
      await cache.put(request, await stamp(response.clone()));
      await trimCache(cache);
    }
    return response;
  } catch (error) {
    // 離線時過期的快取也比沒有好
    if (cached) return cached;
    throw error;
  }
}

function isExpired(response) {
  const cachedAt = Number(response.headers.get(CACHED_AT_HEADER));
  return !cachedAt || Date.now() - cachedAt > STATIC_MAX_AGE_MS;
}

/** 在回應上記錄快取時間，用來判斷過期 */
async function stamp(response) {
  const headers = new Headers(response.headers);
  headers.set(CACHED_AT_HEADER, String(Date.now()));
  return new Response(await response.blob(), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** 超過上限時刪掉最早存入的項目（cache.keys() 依存入順序） */
async function trimCache(cache) {
  const keys = await cache.keys();
  const excess = keys.length - STATIC_MAX_ENTRIES;
  for (let i = 0; i < excess; i++) {
    await cache.delete(keys[i]);
  }
}
