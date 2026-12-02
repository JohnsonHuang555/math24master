import { describe, expect, it } from 'vitest';
import { writeAchievementEvent } from '../record';
import {
  ACHIEVEMENTS_V3_KEY,
  initializeAchievementStorage,
  isAchievementSaveV3,
} from '../storage';

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('Achievement V2 event gateway (Phase 2)', () => {
  it('migrates old store and preserves every legacy byte', () => {
    const original = JSON.stringify({
      state: {
        unlockedIds: ['first_win', 'play_100'],
        unlockDates: { first_win: 12345 },
      },
      version: 0,
    });
    const storage = memoryStorage({ 'achievements-v2': original });
    const first = initializeAchievementStorage(storage, 67890);
    expect(first.ok).toBe(true);
    expect(first.ok && first.origin).toBe('migrated');
    expect(storage.getItem('achievements-v2')).toBe(original);
    const result = writeAchievementEvent(storage, {
      type: 'game_completed',
      eventId: 'classic:run:completed',
      mode: 'classic',
      skipped: true,
    });
    expect(result.accepted).toBe(true);
    const saved = JSON.parse(storage.getItem(ACHIEVEMENTS_V3_KEY) ?? '{}');
    expect(isAchievementSaveV3(saved)).toBe(true);
    expect(saved.unlockedAt.first_win).toBe(12345);
    expect(saved.legacyUnlockedAt.play_100).toBeNull();
    expect(saved.unlockedAt.no_skip).toBeUndefined();
  });

  it('recognizes repeated events even when a new adapter instance reads storage', () => {
    const storage = memoryStorage();
    const event = {
      type: 'puzzle_solved' as const,
      eventId: 'classic:run:answer:1',
      mode: 'classic' as const,
    };
    expect(writeAchievementEvent(storage, event).accepted).toBe(true);
    expect(writeAchievementEvent(storage, event)).toEqual({
      accepted: false,
      reason: 'duplicate',
    });
    expect(
      JSON.parse(storage.getItem(ACHIEVEMENTS_V3_KEY) ?? '{}').counters
        .solvedPuzzles,
    ).toBe(1);
  });

  it('deduplicates a daily date even when a different event ID is submitted', () => {
    const storage = memoryStorage();
    expect(
      writeAchievementEvent(storage, {
        type: 'daily_completed',
        eventId: 'daily:2026-12-02:complete',
        date: '2026-12-02',
      }).accepted,
    ).toBe(true);
    expect(
      writeAchievementEvent(storage, {
        type: 'daily_completed',
        eventId: 'another-device-event',
        date: '2026-12-02',
      }).accepted,
    ).toBe(false);
    expect(
      JSON.parse(storage.getItem(ACHIEVEMENTS_V3_KEY) ?? '{}').counters
        .dailyCompletedDays,
    ).toBe(1);
  });

  it('does not allow malformed V3 to be erased by an older store', () => {
    const storage = memoryStorage({
      [ACHIEVEMENTS_V3_KEY]: '{corrupt',
      'achievements-v2': JSON.stringify({
        state: { unlockedIds: ['first_win'] },
      }),
    });
    expect(
      writeAchievementEvent(storage, {
        type: 'game_completed',
        eventId: 'game:1',
        mode: 'classic',
      }),
    ).toEqual({ accepted: false, reason: 'invalid_storage' });
    expect(storage.getItem(ACHIEVEMENTS_V3_KEY)).toBe('{corrupt');
  });

  it('uses valid V3 even if the obsolete V2 store is damaged', () => {
    const storage = memoryStorage();
    expect(initializeAchievementStorage(storage).ok).toBe(true);
    storage.setItem('achievements-v2', '{bad');
    expect(
      writeAchievementEvent(storage, {
        type: 'game_completed',
        eventId: 'game:1',
        mode: 'classic',
      }).accepted,
    ).toBe(true);
  });

  it('preserves migration when storage quota is exceeded', () => {
    const items = new Map<string, string>();
    const storage = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (_key: string, _value: string) => {
        throw new Error('quota');
      },
    };
    expect(
      writeAchievementEvent(storage, {
        type: 'game_completed',
        eventId: 'game:1',
        mode: 'classic',
      }).accepted,
    ).toBe(false);
    expect(items.size).toBe(0);
  });

  it('rejects malformed V3 counters instead of writing bad progress', () => {
    const storage = memoryStorage({
      [ACHIEVEMENTS_V3_KEY]: JSON.stringify({
        schemaVersion: 3,
        unlockedAt: {},
        legacyUnlockedAt: {},
        counters: { solvedPuzzles: -5 },
        completedDailyDates: [],
        processedEventIds: [],
        migration: { completed: true },
      }),
    });
    expect(initializeAchievementStorage(storage)).toEqual({
      ok: false,
      error: 'invalid_data',
    });
  });
});
