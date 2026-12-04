'use client';

import { useEffect } from 'react';
import {
  SW_RESET_PARAM,
  disableAndReloadIfControlled,
  isServiceWorkerEnabled,
  registerServiceWorker,
  resetServiceWorker,
} from '@/lib/pwa/service-worker';
import { watchServiceWorkerUpdates } from '@/lib/pwa/sw-update';
import { useSwUpdateStore } from '@/stores/sw-update-store';

/**
 * 掛在 layout：在 production 註冊 Service Worker（public/sw.js）。
 * - 開發環境或設了 NEXT_PUBLIC_PWA_SW=off：移除既有的 SW 與它的快取。
 * - 網址帶 ?pwa-reset=1：移除 SW 與快取後重新載入，重新註冊一份乾淨的 SW。
 * - 不主動切換新版：新版等所有分頁都關閉後由瀏覽器自然啟用（見 lib/pwa/service-worker.ts）。
 * - 偵測到新版在等待時寫進 sw-update-store，由首頁的 PwaUpdateNotice 顯示提示。
 * 這些流程失敗都不會影響網站本身。
 */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    if (new URL(window.location.href).searchParams.has(SW_RESET_PARAM)) {
      void resetServiceWorker(window.location.href, url =>
        window.location.replace(url),
      ).catch(() => {});
      return;
    }

    if (!isServiceWorkerEnabled()) {
      void disableAndReloadIfControlled(
        () => !!navigator.serviceWorker.controller,
        () => window.location.reload(),
      ).catch(() => {});
      return;
    }

    let cancelled = false;
    let stopWatching: (() => void) | undefined;
    const { setWaitingVersion } = useSwUpdateStore.getState();

    const register = () => {
      registerServiceWorker()
        .then(registration => {
          if (cancelled) return;
          // 只偵測、通知，不切換版本
          stopWatching = watchServiceWorkerUpdates(registration, {
            onWaiting: setWaitingVersion,
            onUpdated: () => setWaitingVersion(null),
          });
        })
        .catch(() => {
          // 註冊失敗（例如私密瀏覽、瀏覽器停用 SW）不影響網站
        });
    };

    // 等頁面載入完再註冊，不跟首屏資源搶頻寬
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });

    return () => {
      cancelled = true;
      stopWatching?.();
      window.removeEventListener('load', register);
    };
  }, []);

  return null;
}
