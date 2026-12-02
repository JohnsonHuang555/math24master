import {
  LEGACY_ACHIEVEMENT_IDS,
  isCollectionAchievementId,
} from './definitions';
import {
  type AchievementGameMode,
  type AchievementSaveV3,
  createEmptyAchievementSave,
} from './engine';

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const safeInt = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;

const validTimestamp = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;

const isDate = (date: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date
  );
};

/** Zustand persist stores state in { state, version }, not directly at the top level. */
function unwrapPersist(value: unknown): JsonRecord {
  if (!isRecord(value)) return {};
  return isRecord(value.state) ? value.state : value;
}

/** A parse error never silently becomes a successful migration. */
export function parseStoredJson(raw: string | null): unknown {
  if (raw === null) return null;
  return JSON.parse(raw) as unknown;
}

/**
 * Pure and deterministic migration. Does not delete old keys or modify storage.
 * Missing legacy evidence is never fabricated from unrelated game counters.
 */
export function migrateAchievementsV2(
  legacyPersisted: unknown,
  statsPersisted: unknown,
  dailyRecords: unknown,
  migratedAt: number,
): AchievementSaveV3 {
  const state = createEmptyAchievementSave();
  const legacy = unwrapPersist(legacyPersisted);
  const stats = unwrapPersist(statsPersisted);
  const dates = isRecord(dailyRecords) ? dailyRecords : {};
  const oldUnlockDates = isRecord(legacy.unlockDates) ? legacy.unlockDates : {};
  const validIds = new Set<string>(LEGACY_ACHIEVEMENT_IDS);

  if (Array.isArray(legacy.unlockedIds)) {
    for (const value of legacy.unlockedIds) {
      if (typeof value !== 'string' || !validIds.has(value)) continue;
      const timestamp = validTimestamp(oldUnlockDates[value]);
      state.legacyUnlockedAt[value] = timestamp;
      if (isCollectionAchievementId(value)) {
        // 0 means the badge predates known timestamps: UI should show "previously unlocked".
        state.unlockedAt[value] = timestamp ?? 0;
      }
    }
  }

  const completedDays: string[] = [];
  let recordBestStreak = 0;
  for (const [key, value] of Object.entries(dates)) {
    if (!isDate(key) || !isRecord(value) || value.done !== true) continue;
    completedDays.push(key);
    recordBestStreak = Math.max(
      recordBestStreak,
      safeInt(value.maxStreak),
      safeInt(value.streak),
    );
  }
  state.completedDailyDates = [...new Set(completedDays)].sort();
  state.counters.dailyCompletedDays = state.completedDailyDates.length;
  state.counters.bestDailyStreak = Math.max(
    recordBestStreak,
    safeInt(legacy.dailyStreak),
  );
  state.counters.challengeBestStage = Math.max(
    safeInt(legacy.challengeBestStage),
    safeInt(stats.challengeBestStage),
  );
  state.counters.quickMathCompleted =
    safeInt(stats.quickMathPlays) + safeInt(stats.quickMathAdvancedPlays);

  const modes: AchievementGameMode[] = [];
  if (safeInt(stats.classicPlays) > 0) modes.push('classic');
  if (safeInt(stats.challengePlays) > 0) modes.push('challenge');
  if (state.counters.dailyCompletedDays > 0) modes.push('daily');
  if (safeInt(stats.matchPlays) > 0) modes.push('match');
  if (safeInt(stats.quickMathPlays) > 0) modes.push('quick_math');
  if (safeInt(stats.quickMathAdvancedPlays) > 0) {
    modes.push('quick_math_advanced');
  }
  state.counters.completedModes = modes;

  // Cannot infer cross-mode puzzle count from the old totalPlays counter:
  // it only measures successful card plays for certain modes.
  state.counters.solvedPuzzles = 0;

  // Explicitly proven legacy tier. Never invent an unlock timestamp.
  if (
    Object.prototype.hasOwnProperty.call(
      state.legacyUnlockedAt,
      'daily_streak_7',
    )
  ) {
    state.unlockedAt.persistent_player_bronze =
      state.legacyUnlockedAt.daily_streak_7 ?? 0;
    state.unlockedAt.persistent_player_silver =
      state.legacyUnlockedAt.daily_streak_7 ?? 0;
    state.counters.bestDailyStreak = Math.max(
      state.counters.bestDailyStreak,
      7,
    );
  }

  const tierSeries = [
    ['daily_challenger', state.counters.dailyCompletedDays, [3, 10, 30, 100]],
    ['persistent_player', state.counters.bestDailyStreak, [3, 7, 14, 30]],
    ['mental_math_master', state.counters.quickMathCompleted, [5, 20, 50, 200]],
  ] as const;
  const tierNames = ['bronze', 'silver', 'gold', 'diamond'] as const;
  for (const [series, count, targets] of tierSeries) {
    targets.forEach((target, index) => {
      if (count >= target) {
        const id = `${series}_${tierNames[index]}`;
        state.unlockedAt[id] ??= 0; // historical threshold, date unknown
      }
    });
  }

  // Does not backfill first-time or multi-mode badges from counters:
  // only old unlock state or future explicit events grant those badges.
  state.migration = {
    sourceVersion: legacyPersisted === null ? null : 2,
    completed: true,
    migratedAt: validTimestamp(migratedAt),
  };
  return state;
}

/**
 * Migration is idempotent when an existing valid V3 snapshot is provided.
 * A future schema version must not be overwritten or downgraded.
 */
export function migrateIfNeeded(
  existingV3: unknown,
  legacy: unknown,
  stats: unknown,
  daily: unknown,
  migratedAt: number,
): AchievementSaveV3 {
  if (
    isRecord(existingV3) &&
    existingV3.schemaVersion === 3 &&
    isRecord(existingV3.migration) &&
    existingV3.migration.completed === true &&
    isRecord(existingV3.unlockedAt) &&
    isRecord(existingV3.counters) &&
    Array.isArray(existingV3.completedDailyDates) &&
    Array.isArray(existingV3.processedEventIds)
  ) {
    return existingV3 as AchievementSaveV3;
  }
  return migrateAchievementsV2(legacy, stats, daily, migratedAt);
}
