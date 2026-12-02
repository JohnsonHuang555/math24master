import { describe, expect, it } from 'vitest';
import { applyAchievementEvent, createEmptyAchievementSave } from '../engine';
import { migrateAchievementsV2 } from '../migration';
import { ACHIEVEMENTS_V3_KEY, initializeAchievementStorage } from '../storage';
import { writeAchievementEvent } from '../record';

const oldSave = JSON.stringify({
  state: {
    unlockedIds: ['first_win', 'daily_streak_7', 'play_100', 'normal_first'],
    unlockDates: { first_win: 1700000000000, daily_streak_7: 1700100000000 },
    dailyStreak: 7,
  },
  version: 0,
});
const oldDays = {
  '2026-11-30': { done: true, streak: 1 },
  '2026-12-01': { done: true, streak: 2 },
  '2026-12-02': { done: true, streak: 3 },
};

function storageFixture(data: Record<string, string>) {
  const stored = new Map(Object.entries(data));
  return {
    stored,
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => {
      stored.set(key, value);
    },
  };
}

describe('Achievements V2 release acceptance', () => {
  it('preserves dated and undated legacy achievements while backfilling only proven tiers', () => {
    const state = migrateAchievementsV2(
      JSON.parse(oldSave),
      { state: { quickMathPlays: 0, quickMathAdvancedPlays: 0 } },
      oldDays,
      1700200000000,
    );
    expect(state.unlockedAt.first_win).toBe(1700000000000);
    expect(state.legacyUnlockedAt.play_100).toBeNull();
    expect(state.legacyUnlockedAt.normal_first).toBeNull();
    expect(state.unlockedAt.persistent_player_bronze).toBe(1700100000000);
    expect(state.unlockedAt.persistent_player_silver).toBe(1700100000000);
    expect(state.unlockedAt.daily_challenger_bronze).toBe(0);
    expect(state.counters.bestDailyStreak).toBe(7);
    expect(state.counters.dailyCompletedDays).toBe(3);
    expect(state.counters.solvedPuzzles).toBe(0);
  });

  it('migration is idempotent after first persisted initialization', () => {
    const storage = storageFixture({
      'achievements-v2': oldSave,
      math24_daily_records: JSON.stringify(oldDays),
    });
    const first = initializeAchievementStorage(storage, 1700200000000);
    expect(first.ok).toBe(true);
    expect(first.ok && first.origin).toBe('migrated');
    const snapshot = storage.getItem(ACHIEVEMENTS_V3_KEY);
    const second = initializeAchievementStorage(storage, 1700300000000);
    expect(second.ok).toBe(true);
    expect(second.ok && second.origin).toBe('existing');
    expect(storage.getItem(ACHIEVEMENTS_V3_KEY)).toEqual(snapshot);
    expect(storage.getItem('achievements-v2')).toEqual(oldSave);
  });

  it('two serial writers reading the latest state do not lose progress', () => {
    const storage = storageFixture({});
    const first = writeAchievementEvent(storage, {
      type: 'puzzle_solved',
      eventId: 'tab-a:game:1',
      mode: 'classic',
    });
    const second = writeAchievementEvent(storage, {
      type: 'puzzle_solved',
      eventId: 'tab-b:game:1',
      mode: 'classic',
    });
    expect(first.accepted && second.accepted).toBe(true);
    const saved = JSON.parse(storage.getItem(ACHIEVEMENTS_V3_KEY)!);
    expect(saved.counters.solvedPuzzles).toBe(2);
    expect(saved.processedEventIds).toEqual(['tab-a:game:1', 'tab-b:game:1']);
  });

  it('replaying a completed Daily Challenge cannot add a second day', () => {
    const storage = storageFixture({
      math24_daily_records: JSON.stringify(oldDays),
    });
    const result = writeAchievementEvent(storage, {
      type: 'daily_completed',
      eventId: 'daily:2026-12-02:completed-again',
      date: '2026-12-02',
    });
    expect(result).toEqual({ accepted: false, reason: 'duplicate' });
    const saved = JSON.parse(storage.getItem(ACHIEVEMENTS_V3_KEY)!);
    expect(saved.counters.dailyCompletedDays).toBe(3);
  });

  it('crossing calendar dates and replaying them does not inflate the streak', () => {
    let save = createEmptyAchievementSave();
    for (const date of ['2026-12-31', '2027-01-01', '2027-01-02']) {
      save = applyAchievementEvent(save, {
        type: 'daily_completed',
        eventId: `daily:${date}:done`,
        date,
      }).state;
    }
    const replay = applyAchievementEvent(save, {
      type: 'daily_completed',
      eventId: 'different-id-same-date',
      date: '2027-01-01',
    });
    expect(replay.accepted).toBe(false);
    expect(replay.state.counters.bestDailyStreak).toBe(3);
    expect(replay.state.counters.dailyCompletedDays).toBe(3);
  });

  it('legacy keys are retained when a save is rejected', () => {
    const storage = storageFixture({
      'achievements-v2': oldSave,
      [ACHIEVEMENTS_V3_KEY]: '{broken',
    });
    const result = writeAchievementEvent(storage, {
      type: 'game_completed',
      eventId: 'classic:game:1',
      mode: 'classic',
    });
    expect(result).toEqual({ accepted: false, reason: 'invalid_storage' });
    expect(storage.getItem('achievements-v2')).toBe(oldSave);
    expect(storage.getItem(ACHIEVEMENTS_V3_KEY)).toBe('{broken');
  });
});
