'use client';

import { Calculator, ChevronRight, HelpCircle, Layers3 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { type CtaName, trackCtaClick } from '@/lib/analytics';

const MORE_GAMES = [
  {
    cta: 'choose_mode',
    href: '/single-play',
    icon: Layers3,
    key: 'classic24',
  },
  {
    cta: 'quick_math',
    href: '/quick-math',
    icon: Calculator,
    key: 'quickMath',
  },
  {
    cta: 'guess_number',
    href: '/guess-number',
    icon: HelpCircle,
    key: 'guessNumber',
  },
] as const satisfies readonly {
  cta: CtaName;
  href: string;
  icon: unknown;
  key: string;
}[];

/**
 * A crawlable overview of the math games actually available on the site.
 * Keep the main 24-game hero and quick-play CTA intact.
 */
const MoreModesSection = () => {
  const t = useTranslations('Home.moreModes');

  return (
    <section
      className="px-4 pb-8 md:px-10 md:pb-12"
      aria-labelledby="home-more-games-title"
    >
      <div className="mx-auto max-w-4xl space-y-4 lg:max-w-[1040px]">
        <div className="space-y-1.5">
          <h2
            id="home-more-games-title"
            className="text-xl font-extrabold text-ink md:text-2xl"
          >
            {t('title')}
          </h2>
          <p className="max-w-3xl text-sm leading-relaxed text-ink-2 md:text-base">
            {t('intro')}
          </p>
        </div>
        <nav aria-label={t('title')} className="grid gap-3 sm:grid-cols-3">
          {MORE_GAMES.map(({ cta, href, icon: Icon, key }) => (
            <Link
              key={key}
              href={href}
              onClick={() => trackCtaClick('home_more_games', cta)}
              className="group flex min-h-28 flex-col gap-2 rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-primary/50 hover:bg-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <div className="flex items-center justify-between gap-2">
                <Icon aria-hidden className="h-6 w-6 text-primary-ink" />
                <ChevronRight
                  aria-hidden
                  className="h-4 w-4 text-ink-2 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                />
              </div>
              <h3 className="text-base font-bold text-ink">
                {t(`${key}.title`)}
              </h3>
              <p className="text-sm leading-relaxed text-ink-2">
                {t(`${key}.description`)}
              </p>
            </Link>
          ))}
        </nav>
      </div>
    </section>
  );
};

export default MoreModesSection;
