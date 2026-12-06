import { router } from 'expo-router';

import { localDate } from '@/api/client';
import type { BodyweightEntry } from '@/api/types';
import { LineChart } from '@/components/line-chart';
import { ThemedText } from '@/components/themed-text';
import { timespanStart, type Timespan } from '@/components/timespan';
import { Button, Card, Message, SectionLabel } from '@/components/ui';
import { ftpPoints, ftpTrend, wattsPerKgPoints, weightNear } from '@/cycling/ftp';
import { useQuery } from '@/hooks/use-query';
import { Tile, TileRow } from '@/progress/tile';
import { useSettings } from '@/settings/settings-context';
import { formatDate } from '@/workout/format';

const formatWkg = (v: number) => `${v.toFixed(2)} W/kg`;

/**
 * FTP over the timespan as entered in Settings, as steps at each retest,
 * and W/kg from the weigh-ins closest to each day. `bodyweight` is sorted
 * by date.
 */
export function FtpStats({ bodyweight, timespan }: { bodyweight: BodyweightEntry[]; timespan: Timespan }) {
  const { api, serverUrl } = useSettings();
  const history = useQuery(`ftp-history:${serverUrl}`, api.ftpHistory);
  const today = localDate();
  const from = timespanStart(timespan);

  if (!history.data) {
    return history.error ? (
      <>
        <SectionLabel>FTP</SectionLabel>
        <Message error={history.error} />
      </>
    ) : null;
  }
  const trend = ftpTrend(history.data, from, today);
  if (!trend) {
    return (
      <>
        <SectionLabel>FTP</SectionLabel>
        <Card>
          <ThemedText type="small" themeColor="textSecondary">
            Set your FTP in Settings to track it and your watts per kg here.
          </ThemedText>
          <Button title="Open Settings" variant="secondary" onPress={() => router.navigate('/settings')} />
        </Card>
      </>
    );
  }

  const ftp = ftpPoints(history.data, from, today);
  const wkg = wattsPerKgPoints(history.data, bodyweight, from, today);
  const weight = weightNear(bodyweight, today);
  const change = trend.end.watts - trend.start.watts;
  return (
    <>
      <SectionLabel>FTP</SectionLabel>
      <TileRow>
        <Tile label="FTP" value={`${trend.end.watts} W`} />
        <Tile
          label={`Since ${formatDate(trend.start.date, { month: 'short', day: 'numeric' })}`}
          value={`${change >= 0 ? '+' : ''}${change} W`}
        />
        <Tile label="W/kg" value={weight ? (trend.end.watts / weight).toFixed(2) : '–'} />
      </TileRow>
      <Card>
        <ThemedText type="smallBold">FTP</ThemedText>
        <LineChart points={ftp} from={ftp[0].date} to={today} unit="W" formatValue={(v) => `${Math.round(v)} W`} />
      </Card>
      <Card>
        <ThemedText type="smallBold">Watts per kg</ThemedText>
        {wkg.length === 0 ? (
          <Message>Needs weigh-ins from Apple Health.</Message>
        ) : (
          <LineChart points={wkg} from={wkg[0].date} to={today} unit="W/kg" formatValue={formatWkg} />
        )}
      </Card>
    </>
  );
}
