# Homepage math-game CTR experiment (December 2026)

## Why this change?

Search Console query-level snapshot supplied by the site owner:

| Query | Clicks | Impressions | CTR | Average position |
|---|---:|---:|---:|---:|
| 數學遊戲 | 157 | 2,487 | 6.31% | 3.63 |
| 數學小遊戲 | 34 | 452 | 7.52% | 2.90 |
| 24點 | 128 | 249 | 51.41% | 1.67 |
| 合24 | 136 | 388 | 35.05% | 2.30 |

These values refer to the owner's screenshot period; the exact start/end dates were not supplied. **Do not compare against a different time interval without checking dates.**

The site already ranked prominently for generic math game searches, so this is a **search intent and click-through experiment**, not a claim that ranking is poor. The current Traditional Chinese homepage already mentions math games and other modes; this PR refines the visible snippet and makes its supporting on-page content discoverable, without replacing the 24 Game hero.

## Scope

- Revise only homepage title and description in zh-TW/en/zh-CN; preserve 24-point intent and true free-to-play claims.
- Introduce a crawlable, useful three-mode overview (24 Game, Quick Math, Guess Number) below the original hero/steps; all links go to working routes.
- Preserve current canonical, hreflang, JSON-LD VideoGame/FAQ, sitemap, mode-specific metadata, and homepage primary quick-play CTA.
- Add localized metadata regression tests.

## How to evaluate

1. In Search Console **Performance → Search results**, filter query `數學遊戲`; check the **Pages** tab to confirm whether the homepage actually receives the impressions. Query-only metrics do not prove the landing URL.
2. Record the same period and device/country splits for the homepage queries `數學遊戲`, `數學小遊戲`, `24點`, `合24`. Baseline is 6.31% / 7.52% for the first two in the provided snapshot.
3. After merge/deployment, use URL Inspection on the canonical homepage and request indexing if needed. Google controls whether to rewrite titles/snippets.
4. Compare the next 28 days to the preceding 28 days, with rankings, impression mix, country and devices considered. A working first target is 8% CTR on `數學遊戲`, **not a prediction**.
5. **Guardrail:** do not accept improvements that materially harm 24-point query clicks, engagement, conversion to `quick_play_start` or daily challenge.
6. If generic query impressions are primarily attributed to another URL, tune that page rather than broadening homepage copy further.

SEO effects are uncertain. A title change may take time to be crawled and is not guaranteed to appear as authored.
