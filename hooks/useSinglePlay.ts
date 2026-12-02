import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useGameActions } from '@/hooks/useGameActions';
import { useServerErrorText } from '@/i18n/server-messages';
import { unlockAchievement } from '@/lib/achievement-manager';
import {
  ensureAchievementCollectionReady,
  recordAchievementEvent,
} from '@/lib/achievements/record';
import { trackGameComplete, trackGameStart } from '@/lib/analytics';
import {
  backCard,
  createInitialRoom,
  playCard,
  reselectCard,
  selectCard,
  skipHand,
  updateScore,
} from '@/lib/classic-single-play-engine';
import { playSound } from '@/lib/sound-manager';
import { HandResult, NumberCard, RoundResult } from '@/models/Player';
import { Difficulty, Room } from '@/models/Room';
import { Symbol } from '@/models/Symbol';
import { useAchievementStore } from '@/stores/achievement-store';
import { useStatsStore } from '@/stores/stats-store';

const useSinglePlay = (difficulty: Difficulty | null) => {
  const tHud = useTranslations('GameUI.hud');
  const tToast = useTranslations('GameUI.toast');
  // 引擎回傳錯誤代碼，在這裡翻成玩家的語言（見 docs/adr/0009）
  const errorText = useServerErrorText();
  // 答案是否正確
  const [checkAnswerCorrect, setCheckAnswerCorrect] = useState<boolean | null>(
    null,
  );

  const [roomInfo, setRoomInfo] = useState<Room>();
  // 上一手結算回饋（本手最高分、是否完美手）
  const [lastHandResult, setLastHandResult] = useState<HandResult | null>(null);
  // 上一手完整作答紀錄（含玩家算式與最佳解），供結算後查看用
  const [lastRoundResult, setLastRoundResult] = useState<RoundResult | null>(
    null,
  );
  const hasStartedRef = useRef(false);
  const achievementRunRef = useRef('');
  const achievementEventCounterRef = useRef(0);
  const roundStartedAtRef = useRef(0);

  const {
    selectedCardSymbols,
    selectedCardNumbers,
    isSymbolScoreAnimationFinished,
    onFinishedSymbolScoreAnimation,
    resetAnimations,
    handlePlayCardResponse,
    markTurnStart,
  } = useGameActions(
    roomInfo?.selectedCards,
    checkAnswerCorrect,
    setCheckAnswerCorrect,
  );

  const isLastRound = useMemo(
    () => roomInfo?.deck.length === 0,
    [roomInfo?.deck.length],
  );

  const isGameOver = useMemo(
    () => !!roomInfo?.isGameOver,
    [roomInfo?.isGameOver],
  );

  useEffect(() => {
    // 等待難度選定後才啟動
    if (!difficulty || hasStartedRef.current) return;
    hasStartedRef.current = true;
    achievementRunRef.current = crypto.randomUUID();
    roundStartedAtRef.current = Date.now();
    void ensureAchievementCollectionReady();

    setRoomInfo(createInitialRoom(difficulty));
    trackGameStart('classic');
  }, [difficulty]);

  useEffect(() => {
    if (isLastRound) {
      toast.warning(tHud('lastRound'));
    }
  }, [isLastRound, tHud]);

  useEffect(() => {
    if (isGameOver) {
      playSound('gameOverEnd');
      trackGameComplete('classic');
      useStatsStore.getState().incrementClassicPlays();
      void recordAchievementEvent({
        type: 'game_completed',
        eventId: `classic:${achievementRunRef.current}:completed`,
        mode: 'classic',
        skipped: useAchievementStore.getState().singleSkipCount !== 0,
      });
      // 成就：精準（本局未跳過）
      const skipCount = useAchievementStore.getState().singleSkipCount;
      if (skipCount === 0) {
        unlockAchievement('no_skip');
      }
      useAchievementStore.getState().resetSingleSession();
    }
  }, [isGameOver]);

  const onSelectCardOrSymbol = ({
    number,
    symbol,
  }: {
    number?: NumberCard;
    symbol?: Symbol;
  }) => {
    if (isGameOver || !roomInfo) return;

    playSound('select');
    const result = selectCard(roomInfo, number, symbol);
    if (result.success) {
      setRoomInfo(result.room);
    } else {
      toast.error(errorText(result.error));
    }
  };

  // 重選
  const onReselect = () => {
    if (isGameOver || !roomInfo) return;

    const result = reselectCard(roomInfo);
    if (result.success) {
      setRoomInfo(result.room);
    }
  };

  // 抽牌（目前經典模式 UI 未使用，保留介面相容）
  const onDrawCard = () => {
    if (isGameOver || checkAnswerCorrect !== null || !roomInfo) return;
  };

  // 跳過（換 4 張新牌）
  const onSkipHand = () => {
    if (isGameOver || !roomInfo) return;

    playSound('skip');
    void recordAchievementEvent({
      type: 'puzzle_failed',
      eventId: `classic:${achievementRunRef.current}:skip:${++achievementEventCounterRef.current}`,
      mode: 'classic',
    });
    roundStartedAtRef.current = Date.now();
    useAchievementStore.getState().incrementSkip();
    useStatsStore.getState().incrementClassicSkips();

    const result = skipHand(roomInfo);
    if (result.success) {
      setRoomInfo(result.room);
    } else {
      toast.error(errorText(result.error));
    }
  };

  // 出牌
  const onPlayCard = () => {
    if (isGameOver || !roomInfo) return;

    if (roomInfo.selectedCards.length === 0) {
      toast.warning(tToast('buildEquation'));
      return;
    }

    const result = playCard(roomInfo);
    if (result.success) {
      setRoomInfo(result.room);
      const eventId = `classic:${achievementRunRef.current}:answer:${++achievementEventCounterRef.current}`;
      if (result.isCorrect) {
        const operators = roomInfo.selectedCards
          .filter(
            card =>
              card.symbol &&
              [Symbol.Plus, Symbol.Minus, Symbol.Times, Symbol.Divide].includes(
                card.symbol,
              ),
          )
          .map(card => card.symbol as '+' | '-' | '*' | '/');
        void recordAchievementEvent({
          type: 'puzzle_solved',
          eventId,
          mode: 'classic',
          elapsedMs: Date.now() - roundStartedAtRef.current,
          operators,
        });
      } else {
        void recordAchievementEvent({
          type: 'puzzle_failed',
          eventId,
          mode: 'classic',
        });
      }
      handlePlayCardResponse(result.isCorrect);
    } else {
      toast.error(errorText(result.error));
    }
  };

  // 更新分數並抽牌
  const onUpdateScore = () => {
    if (isGameOver || !roomInfo) return;

    // 重置狀態
    setCheckAnswerCorrect(null);
    resetAnimations();

    const result = updateScore(roomInfo);
    if (result.success) {
      roundStartedAtRef.current = Date.now();
      setRoomInfo(result.room);
      if (result.handResult) {
        setLastHandResult(result.handResult);
      }
      if (result.roundResult) {
        setLastRoundResult(result.roundResult);
      }
    } else {
      toast.error(errorText(result.error));
    }
  };

  const onBack = () => {
    if (isGameOver || !roomInfo?.selectedCards.length) return;

    const result = backCard(roomInfo);
    if (result.success) {
      setRoomInfo(result.room);
    }
  };

  return {
    roomInfo,
    onPlayCard,
    onDrawCard,
    onSkipHand,
    onSelectCardOrSymbol,
    onReselect,
    checkAnswerCorrect,
    isSymbolScoreAnimationFinished,
    selectedCardSymbols,
    selectedCardNumbers,
    onUpdateScore,
    isGameOver,
    onFinishedSymbolScoreAnimation,
    onBack,
    isLastRound,
    lastHandResult,
    lastRoundResult,
  };
};

export default useSinglePlay;
