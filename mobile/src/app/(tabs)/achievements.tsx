import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  CATEGORY_NAMES,
  bestLabel,
  earnedCount,
  medal,
  nextTier,
  recentlyEarned,
  tierDetail,
  tierHref,
  tierLabel,
  tierProgress,
  upNext,
  type TierRef,
} from '@/achievements/achievements';
import { LevelCard, ProgressBar } from '@/achievements/level-card';
import { Statistics } from '@/achievements/statistics';
import { localDate } from '@/api/client';
import type { Achievement, AchievementTier } from '@/api/types';
import { ThemedText } from '@/components/themed-text';
import { Card, Message, Screen, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useQuery } from '@/hooks/use-query';
import { TileButton } from '@/progress/tile';
import { useSettings } from '@/settings/settings-context';
import { formatDate } from '@/workout/format';

const CATEGORIES = Object.keys(CATEGORY_NAMES) as Achievement['category'][];

type ScreenView = 'achievements' | 'statistics';
const VIEWS: { key: ScreenView; label: string }[] = [
  { key: 'achievements', label: 'Achievements' },
  { key: 'statistics', label: 'Statistics' },
];

/** Achievements and lifetime statistics, switched by tile buttons, under the level reached. */
export default function AchievementsScreen() {
  const { api, serverUrl } = useSettings();
  const [view, setView] = useState<ScreenView>('achievements');
  const achievements = useQuery(`achievements:${serverUrl}`, () => api.listAchievements());
  const stats = useQuery(`lifetime-stats:${serverUrl}`, () => api.lifetimeStats(localDate()));
  const query = view === 'achievements' ? achievements : stats;

  return (
    <Screen
      title={view === 'achievements' ? 'Achievements' : 'Statistics'}
      refreshing={query.refreshing}
      onRefresh={() => {
        achievements.refresh();
        stats.refresh();
      }}>
      <View accessibilityRole="tablist" accessibilityLabel="View" style={styles.views}>
        {VIEWS.map((v) => (
          <TileButton key={v.key} label={v.label} selected={v.key === view} onPress={() => setView(v.key)} />
        ))}
      </View>
      {stats.data && <LevelCard level={stats.data.level} />}
      {view === 'achievements' ? (
        achievements.data ? (
          <AchievementList list={achievements.data} />
        ) : (
          <Message loading={!achievements.error} error={achievements.error} />
        )
      ) : stats.data ? (
        <Statistics stats={stats.data} />
      ) : (
        <Message loading={!stats.error} error={stats.error} />
      )}
    </Screen>
  );
}

function AchievementList({ list }: { list: Achievement[] }) {
  const next = upNext(list, 3);
  const recent = recentlyEarned(list, 3);
  return (
    <>
      <ThemedText themeColor="textSecondary">
        {list.reduce((n, a) => n + earnedCount(a), 0)} of {list.reduce((n, a) => n + a.tiers.length, 0)} badges earned
      </ThemedText>
      {next.length > 0 && (
        <View style={styles.section}>
          <SectionLabel>Up next</SectionLabel>
          <Card style={styles.list}>
            {next.map((ref) => (
              <UpNextRow key={`${ref.achievement.id}:${ref.tier}`} tierRef={ref} />
            ))}
          </Card>
        </View>
      )}
      {recent.length > 0 && (
        <View style={styles.section}>
          <SectionLabel>Recently earned</SectionLabel>
          <Card style={styles.list}>
            {recent.map(({ achievement: a, tier }) => (
              <TierRow key={`${a.id}:${tier}`} achievement={a} tier={a.tiers[tier]} index={tier} withTitle />
            ))}
          </Card>
        </View>
      )}
      {CATEGORIES.map((category) => (
        <View key={category} style={styles.section}>
          <SectionLabel>{CATEGORY_NAMES[category]}</SectionLabel>
          {list
            .filter((a) => a.category === category)
            .map((a) => (
              <AchievementCard key={a.id} achievement={a} />
            ))}
        </View>
      ))}
    </>
  );
}

function UpNextRow({ tierRef: { achievement: a, tier, progress } }: { tierRef: TierRef }) {
  const percent = Math.floor(progress * 100);
  return (
    <View accessible accessibilityLabel={`${a.title}, ${tierLabel(a, a.tiers[tier])}, ${percent}% there`}>
      <View style={styles.row}>
        <ThemedText style={styles.medal}>{medal(tier)}</ThemedText>
        <View style={{ flex: 1 }}>
          <ThemedText type="smallBold">{a.title}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {tierLabel(a, a.tiers[tier])}
            {bestLabel(a) ? ` · ${bestLabel(a)}` : ''}
          </ThemedText>
        </View>
        <ThemedText type="smallBold">{percent}%</ThemedText>
      </View>
      <View style={styles.bar}>
        <ProgressBar progress={progress} />
      </View>
    </View>
  );
}

function AchievementCard({ achievement: a }: { achievement: Achievement }) {
  const earned = earnedCount(a);
  const best = bestLabel(a);
  return (
    <Card>
      <View style={styles.row}>
        <ThemedText style={[styles.badge, earned === 0 && styles.locked]}>
          {earned > 0 ? medal(earned - 1) : '🔒'}
        </ThemedText>
        <View style={{ flex: 1 }}>
          <ThemedText type="smallBold">{a.title}</ThemedText>
          {best && (
            <ThemedText type="small" themeColor="textSecondary">
              {best}
            </ThemedText>
          )}
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          {earned}/{a.tiers.length}
        </ThemedText>
      </View>
      {a.tiers.map((tier, i) => (
        <TierRow key={i} achievement={a} tier={tier} index={i} next={i === nextTier(a)} />
      ))}
    </Card>
  );
}

function TierRow({
  achievement: a,
  tier,
  index,
  next,
  withTitle,
}: {
  achievement: Achievement;
  tier: AchievementTier;
  index: number;
  /** The next tier to earn, shown with how close it is. */
  next?: boolean;
  /** Named with its achievement, out of its card. */
  withTitle?: boolean;
}) {
  const label = withTitle ? `${a.title} · ${tierLabel(a, tier)}` : tierLabel(a, tier);
  const detail = tierDetail(a, tier);
  const href = tierHref(a, tier);
  const progress = next ? tierProgress(a, tier) : undefined;
  return (
    <Pressable
      disabled={!href}
      accessibilityRole={href ? 'button' : undefined}
      accessibilityLabel={`${label}, ${tier.earned_on ? `earned ${formatDate(tier.earned_on)}` : 'not earned yet'}`}
      onPress={() => href && router.push(href)}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.5 : 1 }]}>
      <ThemedText style={[styles.medal, !tier.earned_on && styles.locked]}>{medal(index)}</ThemedText>
      <View style={{ flex: 1 }}>
        <ThemedText type="small" themeColor={tier.earned_on ? 'text' : 'textSecondary'}>
          {label}
        </ThemedText>
        {detail && (
          <ThemedText type="small" themeColor="textSecondary">
            {detail}
          </ThemedText>
        )}
        {progress !== undefined && progress > 0 && (
          <View style={styles.bar}>
            <ProgressBar progress={progress} />
          </View>
        )}
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {tier.earned_on ? formatDate(tier.earned_on, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  views: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  section: {
    gap: Spacing.two,
  },
  list: {
    gap: Spacing.three,
  },
  bar: {
    marginTop: Spacing.one,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  badge: {
    fontSize: 32,
    lineHeight: 40,
  },
  medal: {
    fontSize: 20,
    lineHeight: 26,
  },
  locked: {
    opacity: 0.3,
  },
});
