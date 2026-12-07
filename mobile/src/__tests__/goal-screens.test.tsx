import AsyncStorage from '@react-native-async-storage/async-storage';
import { screen, userEvent } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';

import type { Goal, PlannedSession } from '@/api/types';
import GoalCalendarScreen from '@/app/(tabs)/plans/goal-calendar';
import GoalEditorScreen from '@/app/(tabs)/plans/goal';
import GoalPreviewScreen from '@/app/(tabs)/plans/goal-preview';
import { mockAlerts, mockServer, renderInApp, selectPlan, setNow, type Request } from '@/test-utils';

const TODAY = '2026-10-18'; // A Sunday.

const marathon: Goal = {
  id: 3,
  name: 'Spring Marathon',
  race_date: '2027-04-11',
  start_date: '2026-10-12',
  run_m: 42195,
  weekdays: ['tuesday', 'thursday', 'sunday'],
  long_day: 'sunday',
  active: true,
};

beforeEach(async () => {
  jest.clearAllMocks();
  setNow(`${TODAY}T09:00:00+02:00`);
  await AsyncStorage.clear();
  await selectPlan(null);
});
afterEach(() => jest.useRealTimers());

describe('goal editor', () => {
  const editing = (id: string) => jest.mocked(useLocalSearchParams).mockReturnValue({ id });

  /** The goal the editor opened the preview with. */
  const previewed = () => {
    expect(router.push).toHaveBeenCalledWith({ pathname: '/plans/goal-preview', params: { goal: expect.any(String) } });
    const [href] = jest.mocked(router.push).mock.calls.at(-1)!;
    return JSON.parse((href as unknown as { params: { goal: string } }).params.goal);
  };

  test('a preset and a race date open the preview of the plan, saving nothing', async () => {
    editing('new');
    const requests = mockServer({});
    const user = userEvent.setup();
    await renderInApp(<GoalEditorScreen />);
    await user.press(screen.getByRole('button', { name: 'Half triathlon' }));
    expect(screen.getByLabelText('Swim (m)')).toHaveDisplayValue('1900');
    expect(screen.getByLabelText('Bike (km)')).toHaveDisplayValue('90');
    await user.press(screen.getByRole('button', { name: '12 weeks' }));
    expect(screen.getByText('Sunday, 10 January 2027')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Preview plan' }));

    expect(previewed()).toEqual({
      name: 'Half triathlon',
      race_date: '2027-01-10',
      swim_m: 1900,
      bike_m: 90000,
      run_m: 21097,
      weekdays: ['tuesday', 'thursday', 'saturday', 'sunday'],
      double_days: [],
      long_day: 'sunday',
    });
    expect(requests).toHaveLength(0);
  });

  test('a triathlon picks days of two sessions among training days other than the long day', async () => {
    editing('new');
    mockServer({});
    const user = userEvent.setup();
    await renderInApp(<GoalEditorScreen />);
    // A race of one sport has no double days.
    await user.type(screen.getByLabelText('Run (km)'), '10');
    expect(screen.queryByText('Two sessions on')).not.toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Half triathlon' }));
    await user.press(screen.getByRole('button', { name: '12 weeks' }));
    expect(screen.queryByRole('button', { name: 'Two sessions on Sunday' })).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Two sessions on Monday' })).not.toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Two sessions on Tuesday' }));
    await user.press(screen.getByRole('button', { name: 'Two sessions on Saturday' }));
    // A day no longer trained on is dropped.
    await user.press(screen.getAllByRole('button', { name: 'Sat' })[0]);
    await user.press(screen.getByRole('button', { name: 'Preview plan' }));
    expect(previewed()).toMatchObject({
      weekdays: ['tuesday', 'thursday', 'sunday'],
      double_days: ['tuesday'],
      long_day: 'sunday',
    });
  });

  test.each([
    [{}, 'Set at least one distance.'],
    [{ run: '-5' }, 'Distances must be positive numbers.'],
    [{ run: '10', date: '18/10/2027' }, 'Set the race date as YYYY-MM-DD.'],
    [{ run: '10', date: TODAY }, 'The race must be after today.'],
  ])('an invalid goal isn’t sent: %j', async (input: { run?: string; date?: string }, error) => {
    editing('new');
    const requests = mockServer({});
    const alerts = mockAlerts();
    const user = userEvent.setup();
    await renderInApp(<GoalEditorScreen />);
    if (input.run) await user.type(screen.getByLabelText('Run (km)'), input.run);
    if (input.date) await user.type(screen.getByPlaceholderText('YYYY-MM-DD'), input.date);
    await user.press(screen.getByRole('button', { name: 'Preview plan' }));
    expect(alerts.latest()).toMatchObject({ title: "Can't save goal", message: error });
    expect(requests).toHaveLength(0);
    expect(router.push).not.toHaveBeenCalled();
  });

  test('the long day moves to a training day when its day is dropped', async () => {
    editing('new');
    mockServer({});
    const user = userEvent.setup();
    await renderInApp(<GoalEditorScreen />);
    await user.type(screen.getByLabelText('Run (km)'), '10');
    await user.press(screen.getByRole('button', { name: '8 weeks' }));
    await user.press(screen.getAllByRole('button', { name: 'Sun' })[0]);
    await user.press(screen.getByRole('button', { name: 'Preview plan' }));
    expect(previewed()).toMatchObject({ weekdays: ['tuesday', 'thursday', 'saturday'], long_day: 'saturday' });
  });

  test('editing previews the changes to the goal', async () => {
    editing('3');
    mockServer({ 'GET /api/goals': [marathon] });
    const user = userEvent.setup();
    await renderInApp(<GoalEditorScreen />);
    expect(await screen.findByLabelText('Run (km)')).toHaveDisplayValue('42.195');
    await user.press(screen.getByRole('button', { name: 'Preview changes' }));
    expect(previewed()).toMatchObject({ id: 3, run_m: 42195 });
  });

  test('deleting returns to the plans list', async () => {
    editing('3');
    mockServer({ 'GET /api/goals': [marathon], 'DELETE /api/goals': { success: true } });
    const alerts = mockAlerts();
    const user = userEvent.setup();
    await renderInApp(<GoalEditorScreen />);
    await user.press(await screen.findByRole('button', { name: 'Delete goal' }));
    await alerts.press('Delete');
    expect(router.dismissTo).toHaveBeenCalledWith('/plans');
  });

  test('a goal that no longer exists says so', async () => {
    editing('8');
    mockServer({ 'GET /api/goals': [marathon] });
    await renderInApp(<GoalEditorScreen />);
    expect(await screen.findByText('Goal not found')).toBeOnTheScreen();
  });
});

