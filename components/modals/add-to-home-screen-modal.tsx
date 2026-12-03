'use client';

import { useState } from 'react';
import { Download, Share, Smartphone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { InstallPlatform } from '@/lib/pwa/install-prompt';

type AddToHomeScreenModalProps = {
  isOpen: boolean;
  /** 之後再說：關閉並進入冷卻期（按鈕、右上角關閉、點遮罩、Esc 都算） */
  onLater: () => void;
  onSkipForever: () => void;
  onInstallClick: () => void;
  isIOS: boolean;
  platform: InstallPlatform;
  /** 已收到瀏覽器的安裝事件；沒有時不顯示安裝按鈕 */
  canInstall: boolean;
};

export function AddToHomeScreenModal({
  isOpen,
  onLater,
  onSkipForever,
  onInstallClick,
  isIOS,
  platform,
  canInstall,
}: AddToHomeScreenModalProps) {
  const [dontRemind, setDontRemind] = useState(false);
  const t = useTranslations('AddToHomeScreen');
  const tCommon = useTranslations('Common');

  // 勾了「不再提醒」時，用任何方式關閉都算永不提醒
  const handleDismiss = () => (dontRemind ? onSkipForever() : onLater());

  const handleOpenChange = (open: boolean) => {
    if (!open) handleDismiss();
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[380px]">
        <DialogHeader>
          <div className="mb-2 flex items-center justify-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-100 dark:bg-teal-900/30">
              <Smartphone className="h-6 w-6 text-teal-600 dark:text-teal-400" />
            </div>
          </div>
          <DialogTitle className="text-center">{t('title')}</DialogTitle>
        </DialogHeader>

        {isIOS ? (
          <div className="space-y-2 text-sm">
            <p className="text-center text-muted-foreground">
              {t.rich('iosIntro', { br: () => <br /> })}
            </p>
            <div className="flex items-center gap-3 rounded-xl border-2 border-zinc-100 bg-zinc-50/80 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-800/40">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-teal-500 text-xs font-bold text-white">
                1
              </span>
              <span className="flex items-center gap-1.5 text-foreground">
                {t.rich(
                  platform === 'ios-other' ? 'iosStep1Other' : 'iosStep1',
                  {
                    icon: () => (
                      <Share className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    ),
                  },
                )}
              </span>
            </div>
            <div className="flex items-center gap-3 rounded-xl border-2 border-zinc-100 bg-zinc-50/80 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-800/40">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-teal-500 text-xs font-bold text-white">
                2
              </span>
              <span className="text-foreground">{t('iosStep2')}</span>
            </div>
            <div className="flex items-center gap-3 rounded-xl border-2 border-zinc-100 bg-zinc-50/80 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-800/40">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-teal-500 text-xs font-bold text-white">
                3
              </span>
              <span className="text-foreground">{t('iosStep3')}</span>
            </div>
          </div>
        ) : (
          <p className="text-center text-sm text-muted-foreground">
            {t('intro')}
          </p>
        )}

        <div className="flex items-center justify-center gap-2 pt-1">
          <Checkbox
            id="dont-remind-a2hs"
            checked={dontRemind}
            onCheckedChange={v => setDontRemind(!!v)}
          />
          <label
            htmlFor="dont-remind-a2hs"
            className="cursor-pointer text-sm text-muted-foreground select-none"
          >
            {tCommon('dontRemindAgain')}
          </label>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
          {!isIOS && canInstall && (
            <Button
              variant="tactile"
              className="w-full gap-1.5"
              onClick={onInstallClick}
            >
              <Download className="h-4 w-4" />
              {t('install')}
            </Button>
          )}
          <Button
            variant="outline"
            className="w-full text-muted-foreground"
            onClick={handleDismiss}
          >
            {isIOS ? t('gotIt') : t('later')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
