import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PwaUpdateNotice } from '@/components/pwa-update-notice';
import en from '@/messages/en.json';
import zhCN from '@/messages/zh-CN.json';
import zhTW from '@/messages/zh-TW.json';
import { useSwUpdateStore } from '@/stores/sw-update-store';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const MESSAGES = { 'zh-TW': zhTW, en, 'zh-CN': zhCN } as const;

describe('PwaUpdateNotice', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    useSwUpdateStore.setState({ waitingVersion: null, dismissedVersion: null });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function render(
    locale: keyof typeof MESSAGES = 'zh-TW',
    props: { isBlocked?: boolean } = {},
  ) {
    act(() =>
      root.render(
        <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]}>
          <PwaUpdateNotice {...props} />
        </NextIntlClientProvider>,
      ),
    );
  }

  const notice = () =>
    container.querySelector('[data-testid="pwa-update-notice"]');
  const button = (name: string) =>
    Array.from(container.querySelectorAll('button')).find(
      b => b.textContent === name || b.getAttribute('aria-label') === name,
    );

  it('沒有新版在等待時不顯示', () => {
    render();
    expect(notice()).toBeNull();
  });

  it.each(['zh-TW', 'en', 'zh-CN'] as const)(
    '%s：有新版在等待時顯示提示，沒有立即更新按鈕',
    locale => {
      act(() => useSwUpdateStore.getState().setWaitingVersion('v3'));
      render(locale);
      const t = MESSAGES[locale].PwaUpdate;
      expect(notice()!.getAttribute('role')).toBe('status');
      expect(notice()!.textContent).toContain(t.message);
      expect(notice()!.textContent).toContain(t.hint);
      expect(button(t.gotIt)).toBeDefined();
      expect(button(t.close)).toBeDefined();
      // 只有「知道了」與關閉兩個按鈕
      expect(container.querySelectorAll('button')).toHaveLength(2);
    },
  );

  it('按「知道了」後同一版本不再提示（會保存），新版本再提示', () => {
    act(() => useSwUpdateStore.getState().setWaitingVersion('v3'));
    render();
    act(() => button(zhTW.PwaUpdate.gotIt)!.click());
    expect(notice()).toBeNull();
    expect(
      JSON.parse(localStorage.getItem('pwa-update-preference')!).state,
    ).toEqual({ dismissedVersion: 'v3' });

    // 重新偵測到同一版本：不再顯示
    act(() => useSwUpdateStore.getState().setWaitingVersion(null));
    act(() => useSwUpdateStore.getState().setWaitingVersion('v3'));
    expect(notice()).toBeNull();

    act(() => useSwUpdateStore.getState().setWaitingVersion('v4'));
    expect(notice()).not.toBeNull();
  });

  it('關閉按鈕也算知道了', () => {
    act(() => useSwUpdateStore.getState().setWaitingVersion('v3'));
    render();
    act(() => button(zhTW.PwaUpdate.close)!.click());
    expect(notice()).toBeNull();
    expect(useSwUpdateStore.getState().dismissedVersion).toBe('v3');
  });

  it('完成更新（不再有等待中的版本）時自動移除', () => {
    act(() => useSwUpdateStore.getState().setWaitingVersion('v3'));
    render();
    expect(notice()).not.toBeNull();
    act(() => useSwUpdateStore.getState().setWaitingVersion(null));
    expect(notice()).toBeNull();
  });

  it('其他 modal 開著時不顯示，關掉後顯示', () => {
    act(() => useSwUpdateStore.getState().setWaitingVersion('v3'));
    render('zh-TW', { isBlocked: true });
    expect(notice()).toBeNull();
    render('zh-TW', { isBlocked: false });
    expect(notice()).not.toBeNull();
  });

  it('只保存按過的版本，不保存等待狀態', () => {
    act(() => useSwUpdateStore.getState().setWaitingVersion('v3'));
    const saved = localStorage.getItem('pwa-update-preference');
    expect(saved === null || !saved.includes('waitingVersion')).toBe(true);
  });
});
