import { describe, expect, it } from 'vitest';
import {
  COLLECTION_ACHIEVEMENTS,
  LEGACY_ACHIEVEMENT_IDS,
  SERIES,
  TIERS,
} from '../definitions';
import {
  MAX_PROCESSED_EVENTS,
  applyAchievementEvent,
  collectionUnlockedCount,
  createEmptyAchievementSave,
} from '../engine';
import { migrateAchievementsV2, migrateIfNeeded } from '../migration';
import { ACHIEVEMENTS_V3_KEY, initializeAchievementStorage } from '../storage';

describe('achievement collection definitions', () => {
  it('defines exactly 14 individual badges and four four-tier series', () => {
    expect(COLLECTION_ACHIEVEMENTS).toHaveLength(30);
    expect(new Set(COLLECTION_ACHIEVEMENTS.map(a => a.id)).size).toBe(30);
    expect(Object.keys(SERIES)).toHaveLength(4);
    expect(TIERS).toHaveLength(4);
    expect(LEGACY_ACHIEVEMENT_IDS).toHaveLength(14);
  });

  it('defines ascending tier thresholds', () => {
    Object.values(SERIES).forEach(series => {
      expect(series.targets).toHaveLength(4);
      expect([...series.targets].sort((a, b) => a - b)).toEqual(series.targets);
    });
  });
});

describe('pure achievement engine', () => {
  it('unlocks puzzle badges and never mutates previous state', () => {
    const original = createEmptyAchievementSave();
    const result = applyAchievementEvent(
      original,
      {
        type: 'puzzle_solved',
        eventId: 'classic:1:answer:1',
        mode: 'classic',
        elapsedMs: 9500,
        operators: ['+', '*', '/'],
      },
      12345,
    );
    expect(result.accepted).toBe(true);
    expect(result.newlyUnlocked).toEqual(['first_win', 'speed_win', 'all_ops']);
    expect(result.state.counters.solvedPuzzles).toBe(1);
    expect(original.counters.solvedPuzzles).toBe(0);
    expect(result.state.unlockedAt.first_win).toBe(12345);
  });

  it('counts solve progress once per ID and unlocks bronze after 10 puzzles', () => {
    let state = createEmptyAchievementSave();
    for (let i = 0; i < 10; i++) {
      const result = applyAchievementEvent(state, {
        type: 'puzzle_solved',
        eventId: `p:${i}`,
        mode: 'classic',
      });
      state = result.state;
    }
    expect(state.counters.solvedPuzzles).toBe(10);
    expect(state.unlockedAt.puzzle_master_bronze).toBeDefined();
    const duplicate = applyAchievementEvent(state, {
      type: 'puzzle_solved',
      eventId: 'p:9',
      mode: 'classic',
    });
    expect(duplicate.accepted).toBe(false);
    expect(duplicate.state).toBe(state);
    expect(collectionUnlockedCount(state)).toBeGreaterThan(0);
  });

  it('resets consecutive solves on a failure', () => {
    let state = createEmptyAchievementSave();
    for (let i = 0; i < 4; i++) {
      state = applyAchievementEvent(state, {
        type: 'puzzle_solved',
        eventId: `s${i}`,
        mode: 'classic',
      }).state;
    }
    state = applyAchievementEvent(state, {
      type: 'puzzle_failed',
      eventId: 'f1',
      mode: 'classic',
    }).state;
    state = applyAchievementEvent(state, {
      type: 'puzzle_solved',
      eventId: 's5',
      mode: 'classic',
    }).state;
    expect(state.counters.consecutiveSolved).toBe(1);
    expect(state.unlockedAt.consecutive_5).toBeUndefined();
  });

  it('does not grant speed badge without a finite nonnegative duration', () => {
    let state = createEmptyAchievementSave();
    state = applyAchievementEvent(state, {
      type: 'puzzle_solved',
      eventId: 'a',
      mode: 'classic',
      elapsedMs: -1,
    }).state;
    state = applyAchievementEvent(state, {
      type: 'puzzle_solved',
      eventId: 'b',
      mode: 'classic',
      elapsedMs: NaN,
    }).state;
    expect(state.unlockedAt.speed_win).toBeUndefined();
  });

  it('deduplicates daily completions by calendar date even with a new event ID', () => {
    let state = createEmptyAchievementSave();
    state = applyAchievementEvent(state, {
      type: 'daily_completed',
      eventId: 'daily:2026-12-01',
      date: '2026-12-01',
    }).state;
    const duplicate = applyAchievementEvent(state, {
      type: 'daily_completed',
      eventId: 'different-id',
      date: '2026-12-01',
    });
    expect(duplicate.accepted).toBe(false);
    expect(state.counters.dailyCompletedDays).toBe(1);
  });

  it('calculates calendar streak across month/year boundaries', () => {
    let state = createEmptyAchievementSave();
    for (const date of ['2026-12-31', '2027-01-01', '2027-01-02']) {
      state = applyAchievementEvent(state, {
        type: 'daily_completed',
        eventId: `daily:${date}`,
        date,
      }).state;
    }
    expect(state.counters.bestDailyStreak).toBe(3);
    expect(state.unlockedAt.persistent_player_bronze).toBeDefined();
    expect(state.unlockedAt.daily_challenger_bronze).toBeDefined();
  });

  it('rejects invalid calendar dates and negative challenge stages', () => {
    const state = createEmptyAchievementSave();
    expect(
      applyAchievementEvent(state, {
        type: 'daily_completed',
        eventId: 'bad',
        date: '2026-02-30',
      }).accepted,
    ).toBe(false);
    expect(
      applyAchievementEvent(state, {
        type: 'challenge_result',
        eventId: 'bad',
        bestStage: -1,
      }).accepted,
    ).toBe(false);
  });

  it('records completed modes once and counts basic and advanced quick math', () => {
    let state = createEmptyAchievementSave();
    for (const [index, mode] of [
      'classic',
      'quick_math',
      'quick_math_advanced',
    ].entries()) {
      state = applyAchievementEvent(state, {
        type: 'game_completed',
        eventId: `game:${index}`,
        mode: mode as 'classic' | 'quick_math' | 'quick_math_advanced',
        skipped: false,
      }).state;
    }
    expect(state.counters.completedModes).toHaveLength(3);
    expect(state.counters.quickMathCompleted).toBe(2);
    expect(state.unlockedAt.multi_mode_3).toBeDefined();
    expect(state.unlockedAt.quick_math_advanced).toBeDefined();
    expect(state.unlockedAt.no_skip).toBeDefined();
  });

  it('bounds the recent event history without growing forever', () => {
    let state = createEmptyAchievementSave();
    for (let i = 0; i < MAX_PROCESSED_EVENTS + 1; i++) {
      state = applyAchievementEvent(state, {
        type: 'puzzle_failed',
        eventId: `failed:${i}`,
        mode: 'classic',
      }).state;
    }
    expect(state.processedEventIds).toHaveLength(MAX_PROCESSED_EVENTS);
    expect(state.processedEventIds).not.toContain('failed:0');
  });
});

