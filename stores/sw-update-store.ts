import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * Service Worker 更新提示的狀態。
 * - waitingVersion：目前有新版在等待時的版本（不保存，每次開頁重新偵測）
 * - dismissedVersion：玩家按過「知道了」的版本（保存），同一版本不再提示
 */
type SwUpdateStore = {
  waitingVersion: string | null;
  dismissedVersion: string | null;
  setWaitingVersion: (version: string | null) => void;
  dismiss: () => void;
};

export const useSwUpdateStore = create<SwUpdateStore>()(
  persist(
    (set, get) => ({
      waitingVersion: null,
      dismissedVersion: null,
      setWaitingVersion: waitingVersion => set({ waitingVersion }),
      dismiss: () => set({ dismissedVersion: get().waitingVersion }),
    }),
    {
      name: 'pwa-update-preference',
      partialize: s => ({ dismissedVersion: s.dismissedVersion }),
    },
  ),
);
