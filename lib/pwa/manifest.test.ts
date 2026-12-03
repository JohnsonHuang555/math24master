import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '@/i18n/locales';
import en from '@/messages/en.json';
import zhCN from '@/messages/zh-CN.json';
import zhTW from '@/messages/zh-TW.json';
import {
  PWA_APP_ID,
  buildManifest,
  manifestPath,
  pwaStartUrl,
} from './manifest';

const MESSAGES = { 'zh-TW': zhTW, en, 'zh-CN': zhCN } as const;

function manifestFor(locale: (typeof SUPPORTED_LOCALES)[number]) {
  const m = MESSAGES[locale].Metadata;
  return buildManifest(locale, {
    name: m.siteName,
    shortName: m.pwa.shortName,
    description: m.pwa.description,
  });
}

/** 讀 PNG 的 IHDR 取得寬高 */
function pngSize(file: string) {
  const buf = readFileSync(path.join(process.cwd(), 'public', file));
  expect(buf.subarray(1, 4).toString('ascii')).toBe('PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe('PWA manifest', () => {
  it('zh-TW 沿用 /manifest.json，其他語系加前綴', () => {
    expect(manifestPath('zh-TW')).toBe('/manifest.json');
    expect(manifestPath('en')).toBe('/en/manifest.json');
    expect(manifestPath('zh-CN')).toBe('/zh-CN/manifest.json');
  });

  it('安裝後開啟的首頁跟 localePrefix: as-needed 一致', () => {
    expect(pwaStartUrl('zh-TW')).toBe('/');
    expect(pwaStartUrl('en')).toBe('/en');
    expect(pwaStartUrl('zh-CN')).toBe('/zh-CN');
  });

  it.each(SUPPORTED_LOCALES)(
    '%s：共用 id 與 scope，名稱與語言依語系',
    locale => {
      const m = manifestFor(locale);
      // id 固定為 "/"：跟舊版 manifest（沒寫 id、start_url 為 /）算出來的 id 相同
      expect(m.id).toBe(PWA_APP_ID);
      expect(m.id).toBe('/');
      expect(m.scope).toBe('/');
      expect(m.start_url).toBe(pwaStartUrl(locale));
      // start_url 必須在 scope 內
      expect(m.start_url!.startsWith(m.scope!)).toBe(true);
      expect(m.lang).toBe(locale);
      expect(m.display).toBe('standalone');
      expect(m.name).toBe(MESSAGES[locale].Metadata.siteName);
      expect(m.short_name).toBeTruthy();
      expect(m.short_name!.length).toBeLessThanOrEqual(12);
      expect(m.description).toBeTruthy();
    },
  );

  it('各語系名稱正確', () => {
    expect(manifestFor('zh-TW').name).toBe('24點大師');
    expect(manifestFor('en').name).toBe('Math24 Master');
    expect(manifestFor('zh-CN').name).toBe('24点大师');
  });

  it('圖示檔存在且尺寸符合宣告，並有 maskable 圖示', () => {
    const icons = manifestFor('zh-TW').icons!;
    const pngs = icons.filter(i => i.type === 'image/png');
    for (const icon of pngs) {
      const [w, h] = icon.sizes!.split('x').map(Number);
      expect(pngSize(icon.src)).toEqual({ width: w, height: h });
    }
    expect(pngs.some(i => i.sizes === '192x192' && !i.purpose)).toBe(true);
    expect(pngs.some(i => i.sizes === '512x512' && !i.purpose)).toBe(true);
    expect(pngs.some(i => i.purpose === 'maskable')).toBe(true);
  });
});
