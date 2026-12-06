import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen } from '@testing-library/react-native';

import type { FTP } from '@/api/types';
import { FtpCard, parseWatts } from '@/settings/ftp-card';
import { mockServer, renderInApp, setNow, type Request } from '@/test-utils';

function server(initial: FTP | null) {
  let ftp = initial;
  return mockServer({
    'GET /api/ftp': () => ftp,
    'PUT /api/ftp': ({ body }: Request) => {
      ftp = body as FTP;
      return ftp;
    },
  });
}

beforeEach(async () => {
  await AsyncStorage.clear();
  setNow('2026-12-06T10:00:00');
});

test.each([
  ['', undefined],
  [' 245 ', 245],
  ['0', NaN],
  ['2500', NaN],
  ['245.5', NaN],
  ['abc', NaN],
])('parses %p as %p watts', (text, watts) => {
  expect(parseWatts(text)).toBe(watts);
});

test('saves the FTP as of today when the field is left', async () => {
  const requests = server(null);
  await renderInApp(<FtpCard />);
  const input = await screen.findByLabelText('FTP in watts');
  await fireEvent.changeText(input, '245');
  await fireEvent(input, 'blur');
  expect(requests.find((r) => r.method === 'PUT')?.body).toEqual({ date: '2026-12-06', watts: 245 });
  expect(await screen.findByDisplayValue('245')).toBeOnTheScreen();
});

test('sends nothing unchanged, invalid or empty', async () => {
  const requests = server({ date: '2026-11-01', watts: 240 });
  await renderInApp(<FtpCard />);
  const input = await screen.findByDisplayValue('240');
  await fireEvent(input, 'blur');
  await fireEvent.changeText(input, '24o');
  await fireEvent(input, 'blur');
  expect(screen.getByText('Enter your FTP in whole watts, up to 2000.')).toBeOnTheScreen();
  await fireEvent.changeText(input, '');
  await fireEvent(input, 'submitEditing');
  expect(requests.some((r) => r.method === 'PUT')).toBe(false);
});
