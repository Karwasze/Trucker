import type { Achievement, AchievementTier, CardioActivity, PlayerLevel } from '@/api/types';
import { formatDistance, formatDuration, formatMetres } from '@/workout/format';

/** Medals for the tiers of an achievement, easiest first; longer ladders end in a trophy. */
const MEDALS = ['🥉', '🥈', '🥇', '🏆'];
export const medal = (tier: number) => MEDALS[Math.min(tier, MEDALS.length - 1)];

export const CATEGORY_NAMES: Record<Achievement['category'], string> = {
  pace: 'Pace',
  distance: 'Distance',
  triathlon: 'Triathlon',
  strength: 'Strength',
  volume: 'Volume',
  sessions: 'Sessions',
  diet: 'Diet',
};

/** Kilograms as tonnes, e.g. "12.5 t". */
export const formatTonnes = (kg: number) => `${Number((kg / 1000).toFixed(kg < 100000 ? 1 : 0))} t`;

/** Metres as whole (or tenths of) km, e.g. "4.2 km". */
const formatKm = (metres: number) => `${Number((metres / 1000).toFixed(metres < 100000 ? 1 : 0))} km`;

/** A race distance, in whole km (or metres for swims) where it is one. */
function roundDistance(metres: number, activity?: string) {
  if (activity === 'swimming') return formatMetres(metres);
  return `${Number((metres / 1000).toFixed(1))} km`;
}

/** What a tier asks for, e.g. "Under 25:00", "10 km" or "Intermediate". */
export function tierLabel(a: Achievement, tier: AchievementTier) {
  if (tier.name) return tier.name;
  switch (a.category) {
    case 'pace':
      return `Under ${formatDuration(tier.target)}`;
    case 'distance':
      return roundDistance(tier.target, a.activity);
    case 'volume':
      return a.activity ? formatKm(tier.target) : formatTonnes(tier.target);
    case 'sessions':
      return `${tier.target} workouts`;
    case 'diet':
      return `${tier.target} days in a row`;
    default:
      return String(tier.target);
  }
}

/** More on what a tier asks for, where the label doesn't say it all. */
export function tierDetail(a: Achievement, tier: AchievementTier) {
  return a.category === 'strength' ? `${tier.target}× bodyweight` : undefined;
}

/** The best result so far, e.g. "Best 24:00", or undefined before any. */
export function bestLabel(a: Achievement) {
  if (a.best === undefined) return undefined;
  switch (a.category) {
    case 'pace':
      return `Best ${formatDuration(a.best)}`;
    case 'distance':
      return `Longest ${formatDistance(a.best, a.activity as CardioActivity)}`;
    case 'strength':
      return `Best ${a.best}× bodyweight`;
    case 'volume':
      return a.activity ? `${formatKm(a.best)} so far` : `${formatTonnes(a.best)} lifted`;
    case 'sessions':
      return `${a.best} logged`;
    case 'diet':
      return `Longest ${a.best} ${a.best === 1 ? 'day' : 'days'}`;
    default:
      return undefined;
  }
}

/** How many tiers are earned; easier tiers are always earned first. */
export const earnedCount = (a: Achievement) => a.tiers.filter((t) => t.earned_on).length;

/** Identifies an earned tier across loads, to tell which ones are new. */
export const tierKey = (a: Achievement, tier: number) => `${a.id}:${tier}`;

/** The keys of every earned tier. */
export const earnedKeys = (list: Achievement[]) =>
  list.flatMap((a) => a.tiers.flatMap((t, i) => (t.earned_on ? [tierKey(a, i)] : [])));

/** Where to see what earned a tier: the workout, or the triathlon day. */
export function tierHref(a: Achievement, tier: AchievementTier) {
  if (!tier.earned_on) return undefined;
  if (a.category === 'triathlon') {
    return { pathname: '/history/triathlon/[date]', params: { date: tier.earned_on } } as const;
  }
  if (!tier.workout_id) return undefined;
  return a.category === 'strength' || (a.category === 'volume' && !a.activity)
    ? ({ pathname: '/history/[id]', params: { id: tier.workout_id } } as const)
    : ({ pathname: '/history/cardio/[id]', params: { id: tier.workout_id } } as const);
}

/** The index of the easiest tier still to earn, or undefined once all are. */
export function nextTier(a: Achievement) {
  const i = a.tiers.findIndex((t) => !t.earned_on);
  return i < 0 ? undefined : i;
}

/**
 * How close the best is to a tier, from 0 to 1: for pace the target time
 * over the best time, otherwise the best over the target. Undefined for
 * triathlons, which have no best.
 */
export function tierProgress(a: Achievement, tier: AchievementTier) {
  if (tier.earned_on) return 1;
  if (a.category === 'triathlon') return undefined;
  if (a.best === undefined || a.best <= 0) return 0;
  return Math.min(1, a.category === 'pace' ? tier.target / a.best : a.best / tier.target);
}

/** A tier of an achievement, with how close it is or when it was earned. */
export type TierRef = { achievement: Achievement; tier: number; progress: number };

/** The `count` next tiers closest to being earned, closest first. */
export function upNext(list: Achievement[], count: number): TierRef[] {
  return list
    .flatMap((achievement) => {
      const tier = nextTier(achievement);
      const progress = tier === undefined ? undefined : tierProgress(achievement, achievement.tiers[tier]);
      return tier !== undefined && progress ? [{ achievement, tier, progress }] : [];
    })
    .sort((a, b) => b.progress - a.progress)
    .slice(0, count);
}

/** The `count` tiers earned last, newest (and hardest) first. */
export function recentlyEarned(list: Achievement[], count: number): TierRef[] {
  return list
    .flatMap((achievement) =>
      achievement.tiers.flatMap((t, tier) => (t.earned_on ? [{ achievement, tier, progress: 1, on: t.earned_on }] : []))
    )
    .sort((a, b) => b.on.localeCompare(a.on) || b.tier - a.tier)
    .slice(0, count)
    .map(({ on: _, ...ref }) => ref);
}

/** How far through its level the XP is, from 0 to 1. */
export const levelProgress = (l: PlayerLevel) =>
  Math.min(1, Math.max(0, (l.xp - l.level_xp) / (l.next_level_xp - l.level_xp)));
