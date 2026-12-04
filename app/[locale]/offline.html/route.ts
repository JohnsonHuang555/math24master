import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { renderOfflinePage } from '@/lib/pwa/offline-page';

// 離線頁：/zh-TW/offline.html、/en/offline.html、/zh-CN/offline.html。
// Service Worker（public/sw.js）安裝時預先快取，斷網時代替頁面顯示。
// 路徑帶副檔名，proxy.ts 不會攔截或加上語系前綴。
export const dynamic = 'force-static';

export function generateStaticParams() {
  return routing.locales.map(locale => ({ locale }));
}

export async function GET(
  _request: Request,
  { params }: RouteContext<'/[locale]/offline.html'>,
) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    return new Response('Not Found', { status: 404 });
  }

  const t = await getTranslations({ locale, namespace: 'Offline' });
  const tMeta = await getTranslations({ locale, namespace: 'Metadata' });
  const html = renderOfflinePage(locale, {
    siteName: tMeta('siteName'),
    title: t('title'),
    networkRequired: t('networkRequired'),
    resume: t('resume'),
    retry: t('retry'),
    retrying: t('retrying'),
  });

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      // SW 安裝時用 cache: 'reload' 取得；這裡也不讓瀏覽器長期快取
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'X-Robots-Tag': 'noindex',
    },
  });
}
