import {
  type BrowserContext,
  type Page,
  type Response,
  expect,
  test,
} from '@playwright/test';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createTestUser, signInAs } from './helpers/auth';
import { openSinglePlayMode } from './helpers/classic';
import { enterFormula, readCardValues } from './helpers/play';
import { solve24 } from './helpers/solver';

// Service Worker（public/sw.js）與離線頁。E2E 跑的是 production build（next build && next start），
// SW 只在 production 註冊，所以這裡驗證的是實際上線的行為。
// 安裝成 App 之後的離線行為（Android Chrome / iOS Safari）見 docs/pwa.md 的真機驗收清單。

test.use({ serviceWorkers: 'allow' });

const SW_PATH = path.join(process.cwd(), 'public', 'sw.js');
/** 目前 public/sw.js 的版本（例如 v2），更新測試會「部署」下一版 */
const CURRENT_VERSION = /^const VERSION = '([^']+)';$/m.exec(
  readFileSync(SW_PATH, 'utf8'),
)![1];
const NEXT_VERSION = `v${Number(CURRENT_VERSION.slice(1)) + 1}`;
const OFFLINE_CACHE = `m24-pwa-offline-${CURRENT_VERSION}`;
const STATIC_CACHE = `m24-pwa-static-${CURRENT_VERSION}`;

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

/**
 * 模擬部署新版 SW：把 public/sw.js 的 VERSION 換成下一版（內容真的不同、網址相同）。
 * next start 每次請求都從磁碟讀 public/，瀏覽器檢查更新時就會拿到新版。
 * 只在 workers: 1 的序列執行下使用，回傳還原函式（一定要在 finally 呼叫）。
 */
function deployNextServiceWorker() {
  const original = readFileSync(SW_PATH, 'utf8');
  writeFileSync(
    SW_PATH,
    original.replace(
      `const VERSION = '${CURRENT_VERSION}';`,
      `const VERSION = '${NEXT_VERSION}';`,
    ),
  );
  return () => writeFileSync(SW_PATH, original);
}

/** 請瀏覽器檢查 sw.js 更新（等同玩家重新回到頁面時的檢查），等新版進入 waiting */
async function checkForUpdate(page: Page) {
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration('/');
    await reg?.update();
  });
  await expect
    .poll(() => swState(page), { timeout: 20_000 })
    .toMatchObject({ waiting: NEXT_VERSION });
}

/** 問某個 worker 的 VERSION（public/sw.js 的 GET_VERSION） */
function workerVersions(page: Page) {
  return page.evaluate(async () => {
    const ask = (worker: ServiceWorker | null | undefined) =>
      worker
        ? new Promise<string | null>(resolve => {
            const channel = new MessageChannel();
            channel.port1.onmessage = e => resolve(e.data?.version ?? null);
            worker.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
            setTimeout(() => resolve(null), 3000);
          })
        : Promise.resolve(null);
    const reg = await navigator.serviceWorker.getRegistration('/');
    return {
      waiting: await ask(reg?.waiting),
      active: await ask(reg?.active),
      controller: await ask(navigator.serviceWorker.controller),
    };
  });
}
const swState = workerVersions;

/** 在頁面上放一個記號，頁面被重新載入就會消失 */
async function markPage(page: Page) {
  await page.evaluate(() => {
    (window as unknown as { __m24Marker: string }).__m24Marker = 'alive';
  });
}
const pageWasNotReloaded = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __m24Marker?: string }).__m24Marker,
  );

/** 找一個還沒被這一頁載入、也還沒進快取的 build chunk，模擬舊頁面之後才延遲載入的資源 */
async function pickUnloadedChunk(page: Page) {
  const dir = path.join(process.cwd(), '.next-e2e', 'static', 'chunks');
  const files = readdirSync(dir).filter(f => f.endsWith('.js'));
  const loaded = await page.evaluate(async staticName => {
    const used = performance
      .getEntriesByType('resource')
      .map(e => new URL(e.name).pathname);
    const cache = await caches.open(staticName);
    const cached = (await cache.keys()).map(r => new URL(r.url).pathname);
    return [...used, ...cached];
  }, STATIC_CACHE);
  const file = files.find(f => !loaded.includes(`/_next/static/chunks/${f}`));
  expect(file, '找不到尚未載入的 chunk').toBeTruthy();
  return `/_next/static/chunks/${file}`;
}

const notice = (page: Page) => page.getByTestId('pwa-update-notice');
const cacheNames = (page: Page) => page.evaluate(() => caches.keys());

