import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { INSTALL_PROMPT_COOLDOWN_MS } from '@/lib/pwa/install-prompt';

/** 「加到主畫面」提示的使用者偏好 */
type A2hsPreferenceStore = {
  /** 永不提醒 */
  skipInstallPrompt: boolean;
  /** 「之後再說」的冷卻到期時間（ms） */
  snoozedUntil: number | null;
  /** 這個瀏覽器已經安裝過（收到 appinstalled） */
  installed: boolean;
  setSkipInstallPrompt: (v: boolean) => void;
  snooze: (now?: number) => void;
  markInstalled: () => void;
};

export const useA2hsPreferenceStore = create<A2hsPreferenceStore>()(
  persist(
    set => ({
      skipInstallPrompt: false,
      snoozedUntil: null,
      installed: false,
      setSkipInstallPrompt: (v: boolean) => set({ skipInstallPrompt: v }),
      snooze: (now = Date.now()) =>
        set({ snoozedUntil: now + INSTALL_PROMPT_COOLDOWN_MS }),
      markInstalled: () => set({ installed: true }),
    }),
    // 新欄位有預設值，舊資料（只有 skipInstallPrompt）會直接合併，不需要 migrate
    { name: 'a2hs-preference' },
  ),
);
