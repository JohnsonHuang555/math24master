import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  activateWaitingWorker,
  disableServiceWorker,
  isSafeToActivateUpdate,
  isServiceWorkerEnabled,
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

describe('isSafeToActivateUpdate', () => {
  it.each(['/', '/en', '/en/', '/zh-CN', '/zh-TW'])('%s 是首頁', path => {
    expect(isSafeToActivateUpdate(path)).toBe(true);
  });

  it.each([
    '/single-play',
    '/single-play/classic',
    '/en/multiple-play/abc123',
    '/daily-challenge',
    '/zh-CN/quick-math',
    '/leaderboard',
  ])('%s 可能在遊戲中，不切換版本', path => {
    expect(isSafeToActivateUpdate(path)).toBe(false);
  });
});

describe('activateWaitingWorker', () => {
  it('有等待中的新版才送 SKIP_WAITING', () => {
    const postMessage = vi.fn();
    expect(
      activateWaitingWorker({ waiting: null } as ServiceWorkerRegistration),
    ).toBe(false);
    expect(
      activateWaitingWorker({
        waiting: { postMessage },
      } as unknown as ServiceWorkerRegistration),
    ).toBe(true);
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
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
    expect(result).toEqual({ registrations: 1, caches: 2 });
    expect(ours.unregister).toHaveBeenCalled();
    expect(other.unregister).not.toHaveBeenCalled();
    expect(deleteCache).not.toHaveBeenCalledWith('other-cache');
  });
});