/**
 * 計算頁面真正載入（load 事件）的次數，用來確認沒有反覆重新載入。
 * 不用 framenavigated：Next.js 的 history.replaceState 也會觸發它，但那不是重新載入。
 */
function countPageLoads(page: Page) {
  let count = 0;
  page.on('load', () => count++);
  return () => count;
}

test.describe('SW 更新', () => {
  test.describe.configure({ mode: 'serial' });

  let restore: (() => void) | undefined;
  test.afterEach(() => {
    restore?.();
    restore = undefined;
  });

  test('首次安裝不會被當成更新，不顯示更新提示', async ({ page }) => {
    await waitForControlledPage(page, '/');
    await page.waitForTimeout(2000);
    expect(await swState(page)).toEqual({
      waiting: null,
      active: CURRENT_VERSION,
      controller: CURRENT_VERSION,
    });
    await expect(notice(page)).toHaveCount(0);
  });

  const locales = [
    {
      path: '/',
      message:
        '24點大師有新版本，關閉所有遊戲分頁（含已安裝的 App）後重新開啟即可更新。',
      gotIt: '知道了',
    },
    {
      path: '/en',
      message:
        'A new version of Math24 Master is ready. Close all game tabs (including the installed app) and reopen to update.',
      gotIt: 'Got it',
    },
    {
      path: '/zh-CN',
      message:
        '24点大师有新版本，关闭所有游戏分页（含已安装的 App）后重新打开即可更新。',
      gotIt: '知道了',
    },
  ];

  test('三語系更新提示；只重新整理不會啟用新版；同一版本按過知道了不再提示', async ({
    browser,
  }) => {
    const contexts: BrowserContext[] = [];
    const pages: Page[] = [];
    for (const l of locales) {
      const context = await browser.newContext({ serviceWorkers: 'allow' });
      contexts.push(context);
      const page = await context.newPage();
      pages.push(page);
      await waitForControlledPage(page, l.path);
    }

    restore = deployNextServiceWorker();
    for (const [i, l] of locales.entries()) {
      const page = pages[i];
      await checkForUpdate(page);
      await expect(notice(page)).toBeVisible();
      await expect(notice(page)).toContainText(l.message);
      // 沒有「立即更新」：只有知道了與關閉
      await expect(notice(page).getByRole('button')).toHaveCount(2);
    }

    // zh-TW：只重新整理目前分頁，新版仍在等待（提示文字說的就是這件事）
    const zh = pages[0];
    await zh.reload();
    await expect
      .poll(() => swState(zh))
      .toEqual({
        waiting: NEXT_VERSION,
        active: CURRENT_VERSION,
        controller: CURRENT_VERSION,
      });
    await expect(notice(zh)).toBeVisible();

    // 按知道了：同一版本重新整理後不再提示
    await notice(zh).getByRole('button', { name: '知道了' }).click();
    await expect(notice(zh)).toHaveCount(0);
    await zh.reload();
    await zh.waitForTimeout(2000);
    expect((await swState(zh)).waiting).toBe(NEXT_VERSION);
    await expect(notice(zh)).toHaveCount(0);

    for (const c of contexts) await c.close();
  });

  test('首頁分頁 + 多人對局分頁：新版維持等待、對局不中斷、舊頁面延遲資源可取得；關閉舊分頁後新版啟用並清掉舊快取', async ({
    browser,
  }) => {
    // Alice 同時開著首頁與多人房間兩個分頁（同一個 context，共用同一個 SW）
    const alice = await openPlayer(browser, 'Alice');
    const homeTab = alice.page;
    const roomTab = await alice.context.newPage();
    const bob = await openPlayer(browser, 'Bob');

    await waitForControlledPage(homeTab, '/');
    await waitForControlledPage(roomTab, '/multiple-play');
    await waitForControlledPage(bob.page, '/multiple-play');

    await expect(
      roomTab.getByRole('button', { name: '修改暱稱：Alice' }),
    ).toBeVisible();
    await roomTab.getByRole('button', { name: /開私人房間/ }).click();
    await roomTab.getByPlaceholder('請輸入房間名稱').fill('E2E SW 更新房');
    await roomTab.getByRole('button', { name: '確定' }).click();
    await roomTab.waitForURL(/\/multiple-play\/[^/]+$/);
    await bob.page.goto(roomTab.url());
    await expect(bob.page.getByText('Alice')).toBeVisible();
    await bob.page.getByRole('button', { name: '準備遊戲' }).click();
    const start = roomTab.getByRole('button', { name: '開始遊戲' });
    await expect(start).toBeEnabled();
    await start.click();
    await expect(scoreOf(roomTab, 'Bob')).toHaveAttribute('data-score', '0');

    await markPage(homeTab);
    await markPage(roomTab);

    // 對局進行中部署新版 sw.js，Alice 的首頁分頁檢查到更新
    restore = deployNextServiceWorker();
    await checkForUpdate(homeTab);

    // 首頁分頁顯示提示，但不會讓新版接手：兩個分頁仍由舊版控制
    await expect(notice(homeTab)).toBeVisible();
    await homeTab.waitForTimeout(3000);
    for (const tab of [homeTab, roomTab]) {
      expect(await swState(tab)).toEqual({
        waiting: NEXT_VERSION,
        active: CURRENT_VERSION,
        controller: CURRENT_VERSION,
      });
      expect(await pageWasNotReloaded(tab)).toBe('alive');
    }
    // 遊戲分頁不顯示提示
    await expect(notice(roomTab)).toHaveCount(0);
    // 新版先建立自己的快取，舊版快取在舊分頁還開著時都還在
    const namesWhileWaiting = await cacheNames(homeTab);
    expect(namesWhileWaiting).toEqual(
      expect.arrayContaining([
        OFFLINE_CACHE,
        STATIC_CACHE,
        `m24-pwa-offline-${NEXT_VERSION}`,
      ]),
    );

    // 對局沒有被打斷：Bob 搶答得分，Alice 的房間分頁看得到
    await bob.page.getByRole('button', { name: '搶答！' }).click();
    const cards = bob.page.getByTestId('buzzer-card');
    await expect(cards.first()).toBeVisible();
    const tokens = solve24(await readCardValues(cards));
    expect(tokens).not.toBeNull();
    await enterFormula(bob.page, tokens!, () =>
      bob.page.locator('[data-testid="buzzer-card"]:not([disabled])'),
    );
    await bob.page.getByRole('button', { name: '確認', exact: true }).click();
    await expect(scoreOf(roomTab, 'Bob')).not.toHaveAttribute(
      'data-score',
      '0',
    );
    expect(await pageWasNotReloaded(roomTab)).toBe('alive');

    // 舊頁面之後才延遲載入的 chunk 仍取得到（舊版 SW 照常處理並存進舊版快取）
    const chunk = await pickUnloadedChunk(roomTab);
    const chunkStatus = await roomTab.evaluate(
      async url => (await fetch(url)).status,
      chunk,
    );
    expect(chunkStatus).toBe(200);
    expect(await cacheUrls(roomTab, STATIC_CACHE)).toContain(chunk);

    // 關閉所有使用舊版的分頁後，新版才啟用
    await homeTab.close();
    await roomTab.close();
    const fresh = await alice.context.newPage();
    const pageLoads = countPageLoads(fresh);
    await fresh.goto('/');
    await expect
      .poll(() => swState(fresh), { timeout: 20_000 })
      .toEqual({
        waiting: null,
        active: NEXT_VERSION,
        controller: NEXT_VERSION,
      });
    // 啟用後清掉舊版快取、留下新版；提示消失；沒有反覆重新載入
    await expect
      .poll(() => cacheNames(fresh))
      .not.toEqual(expect.arrayContaining([OFFLINE_CACHE]));
    const names = await cacheNames(fresh);
    expect(names).not.toContain(STATIC_CACHE);
    expect(names).toContain(`m24-pwa-offline-${NEXT_VERSION}`);
    expect(
      await cacheUrls(fresh, `m24-pwa-offline-${NEXT_VERSION}`),
    ).toHaveLength(3);
    await expect(notice(fresh)).toHaveCount(0);
    await fresh.waitForTimeout(2000);
    expect(pageLoads()).toBe(1);

    await alice.context.close();
    await bob.context.close();
  });

  test('首頁分頁 + 單人對局分頁：新版裝好後可以繼續過關、站內換頁照常；關閉後新版啟用，離線頁仍正常', async ({
    context,
  }) => {
    const homeTab = await context.newPage();
    const gameTab = await context.newPage();
    await waitForControlledPage(homeTab, '/');
    await waitForControlledPage(gameTab, '/');
    await openSinglePlayMode(gameTab, '挑戰模式');
    await expect(gameTab.getByText('第 1 關')).toBeVisible();
    await markPage(gameTab);

    restore = deployNextServiceWorker();
    await checkForUpdate(homeTab);
    await expect(notice(homeTab)).toBeVisible();

    // 繼續過關
    const handCards = gameTab.getByTestId('hand-card');
    const tokens = solve24(await readCardValues(handCards));
    expect(tokens).not.toBeNull();
    await enterFormula(gameTab, tokens!, () =>
      gameTab.locator('[data-testid="hand-card"][data-selected="false"]'),
    );
    await gameTab.getByRole('button', { name: '確認', exact: true }).click();
    await expect(gameTab.getByText('第 2 關')).toBeVisible();

    // 離開對局、站內換頁：路由的 chunk 由舊版 SW 取得，頁面沒有重新載入
    await gameTab.keyboard.press('Escape');
    await gameTab.getByRole('button', { name: '離開', exact: true }).click();
    await expect(gameTab).toHaveURL(/\/single-play$/);
    await expect(
      gameTab.getByRole('button', { name: /挑戰模式/ }).first(),
    ).toBeVisible();
    expect(await pageWasNotReloaded(gameTab)).toBe('alive');
    for (const tab of [homeTab, gameTab]) {
      expect(await swState(tab)).toEqual({
        waiting: NEXT_VERSION,
        active: CURRENT_VERSION,
        controller: CURRENT_VERSION,
      });
    }

    await homeTab.close();
    await gameTab.close();
    const fresh = await context.newPage();
    await fresh.goto('/');
    await expect
      .poll(() => swState(fresh), { timeout: 20_000 })
      .toMatchObject({ active: NEXT_VERSION, controller: NEXT_VERSION });

    // 新版的離線頁正常
    await context.setOffline(true);
    await fresh.goto('/en/single-play');
    await expect(
      fresh.getByRole('heading', { level: 1, name: 'You’re offline' }),
    ).toBeVisible();
    await context.setOffline(false);
  });
});