describe('safe legacy migration', () => {
  const legacy = {
    state: {
      unlockedIds: ['first_win', 'daily_streak_7', 'play_100', 'normal_first'],
      unlockDates: { first_win: 1001, daily_streak_7: 2002 },
      totalPlays: 120,
      dailyStreak: 1,
    },
    version: 0,
  };

  it('keeps all old unlocked IDs and times without fabricating unsupported counters', () => {
    const migrated = migrateAchievementsV2(
      legacy,
      {
        state: { quickMathPlays: 3, quickMathAdvancedPlays: 2 },
      },
      {
        '2026-12-01': { done: true, streak: 1, maxStreak: 1 },
        '2026-12-02': { done: true, streak: 2, maxStreak: 2 },
        __migrated: true,
      },
      9000,
    );
    expect(migrated.unlockedAt.first_win).toBe(1001);
    expect(migrated.legacyUnlockedAt.play_100).toBeNull();
    expect(migrated.legacyUnlockedAt.normal_first).toBeNull();
    expect(migrated.unlockedAt.persistent_player_silver).toBe(2002);
    expect(migrated.counters.solvedPuzzles).toBe(0);
    expect(migrated.counters.dailyCompletedDays).toBe(2);
    expect(migrated.counters.quickMathCompleted).toBe(5);
    expect(migrated.migration.completed).toBe(true);
  });

  it('ignores invalid/missing data and unknown legacy IDs', () => {
    const migrated = migrateAchievementsV2(
      {
        state: { unlockedIds: ['unrecognized', 'first_win'], unlockDates: {} },
      },
      {
        state: { quickMathPlays: -10 },
      },
      {
        '2026-02-30': { done: true },
        '2026-12-01': { done: false },
      },
      50,
    );
    expect(migrated.unlockedAt.first_win).toBe(0);
    expect(migrated.legacyUnlockedAt.unrecognized).toBeUndefined();
    expect(migrated.counters.dailyCompletedDays).toBe(0);
    expect(migrated.counters.quickMathCompleted).toBe(0);
  });

  it('returns existing V3 unchanged if migration was already completed', () => {
    const existing = migrateAchievementsV2(legacy, null, null, 50);
    expect(migrateIfNeeded(existing, legacy, null, null, 60)).toBe(existing);
  });

  it('never overwrites corrupted V3 or deletes old storage keys', () => {
    const data = new Map<string, string>([
      ['achievements-v2', JSON.stringify(legacy)],
      [ACHIEVEMENTS_V3_KEY, '{bad-json'],
    ]);
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
    };
    expect(initializeAchievementStorage(storage)).toEqual({
      ok: false,
      error: 'invalid_data',
    });
    expect(data.get(ACHIEVEMENTS_V3_KEY)).toBe('{bad-json');
    expect(data.has('achievements-v2')).toBe(true);
  });

  it('writes V3 once, preserves V2 and is idempotent on re-entry', () => {
    const data = new Map<string, string>([
      ['achievements-v2', JSON.stringify(legacy)],
    ]);
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
    };
    const initial = initializeAchievementStorage(storage, 123);
    expect(initial.ok).toBe(true);
    expect(data.has('achievements-v2')).toBe(true);
    const snapshot = data.get(ACHIEVEMENTS_V3_KEY);
    const repeat = initializeAchievementStorage(storage, 456);
    expect(repeat.ok).toBe(true);
    expect(data.get(ACHIEVEMENTS_V3_KEY)).toBe(snapshot);
  });

  it('returns safe failure when browser storage quota is exhausted', () => {
    const storage = {
      getItem: (_key: string) => null,
      setItem: (_key: string, _value: string) => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(initializeAchievementStorage(storage)).toEqual({
      ok: false,
      error: 'write_failed',
    });
  });
});