describe('goal calendar', () => {
  const session = (id: number, date: string, description: string, met?: boolean): PlannedSession => ({
    id,
    goal_id: 3,
    date,
    activity: 'running',
    kind: 'easy',
    phase: 'base',
    intensity: 'easy',
    description,
    verdict:
      met === undefined
        ? undefined
        : { status: met ? 'met' : 'missed', checks: [{ name: 'Distance', actual: '8 km', target: '8 km', ok: !!met }] },
  });

  test('sessions are grouped by week, with this week marked and past weeks scored', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: '3' });
    mockServer({
      'GET /api/goals': [marathon],
      'GET /api/goals/sessions': [
        session(0, '2026-10-08', 'Easy run 5 km', true),
        session(1, '2026-10-13', 'Easy run 8 km', true),
        session(2, '2026-10-15', 'Easy run 6 km', false),
        session(3, '2026-10-18', 'Long run 14 km'),
        session(4, '2026-10-20', 'Easy run 8 km'),
      ],
    });
    const user = userEvent.setup();
    await renderInApp(<GoalCalendarScreen />);
    expect(await screen.findByText('Race day Sunday 11 April')).toBeOnTheScreen();
    expect(screen.getByText('Week 1 · Base')).toBeOnTheScreen();
    expect(screen.getByText('1 of 1 met')).toBeOnTheScreen();
    expect(screen.getByText('Week 2 · Base · this week')).toBeOnTheScreen();
    expect(screen.getByText('Week 3 · Base')).toBeOnTheScreen();
    // Only finished weeks are scored.
    expect(screen.queryByText('1 of 3 met')).not.toBeOnTheScreen();
    expect(screen.getByText('Sun 18')).toBeOnTheScreen();

    // Checks show once a session is opened.
    expect(screen.queryByText('✓ Distance 8 km (target 8 km)')).not.toBeOnTheScreen();
    await user.press(screen.getAllByText('🏃 Easy run 8 km')[0]);
    expect(screen.getByText('✓ Distance 8 km (target 8 km)')).toBeOnTheScreen();
  });
});

