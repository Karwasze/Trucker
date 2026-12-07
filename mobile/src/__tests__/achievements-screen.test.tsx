import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, screen, userEvent } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';

import { AchievementsProvider, useAchievements } from '@/achievements/achievements-context';
import type { Achievement, LifetimeStats, PlayerLevel } from '@/api/types';
import AchievementsScreen from '@/app/(tabs)/achievements';
import { SERVER, mockServer, renderInApp, selectPlan, setNow } from '@/test-utils';

const fiveK = (earned: number): Achievement => ({
  id: 'pace-running-5000',
  category: 'pace',
  title: '5 km run',
  activity: 'running',
  distance_m: 5000,
  best: earned === 3 ? 1170 : 1440,
  tiers: [
    { target: 1800, earned_on: '2026-03-10', workout_id: 7 },
    { target: 1500, earned_on: '2026-03-10', workout_id: 7 },
    earned === 3 ? { target: 1200, earned_on: '2026-10-18', workout_id: 9 } : { target: 1200 },
  ],
});
const squat: Achievement = {
  id: 'strength-squat',
  category: 'strength',
  title: 'Squat',
  activity: 'Squat',
  best: 1.41,
  tiers: [
    { name: 'Novice', target: 1.25, earned_on: '2026-02-01', workout_id: 3 },
    { name: 'Intermediate', target: 1.5 },
  ],
};
const triathlon: Achievement = {
  id: 'triathlon',
  category: 'triathlon',
  title: 'Triathlon',
  tiers: [{ name: 'Sprint', target: 25750 }],
};

beforeEach(async () => {
  jest.clearAllMocks();
  setNow('2026-10-18T12:00:00+02:00');
  await AsyncStorage.clear();
  await selectPlan(null);
});
afterEach(() => jest.useRealTimers());

test('the Achievements screen lists badges by category with the tiers earned', async () => {
  mockServer({ 'GET /api/achievements': [fiveK(2), triathlon, squat] });
  const user = userEvent.setup();
  await renderInApp(<AchievementsScreen />);

  expect(await screen.findByText('3 of 6 badges earned')).toBeOnTheScreen();
  // In its card and up next.
  expect(screen.getAllByText('5 km run')).toHaveLength(2);
  expect(screen.getByText('Best 24:00')).toBeOnTheScreen();
  expect(screen.getByText('2/3')).toBeOnTheScreen();
  expect(screen.getByText('Under 20:00')).toBeOnTheScreen();
  expect(screen.getByText('Best 1.41× bodyweight')).toBeOnTheScreen();
  expect(screen.getByText('1.5× bodyweight')).toBeOnTheScreen();
  expect(screen.getByLabelText('Sprint, not earned yet')).toBeOnTheScreen();

  // An earned tier opens what earned it.
  await user.press(screen.getByRole('button', { name: 'Novice, earned Sun, 1 Feb 2026' }));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/history/[id]', params: { id: 3 } });
});

/** A screen that checks for new achievements, as saving a workout does. */
function Saver() {
  const { check } = useAchievements();
  return (
    <Pressable onPress={check}>
      <Text>Save</Text>
    </Pressable>
  );
}

test('newly earned tiers are celebrated once, but not those earned before the first check', async () => {
  let list = [fiveK(2), squat];
  const requests = mockServer({ 'GET /api/achievements': () => list });
  const user = userEvent.setup();
  await renderInApp(
    <AchievementsProvider>
      <Saver />
    </AchievementsProvider>
  );

  // The first check only remembers what was earned already.
  await act(async () => {});
  expect(requests.filter((r) => r.path === '/api/achievements')).toHaveLength(1);
  expect(screen.queryByText('Achievement unlocked')).toBeNull();
  expect(JSON.parse((await AsyncStorage.getItem(`trucker.achievements.seen:${SERVER}`))!)).toHaveLength(3);

  list = [fiveK(3), squat];
  await user.press(screen.getByText('Save'));
  expect(await screen.findByText('Achievement unlocked')).toBeOnTheScreen();
  expect(screen.getByText('5 km run')).toBeOnTheScreen();
  expect(screen.getByText('Under 20:00')).toBeOnTheScreen();
  // Not a React Native Modal: presenting one beside react-native-screens'
  // stacks left the Today screen black and empty once it closed.
  expect(JSON.stringify(screen.toJSON())).not.toContain('"type":"Modal"');

  await user.press(screen.getByText('See all achievements'));
  expect(router.navigate).toHaveBeenCalledWith('/achievements');
  expect(screen.queryByText('Achievement unlocked')).toBeNull();

  // Already celebrated.
  await user.press(screen.getByText('Save'));
  await act(async () => {});
  expect(screen.queryByText('Achievement unlocked')).toBeNull();
});

