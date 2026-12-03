import { type Page, expect, test } from '@playwright/test';

// PWA：manifest 與「加到主畫面」提示。
// 真正的安裝流程（Android 原生對話框、iOS 分享選單）無法在自動化中模擬，
// 這裡用假的 beforeinstallprompt 事件驗證我們自己的判斷與 UI；真機驗收見 docs/pwa.md。

const IPHONE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

/** 讓玩家看起來已經玩過一局（提示的觸發條件） */
async function seedPlayed(page: Page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem('player-stats')) {
      localStorage.setItem(
        'player-stats',
        JSON.stringify({ state: { classicPlays: 1 }, version: 6 }),
      );
    }
  });
}

/** 模擬 Chrome 發出 beforeinstallprompt，記錄 prompt() 被呼叫幾次 */
async function fireInstallEvent(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __promptCalls: number };
    w.__promptCalls = 0;
    const event = new Event('beforeinstallprompt', { cancelable: true });
    Object.assign(event, {
      platforms: ['web'],
      prompt: async () => {
        w.__promptCalls += 1;
      },
      userChoice: Promise.resolve({ outcome: 'dismissed', platform: 'web' }),
    });
    window.dispatchEvent(event);
  });
}

test.describe('PWA manifest', () => {
  const cases = [
    { path: '/manifest.json', lang: 'zh-TW', start: '/', name: '24點大師' },
    {
      path: '/en/manifest.json',
      lang: 'en',
      start: '/en',
      name: 'Math24 Master',
    },
    {
      path: '/zh-CN/manifest.json',
      lang: 'zh-CN',
      start: '/zh-CN',
      name: '24点大师',
    },
  ];

  for (const c of cases) {
    test(`${c.path} 內容與 MIME type 正確`, async ({ request }) => {
      const res = await request.get(c.path);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toContain(
        'application/manifest+json',
      );
      // 不會被 proxy 導向或加上語系前綴
      expect(res.url()).toMatch(new RegExp(`${c.path.replace('.', '\\.')}$`));
      const m = await res.json();
      expect(m).toMatchObject({
        id: '/',
        scope: '/',
        start_url: c.start,
        lang: c.lang,
        name: c.name,
        display: 'standalone',
      });
      for (const icon of m.icons) {
        const iconRes = await request.get(icon.src);
        expect(iconRes.status(), icon.src).toBe(200);
      }
    });
  }

  test('各語系頁面連到自己的 manifest', async ({ page }) => {
    for (const [path, href] of [
      ['/', '/manifest.json'],
      ['/en', '/en/manifest.json'],
      ['/zh-CN', '/zh-CN/manifest.json'],
    ]) {
      await page.goto(path);
      await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
        'href',
        href,
      );
    }
  });
});

test.describe('加到主畫面提示', () => {
  test('收到安裝事件後顯示；「之後再說」後重新整理不再顯示', async ({
    page,
  }) => {
    await seedPlayed(page);
    await page.goto('/');
    await fireInstallEvent(page);

    const dialog = page.getByRole('dialog', { name: '加到主畫面' });
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await dialog.getByRole('button', { name: '加到主畫面' }).click();
    // 原生對話框只叫一次；取消後進入冷卻期
    expect(
      await page.evaluate(
        () => (window as unknown as { __promptCalls: number }).__promptCalls,
      ),
    ).toBe(1);
    await expect(dialog).toBeHidden();

    await page.reload();
    await fireInstallEvent(page);
    await page.waitForTimeout(3500);
    await expect(dialog).toBeHidden();
  });

  test('沒有安裝事件時不顯示提示', async ({ page }) => {
    await seedPlayed(page);
    await page.goto('/');
    await page.waitForTimeout(3500);
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('還沒玩過不顯示', async ({ page }) => {
    await page.goto('/');
    await fireInstallEvent(page);
    await page.waitForTimeout(3500);
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('事件在遊戲頁發出，回到首頁時仍可提示', async ({ page }) => {
    await seedPlayed(page);
    await page.goto('/single-play');
    await fireInstallEvent(page);
    await page.waitForTimeout(3500);
    // 遊戲相關頁面不跳提示
    await expect(page.getByRole('dialog')).toBeHidden();

    // 用站內連結回首頁（不重新載入頁面）
    await page.evaluate(() => {
      const a = document.querySelector('a[href="/"]') as HTMLAnchorElement;
      a.click();
    });
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('dialog', { name: '加到主畫面' })).toBeVisible({
      timeout: 10_000,
    });
  });

  test('英文版從 /en 開啟，提示為英文', async ({ page }) => {
    await seedPlayed(page);
    await page.goto('/en');
    await fireInstallEvent(page);
    await expect(
      page.getByRole('dialog', { name: 'Add to Home Screen' }),
    ).toBeVisible({ timeout: 10_000 });
  });
});

test.describe('iOS Safari 手動安裝教學', () => {
  test.use({ userAgent: IPHONE_SAFARI_UA, hasTouch: true });

  test('顯示三個步驟，沒有安裝按鈕；勾選不再提醒後關閉就不再顯示', async ({
    page,
  }) => {
    await seedPlayed(page);
    await page.goto('/');
    const dialog = page.getByRole('dialog', { name: '加到主畫面' });
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect(dialog).toContainText('Safari');
    await expect(dialog).toContainText('加入主畫面');
    await expect(dialog).toContainText('新增');
    await expect(
      dialog.getByRole('button', { name: '加到主畫面' }),
    ).toHaveCount(0);

    await dialog.getByRole('checkbox').click();
    await dialog.getByRole('button', { name: '關閉' }).click();
    await expect(dialog).toBeHidden();

    await page.reload();
    await page.waitForTimeout(3500);
    await expect(dialog).toBeHidden();
  });
});
