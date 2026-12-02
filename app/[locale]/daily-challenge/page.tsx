'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ChevronLeft,
  CircleX,
  Clock,
  Delete,
  Flame,
  LoaderCircle,
  RotateCcw,
  Share2,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ACTION_BUTTON_CLASS } from '@/components/areas/puzzle-play-area';
import { BackToHomeButton } from '@/components/back-to-home-button';
import { SolutionsPanel } from '@/components/daily/solutions-panel';
import { ExpressionBar } from '@/components/game/expression-bar';
import { GameDesktopBar } from '@/components/game/game-hud';
import { LeaveGameDialog } from '@/components/game/leave-game-dialog';
import { NumberCard } from '@/components/game/number-card';
import { ShareCardDialog } from '@/components/share/share-card-dialog';
import { SupportButton } from '@/components/support-button';
import Symbols from '@/components/symbols';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { useGameKeyboard } from '@/hooks/useGameKeyboard';
import { useGameResult } from '@/hooks/useGameResult';
import { useShareCard } from '@/hooks/useShareCard';
import { Link, useRouter } from '@/i18n/navigation';
import { unlockAchievement } from '@/lib/achievement-manager';
import {
  ensureAchievementCollectionReady,
  recordAchievementEvent,
} from '@/lib/achievements/record';
import {
  dailySourceFrom,
  trackGameComplete,
  trackGameStart,
} from '@/lib/analytics';
import {
  type FormulaItem,
  type Solution,
  calculateDailyScore,
  evaluateFormula,
  findAllSolutions,
  getDailyPuzzles,
  getDailyRecord,
  getDailyStatus,
  getTodayDateString,
  saveDailyRecord,
} from '@/lib/daily-seed';
import { msUntilNextTaipeiDay } from '@/lib/date';
import { renderDailyShareCard } from '@/lib/share-card/daily';
import { SHARE_SITE } from '@/lib/share-card/data';
import { playSound } from '@/lib/sound-manager';
import { cn } from '@/lib/utils';
import { SelectedCard } from '@/models/SelectedCard';
import { Symbol } from '@/models/Symbol';
import { useAchievementStore } from '@/stores/achievement-store';
import { useStatsStore } from '@/stores/stats-store';

const TOTAL_ROUNDS = 3;

/** 答錯的原因；存結構而不是文字，顯示時才依語系翻譯 */
type WrongReason =
  { kind: 'invalid' } | { kind: 'notTwentyFour'; value: number };

type GameState = 'idle' | 'playing' | 'completed';

/** 每日挑戰日是台灣日期（YYYY-MM-DD），以 UTC 解析避免玩家時區把日期往前推一天 */
function formatDailyDate(
  today: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
) {
  if (!today) return '';
  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: 'UTC',
  }).format(new Date(`${today}T00:00:00Z`));
}

