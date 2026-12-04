import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  disableAndReloadIfControlled,
  disableServiceWorker,
  isServiceWorkerEnabled,
  resetServiceWorker,
} from './service-worker';

describe('isServiceWorkerEnabled', () => {
  it('只在 production 啟用', () => {
    expect(isServiceWorkerEnabled({ NODE_ENV: 'production' })).toBe(true);
    expect(isServiceWorkerEnabled({ NODE_ENV: 'development' })).toBe(false);
    expect(isServiceWorkerEnabled({ NODE_ENV: 'test' })).toBe(false);
  });

  it('NEXT_PUBLIC_PWA_SW=off 時停用', () => {
    expect(
      isServiceWorkerEnabled({
        NODE_ENV: 'production',
        NEXT_PUBLIC_PWA_SW: 'off',
      }),
    ).toBe(false);
  });
});

describe('disableServiceWorker', () => {
  const original = {
    serviceWorker: Object.getOwnPropertyDescriptor(
      window.navigator,
      'serviceWorker',
    ),
    caches: (globalThis as { caches?: CacheStorage }).caches,
  };

  afterEach(() => {
    if (original.serviceWorker) {
      Object.defineProperty(
        window.navigator,
        'serviceWorker',
        original.serviceWorker,
      );
    } else {
      delete (window.navigator as { serviceWorker?: unknown }).serviceWorker;
    }
    (globalThis as { caches?: CacheStorage }).caches = original.caches;
  });

  it('只解除自己的 SW、只刪 m24-pwa- 開頭的快取', async () => {
    const ours = { unregister: vi.fn(async () => true) };
    const other = { unregister: vi.fn(async () => true) };
    const worker = (path: string) => ({
      scriptURL: `https://math24master.com${path}`,
    });
    Object.defineProperty(window.navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistrations: async () => [
          {
            ...ours,
            active: worker('/sw.js'),
            waiting: null,
            installing: null,
          },
          {
            ...other,
            active: worker('/firebase-messaging-sw.js'),
            waiting: null,
            installing: null,
          },
        ],
      },
    });
    const names = ['m24-pwa-static-v1', 'm24-pwa-offline-v1', 'other-cache'];
    const deleteCache = vi.fn(async (name: string) => names.includes(name));
    (globalThis as { caches?: unknown }).caches = {
      keys: async () => names,
      delete: deleteCache,
    };

    const result = await disableServiceWorker();
    expect(result).toEqual({ registrations: 1, caches: 2, failed: false });
    expect(ours.unregister).toHaveBeenCalled();
    expect(other.unregister).not.toHaveBeenCalled();
    expect(deleteCache).not.toHaveBeenCalledWith('other-cache');
  });
});

describe('停用與重設失敗時不影響網站', () => {
  const original = {
    serviceWorker: Object.getOwnPropertyDescriptor(
      window.navigator,
      'serviceWorker',
    ),
    caches: (globalThis as { caches?: CacheStorage }).caches,
  };

  afterEach(() => {
    if (original.serviceWorker) {
      Object.defineProperty(
        window.navigator,
        'serviceWorker',
        original.serviceWorker,
      );
    } else {
      delete (window.navigator as { serviceWorker?: unknown }).serviceWorker;
    }
    (globalThis as { caches?: CacheStorage }).caches = original.caches;
  });

  const ourReg = (unregister: () => Promise<boolean>) => ({
    unregister: vi.fn(unregister),
    active: { scriptURL: 'https://math24master.com/sw.js' },
    waiting: null,
    installing: null,
  });

  function mockServiceWorker(getRegistrations: () => Promise<unknown[]>) {
    Object.defineProperty(window.navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistrations },
    });
  }

  function mockCaches(cachesMock: unknown) {
    (globalThis as { caches?: unknown }).caches = cachesMock;
  }

  it('getRegistrations 失敗：不 reject，仍會清快取', async () => {
    mockServiceWorker(async () => {
      throw new Error('SecurityError');
    });
    const deleteCache = vi.fn(async () => true);
    mockCaches({
      keys: async () => ['m24-pwa-static-v1'],
      delete: deleteCache,
    });

    await expect(disableServiceWorker()).resolves.toEqual({
      registrations: 0,
      caches: 1,
      failed: true,
    });
    expect(deleteCache).toHaveBeenCalledWith('m24-pwa-static-v1');
  });

  it('unregister 失敗：繼續處理其他註冊與快取', async () => {
    const broken = ourReg(async () => {
      throw new Error('InvalidStateError');
    });
    const ok = ourReg(async () => true);
    mockServiceWorker(async () => [broken, ok]);
    mockCaches({ keys: async () => [], delete: vi.fn() });

    await expect(disableServiceWorker()).resolves.toEqual({
      registrations: 1,
      caches: 0,
      failed: true,
    });
    expect(ok.unregister).toHaveBeenCalled();
  });

  it('caches.keys 或 caches.delete 失敗：不 reject', async () => {
    mockServiceWorker(async () => []);
    mockCaches({
      keys: async () => {
        throw new Error('quota');
      },
    });
    await expect(disableServiceWorker()).resolves.toMatchObject({
      failed: true,
    });

    mockCaches({
      keys: async () => ['m24-pwa-a', 'm24-pwa-b'],
      delete: vi.fn(async (name: string) => {
        if (name === 'm24-pwa-a') throw new Error('boom');
        return true;
      }),
    });
    await expect(disableServiceWorker()).resolves.toEqual({
      registrations: 0,
      caches: 1,
      failed: true,
    });
  });

  it('?pwa-reset=1 清除失敗時，仍移除參數並重新載入', async () => {
    mockServiceWorker(async () => {
      throw new Error('SecurityError');
    });
    mockCaches({
      keys: async () => {
        throw new Error('quota');
      },
    });
    const replace = vi.fn();
    const result = await resetServiceWorker(
      'https://math24master.com/en?pwa-reset=1&from=support',
      replace,
    );
    expect(result.failed).toBe(true);
    expect(replace).toHaveBeenCalledWith(
      'https://math24master.com/en?from=support',
    );
  });

  it('停用：只有確實解除註冊、且頁面受 SW 控制時才重新載入一次', async () => {
    const reload = vi.fn();
    mockCaches({ keys: async () => [], delete: vi.fn() });

    mockServiceWorker(async () => [ourReg(async () => true)]);
    await disableAndReloadIfControlled(() => true, reload);
    expect(reload).toHaveBeenCalledTimes(1);

    // 沒有註冊（已經清過）：不再重新載入，不會無限重整
    mockServiceWorker(async () => []);
    await disableAndReloadIfControlled(() => true, reload);
    // 解除失敗：不重新載入
    mockServiceWorker(async () => [
      ourReg(async () => {
        throw new Error('fail');
      }),
    ]);
    await disableAndReloadIfControlled(() => true, reload);
    // 頁面不受 SW 控制：不需要重新載入
    mockServiceWorker(async () => [ourReg(async () => true)]);
    await disableAndReloadIfControlled(() => false, reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
