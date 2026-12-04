/**
 * Service Worker 的註冊與停用（client 端）。SW 本體見 public/sw.js。
 *
 * 更新：頁面不會要求新版 SW 提前接手（沒有 SKIP_WAITING）。新版裝好後等待，
 * 直到所有使用舊版的分頁或 App 都關閉才由瀏覽器啟用。SW 是所有分頁共用的，
 * 只看單一分頁（例如它停在首頁）無法確認其他分頁沒有進行中的遊戲。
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

function isOurWorker(worker: ServiceWorker | null): boolean {
  if (!worker) return false;
  try {
    return new URL(worker.scriptURL).pathname === SW_URL;
  } catch {
    return false;
  }
}

export type DisableResult = {
  /** 成功解除幾個我們的 SW 註冊 */
  registrations: number;
  /** 刪掉幾個 m24-pwa- 開頭的快取 */
  caches: number;
  /** 過程中有步驟失敗（失敗的步驟會略過，其餘照常進行） */
  failed: boolean;
};

/**
 * 解除註冊我們的 SW，並清除它建立的快取。
 * 任何一步失敗都只記錄在 failed，不會 reject：停用、重設是救援用的流程，不能反過來讓網站壞掉。
 */
export async function disableServiceWorker(): Promise<DisableResult> {
  const result: DisableResult = { registrations: 0, caches: 0, failed: false };

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        if (
          !isOurWorker(reg.active) &&
          !isOurWorker(reg.waiting) &&
          !isOurWorker(reg.installing)
        ) {
          continue;
        }
        try {
          if (await reg.unregister()) result.registrations++;
        } catch {
          result.failed = true;
        }
      }
    }
  } catch {
    result.failed = true;
  }

  try {
    if (typeof caches !== 'undefined') {
      const names = await caches.keys();
      for (const name of names) {
        if (!name.startsWith(SW_CACHE_PREFIX)) continue;
        try {
          if (await caches.delete(name)) result.caches++;
        } catch {
          result.failed = true;
        }
      }
    }
  } catch {
    result.failed = true;
  }

  return result;
}

/**
 * ?pwa-reset=1：清除 SW 與快取，然後重新載入（參數移除）。
 * 解除註冊後舊 SW 仍會控制目前這一頁，所以一定要重新載入；
 * 就算清除失敗也照樣移除參數並重新載入，玩家不會卡在重設頁面。
 */
export async function resetServiceWorker(
  href: string,
  replace: (url: string) => void,
): Promise<DisableResult> {
  const result = await disableServiceWorker();
  const url = new URL(href);
  url.searchParams.delete(SW_RESET_PARAM);
  replace(url.toString());
  return result;
}

/**
 * 開發環境或 NEXT_PUBLIC_PWA_SW=off：移除 SW 與快取。
 * 頁面原本受 SW 控制且確實解除了註冊時重新載入一次；之後沒有 SW，不會再重新載入。
 */
export async function disableAndReloadIfControlled(
  isControlled: () => boolean,
  reload: () => void,
): Promise<DisableResult> {
  const result = await disableServiceWorker();
  if (result.registrations > 0 && isControlled()) reload();
  return result;
}

export function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  // updateViaCache: 'none'：檢查更新時一律向伺服器取 sw.js，不用 HTTP 快取
  return navigator.serviceWorker.register(SW_URL, {
    scope: '/',
    updateViaCache: 'none',
  });
}
