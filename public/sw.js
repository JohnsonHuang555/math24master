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
 * 更新：不呼叫 skipWaiting / clients.claim，也不接受頁面要求提前切換。新版裝好後等待，
 * 直到所有使用舊版的分頁或 App 都關閉，瀏覽器才啟用新版。因此舊頁面在關閉前一直由舊版
 * 控制，它延遲載入的 chunk 仍走同一套快取規則；啟用時舊版快取也不會有頁面在使用。
 *
 * 版本：這個檔案只要有任何變動都要把 VERSION 加一（lib/pwa/sw-version.test.ts 會檢查）。
 * 新版啟用時會刪掉舊版的 m24-pwa-* 快取；因為新版只在所有舊分頁關閉後才啟用，不會刪到使用中的資源。
 * 頁面可以用 GET_VERSION 訊息詢問版本（只讀，用來顯示更新提示、避免同一版本重複提示）。
 *
 * 規則說明與停用方式見 docs/pwa.md。
 */

const VERSION = 'v2';
const CACHE_PREFIX = 'm24-pwa-';
const OFFLINE_CACHE = `${CACHE_PREFIX}offline-${VERSION}`;
const STATIC_CACHE = `${CACHE_PREFIX}static-${VERSION}`;
const CURRENT_CACHES = [OFFLINE_CACHE, STATIC_CACHE];

const STATIC_MAX_ENTRIES = 150;
const STATIC_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const CACHED_AT_HEADER = 'x-m24-sw-cached-at';
/** 離線頁每天最多在背景更新一次：只改離線頁文案（sw.js 沒變）時，舊玩家也會拿到新版 */
const OFFLINE_REFRESH_MS = 24 * 60 * 60 * 1000;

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

/** 抓三語系離線頁並存入快取（cache: 'reload'：略過 HTTP 快取，拿到目前部署的版本） */
async function cacheOfflinePages() {
  const cache = await caches.open(OFFLINE_CACHE);
  const responses = await Promise.all(
    OFFLINE_URLS.map(url => fetch(new Request(url, { cache: 'reload' }))),
  );
  // 三頁都成功才寫入，避免只更新一部分
  if (!responses.every(res => res.ok)) {
    throw new Error('offline page fetch failed');
  }
  await Promise.all(
    responses.map(async (res, i) =>
      cache.put(OFFLINE_URLS[i], await stamp(res)),
    ),
  );
}

self.addEventListener('install', event => {
  event.waitUntil(cacheOfflinePages());
});

/** 離線頁超過一天沒更新就在背景重抓；失敗就保留舊的，不影響頁面 */
async function refreshOfflinePagesIfStale() {
  try {
    const cache = await caches.open(OFFLINE_CACHE);
    const current = await cache.match(offlineUrl(DEFAULT_LOCALE));
    const cachedAt = current ? Number(current.headers.get(CACHED_AT_HEADER)) : 0;
    if (cachedAt && Date.now() - cachedAt < OFFLINE_REFRESH_MS) return;
    await cacheOfflinePages();
  } catch {
    // 網路不穩或伺服器錯誤：下次導覽再試
  }
}

self.addEventListener('message', event => {
  const data = event.data;
  // 只回報版本，不提供任何切換版本的操作（不 skipWaiting）
  if (data && data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: VERSION });
  }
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
    const response = preloaded || (await fetch(event.request));
    // 有網路時順便確認離線頁是不是最新的（每天最多一次）
    event.waitUntil(refreshOfflinePagesIfStale());
    return response;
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
