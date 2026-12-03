import { create } from 'zustand';

/** 非標準瀏覽器事件，DOM lib 沒有定義，這裡自己補型別 */
export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

/**
 * 瀏覽器發出的 beforeinstallprompt 事件（不保存到 localStorage）。
 * 事件只在載入頁面時發一次，所以由 layout 裡的 InstallEventListener 從一開始就接住，
 * 玩家從其他頁面切回首頁時才不會錯過。
 */
type InstallEventStore = {
  deferredEvent: BeforeInstallPromptEvent | null;
  setDeferredEvent: (e: BeforeInstallPromptEvent | null) => void;
  /** 取出事件並清空：同一個事件只能 prompt() 一次 */
  takeDeferredEvent: () => BeforeInstallPromptEvent | null;
};

export const useInstallEventStore = create<InstallEventStore>()((set, get) => ({
  deferredEvent: null,
  setDeferredEvent: deferredEvent => set({ deferredEvent }),
  takeDeferredEvent: () => {
    const e = get().deferredEvent;
    set({ deferredEvent: null });
    return e;
  },
}));
