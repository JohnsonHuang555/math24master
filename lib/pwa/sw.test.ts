// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { offlinePagePath } from './offline-page';

/**
 * 在模擬的 Service Worker 環境執行真正的 public/sw.js，驗證快取規則。
 */

const SW_SOURCE = readFileSync(
  path.join(process.cwd(), 'public', 'sw.js'),
  'utf8',
);
const ORIGIN = 'https://math24master.com';
const DAY = 24 * 60 * 60 * 1000;

class FakeCache {
  entries = new Map<string, { request: Request; response: Response }>();
  constructor(private fetchImpl: (req: Request) => Promise<Response>) {}
  async match(req: Request | string) {
    const url = typeof req === 'string' ? new URL(req, ORIGIN).href : req.url;
    return this.entries.get(url)?.response.clone();
  }
  async put(req: Request | string, res: Response) {
    const request =
      typeof req === 'string' ? new Request(new URL(req, ORIGIN)) : req;
    this.entries.delete(request.url);
    this.entries.set(request.url, { request, response: res });
  }
  async addAll(reqs: Request[]) {
    for (const req of reqs) {
      const res = await this.fetchImpl(req);
      if (!res.ok) throw new TypeError('addAll failed');
      await this.put(req, res);
    }
  }
  async keys() {
    return [...this.entries.values()].map(e => e.request);
  }
  async delete(req: Request) {
    return this.entries.delete(req.url);
  }
}

/** SW 裡的相對網址以 SW 所在的網域解析 */
class SwRequest extends Request {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(typeof input === 'string' ? new URL(input, ORIGIN) : input, init);
  }
}

function setup(existingCaches: string[] = []) {
  const listeners: Record<string, (event: any) => void> = {};
  const fetchMock = vi.fn<(req: Request) => Promise<Response>>();
  const store = new Map<string, FakeCache>();
  for (const name of existingCaches) store.set(name, new FakeCache(fetchMock));

  const cachesMock = {
    open: vi.fn(async (name: string) => {
      if (!store.has(name)) store.set(name, new FakeCache(fetchMock));
      return store.get(name)!;
    }),
    keys: vi.fn(async () => [...store.keys()]),
    delete: vi.fn(async (name: string) => store.delete(name)),
  };
  const selfMock = {
    location: new URL(ORIGIN),
    registration: { navigationPreload: { enable: vi.fn(async () => {}) } },
    clients: { claim: vi.fn() },
    skipWaiting: vi.fn(),
    addEventListener: (type: string, fn: (event: any) => void) => {
      listeners[type] = fn;
    },
  };

  vm.runInNewContext(SW_SOURCE, {
    self: selfMock,
    caches: cachesMock,
    fetch: (req: Request) => fetchMock(req),
    Request: SwRequest,
    Response,
    Headers,
    URL,
    Date,
    Number,
    String,
    Promise,
  });

  async function lifecycle(type: 'install' | 'activate') {
    let pending: Promise<unknown> = Promise.resolve();
    listeners[type]({ waitUntil: (p: Promise<unknown>) => (pending = p) });
    await pending;
  }

  /** 送出 fetch 事件；SW 沒有接手時回傳 undefined。會等 waitUntil 的背景工作完成 */
  async function dispatchFetch(
    request: Request,
    preloadResponse?: Response,
  ): Promise<Response | undefined> {
    let responded: Promise<Response> | undefined;
    const background: Promise<unknown>[] = [];
    listeners.fetch({
      request,
      preloadResponse: Promise.resolve(preloadResponse),
      respondWith: (p: Promise<Response>) => (responded = p),
      waitUntil: (p: Promise<unknown>) => background.push(p),
    });
    const response = responded ? await responded : undefined;
    await Promise.all(background);
    return response;
  }

  /** 送出 message 事件，回傳 SW 透過 MessagePort 回覆的內容 */
  function dispatchMessage(data: unknown, withPort = true) {
    const replies: unknown[] = [];
    listeners.message?.({
      data,
      ports: withPort ? [{ postMessage: (m: unknown) => replies.push(m) }] : [],
    });
    return replies;
  }

  return {
    listeners,
    fetchMock,
    store,
    selfMock,
    lifecycle,
    dispatchFetch,
    dispatchMessage,
  };
}

const req = (url: string, init?: RequestInit) =>
  new Request(new URL(url, ORIGIN), init);

