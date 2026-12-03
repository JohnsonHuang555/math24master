import { StrictMode, act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AddToHomeScreenPrompt,
  SHOW_DELAY_MS,
  resetInstallPromptSession,
} from '@/components/add-to-home-screen-prompt';
import '@/components/install-event-listener';
import { INSTALL_PROMPT_COOLDOWN_MS } from '@/lib/pwa/install-prompt';
import zhTW from '@/messages/zh-TW.json';
import { useA2hsPreferenceStore } from '@/stores/a2hs-preference-store';
import { useInstallEventStore } from '@/stores/install-event-store';
import { useStatsStore } from '@/stores/stats-store';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const NOW = 1_800_000_000_000;
const t = zhTW.AddToHomeScreen;

const UA = {
  android:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  iphoneLine:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.19.0',
};

function setUserAgent(ua: string, maxTouchPoints = 5) {
  Object.defineProperty(window.navigator, 'userAgent', {
    value: ua,
    configurable: true,
  });
  Object.defineProperty(window.navigator, 'maxTouchPoints', {
    value: maxTouchPoints,
    configurable: true,
  });
}

function setStandalone(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: matches && query.includes('standalone'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

/** 模擬瀏覽器發出的 beforeinstallprompt */
function fireBeforeInstallPrompt(outcome: 'accepted' | 'dismissed') {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  const prompt = vi.fn().mockResolvedValue(undefined);
  Object.assign(event, {
    platforms: ['web'],
    prompt,
    userChoice: Promise.resolve({ outcome, platform: 'web' }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return { event, prompt };
}

describe('AddToHomeScreenPrompt', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers({
      now: NOW,
      toFake: ['setTimeout', 'clearTimeout', 'Date'],
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    resetInstallPromptSession();
    setUserAgent(UA.android);
    setStandalone(false);
    useInstallEventStore.setState({ deferredEvent: null });
    useA2hsPreferenceStore.setState({
      skipInstallPrompt: false,
      snoozedUntil: null,
      installed: false,
    });
    useStatsStore.setState({ classicPlays: 1 });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  function render(props: { isBlocked?: boolean } = {}, strict = false) {
    const tree = (
      <NextIntlClientProvider locale="zh-TW" messages={zhTW}>
        <AddToHomeScreenPrompt {...props} />
      </NextIntlClientProvider>
    );
    act(() => root.render(strict ? <StrictMode>{tree}</StrictMode> : tree));
  }

  function waitDelay() {
    act(() => {
      vi.advanceTimersByTime(SHOW_DELAY_MS);
    });
  }

  const dialog = () => document.body.querySelector('[role="dialog"]');
  const button = (name: string) =>
    Array.from(document.body.querySelectorAll('button')).find(
      b => b.textContent?.trim() === name,
    );
  const closeButton = () =>
    Array.from(document.body.querySelectorAll('button')).find(b =>
      b.querySelector('.sr-only'),
    );

  it('玩過一局且收到安裝事件後，延遲顯示並可叫出原生安裝', async () => {
    const { event, prompt } = fireBeforeInstallPrompt('accepted');
    expect(event.defaultPrevented).toBe(true);
    render();
    expect(dialog()).toBeNull();
    waitDelay();
    expect(dialog()).not.toBeNull();

    await act(async () => {
      button(t.install)!.click();
    });
    expect(prompt).toHaveBeenCalledTimes(1);
    // 事件只能用一次，用完就清空
    expect(useInstallEventStore.getState().deferredEvent).toBeNull();
    expect(useA2hsPreferenceStore.getState().installed).toBe(true);
    expect(dialog()).toBeNull();
  });

  it('原生安裝對話框被取消時進入冷卻期', async () => {
    fireBeforeInstallPrompt('dismissed');
    render();
    waitDelay();
    await act(async () => {
      button(t.install)!.click();
    });
    // 時鐘已經走過顯示前的延遲
    expect(useA2hsPreferenceStore.getState().snoozedUntil).toBe(
      NOW + SHOW_DELAY_MS + INSTALL_PROMPT_COOLDOWN_MS,
    );
  });

  it('沒有安裝事件的瀏覽器不顯示提示，也不會出現無效的安裝按鈕', () => {
    render();
    waitDelay();
    expect(dialog()).toBeNull();
  });

  it('還沒玩過不顯示', () => {
    useStatsStore.setState({ classicPlays: 0 });
    fireBeforeInstallPrompt('accepted');
    render();
    waitDelay();
    expect(dialog()).toBeNull();
  });

  it('已用獨立視窗開啟不顯示', () => {
    setStandalone(true);
    fireBeforeInstallPrompt('accepted');
    render();
    waitDelay();
    expect(dialog()).toBeNull();
  });

  it('收到 appinstalled 後不再顯示', () => {
    fireBeforeInstallPrompt('accepted');
    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });
    expect(useA2hsPreferenceStore.getState().installed).toBe(true);
    render();
    waitDelay();
    expect(dialog()).toBeNull();
  });

  it('右上角關閉等於「之後再說」：7 天內不再顯示，到期後再顯示', () => {
    fireBeforeInstallPrompt('accepted');
    render();
    waitDelay();
    act(() => closeButton()!.click());
    expect(dialog()).toBeNull();
    // 時鐘已經走過顯示前的延遲
    expect(useA2hsPreferenceStore.getState().snoozedUntil).toBe(
      NOW + SHOW_DELAY_MS + INSTALL_PROMPT_COOLDOWN_MS,
    );

    const snoozedUntil = useA2hsPreferenceStore.getState().snoozedUntil!;

    // 下次進站（新的瀏覽）但還在冷卻期
    act(() => root.unmount());
    root = createRoot(container);
    resetInstallPromptSession();
    vi.setSystemTime(snoozedUntil - 1000);
    render();
    waitDelay();
    expect(dialog()).toBeNull();

    // 冷卻到期
    act(() => root.unmount());
    root = createRoot(container);
    resetInstallPromptSession();
    vi.setSystemTime(snoozedUntil + 1000);
    render();
    waitDelay();
    expect(dialog()).not.toBeNull();
  });

  it('勾選不再提醒後關閉，永久不再顯示', () => {
    fireBeforeInstallPrompt('accepted');
    render();
    waitDelay();
    act(() => {
      (
        document.body.querySelector('[role="checkbox"]') as HTMLButtonElement
      ).click();
    });
    act(() => button(t.later)!.click());
    expect(useA2hsPreferenceStore.getState().skipInstallPrompt).toBe(true);
    expect(useA2hsPreferenceStore.getState().snoozedUntil).toBeNull();
  });

  it('同一次瀏覽只自動顯示一次', () => {
    fireBeforeInstallPrompt('accepted');
    render();
    waitDelay();
    act(() => button(t.later)!.click());
    // 冷卻期被清掉也一樣（例如回到首頁）
    useA2hsPreferenceStore.setState({ snoozedUntil: null });
    act(() => root.unmount());
    root = createRoot(container);
    render();
    waitDelay();
    expect(dialog()).toBeNull();
  });

  it('Strict Mode 下只開一個對話框', () => {
    fireBeforeInstallPrompt('accepted');
    render({}, true);
    waitDelay();
    expect(document.body.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  });

  it('首頁有其他 modal 開著時延後顯示', () => {
    fireBeforeInstallPrompt('accepted');
    render({ isBlocked: true });
    waitDelay();
    expect(dialog()).toBeNull();
    render({ isBlocked: false });
    waitDelay();
    expect(dialog()).not.toBeNull();
  });

  it('iOS Safari 顯示手動加入的三個步驟，沒有安裝按鈕', () => {
    setUserAgent(UA.iphoneSafari);
    render();
    waitDelay();
    const text = dialog()!.textContent!;
    expect(text).toContain(t.iosStep2);
    expect(text).toContain(t.iosStep3);
    expect(text).toContain('Safari');
    expect(button(t.install)).toBeUndefined();
    expect(button(t.gotIt)).toBeDefined();
  });

  it('iOS Chrome 顯示其他瀏覽器的說明', () => {
    setUserAgent(UA.iphoneChrome);
    render();
    waitDelay();
    expect(dialog()!.textContent).toContain('網址列或選單');
    expect(button(t.install)).toBeUndefined();
  });

  it('iOS App 內建瀏覽器不顯示', () => {
    setUserAgent(UA.iphoneLine);
    render();
    waitDelay();
    expect(dialog()).toBeNull();
  });
});
