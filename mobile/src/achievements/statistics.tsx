import { router, type Href } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { formatTonnes } from '@/achievements/achievements';
import type { CardioActivity, LifetimeStats, PersonalRecord, XPSource } from '@/api/types';
import { ThemedText } from '@/components/themed-text';
import { Card, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { Tile, TileRow } from '@/progress/tile';
import { ACTIVITY_ICONS, ACTIVITY_NAMES, formatDate, formatDistance, formatDuration, formatKg } from '@/workout/format';

const XP_SOURCES: Record<XPSource['key'], string> = {
  workouts: 'Workouts',
  tiers: 'Badge tiers',
  records: 'Personal records',
  weeks: 'Perfect plan weeks',
};

const RECORD_GROUPS: { kind: PersonalRecord['kind']; label: string }[] = [
  { kind: 'lift', label: 'Lifts · estimated 1RM' },
  { kind: 'pace', label: 'Fastest' },
  { kind: 'distance', label: 'Longest' },
  { kind: 'ftp', label: 'Power' },
];

/** Hours, with tenths under ten. */
const formatHours = (seconds: number) => `${Number((seconds / 3600).toFixed(seconds < 36000 ? 1 : 0))} h`;

const count = (n: number) => n.toLocaleString();

/** Lifetime totals, the XP they earned and the personal records wall. */
export function Statistics({ stats }: { stats: LifetimeStats }) {
  const { totals, records, level } = stats;
  if (totals.workouts === 0) {
    return (
      <ThemedText themeColor="textSecondary">Log a workout to start your statistics and earn your first XP.</ThemedText>
    );
  }
  return (
    <>
      <View style={styles.section}>
        <SectionLabel>Lifetime totals</SectionLabel>
        {totals.first_date && (
          <ThemedText type="small" themeColor="textSecondary">
            Since {formatDate(totals.first_date, { day: 'numeric', month: 'short', year: 'numeric' })}
          </ThemedText>
        )}
        <TileRow>
          <Tile label="Workouts" value={count(totals.workouts)} />
          <Tile label="Active days" value={count(totals.active_days)} />
        </TileRow>
        <TileRow>
          <Tile label="Weight lifted" value={formatTonnes(totals.tonnage_kg)} />
          <Tile label="Cardio time" value={formatHours(totals.cardio_seconds)} />
        </TileRow>
        <TileRow>
          <Tile label="Sets" value={count(totals.sets)} />
          <Tile label="Reps" value={count(totals.reps)} />
        </TileRow>
        {totals.activities.length > 0 && (
          <Card style={styles.card}>
            {totals.activities.map((a) => (
              <View key={a.activity} style={styles.row}>
                <ThemedText style={styles.icon}>{ACTIVITY_ICONS[a.activity]}</ThemedText>
                <View style={{ flex: 1 }}>
                  <ThemedText type="smallBold">{ACTIVITY_NAMES[a.activity]}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {count(a.workouts)} {a.workouts === 1 ? 'workout' : 'workouts'} · {formatHours(a.seconds)}
                  </ThemedText>
                </View>
                <ThemedText type="smallBold">{a.distance_m > 0 ? formatDistance(a.distance_m) : '—'}</ThemedText>
              </View>
            ))}
          </Card>
        )}
      </View>

      <View style={styles.section}>
        <SectionLabel>XP earned</SectionLabel>
        <Card style={styles.card}>
          {level.sources.map((s) => (
            <View key={s.key} style={styles.row}>
              <ThemedText type="small" style={{ flex: 1 }}>
                {XP_SOURCES[s.key]}{' '}
                <ThemedText type="small" themeColor="textSecondary">
                  ×{count(s.count)}
                </ThemedText>
              </ThemedText>
              <ThemedText type="smallBold">{count(s.xp)} XP</ThemedText>
            </View>
          ))}
        </Card>
      </View>

      {records.length > 0 && (
        <View style={styles.section}>
          <SectionLabel>Personal records</SectionLabel>
          {RECORD_GROUPS.map(({ kind, label }) => {
            const group = records.filter((r) => r.kind === kind);
            if (group.length === 0) return null;
            return (
              <Card key={kind} style={styles.card}>
                <ThemedText type="small" themeColor="textSecondary">
                  {label}
                </ThemedText>
                {group.map((r) => (
                  <RecordRow key={`${r.kind}:${r.title}`} record={r} />
                ))}
              </Card>
            );
          })}
        </View>
      )}
    </>
  );
}

/** A record's value in its unit. */
export function recordValue(r: PersonalRecord) {
  switch (r.kind) {
    case 'lift':
      return formatKg(r.value);
    case 'pace':
      return formatDuration(r.value);
    case 'distance':
      return formatDistance(r.value, r.activity as CardioActivity);
    case 'ftp':
      return `${Math.round(r.value)} W`;
  }
}

/** Where to see the workout that set a record. */
function recordHref(r: PersonalRecord): Href | undefined {
  if (!r.workout_id) return undefined;
  return r.kind === 'lift'
    ? { pathname: '/history/[id]', params: { id: r.workout_id } }
    : { pathname: '/history/cardio/[id]', params: { id: r.workout_id } };
}

function RecordRow({ record: r }: { record: PersonalRecord }) {
  const href = recordHref(r);
  const value = recordValue(r);
  const date = formatDate(r.date, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <Pressable
      disabled={!href}
      accessibilityRole={href ? 'button' : undefined}
      accessibilityLabel={`${r.title}, ${value}, ${date}`}
      onPress={() => href && router.push(href)}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.5 : 1 }]}>
      <View style={{ flex: 1 }}>
        <ThemedText type="small">{r.title}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {date}
        </ThemedText>
      </View>
      <ThemedText type="smallBold" style={styles.value}>
        {value}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.two,
  },
  card: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  icon: {
    fontSize: 24,
    lineHeight: 30,
  },
  value: {
    fontVariant: ['tabular-nums'],
  },
});
