import {
  COLLECTION_ACHIEVEMENTS,
  SERIES,
  TIERS,
  type CollectionAchievementId,
  type SeriesAchievementId,
  type SingleAchievementId,
} from './definitions';

export type AchievementGameMode =
  | 'classic'
  | 'challenge'
  | 'daily'
  | 'match'
  | 'quick_math'
  | 'quick_math_advanced';

export type AchievementEvent =
  | {
      type: 'puzzle_solved';
      eventId: string;
      mode: AchievementGameMode;
      elapsedMs?: number;
      operators?: Array<'+' | '-' | '*' | '/'>;
    }
  | {
      type: 'puzzle_failed';
      eventId: string;
      mode: AchievementGameMode;
    }
  | {
      type: 'game_completed';
      eventId: string;
      mode: AchievementGameMode;
      skipped?: boolean;
    }
  | {
      type: 'daily_completed';
      eventId: string;
      date: string;
    }
  | {
      type: 'challenge_result';
      eventId: string;
      bestStage: number;
    };

export type AchievementCounters = {
  solvedPuzzles: number;
  dailyCompletedDays: number;
  quickMathCompleted: number;
  completedModes: AchievementGameMode[];
  challengeBestStage: number;
  bestDailyStreak: number;
  consecutiveSolved: number;
};

export type AchievementSaveV3 = {
  schemaVersion: 3;
  unlockedAt: Record<string, number>;
  /** Historical IDs survive even if no longer included in V2 collection. */
  legacyUnlockedAt: Record<string, number | null>;
  counters: AchievementCounters;
  completedDailyDates: string[];
  processedEventIds: string[];
  migration: {
    sourceVersion: 2 | null;
    completed: boolean;
    migratedAt: number | null;
  };
};

export type AchievementUpdate = {
  state: AchievementSaveV3;
  newlyUnlocked: CollectionAchievementId[];
  accepted: boolean;
};

/** Recent non-daily events are deduplicated within this bounded window. */
export const MAX_PROCESSED_EVENTS = 2048;

export function createEmptyAchievementSave(): AchievementSaveV3 {
  return {
    schemaVersion: 3,
    unlockedAt: {},
    legacyUnlockedAt: {},
    counters: {
      solvedPuzzles: 0,
      dailyCompletedDays: 0,
      quickMathCompleted: 0,
      completedModes: [],
      challengeBestStage: 0,
      bestDailyStreak: 0,
      consecutiveSolved: 0,
    },
    completedDailyDates: [],
    processedEventIds: [],
    migration: { sourceVersion: null, completed: false, migratedAt: null },
  };
}

const isValidDailyDate = (date: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date;
};

function calculateBestStreak(dates: string[]): number {
  const sorted = [...new Set(dates)].sort();
  let best = 0;
  let current = 0;
  let previousDay: number | null = null;
  for (const date of sorted) {
    const day = Date.parse(`${date}T00:00:00Z`) / 86400000;
    current = previousDay !== null && day === previousDay + 1
      ? current + 1
      : 1;
    best = Math.max(best, current);
    previousDay = day;
  }
  return best;
}

function unlock(
  state: AchievementSaveV3,
  id: CollectionAchievementId,
  timestamp: number,
  unlocked: CollectionAchievementId[],
) {
  if (Object.prototype.hasOwnProperty.call(state.unlockedAt, id)) return;
  state.unlockedAt[id] = timestamp;
  unlocked.push(id);
}

function unlockThresholds(
  state: AchievementSaveV3,
  timestamp: number,
  unlocked: CollectionAchievementId[],
) {
  for (const [seriesId, series] of Object.entries(SERIES)) {
    const value = state.counters[series.counter];
    series.targets.forEach((target, index) => {
      if (value >= target) {
        unlock(
          state,
          `${seriesId}_${TIERS[index]}` as SeriesAchievementId,
          timestamp,
          unlocked,
        );
      }
    });
  }
}

