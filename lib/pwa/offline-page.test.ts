import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '@/i18n/locales';
import en from '@/messages/en.json';
import zhCN from '@/messages/zh-CN.json';
import zhTW from '@/messages/zh-TW.json';
import { offlinePagePath, renderOfflinePage } from './offline-page';

const MESSAGES = { 'zh-TW': zhTW, en, 'zh-CN': zhCN } as const;

function render(locale: (typeof SUPPORTED_LOCALES)[number]) {
  const m = MESSAGES[locale];
  return renderOfflinePage(locale, {
    siteName: m.Metadata.siteName,
    ...m.Offline,
  });
}

describe('離線頁', () => {
  it('網址依語系', () => {
    expect(offlinePagePath('zh-TW')).toBe('/zh-TW/offline.html');
    expect(offlinePagePath('en')).toBe('/en/offline.html');
    expect(offlinePagePath('zh-CN')).toBe('/zh-CN/offline.html');
  });

  it.each(SUPPORTED_LOCALES)('%s：包含四項提示與正確的 lang', locale => {
    const html = render(locale);
    const t = MESSAGES[locale].Offline;
    for (const text of [t.title, t.networkRequired, t.resume, t.retry]) {
      expect(html).toContain(text);
    }
    expect(html).toMatch(/<html lang="(zh-Hant-TW|en|zh-Hans-CN)">/);
    expect(html).toContain('<button type="button" id="retry"');
  });

  it('三語系文字確實不同', () => {
    expect(zhTW.Offline.title).toBe('目前沒有網路連線');
    expect(en.Offline.title).not.toBe(zhTW.Offline.title);
    expect(zhCN.Offline.title).toBe('目前没有网络连接');
  });

  it('完全獨立：不載入任何外部檔案（斷網時也能顯示）', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const html = render(locale);
      expect(html).not.toMatch(/<script[^>]+src=/);
      expect(html).not.toMatch(/<link[^>]+href=/);
      expect(html).not.toMatch(/<img/);
      expect(html).not.toMatch(/url\(/);
      expect(html).not.toContain('/_next/');
    }
  });

  it('文字會跳脫 HTML', () => {
    const html = renderOfflinePage('en', {
      siteName: '<b>x</b>',
      title: 'a & b',
      networkRequired: '"q"',
      resume: "it's",
      retry: 'go',
      retrying: '...',
    });
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).toContain('a &amp; b');
    expect(html).toContain('&quot;q&quot;');
    expect(html).toContain('it&#39;s');
  });
});
