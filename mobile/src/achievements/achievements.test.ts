import type { Achievement } from '@/api/types';

import {
  bestLabel,
  earnedKeys,
  levelProgress,
  medal,
  nextTier,
  recentlyEarned,
  tierDetail,
  tierHref,
  tierLabel,
  tierProgress,
  upNext,
} from '@/achievements/achievements';

const fiveK: Achievement = {
  id: 'pace-running-5000',
  category: 'pace',
  title: '5 km run',
  activity: 'running',
  distance_m: 5000,
  best: 1440,
  tiers: [
    { target: 1800, earned_on: '2026-03-10', workout_id: 7 },
    { target: 1500, earned_on: '2026-03-10', workout_id: 7 },
    { target: 1200 },
  ],
};

describe('achievements', () => {
  it('labels tiers by what they ask for', () => {
    expect(fiveK.tiers.map((t) => tierLabel(fiveK, t))).toEqual(['Under 30:00', 'Under 25:00', 'Under 20:00']);
    const swim: Achievement = {
      id: 'distance-swimming',
      category: 'distance',
      title: 'Longest swim',
      activity: 'swimming',
      tiers: [{ target: 1500 }, { target: 3800, name: 'Ironman swim' }],
    };
    expect(swim.tiers.map((t) => tierLabel(swim, t))).toEqual(['1\u202F500 m', 'Ironman swim']);
    const run: Achievement = { ...swim, activity: 'running', tiers: [{ target: 10000 }] };
    expect(tierLabel(run, run.tiers[0])).toBe('10 km');
  });

  it('describes strength tiers relative to bodyweight', () => {
    const squat: Achievement = {
      id: 'strength-squat',
      category: 'strength',
      title: 'Squat',
      best: 1.41,
      tiers: [{ name: 'Novice', target: 1.25 }],
    };
    expect(tierLabel(squat, squat.tiers[0])).toBe('Novice');
    expect(tierDetail(squat, squat.tiers[0])).toBe('1.25× bodyweight');
    expect(bestLabel(squat)).toBe('Best 1.41× bodyweight');
  });

  it('shows the best result', () => {
    expect(bestLabel(fiveK)).toBe('Best 24:00');
    expect(bestLabel({ ...fiveK, best: undefined })).toBeUndefined();
  });

  it('keys earned tiers only', () => {
    expect(earnedKeys([fiveK])).toEqual(['pace-running-5000:0', 'pace-running-5000:1']);
  });

  it('ends long ladders in a trophy', () => {
    expect([0, 1, 2, 3, 4].map(medal)).toEqual(['🥉', '🥈', '🥇', '🏆', '🏆']);
  });

  it('links earned tiers to what earned them', () => {
    expect(tierHref(fiveK, fiveK.tiers[0])).toEqual({ pathname: '/history/cardio/[id]', params: { id: 7 } });
    expect(tierHref(fiveK, fiveK.tiers[2])).toBeUndefined();
    const tri: Achievement = {
      id: 'triathlon',
      category: 'triathlon',
      title: 'Triathlon',
      tiers: [{ name: 'Sprint', target: 25750, earned_on: '2026-06-07' }],
    };
    expect(tierHref(tri, tri.tiers[0])).toEqual({
      pathname: '/history/triathlon/[date]',
      params: { date: '2026-06-07' },
    });
  });

  it('labels volume, session and diet tiers', () => {
    expect(tierLabel(lifted, lifted.tiers[1])).toBe('100 t');
    expect(bestLabel(lifted)).toBe('12.5 t lifted');
    expect(tierLabel(swum, swum.tiers[0])).toBe('10 km');
    expect(bestLabel(swum)).toBe('4.2 km so far');
    expect(tierLabel(sessions, sessions.tiers[0])).toBe('10 workouts');
    expect(bestLabel(sessions)).toBe('42 logged');
    expect(tierLabel(diet, diet.tiers[0])).toBe('7 days in a row');
    expect(bestLabel(diet)).toBe('Longest 5 days');
  });

  it('measures how close the next tier is', () => {
    expect(nextTier(fiveK)).toBe(2);
    expect(nextTier({ ...fiveK, tiers: fiveK.tiers.slice(0, 2) })).toBeUndefined();
    // Pace: 20:00 against a best of 24:00.
    expect(tierProgress(fiveK, fiveK.tiers[2])).toBeCloseTo(1200 / 1440);
    expect(tierProgress(lifted, lifted.tiers[1])).toBe(0.125);
    expect(tierProgress(diet, diet.tiers[0])).toBeCloseTo(5 / 7);
    expect(tierProgress({ ...diet, best: undefined }, diet.tiers[0])).toBe(0);
    expect(tierProgress(tri, tri.tiers[0])).toBeUndefined();
  });

  it('picks the tiers closest to being earned', () => {
    expect(upNext([lifted, fiveK, diet, tri, sessions], 3).map((n) => [n.achievement.id, n.tier])).toEqual([
      // 42 of 50 workouts, 20:00 against 24:00, 5 of 7 days.
      ['sessions', 1],
      ['pace-running-5000', 2],
      ['diet-streak', 0],
    ]);
  });

  it('lists the tiers earned last, newest first', () => {
    expect(recentlyEarned([fiveK, lifted, sessions], 2).map((n) => [n.achievement.id, n.tier])).toEqual([
      ['volume-lifting', 0],
      ['sessions', 0],
    ]);
  });

  it('measures the way to the next level', () => {
    expect(levelProgress({ level: 2, title: '', xp: 875, level_xp: 500, next_level_xp: 1250, sources: [] })).toBe(0.5);
  });

  it('links volume tiers to the workout that reached them', () => {
    expect(tierHref(lifted, lifted.tiers[0])).toEqual({ pathname: '/history/[id]', params: { id: 4 } });
    const run: Achievement = {
      ...swum,
      activity: 'running',
      tiers: [{ target: 100000, earned_on: '2026-05-01', workout_id: 8 }],
    };
    expect(tierHref(run, run.tiers[0])).toEqual({ pathname: '/history/cardio/[id]', params: { id: 8 } });
    expect(tierHref(sessions, sessions.tiers[0])).toBeUndefined();
  });
});

const lifted: Achievement = {
  id: 'volume-lifting',
  category: 'volume',
  title: 'Weight lifted',
  best: 12500,
  tiers: [{ target: 10000, earned_on: '2026-09-01', workout_id: 4 }, { target: 100000 }],
};
const swum: Achievement = {
  id: 'volume-swimming',
  category: 'volume',
  title: 'Total swimming',
  activity: 'swimming',
  best: 4200,
  tiers: [{ target: 10000 }],
};
const sessions: Achievement = {
  id: 'sessions',
  category: 'sessions',
  title: 'Workouts logged',
  best: 42,
  tiers: [{ target: 10, earned_on: '2026-08-01' }, { target: 50 }],
};
const diet: Achievement = {
  id: 'diet-streak',
  category: 'diet',
  title: 'Diet streak',
  best: 5,
  tiers: [{ target: 7 }],
};
const tri: Achievement = { id: 'triathlon', category: 'triathlon', title: 'Triathlon', tiers: [{ target: 25750 }] };
