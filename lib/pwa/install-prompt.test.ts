import { describe, expect, it } from 'vitest';
import {
  INSTALL_PROMPT_COOLDOWN_MS,
  type InstallPromptState,
  detectInstallPlatform,
  shouldShowInstallPrompt,
} from './install-prompt';

const UA = {
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  desktopChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  iphoneFirefox:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/132.0 Mobile/15E148 Safari/605.1.15',
  iphoneLine:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.19.0',
  iphoneFacebook:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.40.97]',
};

describe('detectInstallPlatform', () => {
  it('Android 與桌機瀏覽器走原生安裝事件', () => {
    expect(detectInstallPlatform(UA.androidChrome, 5)).toBe('native');
    expect(detectInstallPlatform(UA.desktopChrome)).toBe('native');
    expect(detectInstallPlatform(UA.macSafari, 0)).toBe('native');
  });

  it('iPhone Safari', () => {
    expect(detectInstallPlatform(UA.iphoneSafari, 5)).toBe('ios-safari');
  });

  it('iPadOS 回報 Mac UA 時用觸控點數辨認', () => {
    expect(detectInstallPlatform(UA.macSafari, 5)).toBe('ios-safari');
  });

  it('iOS 上的 Chrome、Firefox 有自己的操作說明', () => {
    expect(detectInstallPlatform(UA.iphoneChrome, 5)).toBe('ios-other');
    expect(detectInstallPlatform(UA.iphoneFirefox, 5)).toBe('ios-other');
  });

  it('iOS App 內建瀏覽器無法加到主畫面', () => {
    expect(detectInstallPlatform(UA.iphoneLine, 5)).toBe('unsupported');
    expect(detectInstallPlatform(UA.iphoneFacebook, 5)).toBe('unsupported');
  });
});

const NOW = 1_800_000_000_000;

const base: InstallPromptState = {
  hydrated: true,
  isStandalone: false,
  installed: false,
  skipForever: false,
  snoozedUntil: null,
  hasPlayed: true,
  platform: 'native',
  canInstall: true,
  now: NOW,
};

describe('shouldShowInstallPrompt', () => {
  it('玩過一局、可安裝時顯示', () => {
    expect(shouldShowInstallPrompt(base)).toBe(true);
  });

  it('還沒玩過不顯示', () => {
    expect(shouldShowInstallPrompt({ ...base, hasPlayed: false })).toBe(false);
  });

  it('localStorage 還沒讀回來前不判斷，避免閃一下', () => {
    expect(shouldShowInstallPrompt({ ...base, hydrated: false })).toBe(false);
  });

  it('已用獨立視窗開啟或已安裝不顯示', () => {
    expect(shouldShowInstallPrompt({ ...base, isStandalone: true })).toBe(
      false,
    );
    expect(shouldShowInstallPrompt({ ...base, installed: true })).toBe(false);
  });

  it('永不提醒', () => {
    expect(shouldShowInstallPrompt({ ...base, skipForever: true })).toBe(false);
  });

  it('「之後再說」冷卻 7 天，到期後再顯示', () => {
    const snoozedUntil = NOW + INSTALL_PROMPT_COOLDOWN_MS;
    expect(INSTALL_PROMPT_COOLDOWN_MS).toBe(7 * 24 * 60 * 60 * 1000);
    expect(shouldShowInstallPrompt({ ...base, snoozedUntil })).toBe(false);
    expect(
      shouldShowInstallPrompt({ ...base, snoozedUntil, now: snoozedUntil - 1 }),
    ).toBe(false);
    expect(
      shouldShowInstallPrompt({ ...base, snoozedUntil, now: snoozedUntil }),
    ).toBe(true);
  });

  it('非 iOS 沒收到安裝事件時不顯示（不會出現按了沒反應的按鈕）', () => {
    expect(shouldShowInstallPrompt({ ...base, canInstall: false })).toBe(false);
  });

  it('iOS 不需要安裝事件，顯示手動教學', () => {
    for (const platform of ['ios-safari', 'ios-other'] as const) {
      expect(
        shouldShowInstallPrompt({ ...base, platform, canInstall: false }),
      ).toBe(true);
    }
  });

  it('App 內建瀏覽器不顯示', () => {
    expect(
      shouldShowInstallPrompt({
        ...base,
        platform: 'unsupported',
        canInstall: false,
      }),
    ).toBe(false);
  });
});
