# Achievements V2 — Phase 4 release validation

Phase 3 (#153) exposed the new gallery. This PR adds a dedicated regression suite and a human/browser acceptance checklist; **the E2E suite must be executed separately** because the normal PR CI currently runs formatting, lint, typecheck and Vitest only.

## Automated checks

- `lib/achievements/__tests__/release-acceptance.test.ts`: legacy timestamps and historical-only badges survive migration; migration reruns without changing V3; serialized writers keep both events; replaying completed dates does not increase counts; cross-year streak arithmetic; damaged V3 is never replaced.
- `e2e/achievements.spec.ts`: new user opens gallery and filters tabs; seeded existing user's collection and legacy history; two tabs see StorageEvent updates; 375px viewport; English gallery; unsupported Web Locks fail closed without deleting old data.
- Run `npm run format:check && npm run lint && npm run typecheck && npm test -- --run` for normal CI.
- For local full browser acceptance: `npx playwright install chromium` then `npm run test:e2e -- e2e/achievements.spec.ts`. Playwright config will also boot Firestore Emulator, Socket.IO and a production Next.js build; ensure the documented E2E environment is available. **Do not claim Playwright passes until actually executed.**

## Manual visual QA

| Scenario | Expected outcome |
|---|---|
| 375px mobile portrait, 768px tablet, 1440px desktop | All tabs and badge cards accessible, no horizontal document overflow, dialog close works |
| zh-TW, en, zh-CN | 30-badge progress and category labels translate correctly, no missing-key warnings |
| Dark theme and reduced motion | Text legible; progress and unlock notifications work with animation reduction |
| Existing player with `achievements-v2` | Previously unlocked badges and timestamps preserved; retired badges visible in Legacy; old save bytes unchanged |
| New player with no legacy data | Gallery reads 0/30 and no phantom achievements |
| Two tabs on same origin | Successful serialized writes show in other tab through storage event |
| No Web Locks or storage permission denied | Safe notice, no silent overwrite or broken gameplay |
| Date boundary in Asia/Taipei | Same date never counts twice; consecutive dates increase streak |
| Game finish, replay, skip, refresh | No unintended additional badge progress; leaderboard and score remain unchanged |
| Vercel production after deployment | Homepage entry, Stats navigation, scrollable modal and completed-game toast all work |

## Release gate

1. GitHub CI and Vercel checks green.
2. Playwright suite green in the intended environment; manually verify phone and translations.
3. Capture an existing player V2 snapshot locally (never upload user-sensitive storage dumps) and verify successful V3 migration and legacy preservation.
4. Verify click-through + real gameplay for Classic, Challenge, Daily, Quick Math and Match, and ensure no duplicate toast/score side effects.
5. Merge only after review; do not redeploy Socket (there are no server changes).
6. Keep legacy keys during rollout. If a defect occurs, rollback the UI and event entry points while retaining both stored generations.

## Known limits

- This is **local collection data** and does not prove public/ranked accomplishments.
- Unsupported Web Locks currently disables V3 writes by design.
- Logical event IDs have bounded recent-event history (2,048) except daily dates.
- Automated Playwright tests require separate execution; the existing PR CI does not automatically run them.
- A user’s real browser history and multi-device cross-sync are not accessible from GitHub CI; verify on a test device.
