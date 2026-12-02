/** Achievement Collection V2. Pure catalogue: no UI or persistence dependencies. */
export const TIERS = ['bronze', 'silver', 'gold', 'diamond'] as const;
export type AchievementTier = (typeof TIERS)[number];

export const ACHIEVEMENT_CATEGORIES = [
  'beginner',
  'skill',
  'dedication',
  'mastery',
  'special',
] as const;
export type AchievementCategory = (typeof ACHIEVEMENT_CATEGORIES)[number];

export const SINGLE_ACHIEVEMENTS = [
  { id: 'first_win', category: 'beginner' },
  { id: 'daily_done', category: 'beginner' },
  { id: 'challenge_first', category: 'beginner' },
  { id: 'first_classic', category: 'beginner' },
  { id: 'first_quick_math', category: 'beginner' },
  { id: 'first_match', category: 'beginner' },
  { id: 'speed_win', category: 'skill' },
  { id: 'all_ops', category: 'skill' },
  { id: 'all_multiply', category: 'skill' },
  { id: 'no_skip', category: 'skill' },
  { id: 'challenge_stage_10', category: 'mastery' },
  { id: 'consecutive_5', category: 'skill' },
  { id: 'quick_math_advanced', category: 'mastery' },
  { id: 'multi_mode_3', category: 'special' },
] as const;

export type SingleAchievementId = (typeof SINGLE_ACHIEVEMENTS)[number]['id'];

export const SERIES = {
  puzzle_master: {
    category: 'mastery',
    counter: 'solvedPuzzles',
    targets: [10, 50, 200, 1000],
  },
  daily_challenger: {
    category: 'dedication',
    counter: 'dailyCompletedDays',
    targets: [3, 10, 30, 100],
  },
  persistent_player: {
    category: 'dedication',
    counter: 'bestDailyStreak',
    targets: [3, 7, 14, 30],
  },
  mental_math_master: {
    category: 'mastery',
    counter: 'quickMathCompleted',
    targets: [5, 20, 50, 200],
  },
} as const;

export type SeriesId = keyof typeof SERIES;
export type SeriesAchievementId = `${SeriesId}_${AchievementTier}`;
export type CollectionAchievementId =
  | SingleAchievementId
  | SeriesAchievementId;

export type AchievementDefinition = {
  id: CollectionAchievementId;
  category: AchievementCategory;
  seriesId?: SeriesId;
  tier?: AchievementTier;
  progressTarget?: number;
};

export const COLLECTION_ACHIEVEMENTS: AchievementDefinition[] = [
  ...SINGLE_ACHIEVEMENTS.map(item => ({ ...item })),
  ...(
    Object.entries(SERIES) as Array<[SeriesId, (typeof SERIES)[SeriesId]]>
  ).flatMap(([seriesId, series]) =>
    TIERS.map((tier, index) => ({
      id: `${seriesId}_${tier}` as SeriesAchievementId,
      category: series.category,
      seriesId,
      tier,
      progressTarget: series.targets[index],
    })),
  ),
];

/** IDs excluded from V2 completion denominator remain visible in legacy history. */
export const LEGACY_ACHIEVEMENT_IDS = [
  'first_win',
  'daily_done',
  'normal_first',
  'challenge_first',
  'speed_win',
  'all_ops',
  'all_multiply',
  'no_skip',
  'consecutive_5',
  'total_score_100',
  'play_100',
  'normal_perfect',
  'challenge_stage_10',
  'daily_streak_7',
] as const;
export type LegacyAchievementId = (typeof LEGACY_ACHIEVEMENT_IDS)[number];

export const isCollectionAchievementId = (
  value: string,
): value is CollectionAchievementId =>
  COLLECTION_ACHIEVEMENTS.some(item => item.id === value);
