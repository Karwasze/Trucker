import { StyleSheet, View } from 'react-native';

import { levelProgress } from '@/achievements/achievements';
import type { PlayerLevel } from '@/api/types';
import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** A bar filled `progress` (0 to 1) of the way. */
export function ProgressBar({ progress, color }: { progress: number; color?: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]}>
      <View
        style={[
          styles.fill,
          { width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`, backgroundColor: color ?? theme.accent },
        ]}
      />
    </View>
  );
}

/** The level reached, its title and the XP to the next one. */
export function LevelCard({ level: l }: { level: PlayerLevel }) {
  const theme = useTheme();
  const toGo = l.next_level_xp - l.xp;
  return (
    <Card
      style={styles.card}
      accessible
      accessibilityLabel={`Level ${l.level}, ${l.title}, ${toGo.toLocaleString()} XP to level ${l.level + 1}`}>
      <View style={styles.row}>
        <View style={[styles.badge, { backgroundColor: theme.accent }]}>
          <ThemedText style={[styles.number, { color: theme.onAccent }]}>{l.level}</ThemedText>
        </View>
        <View style={{ flex: 1 }}>
          <ThemedText type="subtitle" style={styles.title}>
            {l.title}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Level {l.level} · {l.xp.toLocaleString()} XP
          </ThemedText>
        </View>
      </View>
      <ProgressBar progress={levelProgress(l)} />
      <ThemedText type="small" themeColor="textSecondary">
        {toGo.toLocaleString()} XP to level {l.level + 1}
      </ThemedText>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  badge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  number: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: 800,
    fontVariant: ['tabular-nums'],
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
  },
  track: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 4,
  },
});
