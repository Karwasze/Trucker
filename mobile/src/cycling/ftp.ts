import type { BodyweightEntry, FTP } from '@/api/types';
import { addDays, dayNumber } from '@/components/chart-scale';
import type { ChartPoint } from '@/components/line-chart';

/**
 * The share of FTP a race's bike leg is held at, by its distance: harder
 * the shorter it is, and for long ones easy enough to run well off.
 */
export const RACE_POWER: { upToM: number; low: number; high: number }[] = [
  { upToM: 25_000, low: 0.88, high: 0.95 },
  { upToM: 50_000, low: 0.83, high: 0.88 },
  { upToM: 100_000, low: 0.75, high: 0.8 },
  { upToM: Infinity, low: 0.65, high: 0.72 },
];

/** The FTP in effect on `date`: the latest set on or before it. `history` is oldest first. */
export function ftpOn(history: FTP[], date: string): FTP | undefined {
  return history.findLast((f) => f.date <= date);
}

/** The weigh-in closest to `date`, the earlier on a tie, or undefined without any. */
export function weightNear(weights: BodyweightEntry[], date: string): number | undefined {
  let best: BodyweightEntry | undefined;
  for (const w of weights) {
    const gap = Math.abs(dayNumber(w.date) - dayNumber(date));
    const bestGap = best ? Math.abs(dayNumber(best.date) - dayNumber(date)) : Infinity;
    if (gap < bestGap || (gap === bestGap && best && w.date < best.date)) best = w;
  }
  return best?.weight;
}

/**
 * The days to plot an FTP-based value on from `from` (null for since the
 * first FTP) to `to`: the start, each change and the day before it, so the
 * line steps rather than slopes between tests, `extra` days and `to`.
 * Days before the first FTP are left out.
 */
function plotDays(history: FTP[], from: string | null, to: string, extra: string[] = []) {
  const first = history[0]?.date;
  if (!first) return [];
  const start = from && from > first ? from : first;
  const days = new Set([start, to, ...extra]);
  for (const f of history) {
    days.add(f.date);
    days.add(addDays(f.date, -1));
  }
  return [...days].filter((d) => d >= start && d <= to).sort();
}

/** FTP (W) from `from` (null for since the first) to `to`, as steps. */
export function ftpPoints(history: FTP[], from: string | null, to: string): ChartPoint[] {
  return plotDays(history, from, to).map((date) => ({ date, value: ftpOn(history, date)!.watts }));
}

/** Watts per kg from `from` to `to`: the FTP of each day over the weigh-in closest to it. */
export function wattsPerKgPoints(
  history: FTP[],
  weights: BodyweightEntry[],
  from: string | null,
  to: string
): ChartPoint[] {
  if (weights.length === 0) return [];
  const days = plotDays(
    history,
    from,
    to,
    weights.map((w) => w.date)
  );
  return days.map((date) => ({ date, value: ftpOn(history, date)!.watts / weightNear(weights, date)! }));
}

/**
 * How the FTP changed from `from` (null for since the first) to `today`:
 * from the FTP in effect at the start, or the first set within the span.
 * Null without an FTP by today.
 */
export function ftpTrend(history: FTP[], from: string | null, today: string) {
  const end = ftpOn(history, today);
  if (!end) return null;
  const start = (from && ftpOn(history, from)) || history.find((f) => !from || f.date >= from)!;
  return { start, end, changePct: (end.watts / start.watts - 1) * 100 };
}

/** The watts to race a bike leg of `bikeM` metres at, from `ftp`. */
export function racePower(bikeM: number, ftp: number) {
  const { low, high } = RACE_POWER.find((r) => bikeM <= r.upToM)!;
  return { low, high, lowW: Math.round(low * ftp), highW: Math.round(high * ftp) };
}
