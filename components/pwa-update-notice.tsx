'use client';

import { useSyncExternalStore } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { RefreshCw, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { shouldShowUpdateNotice } from '@/lib/pwa/sw-update';
import { useSwUpdateStore } from '@/stores/sw-update-store';

const persistApi = useSwUpdateStore.persist;

function usePersistHydrated() {
  return useSyncExternalStore(
    onChange => persistApi.onFinishHydration(onChange),
    () => persistApi.hasHydrated(),
    () => false,
  );
}

type PwaUpdateNoticeProps = {
  /** 首頁有其他 modal 開著時不顯示 */
  isBlocked?: boolean;
};

/**
 * 有新版 Service Worker 在等待時的小提示（只掛在首頁）。
 * 純告知：沒有「立即更新」，不會呼叫 skipWaiting，也不會重新載入頁面。
 * 新版要等所有使用舊版的分頁與 App 關閉後才會啟用；同一版本按過「知道了」就不再提示。
 */
export function PwaUpdateNotice({ isBlocked = false }: PwaUpdateNoticeProps) {
  const t = useTranslations('PwaUpdate');
  const reduceMotion = useReducedMotion();
  const hydrated = usePersistHydrated();
  const waitingVersion = useSwUpdateStore(s => s.waitingVersion);
  const dismissedVersion = useSwUpdateStore(s => s.dismissedVersion);
  const dismiss = useSwUpdateStore(s => s.dismiss);

  if (
    !shouldShowUpdateNotice({
      hydrated,
      waitingVersion,
      dismissedVersion,
      isBlocked,
    })
  ) {
    return null;
  }

  return (
    <motion.div
      role="status"
      aria-live="polite"
      data-testid="pwa-update-notice"
      initial={reduceMotion ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
    >
      <div className="flex w-full max-w-md items-start gap-3 rounded-2xl border border-line bg-surface p-3 pl-4 shadow-lg">
        <div
          aria-hidden
          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-tint text-primary-ink"
        >
          <RefreshCw className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-relaxed font-semibold text-ink">
            {t('message')}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-2">
            {t('hint')}
          </p>
          <Button
            type="button"
            variant="ghost"
            className="mt-1 -ml-3 h-11 px-3 font-bold text-primary-ink"
            onClick={dismiss}
          >
            {t('gotIt')}
          </Button>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-11 w-11 shrink-0 text-ink-2"
          aria-label={t('close')}
          onClick={dismiss}
        >
          <X className="h-5 w-5" />
        </Button>
      </div>
    </motion.div>
  );
}
