import { useCallback, useEffect, useRef } from 'react';
import type { Socket } from 'socket.io-client';

export const LOBBY_IDLE_MS = 5 * 60_000;

/** Only mounted in the lobby, never in a game room. */
export function useLobbyIdleConnection(socket: Socket, isMatching: boolean) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suspended = useRef(false);
  const matching = useRef(isMatching);
  useEffect(() => {
    matching.current = isMatching;
  }, [isMatching]);

  const schedule = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // Protect pending matchmaking and any session that may still own a room.
      if (matching.current || sessionStorage.getItem('reconnectToken')) {
        schedule();
        return;
      }
      suspended.current = true;
      socket.disconnect();
      socket.sendBuffer = [];
    }, LOBBY_IDLE_MS);
  }, [socket]);

  const wake = useCallback(() => {
    if (suspended.current) {
      suspended.current = false;
      socket.connect();
    }
    schedule();
  }, [schedule, socket]);

  useEffect(() => {
    const activity = () => {
      if (document.visibilityState === 'visible') wake();
    };
    const events = ['pointerdown', 'keydown', 'wheel'] as const;
    for (const event of events) {
      window.addEventListener(event, activity, { passive: true });
    }
    document.addEventListener('visibilitychange', activity);
    window.addEventListener('focus', activity);
    wake();
    return () => {
      if (timer.current !== null) clearTimeout(timer.current);
      for (const event of events) window.removeEventListener(event, activity);
      document.removeEventListener('visibilitychange', activity);
      window.removeEventListener('focus', activity);
    };
  }, [wake]);

  return wake;
}
