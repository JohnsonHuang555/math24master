import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { MANIFEST_CONTENT_TYPE, buildManifest } from '@/lib/pwa/manifest';

// 各語系的 PWA manifest：/en/manifest.json、/zh-CN/manifest.json；
// zh-TW 由 next.config 把 /manifest.json rewrite 到這裡。
// 路徑帶副檔名，proxy.ts 的 matcher 不會攔截，也不會被加上語系前綴。
export const dynamic = 'force-static';

export function generateStaticParams() {
  return routing.locales.map(locale => ({ locale }));
}

export async function GET(
  _request: Request,
  { params }: RouteContext<'/[locale]/manifest.json'>,
) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    return new Response('Not Found', { status: 404 });
  }

  const t = await getTranslations({ locale, namespace: 'Metadata' });
  const manifest = buildManifest(locale, {
    name: t('siteName'),
    shortName: t('pwa.shortName'),
    description: t('pwa.description'),
  });

  return new Response(JSON.stringify(manifest), {
    headers: {
      'Content-Type': MANIFEST_CONTENT_TYPE,
      'Cache-Control': 'public, max-age=0, must-revalidate',
    },
  });
}
