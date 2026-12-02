import type { AchievementSaveV3 } from './engine';
import { migrateIfNeeded, parseStoredJson } from './migration';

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

/**
 * Explicit opt-in entry point for Phase 2. Phase 1 does not call this at runtime.
 * Read all source keys before writing. Never delete the old data.
 */
export function initializeAchievementStorage(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  now = Date.now(),
): MigrationReadResult {
  let existingRaw: string | null;
  let legacyRaw: string | null;
  let statsRaw: string | null;
  let dailyRaw: string | null;
  try {
    existingRaw = storage.getItem(ACHIEVEMENTS_V3_KEY);
    legacyRaw = storage.getItem(LEGACY_KEY);
    statsRaw = storage.getItem(STATS_KEY);
    dailyRaw = storage.getItem(DAILY_KEY);
  } catch {
    return { ok: false, error: 'storage_unavailable' };
  }
  let existing: unknown;
  let legacy: unknown;
  let stats: unknown;
  let daily: unknown;
  try {
    existing = parseStoredJson(existingRaw);
    legacy = parseStoredJson(legacyRaw);
    stats = parseStoredJson(statsRaw);
    daily = parseStoredJson(dailyRaw);
  } catch {
    return { ok: false, error: 'invalid_data' };
  }

  if (existingRaw !== null) {
    // Unknown/corrupted V3 must never be overwritten by an empty migration.
    if (
      typeof existing !== 'object' ||
      existing === null ||
      !('schemaVersion' in existing) ||
      existing.schemaVersion !== 3 ||
      !('migration' in existing) ||
      !('unlockedAt' in existing) ||
      !('counters' in existing) ||
      !('completedDailyDates' in existing) ||
      !('processedEventIds' in existing)
    ) {
      return { ok: false, error: 'invalid_data' };
    }
  }
  const state = migrateIfNeeded(existing, legacy, stats, daily, now);
  if (existingRaw !== null) {
    return { ok: true, state, origin: 'existing' };
  }
  try {
    storage.setItem(ACHIEVEMENTS_V3_KEY, JSON.stringify(state));
    // Read-after-write: quota errors or mocks that fail writes should not mark success.
    if (storage.getItem(ACHIEVEMENTS_V3_KEY) !== JSON.stringify(state)) {
      return { ok: false, error: 'write_failed' };
    }
    return { ok: true, state, origin: 'migrated' };
  } catch {
    return { ok: false, error: 'write_failed' };
  }
}
