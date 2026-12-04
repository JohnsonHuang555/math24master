import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServiceWorkerRegistrar } from '@/components/service-worker-registrar';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/**
 * 註冊、停用流程遇到瀏覽器錯誤時，不能產生未處理的 Promise rejection
 * （Vitest 遇到 unhandled rejection 會讓測試失敗）。
 */
describe('ServiceWorkerRegistrar 錯誤處理', () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalSw = Object.getOwnPropertyDescriptor(
    window.navigator,
    'serviceWorker',
  );
  const originalCaches = (globalThis as { caches?: unknown }).caches;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllEnvs();
    if (originalSw) {
      Object.defineProperty(window.navigator, 'serviceWorker', originalSw);
    } else {
      delete (window.navigator as { serviceWorker?: unknown }).serviceWorker;
    }
    (globalThis as { caches?: unknown }).caches = originalCaches;
  });

  function mockBrokenServiceWorker(register = vi.fn()) {
    const getRegistrations = vi.fn(async () => {
      throw new Error('SecurityError');
    });
    Object.defineProperty(window.navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistrations, register, controller: null },
    });
    (globalThis as { caches?: unknown }).caches = {
      keys: async () => {
        throw new Error('quota');
      },
    };
    return { getRegistrations, register };
  }

  const flush = () => act(() => new Promise(r => setTimeout(r, 20)));

  it('非 production：停用流程失敗也不會 reject', async () => {
    const { getRegistrations, register } = mockBrokenServiceWorker();
    act(() => root.render(<ServiceWorkerRegistrar />));
    await flush();
    expect(getRegistrations).toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  });

  it('production：註冊失敗也不會 reject', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const register = vi.fn(async () => {
      throw new Error('SecurityError: insecure');
    });
    mockBrokenServiceWorker(register);
    act(() => root.render(<ServiceWorkerRegistrar />));
    await flush();
    expect(register).toHaveBeenCalledWith('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
  });

  it('瀏覽器不支援 SW：什麼都不做', async () => {
    delete (window.navigator as { serviceWorker?: unknown }).serviceWorker;
    act(() => root.render(<ServiceWorkerRegistrar />));
    await flush();
    expect(container.innerHTML).toBe('');
  });
});
