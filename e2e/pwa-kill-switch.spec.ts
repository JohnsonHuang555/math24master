import { type Page, expect, test } from '@playwright/test';
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * 緊急停用 NEXT_PUBLIC_PWA_SW=off 的端對端驗證。
 *
 * NEXT_PUBLIC_PWA_SW 是建置時寫進 JS 的公開環境變數，只改 Vercel 設定不會生效，必須重新建置部署。
 * 所以這裡用兩份 production build 模擬「先部署正常版、玩家裝了 SW，再部署停用版」：
 *   1. 正常版：.next-e2e（npm run test:e2e 會自動建置）
 *   2. 停用版：另外建置，例如
 *      E2E_DIST_DIR=.next-e2e-sw-off NEXT_PUBLIC_PWA_SW=off NEXT_PUBLIC_SOCKET_URL=http://localhost:3101 npx next build
 * 沒有停用版時跳過。執行：PWA_KILL_SWITCH_DIST=.next-e2e-sw-off npx playwright test e2e/pwa-kill-switch.spec.ts
 */

const OFF_DIST = process.env.PWA_KILL_SWITCH_DIST ?? '.next-e2e-sw-off';
const ON_DIST = '.next-e2e';
const PORT = 3300;
const BASE = `http://localhost:${PORT}`;

test.skip(
  !existsSync(path.join(process.cwd(), OFF_DIST, 'BUILD_ID')) ||
    !existsSync(path.join(process.cwd(), ON_DIST, 'BUILD_ID')),
  `需要 ${ON_DIST} 與停用版 ${OFF_DIST} 兩份 build（見檔案開頭說明）`,
);
test.use({ serviceWorkers: 'allow' });

let server: ChildProcess | undefined;

async function startServer(distDir: string) {
  server = spawn('npx', ['next', 'start', '-p', String(PORT)], {
    env: { ...process.env, E2E_DIST_DIR: distDir },
    stdio: 'ignore',
    detached: true,
  });
  await expect
    .poll(
      async () => {
        try {
          return (await fetch(`${BASE}/sw.js`)).status;
        } catch {
          return 0;
        }
      },
      { timeout: 60_000, intervals: [500] },
    )
    .toBe(200);
}

async function stopServer() {
  if (!server?.pid) return;
  try {
    // 不用 SIGTERM：next start 會等瀏覽器的 keep-alive 連線結束才關閉
    process.kill(-server.pid, 'SIGKILL');
  } catch {
    // 已經結束
  }
  server = undefined;
  await expect
    .poll(
      async () => {
        try {
          await fetch(`${BASE}/sw.js`);
          return 'up';
        } catch {
          return 'down';
        }
      },
      { timeout: 20_000 },
    )
    .toBe('down');
}

test.afterEach(stopServer);

function swSnapshot(page: Page) {
  return page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations();
    const names = await caches.keys();
    return {
      registrations: regs.length,
      controlled: !!navigator.serviceWorker.controller,
      pwaCaches: names.filter(n => n.startsWith('m24-pwa-')).length,
      keepMe: names.includes('keep-me'),
    };
  });
}

test('部署 NEXT_PUBLIC_PWA_SW=off 的版本後：移除 SW 與 m24-pwa 快取、只重新載入一次、網站照常', async ({
  page,
}) => {
  test.setTimeout(180_000);

  // 1. 正常版：玩家裝好 SW、頁面受控制
  await startServer(ON_DIST);
  await page.goto(`${BASE}/`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect
    .poll(() => swSnapshot(page))
    .toMatchObject({
      registrations: 1,
      controlled: true,
    });
  await page.evaluate(async () => {
    const other = await caches.open('keep-me');
    await other.put('/keep', new Response('keep'));
  });
  expect((await swSnapshot(page)).pwaCaches).toBeGreaterThan(0);
  await stopServer();

  // 2. 部署停用版：玩家下次開啟頁面
  await startServer(OFF_DIST);
  // 計算真正的頁面載入（load 事件）；Next.js 的 history.replaceState 不算
  let pageLoads = 0;
  page.on('load', () => pageLoads++);
  await page.goto(`${BASE}/`);
  await expect
    .poll(() => swSnapshot(page), { timeout: 20_000 })
    .toEqual({
      registrations: 0,
      controlled: false,
      pwaCaches: 0,
      keepMe: true,
    });
  // 這次開啟，加上停用後的一次重新載入，之後不再重新載入
  await page.waitForTimeout(3000);
  expect(pageLoads).toBe(2);
  await expect(page.getByRole('link', { name: '立即挑戰 3 題' })).toBeVisible();

  // 3. 之後再開也不會重新註冊
  await page.reload();
  await page.waitForTimeout(2000);
  expect(await swSnapshot(page)).toEqual({
    registrations: 0,
    controlled: false,
    pwaCaches: 0,
    keepMe: true,
  });
});