const level = (n: number, title = 'Long Hauler'): PlayerLevel => ({
  level: n,
  title,
  xp: 30000,
  level_xp: 28000,
  next_level_xp: 32000,
  sources: [
    { key: 'workouts', count: 150, xp: 21000 },
    { key: 'tiers', count: 9, xp: 6000 },
    { key: 'records', count: 18, xp: 2700 },
    { key: 'weeks', count: 1, xp: 300 },
  ],
});
const stats: LifetimeStats = {
  level: level(12),
  totals: {
    workouts: 150,
    lifting_workouts: 90,
    cardio_workouts: 60,
    active_days: 130,
    cardio_seconds: 180000,
    tonnage_kg: 412345,
    sets: 2400,
    reps: 15000,
    activities: [{ activity: 'running', workouts: 60, distance_m: 512000, seconds: 180000 }],
    first_date: '2025-01-06',
  },
  records: [
    { kind: 'lift', title: 'Squat', value: 140, date: '2026-09-01', workout_id: 3 },
    {
      kind: 'pace',
      title: '5 km run',
      activity: 'running',
      distance_m: 5000,
      value: 1440,
      date: '2026-03-10',
      workout_id: 7,
    },
    { kind: 'ftp', title: 'FTP', activity: 'cycling', value: 251, date: '2026-05-01' },
  ],
};

test('the pill switches between achievements and statistics under the level reached', async () => {
  mockServer({ 'GET /api/achievements': [fiveK(2), squat], 'GET /api/achievements/stats': stats });
  const user = userEvent.setup();
  await renderInApp(<AchievementsScreen />);

  expect(await screen.findByLabelText('Level 12, Long Hauler, 2,000 XP to level 13')).toBeOnTheScreen();
  expect(screen.getByRole('tab', { name: 'Achievements', selected: true })).toBeOnTheScreen();
  // The 5 km at 24:00 is 83% of the way to 20:00; the squat at 1.41× is 94% to 1.5×.
  expect(screen.getByText('Up next')).toBeOnTheScreen();
  expect(screen.getByLabelText('Squat, Intermediate, 94% there')).toBeOnTheScreen();
  expect(screen.getByLabelText('5 km run, Under 20:00, 83% there')).toBeOnTheScreen();
  expect(screen.getByText('Recently earned')).toBeOnTheScreen();
  expect(screen.getByText('5 km run · Under 25:00')).toBeOnTheScreen();

  await user.press(screen.getByRole('tab', { name: 'Statistics' }));
  expect(screen.getByRole('tab', { name: 'Statistics', selected: true })).toBeOnTheScreen();
  expect(screen.queryByText('Up next')).toBeNull();
  expect(screen.getByText('Since 6 Jan 2025')).toBeOnTheScreen();
  expect(screen.getByText('412 t')).toBeOnTheScreen();
  expect(screen.getByText('50 h')).toBeOnTheScreen();
  expect(screen.getByText('512 km')).toBeOnTheScreen();
  expect(screen.getByText('2,700 XP')).toBeOnTheScreen();
  expect(screen.getByLabelText('FTP, 251 W, 1 May 2026')).toBeOnTheScreen();

  await user.press(screen.getByRole('button', { name: 'Squat, 140 kg, 1 Sept 2026' }));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/history/[id]', params: { id: 3 } });
  await user.press(screen.getByRole('button', { name: '5 km run, 24:00, 10 Mar 2026' }));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/history/cardio/[id]', params: { id: 7 } });
});

test('a new level is celebrated, but not the level found by the first check', async () => {
  let reached = stats;
  mockServer({ 'GET /api/achievements': [squat], 'GET /api/achievements/stats': () => reached });
  const user = userEvent.setup();
  await renderInApp(
    <AchievementsProvider>
      <Saver />
    </AchievementsProvider>
  );
  await act(async () => {});
  expect(screen.queryByText('Level up!')).toBeNull();

  reached = { ...stats, level: level(13, 'Iron Hauler') };
  await user.press(screen.getByText('Save'));
  expect(await screen.findByText('Level up!')).toBeOnTheScreen();
  expect(screen.getByText('Level 13')).toBeOnTheScreen();
  expect(screen.getByText('Iron Hauler')).toBeOnTheScreen();
  await user.press(screen.getByText('Nice!'));
  expect(screen.queryByText('Level up!')).toBeNull();
});

test("badges a server update adds aren't celebrated for tiers earned before, only after", async () => {
  const sessions = (earned: number): Achievement => ({
    id: 'sessions',
    category: 'sessions',
    title: 'Workouts logged',
    best: earned * 40,
    tiers: [
      { target: 10, earned_on: '2026-01-10' },
      earned === 2 ? { target: 50, earned_on: '2026-10-18' } : { target: 50 },
    ],
  });
  // Seen before the update, which added the sessions badge.
  await AsyncStorage.setItem(`trucker.achievements.seen:${SERVER}`, JSON.stringify(['strength-squat:0']));
  let list = [squat, sessions(1)];
  mockServer({ 'GET /api/achievements': () => list });
  const user = userEvent.setup();
  await renderInApp(
    <AchievementsProvider>
      <Saver />
    </AchievementsProvider>
  );
  await act(async () => {});
  expect(screen.queryByText('Achievement unlocked')).toBeNull();

  list = [squat, sessions(2)];
  await user.press(screen.getByText('Save'));
  expect(await screen.findByText('Achievement unlocked')).toBeOnTheScreen();
  expect(screen.getByText('50 workouts')).toBeOnTheScreen();
});