export function applyAchievementEvent(
  original: AchievementSaveV3,
  event: AchievementEvent,
  timestamp: number = Date.now(),
): AchievementUpdate {
  const eventId = event.eventId;
  if (
    !eventId ||
    eventId.length > 160 ||
    !Number.isFinite(timestamp) ||
    timestamp < 0 ||
    original.processedEventIds.includes(eventId)
  ) {
    return { state: original, newlyUnlocked: [], accepted: false };
  }
  if (
    event.type === 'daily_completed' &&
    (!isValidDailyDate(event.date) ||
      original.completedDailyDates.includes(event.date))
  ) {
    return { state: original, newlyUnlocked: [], accepted: false };
  }
  if (
    event.type === 'challenge_result' &&
    (!Number.isSafeInteger(event.bestStage) || event.bestStage < 0)
  ) {
    return { state: original, newlyUnlocked: [], accepted: false };
  }
  const state: AchievementSaveV3 = {
    ...original,
    unlockedAt: { ...original.unlockedAt },
    legacyUnlockedAt: { ...original.legacyUnlockedAt },
    counters: {
      ...original.counters,
      completedModes: [...original.counters.completedModes],
    },
    completedDailyDates: [...original.completedDailyDates],
    processedEventIds: [
      ...original.processedEventIds,
      eventId,
    ].slice(-MAX_PROCESSED_EVENTS),
  };
  const newlyUnlocked: CollectionAchievementId[] = [];

  if (event.type === 'puzzle_solved') {
    state.counters.solvedPuzzles++;
    state.counters.consecutiveSolved++;
    unlock(state, 'first_win', timestamp, newlyUnlocked);
    if (
      event.elapsedMs !== undefined &&
      Number.isFinite(event.elapsedMs) &&
      event.elapsedMs >= 0 &&
      event.elapsedMs <= 10000
    ) {
      unlock(state, 'speed_win', timestamp, newlyUnlocked);
    }
    const ops = event.operators ?? [];
    if (ops.length >= 3 && new Set(ops).size >= 3) {
      unlock(state, 'all_ops', timestamp, newlyUnlocked);
    }
    if (ops.filter(op => op === '*').length >= 3) {
      unlock(state, 'all_multiply', timestamp, newlyUnlocked);
    }
    if (state.counters.consecutiveSolved >= 5) {
      unlock(state, 'consecutive_5', timestamp, newlyUnlocked);
    }
  } else if (event.type === 'puzzle_failed') {
    state.counters.consecutiveSolved = 0;
  } else if (event.type === 'daily_completed') {
    state.completedDailyDates.push(event.date);
    state.counters.dailyCompletedDays = state.completedDailyDates.length;
    state.counters.bestDailyStreak = Math.max(
      state.counters.bestDailyStreak,
      calculateBestStreak(state.completedDailyDates),
    );
    unlock(state, 'daily_done', timestamp, newlyUnlocked);
  } else if (event.type === 'challenge_result') {
    state.counters.challengeBestStage = Math.max(
      state.counters.challengeBestStage,
      event.bestStage,
    );
    if (event.bestStage >= 1) {
      unlock(state, 'challenge_first', timestamp, newlyUnlocked);
    }
    if (event.bestStage >= 10) {
      unlock(state, 'challenge_stage_10', timestamp, newlyUnlocked);
    }
  } else if (event.type === 'game_completed') {
    if (!state.counters.completedModes.includes(event.mode)) {
      state.counters.completedModes.push(event.mode);
    }
    if (state.counters.completedModes.length >= 3) {
      unlock(state, 'multi_mode_3', timestamp, newlyUnlocked);
    }
    switch (event.mode) {
      case 'classic':
        unlock(state, 'first_classic', timestamp, newlyUnlocked);
        if (event.skipped === false) {
          unlock(state, 'no_skip', timestamp, newlyUnlocked);
        }
        break;
      case 'match':
        unlock(state, 'first_match', timestamp, newlyUnlocked);
        break;
      case 'quick_math':
      case 'quick_math_advanced':
        state.counters.quickMathCompleted++;
        unlock(state, 'first_quick_math', timestamp, newlyUnlocked);
        if (event.mode === 'quick_math_advanced') {
          unlock(state, 'quick_math_advanced', timestamp, newlyUnlocked);
        }
        break;
      default:
        break;
    }
  }

  unlockThresholds(state, timestamp, newlyUnlocked);
  return { state, newlyUnlocked, accepted: true };
}

export const collectionCount = COLLECTION_ACHIEVEMENTS.length;
export const collectionUnlockedCount = (state: AchievementSaveV3) =>
  COLLECTION_ACHIEVEMENTS.filter(item =>
    Object.prototype.hasOwnProperty.call(state.unlockedAt, item.id),
  ).length;

/** V2 includes 14 unique badges and 4 x 4 tier badges. */
export function isUnlocked(
  state: AchievementSaveV3,
  id: SingleAchievementId | SeriesAchievementId,
): boolean {
  return Object.prototype.hasOwnProperty.call(state.unlockedAt, id);
}
