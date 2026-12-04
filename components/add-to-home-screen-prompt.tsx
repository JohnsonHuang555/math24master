'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { AddToHomeScreenModal } from '@/components/modals/add-to-home-screen-modal';
import { useAddToHomeScreen } from '@/hooks/useAddToHomeScreen';
import { shouldShowInstallPrompt } from '@/lib/pwa/install-prompt';
import { useA2hsPreferenceStore } from '@/stores/a2hs-preference-store';
import { useStatsStore } from '@/stores/stats-store';

export const SHOW_DELAY_MS = 2500;

/** 同一次瀏覽只自動跳一次（跨頁面切換保留；Strict Mode 重跑 effect 也不會重複） */
let shownThisSession = false;

/** 測試用：重設「本次瀏覽已顯示過」 */
export function resetInstallPromptSession() {
  shownThisSession = false;
}

const PERSISTED_STORES = [
  useA2hsPreferenceStore.persist,
  useStatsStore.persist,
];

function subscribeHydration(onChange: () => void) {
  const unsubs = PERSISTED_STORES.map(p => p.onFinishHydration(onChange));
  return () => unsubs.forEach(unsub => unsub());
}

/** 兩個 persist store 都讀回 localStorage 後才判斷，避免用預設值而閃一下 */
function usePersistHydrated() {
  return useSyncExternalStore(
    subscribeHydration,
    () => PERSISTED_STORES.every(p => p.hasHydrated()),
    () => false,
  );
}

type AddToHomeScreenPromptProps = {
  /** 頁面上有其他 modal 開著時延後提示，不要疊在一起 */
  isBlocked?: boolean;
  /** 提示開關時通知頁面（讓首頁的其他提示避開，例如 PWA 更新提示） */
  onOpenChange?: (open: boolean) => void;
};

/**
 * 「加到主畫面」提示的觸發器：只對玩過至少一局、還沒安裝、
 * 沒有選擇永久跳過、也不在「之後再說」冷卻期內的玩家，延遲顯示。
 * 只掛在首頁，不會在遊戲進行中跳出來。
 */
export function AddToHomeScreenPrompt({
  isBlocked = false,
  onOpenChange,
}: AddToHomeScreenPromptProps) {
  const { isStandalone, platform, isIOS, canInstall, promptInstall } =
    useAddToHomeScreen();
  const { skipInstallPrompt, snoozedUntil, installed } =
    useA2hsPreferenceStore();
  const hasPlayedBefore = useStatsStore(
    s =>
      s.classicPlays > 0 ||
      s.normalPlays > 0 ||
      s.challengePlays > 0 ||
      s.dailyChallengeCompletes > 0 ||
      s.quickMathPlays > 0 ||
      s.quickMathAdvancedPlays > 0,
  );
  const hydrated = usePersistHydrated();
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (shownThisSession || isBlocked) return;
    const eligible = shouldShowInstallPrompt({
      hydrated,
      isStandalone,
      installed,
      skipForever: skipInstallPrompt,
      snoozedUntil,
      hasPlayed: hasPlayedBefore,
      platform,
      canInstall,
      now: Date.now(),
    });
    if (!eligible) return;
    const id = setTimeout(() => {
      // 在真的打開時才標記，計時中條件改變（例如玩家打開規則說明）就重新等待
      shownThisSession = true;
      setIsOpen(true);
    }, SHOW_DELAY_MS);
    return () => clearTimeout(id);
  }, [
    hydrated,
    isStandalone,
    installed,
    skipInstallPrompt,
    snoozedUntil,
    hasPlayedBefore,
    platform,
    canInstall,
    isBlocked,
  ]);

  useEffect(() => {
    onOpenChange?.(isOpen);
  }, [isOpen, onOpenChange]);

  const close = () => setIsOpen(false);

  const handleLater = () => {
    useA2hsPreferenceStore.getState().snooze();
    close();
  };

  const handleSkipForever = () => {
    useA2hsPreferenceStore.getState().setSkipInstallPrompt(true);
    close();
  };

  const handleInstallClick = async () => {
    const outcome = await promptInstall();
    if (outcome === 'accepted') {
      useA2hsPreferenceStore.getState().markInstalled();
    } else {
      useA2hsPreferenceStore.getState().snooze();
    }
    close();
  };

  return (
    <AddToHomeScreenModal
      isOpen={isOpen}
      onLater={handleLater}
      onSkipForever={handleSkipForever}
      onInstallClick={handleInstallClick}
      isIOS={isIOS}
      platform={platform}
      canInstall={canInstall}
    />
  );
}
