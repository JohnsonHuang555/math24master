import {
  type BrowserContext,
  type Page,
  type Response,
  expect,
  test,
} from '@playwright/test';
import { createTestUser, signInAs } from './helpers/auth';
import { openSinglePlayMode } from './helpers/classic';
import { enterFormula, readCardValues } from './helpers/play';
import { solve24 } from './helpers/solver';

// Service Worker（public/sw.js）與離線頁。E2E 跑的是 production build（next build && next start），
// SW 只在 production 註冊，所以這裡驗證的是實際上線的行為。
// 安裝成 App 之後的離線行為（Android Chrome / iOS Safari）見 docs/pwa.md 的真機驗收清單。

test.use({ serviceWorkers: 'allow' });

const OFFLINE_CACHE = 'm24-pwa-offline-v1';
const STATIC_CACHE = 'm24-pwa-static-v1';

/** 等 SW 啟用並讓目前頁面受它控制（SW 不 clients.claim，所以要重新載入一次） */
async function waitForControlledPage(page: Page, path = '/') {
  await page.goto(path);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
}

function cacheUrls(page: Page, name: string) {
  return page.evaluate(async cacheName => {
    if (!(await caches.has(cacheName))) return [];
    const cache = await caches.open(cacheName);
    return (await cache.keys()).map(r => new URL(r.url).pathname);
  }, name);
}

/** 收集 context 內所有回應，之後用 fromServiceWorker() 判斷是否由 SW 回應 */
function collectResponses(context: BrowserContext) {
  const responses: Response[] = [];
  context.on('response', r => responses.push(r));
  return responses;
}

test.describe('Service Worker 安裝與快取', () => {
  test('/sw.js 不會被長期快取', async ({ request }) => {
    const res = await request.get('/sw.js');
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toContain('no-store');
    expect(res.headers()['content-type']).toContain('javascript');
  });

  test('安裝並啟用，預先快取三語系離線頁', async ({ page }) => {
    await waitForControlledPage(page);
    const state = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      return {
        state: reg.active?.state,
        script: new URL(reg.active!.scriptURL).pathname,
        scope: new URL(reg.scope).pathname,
      };
    });
    expect(state).toEqual({
      state: 'activated',
      script: '/sw.js',
      scope: '/',
    });
    expect((await cacheUrls(page, OFFLINE_CACHE)).sort()).toEqual(
      ['/en/offline.html', '/zh-CN/offline.html', '/zh-TW/offline.html'].sort(),
    );
  });

  test('靜態資源 Cache First；HTML 與 API 不進快取', async ({
    page,
    context,
  }) => {
    await waitForControlledPage(page);
    const responses = collectResponses(context);
    await page.reload();
    await page.waitForLoadState('networkidle');

    const staticUrls = await cacheUrls(page, STATIC_CACHE);
    expect(staticUrls.some(u => u.startsWith('/_next/static/'))).toBe(true);
    // 只存允許的靜態檔
    for (const url of staticUrls) {
      expect(url).toMatch(/^\/(_next\/static\/|icons\/|favicon\.ico$)/);
    }

    // 第二次載入時，靜態檔由 SW 從快取回應
    const fromSw = responses.filter(
      r => r.url().includes('/_next/static/') && r.fromServiceWorker(),
    );
    expect(fromSw.length).toBeGreaterThan(0);
    // HTML 不存進任何快取（導覽由 SW 轉給網路，只在失敗時用離線頁）
    const allUrls = [...staticUrls, ...(await cacheUrls(page, OFFLINE_CACHE))];
    expect(allUrls).not.toContain('/');
    expect(allUrls.filter(u => !u.endsWith('/offline.html'))).toEqual(
      allUrls.filter(u => /^\/(_next\/static\/|icons\/|favicon\.ico$)/.test(u)),
    );
  });
});

test.describe('離線頁', () => {
  const cases = [
    {
      path: '/single-play',
      lang: 'zh-Hant-TW',
      title: '目前沒有網路連線',
      lines: ['多人對戰與排行榜需要網路。', '重新連線後就可以繼續遊玩。'],
      retry: '重新嘗試',
    },
    {
      path: '/en/multiple-play',
      lang: 'en',
      title: 'You’re offline',
      lines: [
        'Multiplayer and the leaderboard need an internet connection.',
        'Reconnect and you can keep playing.',
      ],
      retry: 'Try again',
    },
    {
      path: '/zh-CN/leaderboard',
      lang: 'zh-Hans-CN',
      title: '目前没有网络连接',
      lines: ['多人对战与排行榜需要网络。', '重新连接后就可以继续游玩。'],
      retry: '重新尝试',
    },
  ];

  for (const c of cases) {
    test(`斷網時開啟 ${c.path} 顯示離線頁（${c.lang}），恢復後重新嘗試回到原頁`, async ({
      page,
      context,
    }) => {
      await waitForControlledPage(page);
      await context.setOffline(true);

      await page.goto(c.path);
      await expect(page.locator('html')).toHaveAttribute('lang', c.lang);
      await expect(
        page.getByRole('heading', { level: 1, name: c.title }),
      ).toBeVisible();
      for (const line of c.lines) {
        await expect(page.getByText(line)).toBeVisible();
      }
      const retry = page.getByRole('button', { name: c.retry });
      await expect(retry).toBeVisible();
      // 網址維持原本的頁面，重新嘗試時才能回到這裡
      expect(new URL(page.url()).pathname).toBe(c.path);

      // 還沒恢復網路時按重新嘗試，仍停在離線頁
      await retry.click();
      await expect(
        page.getByRole('heading', { level: 1, name: c.title }),
      ).toBeVisible();

      // 恢復網路：離線頁收到 online 事件自動重新載入，回到原本的頁面
      await context.setOffline(false);
      await expect(
        page.getByRole('heading', { level: 1, name: c.title }),
      ).toBeHidden();
      await expect(page.getByRole('button', { name: c.retry })).toBeHidden();
      expect(new URL(page.url()).pathname).toBe(c.path);
    });
  }
});

