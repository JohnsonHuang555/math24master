import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pageMetadata } from '@/i18n/seo';

type Locale = 'zh-TW' | 'en' | 'zh-CN';

const load = (locale: Locale) =>
  JSON.parse(
    readFileSync(
      path.resolve(process.cwd(), 'messages', `${locale}.json`),
      'utf8',
    ),
  ) as {
    Home: {
      moreModes: {
        title: string;
        intro: string;
        classic24: { title: string; description: string };
        quickMath: { title: string; description: string };
        guessNumber: { title: string; description: string };
      };
    };
    Metadata: {
      siteName: string;
      home: { title: string; description: string };
    };
  };

describe('homepage math games SEO', () => {
  it.each(['zh-TW', 'en', 'zh-CN'] as const)(
    '%s keeps the 24 Game visible while describing actual math modes',
    locale => {
      const messages = load(locale);
      expect(messages.Metadata.home.title).toMatch(/24/);
      expect(messages.Metadata.home.description).toMatch(/24/);
      expect(messages.Home.moreModes.title).toBeTruthy();
      expect(messages.Home.moreModes.intro.length).toBeGreaterThan(20);
      for (const key of ['classic24', 'quickMath', 'guessNumber'] as const) {
        expect(messages.Home.moreModes[key].title).toBeTruthy();
        expect(messages.Home.moreModes[key].description.length).toBeGreaterThan(
          10,
        );
      }
      const metadata = pageMetadata({
        locale,
        path: '/',
        title: messages.Metadata.home.title,
        description: messages.Metadata.home.description,
        siteName: messages.Metadata.siteName,
      });
      expect(metadata.title).toBe(messages.Metadata.home.title);
      expect(metadata.description).toBe(messages.Metadata.home.description);
      expect(metadata.alternates).toBeDefined();
      expect(metadata.openGraph).toMatchObject({
        title: messages.Metadata.home.title,
        description: messages.Metadata.home.description,
      });
    },
  );

  it('keeps the three distinct self-canonical home URLs', () => {
    for (const [locale, expected] of [
      ['zh-TW', 'https://math24master.com'],
      ['en', 'https://math24master.com/en'],
      ['zh-CN', 'https://math24master.com/zh-CN'],
    ] as const) {
      const m = load(locale);
      const metadata = pageMetadata({
        locale,
        path: '/',
        title: m.Metadata.home.title,
        description: m.Metadata.home.description,
        siteName: m.Metadata.siteName,
      });
      expect(metadata.alternates).toMatchObject({ canonical: expected });
      expect(metadata.openGraph).toMatchObject({ url: expected });
    }
  });
});