describe('goal preview', () => {
  const half = {
    name: 'Half',
    race_date: '2027-04-04',
    swim_m: 1900,
    bike_m: 90000,
    run_m: 21097,
    weekdays: ['monday', 'tuesday', 'thursday', 'saturday', 'sunday'],
    double_days: ['tuesday'],
    long_day: 'sunday',
  };
  const session = (
    id: number,
    date: string,
    activity: PlannedSession['activity'],
    description: string,
    time_of_day?: PlannedSession['time_of_day']
  ): PlannedSession => ({
    id,
    goal_id: 3,
    date,
    activity,
    kind: 'easy',
    phase: 'base',
    intensity: 'Z2',
    description,
    time_of_day,
  });
  const previewing = (goal: object) =>
    jest.mocked(useLocalSearchParams).mockReturnValue({ goal: JSON.stringify(goal) });

  test('an edit shows the weeks it changes, and applying saves it and opens the calendar', async () => {
    previewing({ ...half, id: 3 });
    const requests = mockServer({
      'POST /api/goals/preview': {
        warnings: ['Only 5 weeks to race day.'],
        weeks: [
          {
            monday: '2026-10-19',
            phase: 'base',
            before: 5,
            after: 6,
            added: [
              session(1, '2026-10-20', 'running', 'Long run 8 km · zone 2', 'morning'),
              session(2, '2026-10-20', 'swimming', 'Easy swim 600 m · zone 2', 'afternoon'),
            ],
            removed: [session(3, '2026-10-20', 'running', 'Long run 7 km · zone 2')],
          },
        ],
      },
      'PUT /api/goals': ({ body }: Request) => ({ goal: body, warnings: [] }),
    });
    const user = userEvent.setup();
    await renderInApp(<GoalPreviewScreen />);

    expect(await screen.findByText('⚠️ Only 5 weeks to race day.')).toBeOnTheScreen();
    const preview = requests.find((r) => r.path === '/api/goals/preview')!;
    expect(preview.query.get('date')).toBe(TODAY);
    expect(preview.body).toEqual({ ...half, id: 3 });
    expect(requests.some((r) => r.method === 'PUT')).toBe(false);

    expect(screen.getByText('Week of 19 Oct · Base')).toBeOnTheScreen();
    expect(screen.getByText('5 → 6 sessions')).toBeOnTheScreen();
    expect(screen.getByText('🏃 Morning · Long run 8 km · zone 2')).toBeOnTheScreen();
    expect(screen.getByText('🏊 Afternoon · Easy swim 600 m · zone 2')).toBeOnTheScreen();
    expect(screen.getByLabelText('Removed: Long run 7 km · zone 2')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Apply changes' }));
    const put = requests.find((r) => r.method === 'PUT')!;
    expect(put.body).toEqual({ ...half, id: 3 });
    expect(router.dismissTo).toHaveBeenCalledWith('/plans');
    expect(router.push).toHaveBeenCalledWith({ pathname: '/plans/goal-calendar', params: { id: 3 } });
  });

  test('a new goal shows its whole plan, created only once applied', async () => {
    previewing(half);
    const requests = mockServer({
      'POST /api/goals/preview': {
        warnings: [],
        weeks: [
          {
            monday: '2026-10-19',
            phase: 'base',
            before: 0,
            after: 1,
            added: [session(1, '2026-10-20', 'running', 'Easy run 5 km · zone 2')],
            removed: [],
          },
        ],
      },
      'POST /api/goals': ({ body }: Request) => ({ goal: { ...(body as object), id: 9 }, warnings: [] }),
    });
    const user = userEvent.setup();
    await renderInApp(<GoalPreviewScreen />);
    expect(await screen.findByText('1 session')).toBeOnTheScreen();
    expect(screen.getByText('🏃 Easy run 5 km · zone 2')).toBeOnTheScreen();
    expect(requests.filter((r) => r.path === '/api/goals')).toHaveLength(0);

    await user.press(screen.getByRole('button', { name: 'Create plan' }));
    expect(requests.find((r) => r.path === '/api/goals')?.body).toEqual(half);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/plans/goal-calendar', params: { id: 9 } });
  });

  test('an edit changing nothing says so; back returns to the editor', async () => {
    previewing({ ...half, id: 3 });
    mockServer({ 'POST /api/goals/preview': { warnings: [], weeks: [] } });
    const user = userEvent.setup();
    await renderInApp(<GoalPreviewScreen />);
    expect(await screen.findByText('Nothing in the plan changes.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.back).toHaveBeenCalled();
  });

  test('a failed save stays on the preview', async () => {
    previewing({ ...half, id: 3 });
    mockServer({
      'POST /api/goals/preview': { warnings: [], weeks: [] },
      'PUT /api/goals': () => {
        throw new Error('Database error');
      },
    });
    const alerts = mockAlerts();
    const user = userEvent.setup();
    await renderInApp(<GoalPreviewScreen />);
    await user.press(await screen.findByRole('button', { name: 'Apply changes' }));
    expect(alerts.latest()).toMatchObject({ title: "Couldn't save goal" });
    expect(router.push).not.toHaveBeenCalled();
  });
});
