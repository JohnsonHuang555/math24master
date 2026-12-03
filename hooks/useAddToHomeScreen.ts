'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  type InstallPlatform,
  detectInstallPlatform,
  isIOSPlatform,
} from '@/lib/pwa/install-prompt';
import { useInstallEventStore } from '@/stores/install-event-store';

const STANDALONE_QUERY = '(display-mode: standalone)';

function detectIsStandalone(): boolean {
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.(STANDALONE_QUERY).matches === true ||
    nav.standalone === true
  );
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

function subscribeStandalone(onChange: () => void) {
  // 安裝後 Chrome 可能直接把這個分頁轉成獨立視窗
  const mql = window.matchMedia?.(STANDALONE_QUERY);
  mql?.addEventListener?.('change', onChange);
  return () => mql?.removeEventListener?.('change', onChange);
}

const subscribeNothing = () => () => {};

function getPlatform(): InstallPlatform {
  return detectInstallPlatform(
    window.navigator.userAgent,
    window.navigator.maxTouchPoints,
  );
}

/**
 * 「加到主畫面」安裝提示。
 * - Android / Chrome 系列瀏覽器會發出 beforeinstallprompt（由 layout 的
 *   InstallEventListener 接住），可呼叫 promptInstall() 叫出原生安裝對話框。
 * - iOS 完全不支援這個事件，只能引導使用者手動操作
 *   （見 components/modals/add-to-home-screen-modal.tsx）。
 */
export function useAddToHomeScreen() {
  const canInstall = useInstallEventStore(s => s.deferredEvent !== null);
  // SSR 時一律當作「不是獨立視窗、不支援安裝」，client 端才讀實際狀態
  const isStandalone = useSyncExternalStore(
    subscribeStandalone,
    detectIsStandalone,
    () => false,
  );
  const platform = useSyncExternalStore<InstallPlatform>(
    subscribeNothing,
    getPlatform,
    () => 'unsupported',
  );

  const promptInstall = useCallback(async (): Promise<InstallOutcome> => {
    // beforeinstallprompt 事件只能用一次，取出後就清空
    const event = useInstallEventStore.getState().takeDeferredEvent();
    if (!event) return 'unavailable';
    await event.prompt();
    const { outcome } = await event.userChoice;
    return outcome;
  }, []);

  return {
    /** 已經是「加到主畫面」啟動的獨立視窗，不該再提示 */
    isStandalone,
    platform,
    /** iOS（Safari 或其他瀏覽器）：沒有原生安裝事件，只能顯示手動教學 */
    isIOS: isIOSPlatform(platform),
    /** Android/Chrome：已收到瀏覽器的安裝事件，可以叫出原生安裝對話框 */
    canInstall,
    promptInstall,
  };
}
