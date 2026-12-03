'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import {
  SW_RESET_PARAM,
  activateWaitingWorker,
  disableServiceWorker,
  isSafeToActivateUpdate,
  isServiceWorkerEnabled,
  registerServiceWorker,
} from '@/lib/pwa/service-worker';

/**
 * 掛在 layout：在 production 註冊 Service Worker（public/sw.js）。
 * - 開發環境或設了 NEXT_PUBLIC_PWA_SW=off：移除既有的 SW 與它的快取。
 * - 網址帶 ?pwa-reset=1：移除 SW 與快取後重新載入，重新註冊一份乾淨的 SW。
 * - 新版 SW 只在玩家位於首頁時才接手，不會在遊戲進行中切換。
 */
export function ServiceWorkerRegistrar() {
  // next/navigation 的 pathname 含語系前綴，用來判斷是否在首頁
  const pathname = usePathname();
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    const url = new URL(window.location.href);
    if (url.searchParams.has(SW_RESET_PARAM)) {
      // 解除註冊後，舊 SW 仍會控制目前這一頁（還會把靜態檔寫回快取），
      // 所以清完要重新載入：新頁面不受舊 SW 控制，並重新註冊一份乾淨的 SW
      void disableServiceWorker().then(() => {
        url.searchParams.delete(SW_RESET_PARAM);
        window.location.replace(url.toString());
      });
      return;
    }

    if (!isServiceWorkerEnabled()) {
      // 停用（開發環境或 NEXT_PUBLIC_PWA_SW=off）：頁面原本受 SW 控制時重新載入一次，
      // 之後就沒有 SW，不會再重新載入
      void disableServiceWorker().then(({ registrations }) => {
        if (registrations > 0 && navigator.serviceWorker.controller) {
          window.location.reload();
        }
      });
      return;
    }

    let cancelled = false;
    const tryActivateUpdate = (installed?: ServiceWorker) => {
      if (!isSafeToActivateUpdate(window.location.pathname)) return;
      // statechange 'installed' 觸發時 registration.waiting 可能還沒更新，
      // 所以優先直接通知剛裝好的那個 worker
      if (installed) installed.postMessage({ type: 'SKIP_WAITING' });
      else if (registrationRef.current) {
        activateWaitingWorker(registrationRef.current);
      }
    };

    const register = () => {
      registerServiceWorker()
        .then(reg => {
          if (cancelled) return;
          registrationRef.current = reg;
          // 新版裝好（進入 waiting）時再檢查一次
          const watch = (worker: ServiceWorker | null) => {
            worker?.addEventListener('statechange', () => {
              if (worker.state === 'installed') tryActivateUpdate(worker);
            });
          };
          tryActivateUpdate();
          // register() 完成時可能已經在安裝新版（updatefound 已經發過），直接監看
          watch(reg.installing);
          reg.addEventListener('updatefound', () => watch(reg.installing));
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
      window.removeEventListener('load', register);
    };
  }, []);

  // 站內切換頁面回到首頁時，再檢查一次有沒有等待中的新版
  useEffect(() => {
    const reg = registrationRef.current;
    if (reg && isSafeToActivateUpdate(pathname)) activateWaitingWorker(reg);
  }, [pathname]);

  return null;
}