test.describe('停用與清除', () => {
  test('?pwa-reset=1 清除 SW 的快取、不動其他快取，並重新註冊乾淨的 SW', async ({
    page,
  }) => {
    await waitForControlledPage(page);
    await page.evaluate(async staticCache => {
      const other = await caches.open('keep-me');
      await other.put('/keep', new Response('keep'));
      // 模擬壞掉的舊快取內容
      const pwa = await caches.open(staticCache);
      await pwa.put('/_next/static/stale-marker.js', new Response('stale'));
    }, STATIC_CACHE);

    await page.goto('/?pwa-reset=1');
    // 清完後重新載入，參數移除
    await expect(page).toHaveURL(/\/$/);
    await expect
      .poll(() =>
        page.evaluate(
          async ([staticName, offlineName]) => {
            const reg = await navigator.serviceWorker.getRegistration('/');
            const names = await caches.keys();
            const staticCache = names.includes(staticName)
              ? await caches.open(staticName)
              : null;
            const stale = staticCache
              ? !!(await staticCache.match('/_next/static/stale-marker.js'))
              : false;
            return {
              active: reg?.active?.state ?? null,
              stale,
              keepMe: names.includes('keep-me'),
              offline: names.includes(offlineName),
            };
          },
          [STATIC_CACHE, OFFLINE_CACHE],
        ),
      )
      .toEqual({
        active: 'activated',
        stale: false,
        keepMe: true,
        offline: true,
      });
  });

  test('SW 重設或停用的步驟出錯時，網站仍可使用', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    // 模擬瀏覽器拒絕存取（例如隱私設定）：取得註冊與快取清單都會失敗
    await page.addInitScript(() => {
      const sw = navigator.serviceWorker;
      if (sw) {
        sw.getRegistrations = () =>
          Promise.reject(new DOMException('blocked', 'SecurityError'));
      }
      if (typeof caches !== 'undefined') {
        caches.keys = () =>
          Promise.reject(new DOMException('blocked', 'SecurityError'));
      }
    });

    await page.goto('/?pwa-reset=1');
    // 清除失敗仍會移除參數、重新載入首頁
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole('link', { name: '立即挑戰 3 題' }),
    ).toBeVisible();
    // 網站功能正常：可以進入單人模式選單
    await page.goto('/single-play');
    await expect(
      page.getByRole('button', { name: /挑戰模式/ }).first(),
    ).toBeVisible();
    expect(pageErrors.filter(m => /SecurityError|blocked/.test(m))).toEqual([]);
  });
});
