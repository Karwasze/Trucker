import AsyncStorage from '@react-native-async-storage/async-storage';
import { screen, userEvent, within } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';

import ProgressScreen from '@/app/(tabs)/stats/index';
import { healthBodyweight, isHealthAvailable } from '@/health/healthkit';
import { ProgressProvider } from '@/progress/progress-context';
import {
  allOfType,
  mockAlerts,
  mockServer,
  pickTimespan,
  renderInApp,
  selectOption,
  selectPlan,
  selectValue,
  setNow,
  timespanValue,
  type Request,
} from '@/test-utils';

jest.mock('@/health/healthkit', () => ({
  isHealthAvailable: jest.fn(() => true),
  connectHealth: jest.fn(async () => {}),
  healthBodyweight: jest.fn(async () => []),
}));

// The Progress layout provides the timespan.
const renderProgress = () =>
  renderInApp(
    <ProgressProvider>
      <ProgressScreen />
    </ProgressProvider>
  );

// Health state is cached per server, so each test connecting Health uses a server of its own.
let count = 0;
async function connectHealth() {
  const url = `http://progress-${++count}:8081`;
  await selectPlan(null, url);
  await AsyncStorage.setItem(`trucker.health:${url}`, JSON.stringify({ connectedAt: '2026-10-01T08:00:00.000Z' }));
}

function server({ exercises = ['Squat'], rides = true } = {}) {
  return mockServer({
    'GET /api/statistics': ({ query }: Request) =>
      query.get('exercise') === 'Squat'
        ? {
            exercises,
            data: [
              { date: '2026-10-16', estimated_1rm: 116.7, total_volume: 1000 },
              { date: '2026-10-09', estimated_1rm: 113.3, total_volume: 950 },
            ],
          }
        : { exercises, data: [] },
    'GET /api/cardio': rides
      ? [
          {
            id: 1,
            date: '2026-10-17',
            started_at: '2026-10-17T10:00:00+02:00',
            activity: 'cycling',
            duration_seconds: 8178,
            distance_m: 45200,
          },
        ]
      : [],
    'GET /api/bodyweight': [{ date: '2026-10-18', weight: 82.4 }],
    'PUT /api/bodyweight': ({ body }: Request) => body,
    'GET /api/ftp': [{ date: '2026-09-01', watts: 247 }],
  });
}

beforeEach(async () => {
  jest.clearAllMocks();
  jest.mocked(isHealthAvailable).mockReturnValue(true);
  jest.mocked(healthBodyweight).mockResolvedValue([]);
  setNow('2026-10-18T17:26:00+02:00');
  await AsyncStorage.clear();
  await selectPlan(null);
  jest.mocked(useLocalSearchParams).mockReturnValue({});
});
afterEach(() => jest.useRealTimers());

test('opens on the first exercise’s estimated 1RM, oldest to newest', async () => {
  server();
  await renderProgress();
  expect(await screen.findByText('Since 9 Oct')).toBeOnTheScreen();
  // The tile, and the PR the latest session set.
  expect(screen.getAllByText('+3.4 kg')).toHaveLength(2);
  expect(screen.getByText('Latest · Fri, 16 Oct 2026')).toBeOnTheScreen();
});

test('personal records list the sessions that beat every earlier one, within the timespan', async () => {
  mockServer({
    'GET /api/statistics': ({ query }: Request) =>
      query.get('exercise') === 'Squat'
        ? {
            exercises: ['Squat'],
            data: [
              { date: '2020-03-05', estimated_1rm: 100, total_volume: 1000 },
              { date: '2020-04-02', estimated_1rm: 120, total_volume: 1000 },
              { date: '2026-09-10', estimated_1rm: 110, total_volume: 1000 },
              { date: '2026-10-16', estimated_1rm: 122.5, total_volume: 1000 },
            ],
          }
        : { exercises: ['Squat'], data: [] },
    'GET /api/cardio': [],
  });
  await renderProgress();
  await screen.findByText('Personal records');
  await pickTimespan('All time');

  expect(screen.getByLabelText('PR on Fri, 16 Oct 2026: 122.5 kg, up 2.5 kg')).toBeOnTheScreen();
  expect(screen.getByLabelText('PR on Thu, 2 Apr 2020: 120.0 kg, up 20.0 kg')).toBeOnTheScreen();

  // The 2020 PR is outside the last month; the record it set still shows.
  await pickTimespan('1 month');
  expect(screen.getByLabelText('PR on Fri, 16 Oct 2026: 122.5 kg, up 2.5 kg')).toBeOnTheScreen();
  expect(screen.queryByLabelText(/PR on Thu, 2 Apr 2020/)).not.toBeOnTheScreen();
});

