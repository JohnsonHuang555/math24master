# Achievements V2 — Collection Edition (Phase 1)

Phase 1 implements the catalogue, pure event reducer and **opt-in** migration library. It intentionally does **not** change the existing `achievements-v2` Zustand store, game hooks, UI or leaderboards. Subsequent PRs must integrate and validate these modules before revealing V2 to players.

## Catalogue and balancing

14 standalone achievements and 4 four-tier series = **30 badge milestones** (a series can appear as one evolving badge in the UI):

| Series | Bronze | Silver | Gold | Diamond |
|---|---:|---:|---:|---:|
| puzzle_master: valid puzzles solved | 10 | 50 | 200 | 1000 |
| daily_challenger: distinct completed Taipei dates | 3 | 10 | 30 | 100 |
| persistent_player: historical best daily streak | 3 | 7 | 14 | 30 |
| mental_math_master: basic + advanced Quick Math games completed | 5 | 20 | 50 | 200 |

Standalones: `first_win`, `daily_done`, `challenge_first`, `first_classic`, `first_quick_math`, `first_match`, `speed_win`, `all_ops`, `all_multiply`, `no_skip`, `challenge_stage_10`, `consecutive_5`, `quick_math_advanced`, `multi_mode_3`.

Thresholds are initial balancing assumptions, not empirically validated retention targets. No XP, coins, card packs, paid competitive buffs or server-authoritative claims.

## Event contracts

- `puzzle_solved`: a validated success, per unique event ID; optional time from actual puzzle start and actual arithmetic operators (not from render timestamps).
- `puzzle_failed`: resets successful consecutive solve count.
- `game_completed`: only from a successful end-of-game transition (not visiting a results page). `skipped: false` is required to earn `no_skip`.
- `daily_completed`: only one event per **Taipei date**, identified by canonical `YYYY-MM-DD`. Same-date replays never increment progress. Distinct dates persist indefinitely; daily best streak uses calendar adjacency.
- `challenge_result`: verified final stage, never negative.

The reducer is pure; the caller supplies a stable `eventId` and commits the returned state atomically. It records the most recent 2,048 IDs, while daily-date deduplication persists indefinitely. IDs older than this rolling window are not replay-proof: Phase 2 must generate stable, one-time logical event IDs and coordinate cross-tab writes. Local storage is user editable: collection badges are personal, not proof for publicly ranked achievements.

## Migration and safety

- Source: `achievements-v2` (Zustand `{state,version}`), `player-stats` (same envelope), `math24_daily_records` (plain map).
- Target: `achievements-v3` only. **Do not delete or update any legacy source key.**
- Preserve all recognized legacy IDs and known unlock timestamps. Legacy-only badges live in `legacyUnlockedAt`; missing dates are null. An unknown date for an active badge uses timestamp `0`, which the future UI must render as "Previously unlocked", never as 1970.
- `daily_streak_7` proves at least persistent-player silver; the source timestamp is preserved. Existing completed dated records can independently prove daily-completion count and historical streak. Current/maximum streak counters can supplement the historical max.
- Existing `player-stats` Quick Math completion counters can prove progress; old `totalPlays` measures only certain successful card plays and must **not** be treated as all-mode puzzle count. No invented puzzle solves.
- Malformed, future-schema, or corrupt current V3 data must not be overwritten. A failed read/write must not erase legacy records.
- `initializeAchievementStorage` is explicit opt-in and does not run automatically in Phase 1. Repeated calls return the existing state, not reset values.

## Phase 2 integration prerequisites

1. Review legal event lifecycles in each game mode; emit no events on render, refresh, replay, or navigation.
2. Use transactional/local locking or a suitable coordination strategy across tabs before production writes. A synchronous per-tab reducer by itself does not protect against concurrent tab overwrites.
3. Add authenticated server verification before ever promoting badges to public rankings.
4. Connect engine, migration, and V2 UI together behind rollout validation; do not activate incomplete sets.
5. Add local simulation/E2E covering browser reload, old data, multiple tabs, timezone boundaries and score/rank invariants.
6. Generate new locale strings from zh-TW + en and the project's existing zh-CN generator (not in Phase 1).

## Phase 1 verification

Run `npm run format:check`, `npm run lint`, `npm run typecheck` and `npm test -- --run`. This repository's CI performs these steps on PRs.
