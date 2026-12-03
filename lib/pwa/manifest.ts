import type { MetadataRoute } from 'next';
import { DEFAULT_LOCALE, type Locale } from '@/i18n/locales';

/**
 * PWA manifest 的共用設定。顯示文字（name、description）由呼叫端從 messages 取得，
 * 這裡只放與語系無關的欄位與路徑規則。
 */

/** 安裝後的 App 身分。所有語系共用同一個 id，換語言不會變成另一個 App。
 *  舊版 manifest 沒寫 id，瀏覽器會用 start_url（"/"）當 id，所以這裡固定為 "/"，
 *  已安裝的玩家不會被當成新 App。 */
export const PWA_APP_ID = '/';

/** 整個網站都在 App 範圍內，切換語系（/en、/zh-CN）不會跳出獨立視窗 */
export const PWA_SCOPE = '/';

export const PWA_THEME_COLOR = '#0d9488';
export const PWA_BACKGROUND_COLOR = '#ffffff';

/** 各語系 manifest 的網址。zh-TW 沿用原本的 /manifest.json（next.config 的 rewrite） */
export function manifestPath(locale: Locale): string {
  return locale === DEFAULT_LOCALE
    ? '/manifest.json'
    : `/${locale}/manifest.json`;
}

/** 安裝後開啟的首頁，跟網站的 localePrefix: 'as-needed' 規則一致 */
export function pwaStartUrl(locale: Locale): string {
  return locale === DEFAULT_LOCALE ? '/' : `/${locale}`;
}

/** manifest 的 lang 欄位用 BCP 47 */
const MANIFEST_LANG: Record<Locale, string> = {
  'zh-TW': 'zh-TW',
  en: 'en',
  'zh-CN': 'zh-CN',
};

type ManifestText = {
  name: string;
  shortName: string;
  description: string;
};

export function buildManifest(
  locale: Locale,
  text: ManifestText,
): MetadataRoute.Manifest {
  return {
    id: PWA_APP_ID,
    name: text.name,
    short_name: text.shortName,
    description: text.description,
    lang: MANIFEST_LANG[locale],
    dir: 'ltr',
    start_url: pwaStartUrl(locale),
    scope: PWA_SCOPE,
    display: 'standalone',
    orientation: 'any',
    background_color: PWA_BACKGROUND_COLOR,
    theme_color: PWA_THEME_COLOR,
    categories: ['games', 'education'],
    icons: [
      { src: '/favicon.ico', sizes: '16x16 32x32', type: 'image/x-icon' },
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      {
        src: '/icons/icon-512-maskable.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}

export const MANIFEST_CONTENT_TYPE = 'application/manifest+json';
