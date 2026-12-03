'use client';

import {
  EARLY_INSTALLED_KEY,
  EARLY_INSTALL_EVENT_KEY,
} from '@/lib/pwa/install-capture';
import { useA2hsPreferenceStore } from '@/stores/a2hs-preference-store';
import {
  type BeforeInstallPromptEvent,
  useInstallEventStore,
} from '@/stores/install-event-store';

function handleBeforeInstallPrompt(e: Event) {
  // 不讓瀏覽器自己跳出迷你安裝列，改由我們在合適時機提示
  e.preventDefault();
  useInstallEventStore
    .getState()
    .setDeferredEvent(e as BeforeInstallPromptEvent);
}

function handleAppInstalled() {
  useInstallEventStore.getState().setDeferredEvent(null);
  useA2hsPreferenceStore.getState().markInstalled();
}

type EarlyCaptureWindow = Window & {
  [EARLY_INSTALL_EVENT_KEY]?: BeforeInstallPromptEvent | null;
  [EARLY_INSTALLED_KEY]?: boolean;
};

let registered = false;

/** 在 client 載入這個模組時就註冊，比 useEffect 早，避免事件在 hydration 前發出而漏接 */
export function registerInstallEventListeners() {
  if (registered || typeof window === 'undefined') return;
  registered = true;

  // 接手 layout inline script 在 hydration 前接到的事件
  const w = window as EarlyCaptureWindow;
  if (w[EARLY_INSTALLED_KEY]) handleAppInstalled();
  else if (w[EARLY_INSTALL_EVENT_KEY]) {
    useInstallEventStore
      .getState()
      .setDeferredEvent(w[EARLY_INSTALL_EVENT_KEY]);
  }
  w[EARLY_INSTALL_EVENT_KEY] = null;

  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  window.addEventListener('appinstalled', handleAppInstalled);
}

registerInstallEventListeners();

/**
 * 掛在 layout，讓這個模組從進站就載入並開始接 beforeinstallprompt / appinstalled。
 * 安裝提示只在首頁顯示，但玩家可能從遊戲頁進站，事件會在那時就發出。
 * 監聽器在整個瀏覽期間都保留（只註冊一次），所以不需要 cleanup。
 */
export function InstallEventListener() {
  return null;
}