test('with no PR in the timespan it names the standing record', async () => {
  mockServer({
    'GET /api/statistics': ({ query }: Request) =>
      query.get('exercise') === 'Squat'
        ? {
            exercises: ['Squat'],
            data: [
              { date: '2020-03-05', estimated_1rm: 100, total_volume: 1000 },
              { date: '2020-04-02', estimated_1rm: 120, total_volume: 1000 },
              { date: '2026-10-16', estimated_1rm: 110, total_volume: 1000 },
            ],
          }
        : { exercises: ['Squat'], data: [] },
    'GET /api/cardio': [],
  });
  await renderProgress();
  await screen.findByText('Personal records');
  await pickTimespan('1 month');
  expect(screen.getByText('No PRs in the last 1 month. The record is 120.0 kg from 2 Apr 2020.')).toBeOnTheScreen();
});

test('with nothing lifted it falls back to bodyweight, which can’t be entered by hand', async () => {
  const requests = server({ exercises: [], rides: false });
  const user = userEvent.setup();
  await renderProgress();
  expect(await screen.findByText('Connect Apple Health in Settings to import your weigh-ins.')).toBeOnTheScreen();
  expect(screen.getAllByText('82.4 kg')[0]).toBeOnTheScreen();
  expect(screen.queryByLabelText("Today's bodyweight in kilograms")).toBeNull();
  expect(healthBodyweight).not.toHaveBeenCalled();
  expect(requests.some((r) => r.method === 'PUT')).toBe(false);
  await user.press(screen.getByRole('button', { name: 'Open Settings' }));
  expect(router.navigate).toHaveBeenCalledWith('/settings');
});

test('without Apple Health, bodyweight is read-only', async () => {
  jest.mocked(isHealthAvailable).mockReturnValue(false);
  server({ exercises: [], rides: false });
  await renderProgress();
  expect(await screen.findByText('Bodyweight is imported from Apple Health in the iPhone app.')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Sync from Apple Health' })).toBeNull();
});

test('with Health connected, opening bodyweight replaces the log with Health’s', async () => {
  await connectHealth();
  jest.mocked(healthBodyweight).mockResolvedValue([
    { date: '2026-10-11', weight: 83.1 },
    { date: '2026-10-17', weight: 82.2 },
  ]);
  const requests = server({ exercises: [], rides: false });
  await renderProgress();
  expect((await screen.findAllByText('82.2 kg'))[0]).toBeOnTheScreen();
  expect(screen.getByText('-0.9 kg')).toBeOnTheScreen();
  expect(requests.find((r) => r.method === 'PUT')?.body).toEqual([
    { date: '2026-10-11', weight: 83.1 },
    { date: '2026-10-17', weight: 82.2 },
  ]);
});

test('syncing pulls Health’s weigh-ins again, overwriting the log', async () => {
  await connectHealth();
  jest.mocked(healthBodyweight).mockResolvedValue([{ date: '2026-10-17', weight: 82.2 }]);
  const requests = server({ exercises: [], rides: false });
  const user = userEvent.setup();
  await renderProgress();
  expect((await screen.findAllByText('82.2 kg'))[0]).toBeOnTheScreen();

  jest.mocked(healthBodyweight).mockResolvedValue([
    { date: '2026-10-17', weight: 82.2 },
    { date: '2026-10-18', weight: 81.8 },
  ]);
  await user.press(screen.getByRole('button', { name: 'Sync from Apple Health' }));
  expect(requests.filter((r) => r.method === 'PUT').at(-1)?.body).toEqual([
    { date: '2026-10-17', weight: 82.2 },
    { date: '2026-10-18', weight: 81.8 },
  ]);
});

test('syncing with no weigh-ins in Health says so and keeps the log', async () => {
  await connectHealth();
  const requests = server({ exercises: [], rides: false });
  const alerts = mockAlerts();
  const user = userEvent.setup();
  await renderProgress();
  await user.press(await screen.findByRole('button', { name: 'Sync from Apple Health' }));
  expect(alerts.latest().title).toBe('No weigh-ins in Apple Health');
  expect(screen.getAllByText('82.4 kg')[0]).toBeOnTheScreen();
  expect(requests.some((r) => r.method === 'PUT')).toBe(false);
});

// Regression: the weekly distance readout named a Monday instead of the ride's week.
test('opened on cycling from elsewhere, the weekly distance names the ride’s week', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({ activity: 'cycling', span: '1y' });
  server();
  await renderProgress();
  expect(await screen.findByText('Latest · Week of 12 Oct – 18 Oct')).toBeOnTheScreen();
  expect(timespanValue()).toBe('1 year');
});

