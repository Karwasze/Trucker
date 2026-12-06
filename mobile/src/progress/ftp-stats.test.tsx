import AsyncStorage from '@react-native-async-storage/async-storage';
import { screen } from '@testing-library/react-native';

import type { FTP } from '@/api/types';
import { TIMESPANS } from '@/components/timespan';
import { FtpStats } from '@/progress/ftp-stats';
import { mockServer, renderInApp, setNow } from '@/test-utils';

const ALL_TIME = TIMESPANS.find((t) => t.key === 'all')!;
const history: FTP[] = [
  { date: '2026-09-01', watts: 220 },
  { date: '2026-11-01', watts: 242 },
];

beforeEach(async () => {
  await AsyncStorage.clear();
  setNow('2026-12-06T10:00:00');
});

test('shows the FTP, its change over the timespan and W/kg', async () => {
  mockServer({ 'GET /api/ftp': history });
  await renderInApp(<FtpStats bodyweight={[{ date: '2026-12-01', weight: 77 }]} timespan={ALL_TIME} />);
  expect(await screen.findByText('+22 W')).toBeOnTheScreen();
  expect(screen.getByText('Since 1 Sept')).toBeOnTheScreen();
  expect(screen.getByText('3.14')).toBeOnTheScreen();
  // The FTP chart's readout shows today's FTP, as does the tile.
  expect(screen.getAllByText('242 W')).toHaveLength(2);
  expect(screen.getByText('3.14 W/kg')).toBeOnTheScreen();
});

test('W/kg needs weigh-ins', async () => {
  mockServer({ 'GET /api/ftp': history });
  await renderInApp(<FtpStats bodyweight={[]} timespan={ALL_TIME} />);
  expect(await screen.findByText('Needs weigh-ins from Apple Health.')).toBeOnTheScreen();
  expect(screen.getByText('–')).toBeOnTheScreen();
});

test('without an FTP it points to Settings', async () => {
  mockServer({ 'GET /api/ftp': [] });
  await renderInApp(<FtpStats bodyweight={[]} timespan={ALL_TIME} />);
  expect(await screen.findByText('Set your FTP in Settings to track it and your watts per kg here.')).toBeOnTheScreen();
});
