import { router } from 'expo-router';

import type { BodyweightEntry, FTP, Goal } from '@/api/types';
import { dayNumber } from '@/components/chart-scale';
import { ThemedText } from '@/components/themed-text';
import { timespanStart, type Timespan } from '@/components/timespan';
import { Button, Card, SectionLabel } from '@/components/ui';
import { ftpOn, ftpTrend, racePower, weightNear } from '@/cycling/ftp';
import { useQuery } from '@/hooks/use-query';
import { useToday } from '@/hooks/use-today';
import { InsightSection, kg, num, plural, shortDate, type InsightSummary } from '@/insights/insight-section';
import { useSettings } from '@/settings/settings-context';

/** An FTP older than this many days is due a retest. */
export const FTP_RECHECK_DAYS = 6 * 7;

/** Days since the FTP in effect was set, as of `today`. */
export function ftpAgeDays(ftp: FTP, today: string) {
  return dayNumber(today) - dayNumber(ftp.date);
}

/**
 * How the FTP changed over the timespan from `from` (null for all time),
 * with W/kg from the weigh-in closest to today. `history` and `weights`
 * are oldest first.
 */
export function ftpTrendInsight(
  history: FTP[],
  weights: BodyweightEntry[],
  from: string | null,
  today: string
): InsightSummary | null {
  const trend = ftpTrend(history, from, today);
  if (!trend) return null;
  const { start, end, changePct } = trend;
  const weight = weightNear(weights, today);
  const perKg = weight ? `${num(end.watts / weight, 2)} W/kg at ${kg(weight)}` : null;
  if (start === end) {
    return {
      headline: `FTP ${end.watts} W, unchanged since ${shortDate(end.date)}`,
      body: 'Retest every 6 weeks or so to see training pay off.',
      details: perKg ? [perKg] : undefined,
    };
  }
  const pct = Math.round(changePct);
  return {
    headline:
      pct === 0
        ? `FTP steady since ${shortDate(start.date)}`
        : `FTP ${pct > 0 ? 'up' : 'down'} ${Math.abs(pct)}% since ${shortDate(start.date)}`,
    body: 'From the FTPs you entered after each retest.',
    details: [`${start.watts} → ${end.watts} W`, ...(perKg ? [perKg] : [])],
    tone: pct > 0 ? 'good' : pct < 0 ? 'warn' : undefined,
  };
}

/**
 * The power to race the goal's bike leg at, from the FTP in effect today;
 * null for a goal without a bike leg or past its race.
 */
export function racePowerInsight(goal: Goal | undefined, ftp: FTP, today: string): InsightSummary | null {
  if (!goal?.bike_m || goal.race_date < today) return null;
  const p = racePower(goal.bike_m, ftp.watts);
  const share = `${Math.round(p.low * 100)}–${Math.round(p.high * 100)}% of your ${ftp.watts} W FTP`;
  return {
    headline: `Race the ${num(goal.bike_m / 1000)} km bike at ${p.lowW}–${p.highW} W`,
    body: goal.run_m
      ? `${share}: as hard as you can go and still run well off the bike.`
      : `${share}: about what you can hold for a ride of this distance.`,
  };
}

/**
 * Cycling FTP on the Cardio page: how it changed over the timespan, the
 * power to race the active goal's bike leg at, and a reminder to retest
 * once it was set more than FTP_RECHECK_DAYS ago. Shows nothing without
 * an FTP.
 */
export function FtpInsights({ goal, timespan }: { goal?: Goal; timespan: Timespan }) {
  const { api, serverUrl } = useSettings();
  const { today } = useToday();
  const history = useQuery(`ftp-history:${serverUrl}`, api.ftpHistory);
  const weights = useQuery(`bodyweight:${serverUrl}`, api.listBodyweight);
  const ftp = history.data && ftpOn(history.data, today);
  if (!history.data || !ftp) return null;
  const sorted = [...(weights.data ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const trend = ftpTrendInsight(history.data, sorted, timespanStart(timespan), today);
  const race = racePowerInsight(goal, ftp, today);
  return (
    <>
      {trend && <InsightSection insight={{ key: 'ftp', title: 'Cycling FTP', summary: trend }} />}
      {ftpAgeDays(ftp, today) > FTP_RECHECK_DAYS && <RetestCard ftp={ftp} today={today} />}
      {race && <InsightSection insight={{ key: 'race-power', title: 'Race bike power', summary: race }} />}
    </>
  );
}

/** Asks for a retest, as training raises the FTP and ride targets then fall behind. */
function RetestCard({ ftp, today }: { ftp: FTP; today: string }) {
  const weeks = Math.floor(ftpAgeDays(ftp, today) / 7);
  return (
    <>
      <SectionLabel>FTP retest</SectionLabel>
      <Card>
        <ThemedText type="smallBold" themeColor="warning">
          Retest your FTP
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Your FTP of {ftp.watts} W was set {plural(weeks, 'week')} ago, on {shortDate(ftp.date)}. Training raises it,
          so retest and update it to keep ride targets in watts matching your fitness.
        </ThemedText>
        <Button title="Open Settings" variant="secondary" onPress={() => router.navigate('/settings')} />
      </Card>
    </>
  );
}