/** 模擬頁面導覽請求（Request 建構子不能直接設 mode: 'navigate'） */
function navigation(url: string) {
  const request = req(url);
  Object.defineProperty(request, 'mode', { value: 'navigate' });
  return request;
}

const OFFLINE_URLS = ['zh-TW', 'en', 'zh-CN'].map(
  l => `${ORIGIN}/${l}/offline.html`,
);

function offlineFetch(fetchMock: ReturnType<typeof setup>['fetchMock']) {
  fetchMock.mockImplementation(async (r: Request) => {
    const locale = new URL(r.url).pathname.split('/')[1];
    return new Response(`offline-${locale}`, {
      headers: { 'content-type': 'text/html' },
    });
  });
}

describe('public/sw.js', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  describe('安裝與啟用', () => {
    it('安裝時預先快取三語系離線頁，略過 HTTP 快取', async () => {
      const sw = setup();
      offlineFetch(sw.fetchMock);
      await sw.lifecycle('install');

      const requested = sw.fetchMock.mock.calls.map(([r]) => r);
      expect(requested.map(r => r.url)).toEqual(OFFLINE_URLS);
      expect(requested.every(r => r.cache === 'reload')).toBe(true);
      const cache = sw.store.get('m24-pwa-offline-v2')!;
      expect([...cache.entries.keys()]).toEqual(OFFLINE_URLS);
    });

    it('離線頁網址跟 lib/pwa/offline-page.ts 一致', () => {
      for (const locale of ['zh-TW', 'en', 'zh-CN'] as const) {
        expect(OFFLINE_URLS).toContain(`${ORIGIN}${offlinePagePath(locale)}`);
      }
    });

    it('不會自動 skipWaiting 或 clients.claim', async () => {
      const sw = setup();
      offlineFetch(sw.fetchMock);
      await sw.lifecycle('install');
      await sw.lifecycle('activate');
      expect(sw.selfMock.skipWaiting).not.toHaveBeenCalled();
      expect(sw.selfMock.clients.claim).not.toHaveBeenCalled();
    });

    it('message 只回報版本，不提供切換版本的操作', () => {
      const sw = setup();
      expect(sw.dispatchMessage({ type: 'GET_VERSION' })).toEqual([
        { version: 'v2' },
      ]);
      // 舊的 SKIP_WAITING 或其他訊息都沒有作用
      for (const data of [
        { type: 'SKIP_WAITING' },
        { type: 'OTHER' },
        null,
        'GET_VERSION',
      ]) {
        expect(sw.dispatchMessage(data)).toEqual([]);
      }
      expect(sw.dispatchMessage({ type: 'GET_VERSION' }, false)).toEqual([]);
      expect(sw.selfMock.skipWaiting).not.toHaveBeenCalled();
      // 新版只會在所有舊分頁關閉後由瀏覽器啟用，避免一個分頁替其他進行中的遊戲做決定
      expect(SW_SOURCE).not.toMatch(/skipWaiting\(/);
      expect(SW_SOURCE).not.toContain('clients.claim(');
    });

    it('安裝時離線頁抓取失敗：安裝失敗（瀏覽器保留舊版），不會存入不完整的離線頁', async () => {
      const sw = setup();
      sw.fetchMock.mockImplementation(async (r: Request) =>
        r.url.includes('/en/')
          ? new Response('err', { status: 500 })
          : new Response('ok'),
      );
      await expect(sw.lifecycle('install')).rejects.toThrow();
      expect(sw.store.get('m24-pwa-offline-v2')?.entries.size ?? 0).toBe(0);
    });

    it('啟用時只刪除自己舊版本的快取，不動其他快取', async () => {
      const sw = setup([
        'm24-pwa-static-v1',
        'm24-pwa-offline-v1',
        'm24-pwa-static-v2',
        'm24-pwa-offline-v2',
        'next-data',
        'some-other-app-cache',
      ]);
      await sw.lifecycle('activate');
      expect([...sw.store.keys()].sort()).toEqual(
        [
          'm24-pwa-offline-v2',
          'm24-pwa-static-v2',
          'next-data',
          'some-other-app-cache',
        ].sort(),
      );
      expect(
        sw.selfMock.registration.navigationPreload.enable,
      ).toHaveBeenCalled();
    });
  });

  describe('不處理的請求', () => {
    const ignored: [string, Request][] = [
      ['POST', req('/api/leaderboard', { method: 'POST', body: '{}' })],
      ['跨網域', req('https://socket.math24master.com/socket.io/?EIO=4')],
      ['跨網域靜態檔', req('https://www.googletagmanager.com/gtag/js')],
      ['/api', req('/api/leaderboard?mode=classic')],
      ['/api/auth', req('/api/auth/session')],
      ['/api/leaderboard/rank', req('/api/leaderboard/rank?mode=classic')],
      ['/socket.io', req('/socket.io/?EIO=4&transport=polling')],
      ['/sw.js', req('/sw.js')],
      ['RSC header', req('/en/single-play', { headers: { RSC: '1' } })],
      ['_rsc 參數', req('/en/single-play?_rsc=abc')],
      [
        'prefetch',
        req('/single-play', { headers: { 'Next-Router-Prefetch': '1' } }),
      ],
      [
        'Range',
        req('/_next/static/media/a.mp3', { headers: { Range: 'bytes=0-' } }),
      ],
      ['一般圖片', req('/b2.webp')],
      ['manifest', req('/manifest.json')],
    ];

    it.each(ignored)('%s：不呼叫 respondWith', async (_name, request) => {
      const sw = setup();
      expect(await sw.dispatchFetch(request)).toBeUndefined();
      expect(sw.fetchMock).not.toHaveBeenCalled();
    });

    it('導覽到 /api 也不處理', async () => {
      const sw = setup();
      expect(
        await sw.dispatchFetch(navigation('/api/auth/signin/google')),
      ).toBeUndefined();
    });
  });

  describe('靜態檔 Cache First', () => {
    const asset = '/_next/static/chunks/app.123abc.js';

    it('第一次向網路取並存入快取，之後直接用快取', async () => {
      const sw = setup();
      sw.fetchMock.mockResolvedValue(new Response('chunk', { status: 200 }));
      // Node 的 Response 沒有 type: 'basic'，模擬同網域回應
      sw.fetchMock.mockImplementation(async () => {
        const res = new Response('chunk', { status: 200 });
        Object.defineProperty(res, 'type', { value: 'basic' });
        return res;
      });

      const first = await sw.dispatchFetch(req(asset));
      expect(await first!.text()).toBe('chunk');
      const second = await sw.dispatchFetch(req(asset));
      expect(await second!.text()).toBe('chunk');
      expect(sw.fetchMock).toHaveBeenCalledTimes(1);
      expect(
        sw.store.get('m24-pwa-static-v2')!.entries.has(`${ORIGIN}${asset}`),
      ).toBe(true);
    });

    it('錯誤回應不快取', async () => {
      const sw = setup();
      sw.fetchMock.mockImplementation(async () => {
        const res = new Response('nope', { status: 404 });
        Object.defineProperty(res, 'type', { value: 'basic' });
        return res;
      });
      await sw.dispatchFetch(req(asset));
      expect(sw.store.get('m24-pwa-static-v2')!.entries.size).toBe(0);
    });

    it('超過 30 天重新向網路取；離線時仍可用過期的快取', async () => {
      vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
      const sw = setup();
      let version = 1;
      sw.fetchMock.mockImplementation(async () => {
        const res = new Response(`v${version}`, { status: 200 });
        Object.defineProperty(res, 'type', { value: 'basic' });
        return res;
      });
      await sw.dispatchFetch(req(asset));

      vi.setSystemTime(1_800_000_000_000 + 31 * DAY);
      version = 2;
      expect(await (await sw.dispatchFetch(req(asset)))!.text()).toBe('v2');

      vi.setSystemTime(1_800_000_000_000 + 62 * DAY);
      sw.fetchMock.mockRejectedValue(new TypeError('offline'));
      expect(await (await sw.dispatchFetch(req(asset)))!.text()).toBe('v2');
    });

    it('最多保留 150 筆，超過時刪掉最早存入的', async () => {
      const sw = setup();
      sw.fetchMock.mockImplementation(async () => {
        const res = new Response('x', { status: 200 });
        Object.defineProperty(res, 'type', { value: 'basic' });
        return res;
      });
      for (let i = 0; i < 155; i++) {
        await sw.dispatchFetch(req(`/_next/static/chunks/${i}.js`));
      }
      const keys = [...sw.store.get('m24-pwa-static-v2')!.entries.keys()];
      expect(keys).toHaveLength(150);
      expect(keys[0]).toBe(`${ORIGIN}/_next/static/chunks/5.js`);
    });

    it('圖示也走快取', async () => {
      const sw = setup();
      sw.fetchMock.mockImplementation(async () => {
        const res = new Response('png', { status: 200 });
        Object.defineProperty(res, 'type', { value: 'basic' });
        return res;
      });
      expect(await sw.dispatchFetch(req('/icons/icon-192.png'))).toBeDefined();
    });
  });

  describe('頁面導覽', () => {
    it('有網路時回傳伺服器的頁面，不存入任何快取', async () => {
      const sw = setup();
      sw.fetchMock.mockImplementation(
        async () => new Response('<html>live</html>'),
      );
      const res = await sw.dispatchFetch(navigation('/en/single-play'));
      expect(await res!.text()).toBe('<html>live</html>');
      expect(sw.store.has('m24-pwa-static-v2')).toBe(false);
      // 頁面本身沒有被存進任何快取（離線頁快取裡只有三個離線頁）
      const offline = sw.store.get('m24-pwa-offline-v2');
      for (const url of offline ? offline.entries.keys() : []) {
        expect(url).toMatch(/\/offline\.html$/);
      }
    });

    it('優先使用 navigation preload 的回應', async () => {
      const sw = setup();
      const res = await sw.dispatchFetch(
        navigation('/'),
        new Response('preloaded'),
      );
      expect(await res!.text()).toBe('preloaded');
      // 頁面本身沒有再向網路要一次（只有背景補抓離線頁）
      const fetched = sw.fetchMock.mock.calls.map(([r]) => r.url);
      expect(fetched.every(u => u.endsWith('/offline.html'))).toBe(true);
    });

    it.each([
      ['/single-play', 'zh-TW'],
      ['/', 'zh-TW'],
      ['/en', 'en'],
      ['/en/multiple-play/abc', 'en'],
      ['/zh-CN/leaderboard', 'zh-CN'],
      ['/fr/anything', 'zh-TW'],
    ])('離線時 %s 顯示 %s 的離線頁', async (url, locale) => {
      const sw = setup();
      offlineFetch(sw.fetchMock);
      await sw.lifecycle('install');
      sw.fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

      const res = await sw.dispatchFetch(navigation(url));
      expect(await res!.text()).toBe(`offline-${locale}`);
    });

    it('有網路時每天最多在背景更新一次離線頁（只改離線頁文案也能送到舊玩家）', async () => {
      vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
      const sw = setup();
      let text = 'old';
      sw.fetchMock.mockImplementation(async (r: Request) => {
        const url = new URL(r.url);
        if (url.pathname.endsWith('/offline.html')) {
          return new Response(`${text}-${url.pathname.split('/')[1]}`);
        }
        return new Response('<html>live</html>');
      });
      await sw.lifecycle('install');
      const offlineFetches = () =>
        sw.fetchMock.mock.calls.filter(([r]) => r.url.endsWith('offline.html'))
          .length;
      expect(offlineFetches()).toBe(3);

      // 一天內：導覽不會重抓
      text = 'new';
      await sw.dispatchFetch(navigation('/en'));
      expect(offlineFetches()).toBe(3);

      // 超過一天：導覽成功後在背景重抓三頁
      vi.setSystemTime(1_800_000_000_000 + DAY + 1000);
      await sw.dispatchFetch(navigation('/en'));
      expect(offlineFetches()).toBe(6);

      sw.fetchMock.mockRejectedValue(new TypeError('offline'));
      const res = await sw.dispatchFetch(navigation('/en/single-play'));
      expect(await res!.text()).toBe('new-en');
    });

    it('背景更新離線頁失敗時保留舊的，不影響頁面', async () => {
      vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
      const sw = setup();
      offlineFetch(sw.fetchMock);
      await sw.lifecycle('install');
      vi.setSystemTime(1_800_000_000_000 + 2 * DAY);
      sw.fetchMock.mockImplementation(async (r: Request) =>
        r.url.endsWith('offline.html')
          ? new Response('err', { status: 503 })
          : new Response('<html>live</html>'),
      );
      const res = await sw.dispatchFetch(navigation('/'));
      expect(await res!.text()).toBe('<html>live</html>');

      sw.fetchMock.mockRejectedValue(new TypeError('offline'));
      const offline = await sw.dispatchFetch(navigation('/zh-CN'));
      expect(await offline!.text()).toBe('offline-zh-CN');
    });

    it('沒有離線頁可用時，維持瀏覽器原本的錯誤', async () => {
      const sw = setup();
      sw.fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
      await expect(sw.dispatchFetch(navigation('/en'))).rejects.toThrow(
        'Failed to fetch',
      );
    });
  });
});
