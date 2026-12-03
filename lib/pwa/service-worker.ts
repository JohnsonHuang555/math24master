/**
 * Service Worker 的註冊、更新與停用（client 端）。SW 本體見 public/sw.js。
 */

export const SW_URL = '/sw.js';

/** SW 建立的 Cache Storage 都以這個開頭；停用時只清這些，不碰網站其他快取 */
export const SW_CACHE_PREFIX = 'm24-pwa-';

/** 網址帶這個參數時清除 SW 與它的快取並重新註冊（客服用：請玩家打開 https://math24master.com/?pwa-reset=1） */
export const SW_RESET_PARAM = 'pwa-reset';

/**
 * 是否註冊 SW：只在 production build，且沒有用環境變數關閉。
 * 緊急停用：部署時設 NEXT_PUBLIC_PWA_SW=off，所有玩家下次開啟頁面就會移除 SW 與快取。
 */
export function isServiceWorkerEnabled(
  env: { NODE_ENV?: string; NEXT_PUBLIC_PWA_SW?: string } = {
    NODE_ENV: process.env.NODE_ENV,
    NEXT_PUBLIC_PWA_SW: process.env.NEXT_PUBLIC_PWA_SW,
  },
): boolean {
  return env.NODE_ENV === 'production' && env.NEXT_PUBLIC_PWA_SW !== 'off';
}

const HOME_PATHS = new Set(['/', '/en', '/zh-CN', '/zh-TW']);

/**
 * 只在首頁套用新版 SW：首頁沒有進行中的遊戲。
 * 其他頁面（單人、多人、每日挑戰…）一律等玩家回到首頁或關掉 App。
 */
export function isSafeToActivateUpdate(pathname: string): boolean {
  const normalized =
    pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return HOME_PATHS.has(normalized);
}

function isOurWorker(worker: ServiceWorker | null): boolean {
  if (!worker) return false;
  try {
    return new URL(worker.scriptURL).pathname === SW_URL;
  } catch {
    return false;
  }
}

/** 解除註冊我們的 SW，並清除它建立的快取。回傳清掉幾個註冊與快取 */
export async function disableServiceWorker(): Promise<{
  registrations: number;
  caches: number;
}> {
  let registrations = 0;
  let deletedCaches = 0;

  if ('serviceWorker' in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations();
    for (const reg of regs) {
      if (
        isOurWorker(reg.active) ||
        isOurWorker(reg.waiting) ||
        isOurWorker(reg.installing)
      ) {
        if (await reg.unregister()) registrations++;
      }
    }
  }

  if (typeof caches !== 'undefined') {
    const names = await caches.keys();
    for (const name of names) {
      if (name.startsWith(SW_CACHE_PREFIX) && (await caches.delete(name))) {
        deletedCaches++;
      }
    }
  }

  return { registrations, caches: deletedCaches };
}

/** 有等待中的新版 SW 時，請它接手（只在 isSafeToActivateUpdate 時呼叫） */
export function activateWaitingWorker(
  registration: ServiceWorkerRegistration,
): boolean {
  if (!registration.waiting) return false;
  registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  return true;
}

export function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  // updateViaCache: 'none'：檢查更新時一律向伺服器取 sw.js，不用 HTTP 快取
  return navigator.serviceWorker.register(SW_URL, {
    scope: '/',
    updateViaCache: 'none',
  });
}
