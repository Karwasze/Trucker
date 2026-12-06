import type { FTP } from '@/api/types';
import { ftpOn, ftpPoints, ftpTrend, racePower, wattsPerKgPoints, weightNear } from '@/cycling/ftp';

const history: FTP[] = [
  { date: '2026-09-01', watts: 220 },
  { date: '2026-10-15', watts: 240 },
];

test('the FTP in effect is the latest on or before the day', () => {
  expect(ftpOn(history, '2026-08-31')).toBeUndefined();
  expect(ftpOn(history, '2026-10-14')?.watts).toBe(220);
  expect(ftpOn(history, '2026-10-15')?.watts).toBe(240);
});

test('the weight near a day is the closest weigh-in, the earlier on a tie', () => {
  const weights = [
    { date: '2026-10-10', weight: 80 },
    { date: '2026-10-20', weight: 78 },
  ];
  expect(weightNear([], '2026-10-15')).toBeUndefined();
  expect(weightNear(weights, '2026-10-01')).toBe(80);
  expect(weightNear(weights, '2026-10-15')).toBe(80);
  expect(weightNear(weights, '2026-10-16')).toBe(78);
});

test('FTP steps at each change, from the start of the span to today', () => {
  expect(ftpPoints(history, '2026-10-01', '2026-11-01')).toEqual([
    { date: '2026-10-01', value: 220 },
    { date: '2026-10-14', value: 220 },
    { date: '2026-10-15', value: 240 },
    { date: '2026-11-01', value: 240 },
  ]);
  // All time, or a span starting earlier, begins at the first FTP.
  expect(ftpPoints(history, null, '2026-09-10')).toEqual([
    { date: '2026-09-01', value: 220 },
    { date: '2026-09-10', value: 220 },
  ]);
  expect(ftpPoints([], null, '2026-09-10')).toEqual([]);
});

test('W/kg is each day’s FTP over the closest weigh-in', () => {
  const weights = [
    { date: '2026-10-01', weight: 80 },
    { date: '2026-10-20', weight: 75 },
  ];
  expect(wattsPerKgPoints(history, weights, '2026-10-01', '2026-10-20')).toEqual([
    { date: '2026-10-01', value: 220 / 80 },
    // Closer to the weigh-in of the 20th than the 1st.
    { date: '2026-10-14', value: 220 / 75 },
    { date: '2026-10-15', value: 240 / 75 },
    { date: '2026-10-20', value: 240 / 75 },
  ]);
  expect(wattsPerKgPoints(history, [], null, '2026-10-20')).toEqual([]);
});

test('the trend runs from the FTP at the start of the span, or the first within it', () => {
  expect(ftpTrend(history, '2026-10-01', '2026-11-01')).toEqual({
    start: history[0],
    end: history[1],
    changePct: (240 / 220 - 1) * 100,
  });
  expect(ftpTrend(history, '2026-08-01', '2026-11-01')?.start).toBe(history[0]);
  expect(ftpTrend(history, null, '2026-11-01')?.start).toBe(history[0]);
  expect(ftpTrend(history, '2026-10-20', '2026-11-01')).toMatchObject({ start: history[1], changePct: 0 });
  expect(ftpTrend(history, null, '2026-08-01')).toBeNull();
});

test.each([
  [20_000, 211, 228],
  [40_000, 199, 211],
  [90_000, 180, 192],
  [180_000, 156, 173],
])('a %d m bike leg is raced at %d–%d W from 240 W', (bikeM, lowW, highW) => {
  expect(racePower(bikeM, 240)).toMatchObject({ lowW, highW });
});
