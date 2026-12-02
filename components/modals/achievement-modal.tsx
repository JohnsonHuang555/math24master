'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Check,
  Lock,
  Medal,
  Sparkles,
  Target,
  Trophy,
} from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ACHIEVEMENT_CATEGORIES,
  type AchievementCategory,
  COLLECTION_ACHIEVEMENTS,
  LEGACY_ACHIEVEMENT_IDS,
  SERIES,
  SINGLE_ACHIEVEMENTS,
  type SeriesId,
  TIERS,
} from '@/lib/achievements/definitions';
import {
  type AchievementSaveV3,
  collectionUnlockedCount,
} from '@/lib/achievements/engine';
import { ensureAchievementCollectionReady } from '@/lib/achievements/record';
import {
  ACHIEVEMENTS_V3_KEY,
  isAchievementSaveV3,
} from '@/lib/achievements/storage';
import { cn } from '@/lib/utils';

type AchievementModalProps = {
  isOpen: boolean;
  onClose: () => void;
};

type CollectionTab = 'all' | AchievementCategory | 'legacy';

const TABS: CollectionTab[] = ['all', ...ACHIEVEMENT_CATEGORIES, 'legacy'];
const LEGACY_ONLY = LEGACY_ACHIEVEMENT_IDS.filter(
  id => !COLLECTION_ACHIEVEMENTS.some(item => item.id === id),
);

function useCollectionSave(isOpen: boolean) {
  const [save, setSave] = useState<AchievementSaveV3 | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const refresh = () => {
      try {
        const raw = localStorage.getItem(ACHIEVEMENTS_V3_KEY);
        const parsed: unknown = raw ? JSON.parse(raw) : null;
        if (!active) return;
        if (isAchievementSaveV3(parsed)) {
          setSave(parsed);
          setUnavailable(false);
        } else {
          setSave(null);
        }
      } catch {
        if (!active) return;
        setSave(null);
        setUnavailable(true);
      }
    };
    const initialize = async () => {
      const ready = await ensureAchievementCollectionReady();
      if (!active) return;
      if (!ready) {
        setUnavailable(true);
        return;
      }
      refresh();
    };
    void initialize();
    const onStorage = (event: StorageEvent) => {
      if (event.key === ACHIEVEMENTS_V3_KEY || event.key === null) refresh();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('math24:achievements-updated', refresh);
    return () => {
      active = false;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('math24:achievements-updated', refresh);
    };
  }, [isOpen]);

  return { save, unavailable };
}

function ProgressTrack({
  current,
  target,
}: {
  current: number;
  target: number;
}) {
  const percentage = Math.min(100, Math.round((current / target) * 100));
  return (
    <div
      className="h-2 overflow-hidden rounded-full bg-sunken"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={target}
      aria-valuenow={Math.min(current, target)}
    >
      <div
        className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none"
        style={{ width: `${percentage}%` }}
      />
    </div>
  );
}