export default function DailyChallengePage() {
  const locale = useLocale();
  const t = useTranslations('Daily');
  const tCommon = useTranslations('Common');
  const tHud = useTranslations('GameUI.hud');
  const tPuzzle = useTranslations('GameUI.puzzle');
  const tError = useTranslations('ServerError');
  const tHome = useTranslations('Home');
  const tSupport = useTranslations('Support');
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const incrementDailyChallenge = useStatsStore(s => s.incrementDailyChallenge);
  const [today, setToday] = useState('');
  const [puzzles, setPuzzles] = useState<number[][]>([]);
  const [gameState, setGameState] = useState<GameState>('idle');
  const [currentRound, setCurrentRound] = useState(0);
  const [formula, setFormula] = useState<FormulaItem[]>([]);
  const [usedCardIndices, setUsedCardIndices] = useState<Set<number>>(
    new Set(),
  );
  const [score, setScore] = useState<number | null>(null);
  const [streak, setStreak] = useState(0);
  const [solutionsPerPuzzle, setSolutionsPerPuzzle] = useState<Solution[][]>(
    [],
  );
  const [userFormulas, setUserFormulas] = useState<string[]>([]);
  // 本次遊玩各題得分（分享圖卡用）；重新整理後只剩總分，圖卡改顯示「答對」
  const [roundScores, setRoundScores] = useState<number[]>([]);
  // 答錯的原因；改動算式後清掉
  const [wrongReason, setWrongReason] = useState<WrongReason | null>(null);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const isSubmitting = useRef(false);
  const scoreSumRef = useRef(0);

  useEffect(() => {
    const currentDay = getTodayDateString();
    setToday(currentDay);
    const dailyPuzzles = getDailyPuzzles(TOTAL_ROUNDS);
    setPuzzles(dailyPuzzles);

    const existing = getDailyRecord(currentDay);
    if (existing?.done) {
      setGameState('completed');
      setScore(existing.score);
      setStreak(existing.streak);
      // defer solution computation to avoid blocking paint
      setTimeout(
        () => setSolutionsPerPuzzle(dailyPuzzles.map(p => findAllSolutions(p))),
        0,
      );
    } else {
      // 開始畫面顯示目前的連續天數（昨天有完成才算）
      setStreak(getDailyStatus(currentDay).streak);
    }
  }, []);

  const cards = puzzles[currentRound] ?? [];
  const isPlaying = gameState === 'playing';

  const updateFormula = (next: FormulaItem[]) => {
    setFormula(next);
    setWrongReason(null);
  };

  const startGame = () => {
    void ensureAchievementCollectionReady();
    setCurrentRound(0);
    updateFormula([]);
    setUsedCardIndices(new Set());
    scoreSumRef.current = 0;
    setUserFormulas([]);
    setRoundScores([]);
    setGameState('playing');
    // source：從首頁、快速試玩完成畫面或直接進來（?from=），用來看快速試玩導流到每日挑戰的比例
    trackGameStart('daily', {
      source: dailySourceFrom(
        new URLSearchParams(window.location.search).get('from'),
      ),
    });
  };

  const handleAddNumber = (index: number) => {
    if (!isPlaying) return;
    if (usedCardIndices.has(index)) {
      updateFormula(
        formula.filter(f => !(f.type === 'number' && f.cardIndex === index)),
      );
      setUsedCardIndices(prev => {
        const s = new Set(prev);
        s.delete(index);
        return s;
      });
    } else {
      playSound('select');
      updateFormula([
        ...formula,
        { type: 'number', value: cards[index], cardIndex: index },
      ]);
      setUsedCardIndices(prev => new Set([...prev, index]));
    }
  };

  const handleAddSymbol = (value: string) => {
    if (!isPlaying) return;
    playSound('select');
    updateFormula([...formula, { type: 'symbol', value }]);
  };

  const handleBack = () => {
    if (!isPlaying || formula.length === 0) return;
    const last = formula[formula.length - 1];
    updateFormula(formula.slice(0, -1));
    if (last.type === 'number') {
      setUsedCardIndices(prev => {
        const s = new Set(prev);
        s.delete(last.cardIndex);
        return s;
      });
    }
  };

  const handleClear = () => {
    if (!isPlaying) return;
    updateFormula([]);
    setUsedCardIndices(new Set());
  };

  const applyPenalty = (reason: WrongReason) => {
    playSound('wrong');
    void recordAchievementEvent({
      type: 'puzzle_failed',
      eventId: `daily:${today}:round:${currentRound}:wrong:${crypto.randomUUID()}`,
      mode: 'daily',
    });
    setWrongReason(reason);
  };

  const formulaDisplay = formula
    .map(f => {
      if (f.type === 'number') return f.value;
      if (f.value === '*') return '×';
      if (f.value === '/') return '÷';
      return f.value;
    })
    .join(' ');

  const handleSubmit = () => {
    if (!isPlaying || isSubmitting.current) return;
    isSubmitting.current = true;

    if (usedCardIndices.size !== 4) {
      toast.error(t('mustUseAll', { count: 4 }));
      isSubmitting.current = false;
      return;
    }

    const value = evaluateFormula(formula);
    if (value === null) {
      applyPenalty({ kind: 'invalid' });
      isSubmitting.current = false;
      return;
    }

    if (Math.abs(value - 24) >= 1e-6) {
      applyPenalty({
        kind: 'notTwentyFour',
        value: Math.round(value * 100) / 100,
      });
      isSubmitting.current = false;
      return;
    }

    // V2：當日每題只計算一次，避免重複提交或重新開局刷成就。
    void recordAchievementEvent({
      type: 'puzzle_solved',
      eventId: `daily:${today}:round:${currentRound}`,
      mode: 'daily',
      operators: formula
        .filter(
          item =>
            item.type === 'symbol' && ['+', '-', '*', '/'].includes(item.value),
        )
        .map(item => item.value as '+' | '-' | '*' | '/'),
    });

    // 本題答對
    const roundScore = calculateDailyScore(formula);
    scoreSumRef.current += roundScore;
    setRoundScores(prev => [...prev, roundScore]);
    setUserFormulas(prev => [...prev, formulaDisplay]);
    playSound('correct');

    const nextRound = currentRound + 1;
    if (nextRound < TOTAL_ROUNDS) {
      toast.success(t('roundDone', { round: currentRound + 1 }));
      setCurrentRound(nextRound);
      updateFormula([]);
      setUsedCardIndices(new Set());
      isSubmitting.current = false;
      return;
    }

    // 完成紀錄與收藏進度分開儲存；同日期再次提交不會增加成就次數。
    void recordAchievementEvent({
      type: 'daily_completed',
      eventId: `daily:${today}:complete`,
      date: today,
    });
    void recordAchievementEvent({
      type: 'game_completed',
      eventId: `daily:${today}:game-complete`,
      mode: 'daily',
    });

    // 全部完成
    const { streak: s } = saveDailyRecord(today, scoreSumRef.current, formula);
    setScore(scoreSumRef.current);
    setStreak(s);
    setGameState('completed');
    trackGameComplete('daily', { streak: s });
    unlockAchievement('daily_done');
    incrementDailyChallenge();
    useAchievementStore.getState().updateDailyStreak(s);
    if (s >= 7) unlockAchievement('daily_streak_7');
    setTimeout(
      () => setSolutionsPerPuzzle(puzzles.map(p => findAllSolutions(p))),
      0,
    );
  };

  // 只取數字（zh 的 day 格式會帶「日」字）
  const dayOfMonth = today ? Number(today.slice(8, 10)) : '';
  const shortDate = formatDailyDate(today, locale, {
    month: 'numeric',
    day: 'numeric',
  });

  const sharePreviewText = t('shareText', {
    date: shortDate,
    score: score ?? 0,
    streak,
  });

  // 每局結算一個新的 id：分享圖卡依它判斷能不能沿用已產生的圖
  const gameResult = useGameResult(gameState === 'completed');
  const renderShareCard = useCallback(
    () =>
      renderDailyShareCard({
        score: score ?? 0,
        streak,
        rounds: Array.from({ length: TOTAL_ROUNDS }, (_, i) => ({
          title: t('card.round', { round: i + 1 }),
          detail:
            roundScores[i] !== undefined
              ? t('card.roundScore', { score: roundScores[i] })
              : t('card.solved'),
        })),
        labels: {
          brand: tHome('logoAlt'),
          badge: t('card.badge', { date: shortDate }),
          scoreLabel: t('card.scoreLabel', { count: TOTAL_ROUNDS }),
          streak: t('streak', { count: streak }),
        },
        footer: {
          cta: t('card.cta'),
          site: SHARE_SITE,
          // 每日挑戰日（台灣日期），不是玩家當地日期
          date: formatDailyDate(today, locale, {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }),
        },
      }),
    // 圖卡內容在完成後固定；換局由 gameResult（resultId）觸發重畫
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gameResult, locale, score, streak, today, roundScores.length],
  );
  const shareCard = useShareCard({
    mode: 'daily',
    fileName: `math24-daily-${today}.png`,
    resultId: gameResult?.id ?? null,
    path: '/daily-challenge',
    render: renderShareCard,
  });

  useGameKeyboard(gameState === 'playing', {
    onDigit: index => {
      if (index < cards.length) handleAddNumber(index);
    },
    onSymbol: symbol => handleAddSymbol(symbol),
    onBackspace: handleBack,
    onEnter: handleSubmit,
    onEscape: () => setShowLeaveConfirm(true),
  });

  // ── 開始畫面 ──
  if (gameState === 'idle') {
    return (
      <div className="mx-auto flex h-full w-full max-w-md flex-col px-4 pt-2 pb-6">
        <header className="flex items-center">
          <BackToHomeButton />
        </header>
        <main className="flex flex-1 flex-col items-center justify-center gap-3.5 py-6 text-center">
          <div
            aria-hidden
            className="w-24 overflow-hidden rounded-[18px] border-2 border-line-strong bg-surface shadow-[0_5px_0_0_var(--line-strong)]"
          >
            <div className="flex h-6 items-center justify-center bg-primary text-xs font-extrabold text-primary-foreground">
              {formatDailyDate(today, locale, { month: 'short' })}
            </div>
            <div className="font-display text-[44px] leading-[64px] font-extrabold text-ink">
              {dayOfMonth}
            </div>
          </div>
          <h1 className="mt-2.5 text-[32px] font-black text-ink">
            {t('title')}
          </h1>
          <p className="text-[15px] leading-relaxed text-ink-2">
            {t('intro', { count: TOTAL_ROUNDS })}
          </p>
          {streak > 0 && (
            <span className="inline-flex h-8 items-center gap-[5px] rounded-full bg-amber-tint px-3 text-sm font-bold text-amber-ink">
              <Flame aria-hidden className="h-4 w-4" />
              {t('streak', { count: streak })}
            </span>
          )}
        </main>
        <div className="flex flex-col gap-3">
          <Button variant="tactile" className="w-full" onClick={startGame}>
            {t('start')}
          </Button>
        </div>
      </div>
    );
  }

  // ── 結算畫面 ──
  if (gameState === 'completed') {
    return (
      <div className="flex h-full flex-col overflow-y-auto">
        <GameDesktopBar
          className="hidden lg:flex"
          title={t('titleWithDate', { date: shortDate })}
          exitLabel={tCommon('home')}
          onExit={() => router.push('/')}
          center={<NextPuzzleCountdown />}
        />
        {/* 手機一欄；桌機左邊成績與分享、右邊各題解法 */}
        <div className="mx-auto flex w-full max-w-md flex-col gap-3.5 px-4 pt-2 pb-8 lg:grid lg:max-w-[1200px] lg:grid-cols-[440px_minmax(0,1fr)] lg:items-start lg:gap-6 lg:px-10 lg:py-7">
          <div className="flex flex-col gap-3.5 lg:rounded-[22px] lg:border lg:border-line lg:bg-surface lg:p-6">
            <header className="-mx-2 flex items-center gap-1 lg:hidden">
              <BackToHomeButton />
              <span className="text-sm font-bold text-ink-2">
                {t('titleWithDate', { date: shortDate })}
              </span>
            </header>

            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="flex flex-col items-center gap-1.5 pt-2.5 lg:gap-3.5 lg:pt-2"
            >
              <span className="text-[15px] font-bold text-ink-2">
                {t('todayTotal', { count: TOTAL_ROUNDS })}
              </span>
              <span className="font-display text-[88px] leading-[0.95] font-extrabold text-ink tabular-nums lg:text-[104px]">
                {score ?? 0}
              </span>
              <span className="inline-flex h-8 items-center gap-[5px] rounded-full bg-amber px-3 text-sm font-bold text-on-amber lg:h-[34px] lg:text-[15px]">
                <Flame aria-hidden className="h-4 w-4" />
                {t('streak', { count: streak })}
              </span>
            </motion.div>

            {/* 分享預覽 */}
            <pre className="rounded-2xl border border-dashed border-line-strong bg-sunken px-4 py-3.5 font-mono text-sm leading-[1.7] whitespace-pre-wrap text-ink lg:mt-2.5">
              {sharePreviewText}
            </pre>
            {/* 分享：產生圖卡後打開預覽，預覽裡可以分享圖片、複製文字或連結 */}
            <Button
              variant="tactileOutline"
              className={cn(
                'h-12 gap-2 text-[15px] lg:h-[52px]',
                shareCard.isGenerating &&
                  'border-primary bg-primary-tint text-primary-ink disabled:opacity-100',
              )}
              onClick={() => void shareCard.start()}
              disabled={shareCard.isGenerating || !shareCard.ready}
              aria-busy={shareCard.isGenerating}
              data-testid="share-result-button"
            >
              {shareCard.isGenerating ? (
                <LoaderCircle
                  aria-hidden
                  className="h-[18px] w-[18px] animate-spin motion-reduce:animate-none"
                />
              ) : (
                <Share2 aria-hidden className="h-[18px] w-[18px]" />
              )}
              {shareCard.isGenerating ? t('sharing') : t('share')}
            </Button>
            <ShareCardDialog
              open={shareCard.open}
              onOpenChange={shareCard.setOpen}
              mode="daily"
              file={shareCard.file}
              imageFailed={shareCard.imageFailed}
              shareTitle={t('shareTitle')}
              shareText={sharePreviewText}
              shareUrl={shareCard.shareUrl}
            />

            <section className="flex flex-col items-center gap-2 rounded-2xl border border-line bg-sunken px-4 py-4 text-center">
              <h2 className="text-base font-extrabold text-ink">
                {tSupport('title')}
              </h2>
              <p className="text-sm leading-relaxed text-ink-2">
                {tSupport('description')}
              </p>
              <SupportButton placement="daily_challenge_result" />
            </section>

            <div className="lg:hidden">
              <NextPuzzleCountdown />
            </div>

            <div className="flex gap-2.5 lg:mt-2 lg:gap-3">
              <Button variant="tactileOutline" className="flex-1 px-3" asChild>
                <Link href="/multiple-play">{t('challengeFriends')}</Link>
              </Button>
              <Button variant="tactile" className="flex-[1.2] px-3" asChild>
                <Link href="/single-play">{t('keepPracticing')}</Link>
              </Button>
            </div>
          </div>

          {/* 各題解法 */}
          {solutionsPerPuzzle.length > 0 && (
            <section className="mt-3 flex flex-col gap-3.5 lg:mt-0 lg:rounded-[22px] lg:border lg:border-line lg:bg-surface lg:p-6">
              <h2 className="text-xl font-extrabold text-ink">
                {t('solutionsTitle')}
              </h2>
              <div className="overflow-hidden rounded-[18px] border border-line bg-surface">
                {solutionsPerPuzzle.map((solutions, i) => (
                  <SolutionsPanel
                    key={i}
                    round={i + 1}
                    numbers={puzzles[i] ?? []}
                    solutions={solutions}
                    userFormula={userFormulas[i] ?? ''}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    );
  }

  // ── 遊戲中 ──
  const tokens: SelectedCard[] = formula.map(f =>
    f.type === 'number'
      ? { number: { id: String(f.cardIndex), value: f.value } }
      : { symbol: f.value as Symbol },
  );
  const numberOrder = new Map(
    formula
      .filter(f => f.type === 'number')
      .map((f, i) => [f.type === 'number' ? f.cardIndex : -1, i + 1] as const),
  );
  const isComplete = usedCardIndices.size === 4;
  const liveResult = formula.length > 0 ? evaluateFormula(formula) : null;
  const roundedResult =
    liveResult === null ? null : Math.round(liveResult * 1e9) / 1e9;
  const isReady =
    isComplete && roundedResult !== null && Math.abs(roundedResult - 24) < 1e-9;

  return (
    <div className="flex h-full flex-col">
      <GameDesktopBar
        className="hidden lg:flex"
        title={t('progressPlain', {
          current: currentRound + 1,
          total: TOTAL_ROUNDS,
        })}
        onExit={() => setShowLeaveConfirm(true)}
        escHint
      />
      <div className="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col px-3 pt-2.5 pb-6 sm:px-4 lg:max-w-[640px] lg:justify-center lg:gap-6 lg:p-6">
        <LeaveGameDialog
          open={showLeaveConfirm}
          onOpenChange={setShowLeaveConfirm}
          onLeave={() => router.push('/')}
        />
        <header className="flex items-center gap-1 lg:hidden">
          <Button
            variant="ghost"
            size="icon"
            className="h-11 w-11 shrink-0 text-ink"
            onClick={() => setShowLeaveConfirm(true)}
            aria-label={tHud('exit')}
          >
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <div className="flex flex-1 flex-col gap-1.5 px-1.5">
            <span className="text-[13px] font-bold text-ink-2">
              {t.rich('progress', {
                current: currentRound + 1,
                total: TOTAL_ROUNDS,
                n: chunks => (
                  <span className="font-display text-[15px] text-ink">
                    {chunks}
                  </span>
                ),
              })}
            </span>
            <div aria-hidden className="flex gap-1.5">
              {Array.from({ length: TOTAL_ROUNDS }, (_, i) => (
                <span
                  key={i}
                  className={cn(
                    'h-1.5 flex-1 rounded-full',
                    i < currentRound
                      ? 'bg-primary'
                      : i === currentRound
                        ? 'bg-primary/45'
                        : 'bg-line',
                  )}
                />
              ))}
            </div>
          </div>
          <span className="w-11" />
        </header>

        <div className="flex flex-1 items-start justify-center py-4 lg:flex-none lg:py-0">
          {wrongReason && (
            <motion.div
              key={JSON.stringify(wrongReason)}
              role="alert"
              initial={reduceMotion ? false : { opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex w-full items-center gap-3 rounded-2xl border-2 border-danger bg-danger-tint px-4 py-3.5"
            >
              <CircleX
                aria-hidden
                className="h-6 w-6 shrink-0 text-danger-ink"
              />
              <div className="flex flex-1 flex-col gap-0.5">
                <strong className="text-base text-danger-ink">
                  {wrongReason.kind === 'invalid'
                    ? tError('INVALID_EQUATION')
                    : t('notTwentyFour', { value: wrongReason.value })}
                </strong>
                <span className="text-[13px] text-ink">{t('fixHint')}</span>
              </div>
            </motion.div>
          )}
        </div>

        <div className="flex w-full flex-col gap-3 lg:items-center lg:gap-6">
          <div className="flex justify-center gap-2 pt-2 lg:gap-4 lg:pt-3">
            {cards.map((card, index) => {
              const order = numberOrder.get(index);
              return (
                <NumberCard
                  key={`${currentRound}-${index}`}
                  value={card}
                  state={order !== undefined ? 'selected' : 'idle'}
                  order={order}
                  shortcut={String(index + 1)}
                  onClick={() => handleAddNumber(index)}
                  data-testid="daily-card"
                  data-selected={order !== undefined}
                />
              );
            })}
          </div>

          <ExpressionBar
            tokens={tokens}
            result={roundedResult}
            isFinal={isComplete}
            placeholder={t('placeholder')}
          />

          <div className="flex justify-center gap-2">
            <Symbols
              showShortcuts
              onClick={symbol => handleAddSymbol(symbol)}
            />
          </div>

          <div className="flex w-full gap-2 lg:gap-3">
            <Button
              variant="outline"
              className={ACTION_BUTTON_CLASS}
              disabled={formula.length === 0}
              onClick={handleClear}
              aria-label={tPuzzle('clear')}
            >
              <RotateCcw className="h-5 w-5" />
              <span className="hidden lg:inline">{tPuzzle('clear')}</span>
            </Button>
            <Button
              variant="outline"
              className={ACTION_BUTTON_CLASS}
              disabled={formula.length === 0}
              onClick={handleBack}
              aria-label={tPuzzle('undo')}
            >
              <Delete className="h-5 w-5" />
              <span className="hidden lg:inline">{tPuzzle('undo')}</span>
              <Kbd>⌫</Kbd>
            </Button>
            <Button
              variant="tactile"
              className={cn(
                'min-w-0 flex-1 gap-2 lg:h-[60px] lg:rounded-2xl',
                isReady &&
                  'shadow-[0_5px_0_0_var(--primary-edge),0_0_0_4px_var(--primary-tint)]',
              )}
              disabled={formula.length === 0}
              onClick={handleSubmit}
            >
              {t('submit')}
              <Kbd>Enter</Kbd>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 距離台灣時間 00:00 換題的倒數，每秒更新 */
function NextPuzzleCountdown() {
  const t = useTranslations('Daily');
  const [ms, setMs] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setMs(msUntilNextTaipeiDay());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  if (ms === null) return null;
  const total = Math.floor(ms / 1000);
  const hh = String(Math.floor(total / 3600)).padStart(2, '0');
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');

  return (
    <p className="flex items-center justify-center gap-2 text-[13px] text-ink-2">
      <Clock aria-hidden className="h-4 w-4" />
      {t.rich('nextPuzzles', {
        time: `${hh}:${mm}:${ss}`,
        n: chunks => (
          <span className="font-display text-[15px] font-extrabold text-ink tabular-nums">
            {chunks}
          </span>
        ),
      })}
    </p>
  );
}