test.describe('不經過 SW 的請求', () => {
  test('/api（Auth.js、排行榜）直接打到伺服器，也不會進快取', async ({
    page,
    context,
  }) => {
    const user = createTestUser();
    await signInAs(context, user);
    await waitForControlledPage(page);
    const responses = collectResponses(context);

    const session = await page.evaluate(async () => {
      const res = await fetch('/api/auth/session');
      return res.json();
    });
    expect(session?.user?.name).toBe(user.name);

    await page.evaluate(async () => {
      await fetch('/api/auth/csrf');
      // 排行榜讀兩次，兩次都要到伺服器（不會拿到 SW 的舊結果）
      await fetch('/api/leaderboard?mode=classic');
      await fetch('/api/leaderboard?mode=classic');
    });

    const api = responses.filter(r =>
      new URL(r.url()).pathname.startsWith('/api/'),
    );
    expect(api.length).toBeGreaterThanOrEqual(4);
    for (const r of api) expect(r.fromServiceWorker(), r.url()).toBe(false);
    expect(
      api.filter(r => r.url().includes('/api/leaderboard?mode=classic')),
    ).toHaveLength(2);

    for (const name of [OFFLINE_CACHE, STATIC_CACHE]) {
      for (const url of await cacheUrls(page, name)) {
        expect(url).not.toMatch(/^\/api\//);
      }
    }
  });

  test('重新整理後仍維持登入（SW 不影響 session cookie）', async ({
    page,
    context,
  }) => {
    const user = createTestUser();
    await signInAs(context, user);
    await waitForControlledPage(page, '/leaderboard');
    await page.reload();
    const session = await page.evaluate(() =>
      fetch('/api/auth/session').then(r => r.json()),
    );
    expect(session?.user?.email).toBe(user.email);
  });
});

/** 開一個獨立的玩家 context（預先寫好暱稱） */
async function openPlayer(
  browser: import('@playwright/test').Browser,
  name: string,
) {
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  await context.addInitScript(playerName => {
    window.localStorage.setItem('playerName', playerName);
  }, name);
  const page = await context.newPage();
  return { context, page };
}

const scoreOf = (page: Page, playerName: string) =>
  page.locator(
    `[data-testid="buzzer-player"][data-player-name="${playerName}"]`,
  );

test.describe('多人對戰與 SW', () => {
  test('Socket.IO 不經過 SW；短暫斷網後遊戲照常進行', async ({ browser }) => {
    const alice = await openPlayer(browser, 'Alice');
    const bob = await openPlayer(browser, 'Bob');
    const bobResponses = collectResponses(bob.context);

    // 兩位玩家都先讓 SW 控制頁面
    for (const p of [alice.page, bob.page]) {
      await waitForControlledPage(p, '/multiple-play');
    }

    await expect(
      alice.page.getByRole('button', { name: '修改暱稱：Alice' }),
    ).toBeVisible();
    await alice.page.getByRole('button', { name: /開私人房間/ }).click();
    await alice.page.getByPlaceholder('請輸入房間名稱').fill('E2E SW 房');
    await alice.page.getByRole('button', { name: '確定' }).click();
    await alice.page.waitForURL(/\/multiple-play\/[^/]+$/);

    await bob.page.goto(alice.page.url());
    await expect(bob.page.getByText('Alice')).toBeVisible();
    await bob.page.getByRole('button', { name: '準備遊戲' }).click();
    const start = alice.page.getByRole('button', { name: '開始遊戲' });
    await expect(start).toBeEnabled();
    await start.click();
    for (const p of [alice.page, bob.page]) {
      await expect(scoreOf(p, 'Bob')).toHaveAttribute('data-score', '0');
    }

    // Socket.IO（含 polling）都不是 SW 回應的
    const socketResponses = bobResponses.filter(r =>
      r.url().includes('/socket.io/'),
    );
    expect(socketResponses.length).toBeGreaterThan(0);
    for (const r of socketResponses) expect(r.fromServiceWorker()).toBe(false);

    // 短暫斷網再恢復：仍在同一場遊戲、仍是兩位玩家，可以繼續作答
    await bob.context.setOffline(true);
    await bob.page.waitForTimeout(3000);
    await bob.context.setOffline(false);
    for (const p of [alice.page, bob.page]) {
      await expect(p.getByTestId('buzzer-player')).toHaveCount(2);
    }

    await bob.page.getByRole('button', { name: '搶答！' }).click();
    const cards = bob.page.getByTestId('buzzer-card');
    await expect(cards.first()).toBeVisible();
    const tokens = solve24(await readCardValues(cards));
    expect(tokens).not.toBeNull();
    await enterFormula(bob.page, tokens!, () =>
      bob.page.locator('[data-testid="buzzer-card"]:not([disabled])'),
    );
    await bob.page.getByRole('button', { name: '確認', exact: true }).click();
    for (const p of [alice.page, bob.page]) {
      await expect(scoreOf(p, 'Bob')).not.toHaveAttribute('data-score', '0');
    }

    await alice.context.close();
    await bob.context.close();
  });
});

test.describe('SW 更新', () => {
  test('遊戲進行中有新版 SW 時不切換，回到首頁才接手', async ({ page }) => {
    await waitForControlledPage(page);
    await openSinglePlayMode(page, '挑戰模式');
    await expect(page.getByText('第 1 關')).toBeVisible();

    // 用不同的 script URL 觸發一次更新（內容相同，但瀏覽器會安裝成新的一版）
    const waiting = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.register('/sw.js?e2e=update', {
        scope: '/',
        updateViaCache: 'none',
      });
      const worker = reg.installing ?? reg.waiting;
      if (worker && worker.state !== 'installed') {
        await new Promise<void>(resolve => {
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' || worker.state === 'redundant')
              resolve();
          });
        });
      }
      await new Promise(r => setTimeout(r, 1500));
      return {
        waiting: reg.waiting?.scriptURL ?? null,
        controller: navigator.serviceWorker.controller?.scriptURL ?? null,
      };
    });
    expect(waiting.waiting).toContain('/sw.js?e2e=update');
    expect(waiting.controller).not.toContain('e2e=update');

    // 遊戲沒有被打斷，可以繼續過關
    const handCards = page.getByTestId('hand-card');
    const tokens = solve24(await readCardValues(handCards));
    expect(tokens).not.toBeNull();
    await enterFormula(page, tokens!, () =>
      page.locator('[data-testid="hand-card"][data-selected="false"]'),
    );
    await page.getByRole('button', { name: '確認', exact: true }).click();
    await expect(page.getByText('第 2 關')).toBeVisible();
    expect(
      await page.evaluate(
        async () => (await navigator.serviceWorker.ready).waiting?.scriptURL,
      ),
    ).toContain('e2e=update');

    // 回到首頁：新版接手（等待中的版本消失、頁面改由新版控制）
    page.on('dialog', d => d.accept());
    await page.addInitScript(() => {
      const w = window as unknown as { __controllerChanged: boolean };
      w.__controllerChanged = false;
      navigator.serviceWorker?.addEventListener('controllerchange', () => {
        w.__controllerChanged = true;
      });
    });
    await page.goto('/');
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const reg = await navigator.serviceWorker.ready;
          return {
            waiting: reg.waiting !== null,
            changed: (window as unknown as { __controllerChanged: boolean })
              .__controllerChanged,
          };
        }),
      )
      .toEqual({ waiting: false, changed: true });
  });
});

