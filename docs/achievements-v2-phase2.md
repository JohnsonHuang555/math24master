# Achievements V2 — Phase 2 Event Integration

This phase connects the Phase 1 collection reducer to actual client-side game transitions. V2 is **not shown in the UI** yet; the existing `achievements-v2` Zustand store and Toasts remain operational.

## Hook integration

| Mode | Integration | Unique logical event |
|---|---|---|
| Classic | Valid card answer, invalid answer, skip, end-of-game | Per-run random UUID + attempt counter / completion |
| Challenge | Successful stage, wrong answer, skip, end result | Per-run UUID + stage / reason |
| Daily | Each of three validated rounds, per-date completion | Taipei day + round index / complete |
| Quick Math | Only after completing the full 10-question run | Per-run UUID + completed |
| Match | Valid equation, failed equation, full board cleared | Per-run UUID + attempt / cleared |

Multi-player stays on legacy achievements pending server-authoritative event verification. No points, scoring rules, leaderboard APIs, or Socket.IO contracts have changed.

## Storage and concurrency

- Call `ensureAchievementCollectionReady()` on an actual game start (before a completion), and `recordAchievementEvent()` only when a validated transition occurs.
- Browser `navigator.locks.request('math24-achievements-v3')` serializes migration and writes across cooperating tabs in the same origin. **Without Web Locks, writes fail closed:** the game continues, the V2 collection may not progress. Existing V1/V2 stats remain unaffected.
- The gateway reads the latest V3 inside the lock and commits the pure reducer result. It does not delete `achievements-v2` or other legacy keys.
- A damaged V3 record is rejected and never silently replaced. Once V3 is valid, corrupt or missing obsolete V2 data does not block updates.
- Recent event IDs are bounded to 2,048. Stable IDs must be generated at logical event creation, not on rerender; older than the rolling window is not replay-proof. Daily-date IDs remain permanently deduplicated.
- Collection progress is **local and user-editable**; never use it for public competitive rankings without server verification.
- Game completion can still be recorded when a run terminates early (Challenge), but it does not grant wins or extra score.

## Open items before enabling V2 UI

1. Verify full browser E2E for reload/duplicate answer/previous completed daily day and mid-game mode changes.
2. Add a supported fallback for browsers lacking Web Locks if important to player coverage; do not silently use unsafe multi-tab localStorage writes.
3. Validate save upgrade on real legacy snapshots from localStorage, including missing and malformed keys.
4. Consider improving application event semantics for challenge fast repeated submissions before results, if observed in QA.
5. Phase 3 must show old and new achievements separately, with unknown legacy timestamps displayed as "previously unlocked".
6. Keep separate rollbacks for data capture and any new UI activation. Keep the original keys during the first release validation period.