test('the cycling page shows the FTP and W/kg from the weigh-ins', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({ activity: 'cycling' });
  server();
  await renderProgress();
  expect(await screen.findByText('Watts per kg')).toBeOnTheScreen();
  // 247 W over the 82.4 kg weigh-in.
  expect(screen.getByText('3.00')).toBeOnTheScreen();
});

test('while Health is still reading, the stored log shows with a syncing note', async () => {
  await connectHealth();
  jest.mocked(healthBodyweight).mockReturnValue(new Promise(() => {}));
  const requests = server({ exercises: [], rides: false });
  await renderProgress();
  expect(await screen.findByText('Syncing with Apple Health…')).toBeOnTheScreen();
  expect(screen.getAllByText('82.4 kg')[0]).toBeOnTheScreen();
  expect(requests.some((r) => r.method === 'PUT')).toBe(false);
});

test('a failed Health sync keeps the stored log and says why', async () => {
  await connectHealth();
  jest.mocked(healthBodyweight).mockRejectedValue(new Error('Authorization not determined'));
  server({ exercises: [], rides: false });
  await renderProgress();
  expect(await screen.findByText('Couldn’t sync with Apple Health: Authorization not determined')).toBeOnTheScreen();
  expect(screen.getAllByText('82.4 kg')[0]).toBeOnTheScreen();
});

const pickCategory = (name: string) => userEvent.setup().press(screen.getByRole('tab', { name }));