test.describe('停用與清除', () => {
  test('?pwa-reset=1 清除 SW 的快取、不動其他快取，並重新註冊乾淨的 SW', async ({
    page,
  }) => {
    await waitForControlledPage(page);
    await page.evaluate(async () => {
      const other = await caches.open('keep-me');
      await other.put('/keep', new Response('keep'));
      // 模擬壞掉的舊快取內容
      const pwa = await caches.open('m24-pwa-static-v1');
      await pwa.put('/_next/static/stale-marker.js', new Response('stale'));
    });

    await page.goto('/?pwa-reset=1');
    // 清完後重新載入，參數移除
    await expect(page).toHaveURL(/\/$/);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const reg = await navigator.serviceWorker.getRegistration('/');
          const names = await caches.keys();
          const staticCache = names.includes('m24-pwa-static-v1')
            ? await caches.open('m24-pwa-static-v1')
            : null;
          const stale = staticCache
            ? !!(await staticCache.match('/_next/static/stale-marker.js'))
            : false;
          return {
            active: reg?.active?.state ?? null,
            stale,
            keepMe: names.includes('keep-me'),
            offline: names.includes('m24-pwa-offline-v1'),
          };
        }),
      )
      .toEqual({
        active: 'activated',
        stale: false,
        keepMe: true,
        offline: true,
      });
  });
});
