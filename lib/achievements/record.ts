'use client';

import {
  type AchievementEvent,
  type AchievementSaveV3,
  applyAchievementEvent,
} from './engine';
import { ACHIEVEMENTS_V3_KEY, initializeAchievementStorage } from './storage';

export type AchievementWriteResult =
  | { accepted: true; state: AchievementSaveV3; newlyUnlocked: string[] }
  | {
      accepted: false;
      reason: 'unavailable' | 'invalid_storage' | 'duplicate' | 'write_failed';
    };

/**
 * The caller MUST serialize all writes to this key across tabs.
 * No game/score flow should depend on whether this returns success.
 */
export function writeAchievementEvent(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  event: AchievementEvent,
): AchievementWriteResult {
  const initial = initializeAchievementStorage(storage);
  if (!initial.ok) {
    return { accepted: false, reason: 'invalid_storage' };
  }
  const result = applyAchievementEvent(initial.state, event);
  if (!result.accepted) return { accepted: false, reason: 'duplicate' };
  try {
    const encoded = JSON.stringify(result.state);
    storage.setItem(ACHIEVEMENTS_V3_KEY, encoded);
    if (storage.getItem(ACHIEVEMENTS_V3_KEY) !== encoded) {
      return { accepted: false, reason: 'write_failed' };
    }
    return {
      accepted: true,
      state: result.state,
      newlyUnlocked: result.newlyUnlocked,
    };
  } catch {
    return { accepted: false, reason: 'write_failed' };
  }
}

/**
 * Web Locks provide origin-wide serialization across tabs, including migration.
 * Fail closed when unavailable instead of silently losing another tab's progress.
 * Best-effort local achievements are never treated as server-authoritative.
 */
async function withAchievementLock<T>(fn: () => T): Promise<T | undefined> {
  if (
    typeof window === 'undefined' ||
    !('locks' in navigator) ||
    !navigator.locks
  ) {
    return undefined;
  }
  try {
    return await navigator.locks.request('math24-achievements-v3', fn);
  } catch {
    return undefined;
  }
}

/** Initialize prior to the next gameplay event, never during an active result render. */
export async function ensureAchievementCollectionReady(): Promise<boolean> {
  const result = await withAchievementLock(() =>
    initializeAchievementStorage(window.localStorage),
  );
  return result?.ok === true;
}

/** Fire-and-forget by design; failure cannot change gameplay or leaderboard score. */
export async function recordAchievementEvent(
  event: AchievementEvent,
): Promise<boolean> {
  const result = await withAchievementLock(() =>
    writeAchievementEvent(window.localStorage, event),
  );
  if (result?.accepted) {
    window.dispatchEvent(
      new CustomEvent('math24:achievements-updated', {
        detail: { newlyUnlocked: result.newlyUnlocked },
      }),
    );
  }
  return result?.accepted === true;
}