describe('category buttons and series select', () => {
  test('open on Strength and its first lift', async () => {
    server({ exercises: ['Squat', 'Bench'] });
    await renderProgress();
    expect(await screen.findByText('Since 9 Oct')).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Strength', selected: true })).toBeOnTheScreen();
    expect(selectValue('Exercise')).toBe('Squat');
  });

  test('sit at the top of the page, under the title, with the timespan', async () => {
    server({ exercises: ['Squat', 'Bench'] });
    await renderProgress();
    await screen.findByText('Since 9 Oct');
    // One page, scrolling with its controls; nothing floats above the tab bar.
    const pages = allOfType('RCTScrollView');
    expect(pages).toHaveLength(1);
    expect(within(pages[0]).getByLabelText('Category')).toBeOnTheScreen();
    expect(within(pages[0]).getByRole('button', { name: 'Exercise' })).toBeOnTheScreen();
    expect(within(pages[0]).getByLabelText('Timespan')).toBeOnTheScreen();
    expect(screen.queryByRole('adjustable')).toBeNull();
  });

  test('picking a lift shows its chart', async () => {
    mockServer({
      'GET /api/statistics': ({ query }: Request) => ({
        exercises: ['Squat', 'Bench'],
        data:
          query.get('exercise') === 'Bench'
            ? [
                { date: '2026-10-02', estimated_1rm: 80, total_volume: 500 },
                { date: '2026-10-16', estimated_1rm: 85, total_volume: 600 },
              ]
            : query.get('exercise') === 'Squat'
              ? [{ date: '2026-10-09', estimated_1rm: 113.3, total_volume: 950 }]
              : [],
      }),
      'GET /api/cardio': [],
    });
    await renderProgress();
    await screen.findByText('Since 9 Oct');
    await selectOption('Exercise', 'Bench');
    expect(await screen.findByText('Since 2 Oct')).toBeOnTheScreen();
    expect(selectValue('Exercise')).toBe('Bench');
  });

  test('Tonnage sums every lift over the timespan, last in the Strength list', async () => {
    const requests = mockServer({
      'GET /api/statistics': ({ query }: Request) => ({
        exercises: ['Squat', 'Bench'],
        data:
          query.get('exercise') === 'Squat' ? [{ date: '2026-10-09', estimated_1rm: 113.3, total_volume: 950 }] : [],
      }),
      'GET /api/cardio': [],
      'GET /api/insights': {
        date: '2026-10-18',
        tonnage: {
          total: 12000,
          weekly: [
            { week: '2026-10-05', tonnage: 5000 },
            { week: '2026-10-12', tonnage: 7000 },
          ],
          by_exercise: [
            { exercise: 'Squat', tonnage: 9000 },
            { exercise: 'Bench', tonnage: 3000 },
          ],
        },
      },
    });
    await renderProgress();
    await screen.findByText('Since 9 Oct');
    await selectOption('Exercise', 'Tonnage · all lifts');
    expect(await screen.findByText('Weekly tonnage')).toBeOnTheScreen();
    expect(selectValue('Exercise')).toBe('Tonnage · all lifts');
    // Over the timespan, with no plan: tonnage doesn't depend on one.
    const insights = requests.find((r) => r.path === '/api/insights')!;
    expect(insights.query.get('from')).toBe('2026-09-18');
    expect(insights.query.get('plan_id')).toBeNull();
    expect(screen.getByText('Total')).toBeOnTheScreen();
    expect(screen.getByText('Best week (12 Oct)')).toBeOnTheScreen();
    expect(screen.getByText('By lift')).toBeOnTheScreen();
  });

  test('Cardio lists only cardio, opening on the latest activity', async () => {
    server();
    await renderProgress();
    await screen.findByText('Since 9 Oct');
    await pickCategory('Cardio');
    expect(selectValue('Activity')).toBe('Cycling');
    expect(screen.getByText('Weekly distance')).toBeOnTheScreen();
    expect(screen.queryByText('Since 9 Oct')).toBeNull();
  });

  // Regression: a spinner showed for a moment before the log, while it loaded.
  test('Bodyweight shows its log the moment it is picked', async () => {
    await connectHealth();
    jest.mocked(healthBodyweight).mockReturnValue(new Promise(() => {}));
    server();
    await renderProgress();
    await screen.findByText('Since 9 Oct');
    // Loaded with the screen: a fetch on picking it would never answer, leaving a spinner.
    const fetch = globalThis.fetch;
    globalThis.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) =>
      new URL(String(input)).pathname === '/api/bodyweight' ? new Promise<Response>(() => {}) : fetch(input, init)
    );
    await pickCategory('Bodyweight');
    expect(screen.getAllByText('82.4 kg')[0]).toBeOnTheScreen();
    expect(screen.queryByText('Syncing with Apple Health…')).toBeNull();
  });

  // Regression: a spinner flashed in the Sync button while the sync on opening read Health.
  test('the sync on opening Bodyweight shows no spinner, and a note only once it is slow', async () => {
    await connectHealth();
    jest.mocked(healthBodyweight).mockReturnValue(new Promise(() => {}));
    server();
    await renderProgress();
    await screen.findByText('Since 9 Oct');
    await pickCategory('Bodyweight');
    // Its title stands in for the spinner it would show.
    expect(screen.getByRole('button', { name: 'Sync from Apple Health' })).toBeOnTheScreen();
    expect(screen.queryByText('Syncing with Apple Health…')).toBeNull();
    expect(await screen.findByText('Syncing with Apple Health…')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sync from Apple Health' })).toBeOnTheScreen();
  });

  test('Bodyweight selects between bodyweight and diet adherence', async () => {
    server();
    await renderProgress();
    await screen.findByText('Since 9 Oct');
    await pickCategory('Bodyweight');
    expect(screen.getAllByText('82.4 kg')[0]).toBeOnTheScreen();
    expect(selectValue('Show')).toBe('Bodyweight');
    expect(screen.queryByRole('button', { name: 'Exercise' })).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Activity' })).not.toBeOnTheScreen();
  });

  test('diet adherence counts the days kept to in the timespan', async () => {
    const requests = mockServer({
      'GET /api/statistics': { exercises: ['Squat'], data: [] },
      'GET /api/cardio': [],
      'GET /api/bodyweight': [],
      'GET /api/diet': [
        { date: '2026-10-05', adhered: true },
        { date: '2026-10-06', adhered: false },
        { date: '2026-10-12', adhered: true },
        { date: '2026-10-13', adhered: true },
      ],
    });
    await renderProgress();
    await screen.findByRole('tab', { name: 'Bodyweight' });
    await pickCategory('Bodyweight');
    await screen.findByRole('button', { name: 'Show' });
    await selectOption('Show', 'Diet adherence');
    expect(await screen.findByText('Days kept per week')).toBeOnTheScreen();
    expect(screen.getByText('3')).toBeOnTheScreen();
    expect(screen.getByText('1')).toBeOnTheScreen();
    expect(screen.getByText('75%')).toBeOnTheScreen();
    const query = requests.find((r) => r.path === '/api/diet')!.query;
    expect([query.get('from'), query.get('to')]).toEqual(['2026-09-18', '2026-10-18']);
  });

  test('diet adherence with nothing logged says so', async () => {
    mockServer({
      'GET /api/statistics': { exercises: [], data: [] },
      'GET /api/cardio': [],
      'GET /api/bodyweight': [],
      'GET /api/diet': [],
    });
    await renderProgress();
    await screen.findByRole('button', { name: 'Show' });
    await selectOption('Show', 'Diet adherence');
    expect(await screen.findByText('No days logged in the last 1 month.')).toBeOnTheScreen();
  });

  test('the categories are Strength, Cardio, then Bodyweight', async () => {
    server();
    await renderProgress();
    await screen.findByText('Since 9 Oct');
    const tabs = within(screen.getByLabelText('Category')).getAllByRole('tab');
    expect(tabs.map((t) => t.props.accessibilityLabel)).toEqual(['Strength', 'Cardio', 'Bodyweight']);
    await pickCategory('Bodyweight');
    expect(screen.getByRole('tab', { name: 'Strength', selected: false })).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Bodyweight', selected: true })).toBeOnTheScreen();
  });

  test('each category comes back to the series picked in it', async () => {
    server({ exercises: ['Squat', 'Bench'] });
    await renderProgress();
    await screen.findByText('Since 9 Oct');
    await selectOption('Exercise', 'Bench');
    await pickCategory('Cardio');
    await pickCategory('Strength');
    expect(selectValue('Exercise')).toBe('Bench');
  });

  test('Cardio without workouts says how to get them', async () => {
    server({ rides: false });
    await renderProgress();
    await screen.findByText('Since 9 Oct');
    await pickCategory('Cardio');
    expect(
      screen.getByText('No cardio workouts yet. Connect Apple Health in Settings to import them.')
    ).toBeOnTheScreen();
  });

  test('with nothing lifted, it opens on cardio', async () => {
    server({ exercises: [] });
    await renderProgress();
    expect(await screen.findByText('Weekly distance')).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Cardio', selected: true })).toBeOnTheScreen();
  });

  test('the timespan starts at 1 month, shortest first', async () => {
    server();
    await renderProgress();
    await screen.findByText('Since 9 Oct');
    expect(timespanValue()).toBe('1 month');
    const options = within(screen.getByLabelText('Timespan')).getAllByRole('radio');
    expect(options.map((o) => o.props.accessibilityLabel)).toEqual([
      '1 month',
      '3 months',
      '6 months',
      '1 year',
      'All time',
    ]);
  });

  test('the timespan carries across categories', async () => {
    server();
    await renderProgress();
    await screen.findByText('Since 9 Oct');
    await pickTimespan('1 year');
    await pickCategory('Cardio');
    expect(timespanValue()).toBe('1 year');
  });
});
