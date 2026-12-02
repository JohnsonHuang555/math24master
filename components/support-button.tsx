'use client';

import { Heart } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { trackEvent } from '@/lib/analytics';
import { cn } from '@/lib/utils';

const SUPPORT_URL = 'https://portaly.cc/johnsonhuang/support';

type SupportButtonProps = {
  placement: 'footer' | 'daily_challenge_result';
  className?: string;
};

export function SupportButton({ placement, className }: SupportButtonProps) {
  const t = useTranslations('Support');
  const locale = useLocale();

  return (
    <a
      href={SUPPORT_URL}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() =>
        trackEvent('support_button_click', {
          placement,
          locale,
          destination: 'portaly',
        })
      }
      className={cn(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 py-2 text-sm font-bold text-ink transition-colors hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        className,
      )}
    >
      <Heart aria-hidden="true" className="h-4 w-4" />
      {t('button')}
    </a>
  );
}
