import { expect, test } from '@playwright/test';

const OLD_SAVE = JSON.stringify({
  state: {
    unlockedIds: ['first_win', 'daily_streak_7', 'play_100', 'normal_first'],
    unlockDates: { first_win: 1700000000000, daily_streak_7: 1700100000000 },
    dailyStreak: 7,
  },
  version: 0,
});
const DAILY_DATES = JSON.stringify({
  '2026-11-30': { done: true, streak: 1 },
  '2026-12-01': { done: true, streak: 2 },
  '2026-12-02': { done: true, streak: 3 },
});

async function openGallery(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: '成就', exact: true }).first().click();
  return page.getByRole('dialog');
}

test.describe('Achievements V2 collection release validation', () => {
  test('a new player can open, filter, and close the 30-badge gallery', async ({
    page,
  }) => {
    await page.goto('/');
    const dialog = await openGallery(page);
    await expect(dialog.getByText('成就殿堂')).toBeVisible();
    await expect(dialog.getByText('0 / 30')).toBeVisible();
    await expect(dialog.getByRole('tab', { name: '技巧' })).toBeVisible();
    await dialog.getByRole('tab', { name: '技巧' }).click();
    await expect(dialog.getByText('閃電解題')).toBeVisible();
    await expect(dialog.getByText('每日新星')).toHaveCount(0);
    await dialog.getByRole('tab', { name: '全部' }).click();
    await expect(dialog.getByText('每日新星')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  });

  test('legacy achievements migrate exactly once and remain recoverable', async ({
    page,
  }) => {
    await page.addInitScript(
      ({ oldSave, dailyDates }) => {
        localStorage.setItem('achievements-v2', oldSave);
        localStorage.setItem('math24_daily_records', dailyDates);
      },
      { oldSave: OLD_SAVE, dailyDates: DAILY_DATES },
    );
    await page.goto('/');
    const dialog = await openGallery(page);
    await expect(dialog.getByText('成就殿堂')).toBeVisible();
    await expect(dialog.getByText('4 / 30')).toBeVisible();
    // first_win (1) + bronze/silver streak (2) + bronze daily count (1).
    const initial = await page.evaluate(() => {
      const raw = localStorage.getItem('achievements-v3');
      if (!raw) throw new Error('V3 migration did not run');
      const state = JSON.parse(raw);
      return {
        raw,
        legacy: localStorage.getItem('achievements-v2'),
        firstWinDate: state.unlockedAt.first_win as number,
        bestStreak: state.counters.bestDailyStreak as number,
        dailyDays: state.counters.dailyCompletedDays as number,
      };
    });
    expect(initial.legacy).toBe(OLD_SAVE);
    expect(initial.firstWinDate).toBe(1700000000000);
    expect(initial.bestStreak).toBeGreaterThanOrEqual(7);
    expect(initial.dailyDays).toBe(3);
    await page.keyboard.press('Escape');
    await openGallery(page);
    expect(
      await page.evaluate(() => localStorage.getItem('achievements-v3')),
    ).toBe(initial.raw);
    await dialog.getByRole('tab', { name: '歷史典藏' }).click();
    await expect(dialog.getByText('傳奇玩家')).toBeVisible();
    await expect(dialog.getByText('關卡初體驗')).toBeVisible();
  });

  test('another tab changing the V3 save refreshes collection without resetting old saves', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    const dialog = await openGallery(page);
    await expect(dialog.getByText('0 / 30')).toBeVisible();
    const second = await context.newPage();
    await second.goto('/');
    await second.evaluate(() => {
      const raw = localStorage.getItem('achievements-v3');
      if (!raw) throw new Error('Missing V3 save');
      const state = JSON.parse(raw);
      state.unlockedAt.first_win = 1700000000000;
      state.counters.solvedPuzzles = 1;
      localStorage.setItem('achievements-v3', JSON.stringify(state));
    });
    await expect(dialog.getByText('1 / 30')).toBeVisible();
    await second.close();
  });

  test('the gallery remains usable on a narrow mobile viewport', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 720 });
    await page.goto('/');
    const dialog = await openGallery(page);
    await expect(dialog.getByRole('tab', { name: '歷史典藏' })).toBeAttached();
    await dialog.getByRole('tab', { name: '毅力' }).click();
    await expect(dialog.getByText('每日挑戰者').first()).toBeVisible();
    await expect(dialog.getByText('持之以恆').first()).toBeVisible();
    await expect(dialog.getByText('0 / 30')).toBeVisible();
  });

  test('English players see an English gallery', async ({ page }) => {
    await page.goto('/en');
    await page
      .getByRole('button', { name: 'Achievements', exact: true })
      .first()
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Achievement Gallery')).toBeVisible();
    await expect(dialog.getByText('Collection progress')).toBeVisible();
    await dialog.getByRole('tab', { name: 'Skills' }).click();
    await expect(dialog.getByText('Lightning Solve')).toBeVisible();
  });

  test('Web Locks unavailable shows a safe error instead of corrupting legacy data', async ({
    page,
  }) => {
    await page.addInitScript(oldSave => {
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: undefined,
      });
      localStorage.setItem('achievements-v2', oldSave);
    }, OLD_SAVE);
    await page.goto('/');
    const dialog = await openGallery(page);
    await expect(dialog.getByText(/無法讀取本機成就資料/)).toBeVisible();
    expect(
      await page.evaluate(() => localStorage.getItem('achievements-v3')),
    ).toBeNull();
    expect(
      await page.evaluate(() => localStorage.getItem('achievements-v2')),
    ).toBe(OLD_SAVE);
  });
});
