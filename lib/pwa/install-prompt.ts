/**
 * 「加到主畫面」提示的判斷規則（純函式，方便測試）。
 * 只輸出代碼，不放顯示文字。
 */

/** 選「之後再說」或直接關掉提示後，多久內不再提示 */
export const INSTALL_PROMPT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * 目前瀏覽器能怎麼安裝：
 * - `native`：Android / 桌機 Chromium，可能會發出 beforeinstallprompt
 * - `ios-safari`：iOS / iPadOS 的 Safari，只能手動從分享選單加入
 * - `ios-other`：iOS 上的 Chrome、Edge、Firefox 等，也是從分享選單手動加入（iOS 16.4 起）
 * - `unsupported`：iOS App 內建瀏覽器（LINE、Facebook、Instagram 等），無法加到主畫面
 */
export type InstallPlatform =
  'native' | 'ios-safari' | 'ios-other' | 'unsupported';

const IOS_OTHER_BROWSER = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\//;
const IN_APP_BROWSER =
  /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|Twitter|LinkedInApp|GSA\//;

export function detectInstallPlatform(
  userAgent: string,
  maxTouchPoints = 0,
): InstallPlatform {
  const isIOS =
    /iPhone|iPad|iPod/.test(userAgent) ||
    // iPadOS 13 起預設回報桌機版 Safari 的 UA，只能用觸控點數分辨
    (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  if (!isIOS) return 'native';

  // App 內建瀏覽器沒有「加入主畫面」；它們多半也沒有 Safari/ 字樣
  if (IN_APP_BROWSER.test(userAgent) || !/Safari\//.test(userAgent)) {
    return 'unsupported';
  }
  return IOS_OTHER_BROWSER.test(userAgent) ? 'ios-other' : 'ios-safari';
}

export function isIOSPlatform(platform: InstallPlatform): boolean {
  return platform === 'ios-safari' || platform === 'ios-other';
}

export type InstallPromptState = {
  /** 兩個 persist store 都已讀回 localStorage，避免用預設值判斷而閃一下 */
  hydrated: boolean;
  /** 正在以獨立視窗（已安裝的 App）開啟 */
  isStandalone: boolean;
  /** 這個瀏覽器曾經觸發 appinstalled */
  installed: boolean;
  /** 玩家選了永不提醒 */
  skipForever: boolean;
  /** 冷卻到期的時間（ms），null 代表沒有冷卻 */
  snoozedUntil: number | null;
  /** 至少玩過一局 */
  hasPlayed: boolean;
  platform: InstallPlatform;
  /** 已收到 beforeinstallprompt，可以叫出原生安裝對話框 */
  canInstall: boolean;
  now: number;
};

export function shouldShowInstallPrompt(s: InstallPromptState): boolean {
  if (!s.hydrated) return false;
  if (s.isStandalone || s.installed || s.skipForever) return false;
  if (!s.hasPlayed) return false;
  if (s.snoozedUntil !== null && s.now < s.snoozedUntil) return false;
  if (isIOSPlatform(s.platform)) return true;
  // 非 iOS 只有收到安裝事件時才提示，避免顯示按了沒反應的按鈕
  return s.platform === 'native' && s.canInstall;
}