export function AchievementModal({ isOpen, onClose }: AchievementModalProps) {
  const t = useTranslations('AchievementsV2');
  const tOld = useTranslations('Achievements');
  const tCommon = useTranslations('Common');
  const format = useFormatter();
  const { save, unavailable } = useCollectionSave(isOpen);
  const [activeTab, setActiveTab] = useState<CollectionTab>('all');

  const unlockedCount = save ? collectionUnlockedCount(save) : 0;
  const total = COLLECTION_ACHIEVEMENTS.length;
  const progress = Math.round((unlockedCount / total) * 100);
  const filteredSingles = SINGLE_ACHIEVEMENTS.filter(
    badge => activeTab === 'all' || badge.category === activeTab,
  );
  const filteredSeries = (Object.keys(SERIES) as SeriesId[]).filter(
    id => activeTab === 'all' || SERIES[id].category === activeTab,
  );
  const nextGoal = useMemo(() => {
    if (!save) return null;
    const remaining = COLLECTION_ACHIEVEMENTS.filter(
      item => item.progressTarget && save.unlockedAt[item.id] === undefined,
    ).map(item => ({
      item,
      current: Math.min(
        save.counters[SERIES[item.seriesId!].counter],
        item.progressTarget!,
      ),
    }));
    return (
      remaining.sort(
        (a, b) =>
          b.current / b.item.progressTarget! -
          a.current / a.item.progressTarget!,
      )[0] ?? null
    );
  }, [save]);

  const unlockedDate = (value: number | null | undefined) =>
    value && value > 0
      ? format.dateTime(new Date(value), {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : t('previouslyUnlocked');

  return (
    <Dialog open={isOpen} onOpenChange={open => !open && onClose()}>
      <DialogContent sheet className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Trophy aria-hidden="true" className="h-5 w-5 text-primary" />
            {t('title')}
          </DialogTitle>
        </DialogHeader>

        <div className="flex max-h-[75dvh] flex-col gap-4 overflow-y-auto pr-1">
          {unavailable ? (
            <p
              role="status"
              className="rounded-xl bg-sunken p-4 text-sm text-ink-2"
            >
              {t('unavailable')}
            </p>
          ) : !save ? (
            <p
              role="status"
              className="rounded-xl bg-sunken p-4 text-sm text-ink-2"
            >
              {t('loading')}
            </p>
          ) : (
            <>
              <section
                className="space-y-3 rounded-xl border border-line bg-surface p-4"
                aria-label={t('progressLabel')}
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-ink-2">
                      {t('progressLabel')}
                    </p>
                    <p className="font-display text-2xl font-extrabold text-ink">
                      {t('unlockedCount', { unlocked: unlockedCount, total })}
                    </p>
                  </div>
                  <span className="rounded-lg bg-sunken px-3 py-2 font-display font-bold text-primary">
                    {progress}%
                  </span>
                </div>
                <ProgressTrack current={unlockedCount} target={total} />
                {nextGoal && (
                  <div className="rounded-lg bg-sunken p-3">
                    <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-ink">
                      <Target aria-hidden="true" className="h-4 w-4" />
                      {t('nextGoal')}
                    </div>
                    <div className="flex justify-between gap-2 text-sm text-ink-2">
                      <span>
                        {t(`series.${nextGoal.item.seriesId!}.name`)} ·{' '}
                        {t(`tiers.${nextGoal.item.tier!}`)}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {nextGoal.current} / {nextGoal.item.progressTarget}
                      </span>
                    </div>
                    <div className="mt-2">
                      <ProgressTrack
                        current={nextGoal.current}
                        target={nextGoal.item.progressTarget!}
                      />
                    </div>
                  </div>
                )}
              </section>

              <div
                className="flex gap-1 overflow-x-auto rounded-lg bg-sunken p-1"
                role="tablist"
                aria-label={t('categoriesLabel')}
              >
                {TABS.map(tab => (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab}
                    onClick={() => setActiveTab(tab)}
                    className={cn(
                      'min-h-10 shrink-0 rounded-md px-3 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-primary',
                      activeTab === tab
                        ? 'bg-surface text-ink shadow-sm'
                        : 'text-ink-2 hover:text-ink',
                    )}
                  >
                    {t(`categories.${tab}`)}
                  </button>
                ))}
              </div>

              {activeTab === 'legacy' ? (
                <section className="space-y-2">
                  <p className="text-sm text-ink-2">{t('legacyDescription')}</p>
                  {LEGACY_ONLY.map(id => {
                    const timestamp = save.legacyUnlockedAt[id];
                    if (timestamp === undefined) return null;
                    return (
                      <div
                        key={id}
                        className="flex items-center gap-3 rounded-xl border border-line p-3"
                      >
                        <BookOpen
                          aria-hidden="true"
                          className="h-5 w-5 text-primary"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold">
                            {tOld(`items.${id}.name`)}
                          </p>
                          <p className="text-xs text-ink-2">
                            {unlockedDate(timestamp)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  {LEGACY_ONLY.every(
                    id => save.legacyUnlockedAt[id] === undefined,
                  ) && <p className="text-sm text-ink-2">{t('noLegacy')}</p>}
                </section>
              ) : (
                <>
                  {filteredSeries.length > 0 && (
                    <section className="space-y-2">
                      <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
                        <Medal
                          aria-hidden="true"
                          className="h-4 w-4 text-primary"
                        />
                        {t('tieredTitle')}
                      </h3>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {filteredSeries.map(id => {
                          const series = SERIES[id];
                          const current = save.counters[series.counter];
                          const earned = TIERS.filter(
                            tier =>
                              save.unlockedAt[`${id}_${tier}`] !== undefined,
                          );
                          const nextIndex = earned.length;
                          const nextTarget = series.targets[nextIndex];
                          return (
                            <div
                              key={id}
                              className="space-y-2 rounded-xl border border-line bg-surface p-3"
                            >
                              <div className="flex items-center gap-2">
                                <Award
                                  aria-hidden="true"
                                  className="h-5 w-5 text-primary"
                                />
                                <div className="min-w-0">
                                  <p className="text-sm font-bold text-ink">
                                    {t(`series.${id}.name`)}
                                  </p>
                                  <p className="text-xs text-ink-2">
                                    {t(`series.${id}.description`)}
                                  </p>
                                </div>
                              </div>
                              <div
                                className="grid grid-cols-4 gap-1"
                                aria-label={t('tierProgress')}
                              >
                                {TIERS.map(tier => {
                                  const achieved =
                                    save.unlockedAt[`${id}_${tier}`] !==
                                    undefined;
                                  return (
                                    <div
                                      key={tier}
                                      className={cn(
                                        'flex flex-col items-center gap-1 rounded-md p-1.5',
                                        achieved
                                          ? 'bg-primary/10 text-primary'
                                          : 'bg-sunken text-ink-2',
                                      )}
                                      title={
                                        achieved
                                          ? unlockedDate(
                                              save.unlockedAt[`${id}_${tier}`],
                                            )
                                          : undefined
                                      }
                                    >
                                      {achieved ? (
                                        <Medal
                                          aria-hidden="true"
                                          className="h-5 w-5"
                                        />
                                      ) : (
                                        <Lock
                                          aria-hidden="true"
                                          className="h-5 w-5"
                                        />
                                      )}
                                      <span className="text-[10px] font-semibold">
                                        {t(`tiers.${tier}`)}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                              {nextTarget !== undefined ? (
                                <>
                                  <div className="flex justify-between text-xs text-ink-2">
                                    <span>{t('nextTier')}</span>
                                    <span className="tabular-nums">
                                      {current} / {nextTarget}
                                    </span>
                                  </div>
                                  <ProgressTrack
                                    current={current}
                                    target={nextTarget}
                                  />
                                </>
                              ) : (
                                <p className="flex items-center gap-1 text-xs font-bold text-primary">
                                  <Check
                                    aria-hidden="true"
                                    className="h-4 w-4"
                                  />
                                  {t('seriesComplete')}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {filteredSingles.length > 0 && (
                    <section className="space-y-2">
                      <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
                        <Sparkles
                          aria-hidden="true"
                          className="h-4 w-4 text-primary"
                        />
                        {t('individualTitle')}
                      </h3>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {filteredSingles.map(item => {
                          const timestamp = save.unlockedAt[item.id];
                          const achieved = timestamp !== undefined;
                          return (
                            <div
                              key={item.id}
                              className={cn(
                                'flex gap-3 rounded-xl border p-3',
                                achieved
                                  ? 'border-primary/30 bg-primary/5'
                                  : 'border-line bg-sunken/50',
                              )}
                            >
                              <div
                                className={cn(
                                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
                                  achieved
                                    ? 'bg-primary/10 text-primary'
                                    : 'bg-sunken text-ink-2',
                                )}
                              >
                                {achieved ? (
                                  <Award
                                    aria-hidden="true"
                                    className="h-5 w-5"
                                  />
                                ) : (
                                  <Lock
                                    aria-hidden="true"
                                    className="h-5 w-5"
                                  />
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-ink">
                                  {t(`badges.${item.id}.name`)}
                                </p>
                                <p className="text-xs text-ink-2">
                                  {t(`badges.${item.id}.description`)}
                                </p>
                                {achieved && (
                                  <p className="mt-1 flex items-center gap-1 text-xs text-primary">
                                    <Check
                                      aria-hidden="true"
                                      className="h-3 w-3"
                                    />
                                    {unlockedDate(timestamp)}
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </>
              )}
            </>
          )}
        </div>

        <Button variant="outline" onClick={onClose}>
          {tCommon('close')}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
