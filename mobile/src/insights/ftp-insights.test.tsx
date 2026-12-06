import AsyncStorage from '@react-native-async-storage/async-storage';
import { screen, userEvent } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { FTP, Goal } from '@/api/types';
import { TIMESPANS } from '@/components/timespan';
import { FtpInsights, ftpAgeDays, ftpTrendInsight, FTP_RECHECK_DAYS, racePowerInsight } from '@/insights/ftp-insights';
import { mockServer, renderInApp, setNow } from '@/test-utils';

const ALL_TIME = TIMESPANS.find((t) => t.key === 'all')!;

const goal: Goal = {
  id: 1,
  name: 'Half',
  race_date: '2027-06-01',
  start_date: '2026-11-01',
  swim_m: 1900,
  bike_m: 90000,
  run_m: 21097,
  weekdays: ['monday'],
  long_day: 'monday',
  active: true,
};

beforeEach(async () => {
  await AsyncStorage.clear();
  setNow('2026-12-06T10:00:00');
});

test('an FTP is as old as the days since it was set', () => {
  expect(ftpAgeDays({ date: '2026-10-25', watts: 240 }, '2026-12-06')).toBe(42);
  expect(FTP_RECHECK_DAYS).toBe(42);
});

describe('the trend', () => {
  const history: FTP[] = [
    { date: '2026-09-01', watts: 220 },
    { date: '2026-11-01', watts: 242 },
  ];

  test('is the change since the FTP at the start of the timespan, with W/kg', () => {
    expect(ftpTrendInsight(history, [{ date: '2026-12-01', weight: 77 }], '2026-10-01', '2026-12-06')).toEqual({
      headline: 'FTP up 10% since 1 Sept',
      body: 'From the FTPs you entered after each retest.',
      details: ['220 → 242 W', '3.14 W/kg at 77 kg'],
      tone: 'good',
    });
  });

  test('says when it hasn’t changed in the timespan, and needs an FTP', () => {
    expect(ftpTrendInsight(history, [], '2026-11-15', '2026-12-06')).toMatchObject({
      headline: 'FTP 242 W, unchanged since 1 Nov',
      details: undefined,
    });
    expect(ftpTrendInsight([], [], null, '2026-12-06')).toBeNull();
  });
});

test('the race power is a share of FTP for the bike leg, to run off in a triathlon', () => {
  const ftp = { date: '2026-11-01', watts: 240 };
  expect(racePowerInsight(goal, ftp, '2026-12-06')).toEqual({
    headline: 'Race the 90 km bike at 180–192 W',
    body: '75–80% of your 240 W FTP: as hard as you can go and still run well off the bike.',
  });
  expect(racePowerInsight({ ...goal, swim_m: undefined, run_m: undefined }, ftp, '2026-12-06')).toMatchObject({
    body: '75–80% of your 240 W FTP: about what you can hold for a ride of this distance.',
  });
  expect(racePowerInsight({ ...goal, bike_m: undefined }, ftp, '2026-12-06')).toBeNull();
  expect(racePowerInsight({ ...goal, race_date: '2026-12-01' }, ftp, '2026-12-06')).toBeNull();
  expect(racePowerInsight(undefined, ftp, '2026-12-06')).toBeNull();
});

function server(history: FTP[]) {
  return mockServer({ 'GET /api/ftp': history, 'GET /api/bodyweight': [] });
}

test('shows nothing without an FTP', async () => {
  server([]);
  await renderInApp(<FtpInsights goal={goal} timespan={ALL_TIME} />);
  // Lets the FTP load before checking nothing showed.
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(screen.queryByText('Cycling FTP')).toBeNull();
});

test.each([
  ['set exactly 6 weeks ago', '2026-10-25'],
  ['recent', '2026-12-01'],
])('doesn’t ask to retest an FTP %s', async (_, date) => {
  server([{ date, watts: 240 }]);
  await renderInApp(<FtpInsights goal={goal} timespan={ALL_TIME} />);
  expect(await screen.findByText('Cycling FTP')).toBeOnTheScreen();
  expect(screen.getByText('Race the 90 km bike at 180–192 W')).toBeOnTheScreen();
  expect(screen.queryByText('Retest your FTP')).toBeNull();
});

test('asks to retest an FTP set more than 6 weeks ago, linking to Settings', async () => {
  server([{ date: '2026-10-18', watts: 240 }]);
  const user = userEvent.setup();
  await renderInApp(<FtpInsights timespan={ALL_TIME} />);
  expect(await screen.findByText('Retest your FTP')).toBeOnTheScreen();
  expect(screen.getByText(/240 W was set 7 weeks ago/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Open Settings' }));
  expect(router.navigate).toHaveBeenCalledWith('/settings');
});
