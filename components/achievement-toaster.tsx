'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  COLLECTION_ACHIEVEMENTS,
  SINGLE_ACHIEVEMENTS,
} from '@/lib/achievements/definitions';
import { ACHIEVEMENTS_V3_KEY } from '@/lib/achievements/storage';
import { useAchievementStore } from '@/stores/achievement-store';

/** 成就首次解鎖時跳出通知。掛在 root layout，全站共用 */
export function AchievementToaster() {
  const t = useTranslations('Achievements');
  const tCollection = useTranslations('AchievementsV2');

  useEffect(
    () =>
      useAchievementStore.subscribe((state, prev) => {
        // 從 localStorage 還原存檔也會改到 unlockedIds，那不是新解鎖
        if (!useAchievementStore.persist.hasHydrated()) return;
        // V3 emits its own localized toast: avoid duplicate legacy notices.
        try {
          if (localStorage.getItem(ACHIEVEMENTS_V3_KEY)) return;
        } catch {
          // Keep the legacy notification when browser storage is inaccessible.
        }
        state.unlockedIds
          .filter(id => !prev.unlockedIds.includes(id))
          .forEach(id =>
            toast.info(
              t('unlockedToast', {
                name: t(`items.${id}.name`),
                description: t(`items.${id}.description`),
              }),
              { duration: 4000 },
            ),
          );
      }),
    [t],
  );

  useEffect(() => {
    const onUnlock = (event: Event) => {
      const ids =
        (event as CustomEvent<{ newlyUnlocked?: string[] }>).detail
          ?.newlyUnlocked ?? [];
      for (const id of ids) {
        const item = COLLECTION_ACHIEVEMENTS.find(a => a.id === id);
        if (!item) continue;
        const standalone = SINGLE_ACHIEVEMENTS.find(badge => badge.id === id);
        const name =
          item.seriesId && item.tier
            ? `${tCollection(`series.${item.seriesId}.name`)} · ${tCollection(`tiers.${item.tier}`)}`
            : standalone
              ? tCollection(`badges.${standalone.id}.name`)
              : null;
        if (!name) continue;
        toast.success(
          t('unlockedToast', {
            name,
            description: item.seriesId
              ? tCollection(`series.${item.seriesId}.description`)
              : standalone
                ? tCollection(`badges.${standalone.id}.description`)
                : '',
          }),
          { duration: 4000 },
        );
      }
    };
    window.addEventListener('math24:achievements-updated', onUnlock);
    return () =>
      window.removeEventListener('math24:achievements-updated', onUnlock);
  }, [t, tCollection]);

  return null;
}
