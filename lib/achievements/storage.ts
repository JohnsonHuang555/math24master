import type { AchievementSaveV3 } from './engine';
import { migrateAchievementsV2, parseStoredJson } from './migration';

export const ACHIEVEMENTS_V3_KEY = 'achievements-v3';
const LEGACY_KEY = 'achievements-v2';
const STATS_KEY = 'player-stats';
const DAILY_KEY = 'math24_daily_records';

export type MigrationReadResult =
  | { ok: true; state: AchievementSaveV3; origin: 'existing' | 'migrated' }
  | {
      ok: false;
      error: 'storage_unavailable' | 'invalid_data' | 'write_failed';
    };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonnegativeInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** Reject damaged/future-schema data rather than resetting an existing player's collection. */
export function isAchievementSaveV3(
  value: unknown,
): value is AchievementSaveV3 {
  if (!isRecord(value) || value.schemaVersion !== 3) return false;
  if (
    !isRecord(value.unlockedAt) ||
    !isRecord(value.legacyUnlockedAt) ||
    !isRecord(value.counters) ||
    !isRecord(value.migration) ||
    !Array.isArray(value.completedDailyDates) ||
    !Array.isArray(value.processedEventIds) ||
    value.migration.completed !== true
  ) {
    return false;
  }
  const counters = value.counters;
  if (
    ![
      'solvedPuzzles',
      'dailyCompletedDays',
      'quickMathCompleted',
      'challengeBestStage',
      'bestDailyStreak',
      'consecutiveSolved',
    ].every(key => isNonnegativeInteger(counters[key])) ||
    !Array.isArray(counters.completedModes) ||
    !counters.completedModes.every(mode => typeof mode === 'string')
  ) {
    return false;
  }
  return (
    Object.values(value.unlockedAt).every(isNonnegativeInteger) &&
    Object.values(value.legacyUnlockedAt).every(
      date => date === null || isNonnegativeInteger(date),
    ) &&
    value.completedDailyDates.every(date => typeof date === 'string') &&
    value.processedEventIds.every(id => typeof id === 'string')
  );
}

/**
 * Explicit migration initializer; game event gateway calls it under a Web Lock.
 * Read the existing V3 first: corrupted obsolete legacy source must not prevent
 * updates to a valid V3 save. Never delete legacy keys or overwrite damaged V3.
 */
export function initializeAchievementStorage(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  now = Date.now(),
): MigrationReadResult {
  let existingRaw: string | null;
  try {
    existingRaw = storage.getItem(ACHIEVEMENTS_V3_KEY);
  } catch {
    return { ok: false, error: 'storage_unavailable' };
  }

  if (existingRaw !== null) {
    try {
      const existing = parseStoredJson(existingRaw);
      if (!isAchievementSaveV3(existing)) {
        return { ok: false, error: 'invalid_data' };
      }
      return { ok: true, state: existing, origin: 'existing' };
    } catch {
      return { ok: false, error: 'invalid_data' };
    }
  }

  let legacy: unknown;
  let stats: unknown;
  let daily: unknown;
  try {
    legacy = parseStoredJson(storage.getItem(LEGACY_KEY));
    stats = parseStoredJson(storage.getItem(STATS_KEY));
    daily = parseStoredJson(storage.getItem(DAILY_KEY));
  } catch {
    return { ok: false, error: 'invalid_data' };
  }

  const state = migrateAchievementsV2(legacy, stats, daily, now);
  try {
    const encoded = JSON.stringify(state);
    storage.setItem(ACHIEVEMENTS_V3_KEY, encoded);
    if (storage.getItem(ACHIEVEMENTS_V3_KEY) !== encoded) {
      return { ok: false, error: 'write_failed' };
    }
    return { ok: true, state, origin: 'migrated' };
  } catch {
    return { ok: false, error: 'write_failed' };
  }
}
