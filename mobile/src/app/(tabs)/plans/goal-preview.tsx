import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import type { GoalPreviewWeek, NewGoal, PlannedSession } from '@/api/types';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Message, Screen, SectionLabel } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { PHASE_NAMES } from '@/goals/presets';
import { timeOfDayPrefix } from '@/goals/session-card';
import { useQuery } from '@/hooks/use-query';
import { useToday } from '@/hooks/use-today';
import { useTheme } from '@/hooks/use-theme';
import { useSettings } from '@/settings/settings-context';
import { ACTIVITY_ICONS, formatDate } from '@/workout/format';

/** A session of the preview, struck through when `removed`. */
function SessionRow({ session: s, mark }: { session: PlannedSession; mark?: '+' | '−' }) {
  const theme = useTheme();
  const removed = mark === '−';
  return (
    <View style={styles.session}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.day}>
        {formatDate(s.date, { weekday: 'short', day: 'numeric' })}
      </ThemedText>
      {mark && (
        <ThemedText type="smallBold" style={[styles.mark, { color: removed ? theme.danger : theme.success }]}>
          {mark}
        </ThemedText>
      )}
      <ThemedText
        style={[{ flex: 1 }, removed && { textDecorationLine: 'line-through', color: theme.textSecondary }]}
        accessibilityLabel={removed ? `Removed: ${s.description}` : undefined}>
        {ACTIVITY_ICONS[s.activity]} {timeOfDayPrefix(s)}
        {s.description}
      </ThemedText>
    </View>
  );
}

/** A changed week: its sessions after, or for an edit what is added and removed. */
function WeekCard({ week, isNew }: { week: GoalPreviewWeek; isNew: boolean }) {
  const sessions = [
    ...week.added.map((s) => ({ s, mark: '+' as const })),
    ...week.removed.map((s) => ({ s, mark: '−' as const })),
  ].sort((a, b) => a.s.date.localeCompare(b.s.date));
  const plural = (n: number) => `${n} ${n === 1 ? 'session' : 'sessions'}`;
  return (
    <View style={{ gap: Spacing.two }}>
      <SectionLabel>
        {`Week of ${formatDate(week.monday, { day: 'numeric', month: 'short' })} · ${PHASE_NAMES[week.phase]}`}
      </SectionLabel>
      <Card>
        <ThemedText type="smallBold">
          {isNew || week.before === week.after ? plural(week.after) : `${week.before} → ${plural(week.after)}`}
        </ThemedText>
        {sessions.map(({ s, mark }, i) => (
          <SessionRow key={i} session={s} mark={isNew ? undefined : mark} />
        ))}
      </Card>
    </View>
  );
}

/**
 * What saving a goal (`goal`, from the goal editor as JSON) would make of its
 * plan, saving nothing until applied: a new goal's whole plan, or the weeks an
 * edit changes. Applying saves it and opens its calendar.
 */
export default function GoalPreviewScreen() {
  const params = useLocalSearchParams<{ goal: string }>();
  const goal = JSON.parse(params.goal) as NewGoal;
  const isNew = goal.id === undefined;
  const { api, serverUrl } = useSettings();
  const theme = useTheme();
  const { today } = useToday();
  const preview = useQuery(`goal-preview:${serverUrl}:${params.goal}:${today}`, () => api.previewGoal(goal, today));
  const [saving, setSaving] = useState(false);

  const apply = async () => {
    setSaving(true);
    try {
      const saved =
        goal.id === undefined
          ? await api.createGoal(goal, today)
          : await api.updateGoal({ ...goal, id: goal.id }, today);
      // Back to the list, then the calendar, leaving neither the editor nor
      // an older calendar of the goal underneath.
      router.dismissTo('/plans');
      router.push({ pathname: '/plans/goal-calendar', params: { id: saved.goal.id } });
    } catch (e) {
      Alert.alert("Couldn't save goal", (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen hasHeader>
      <Stack.Screen options={{ title: isNew ? 'New plan' : 'Plan changes' }} />
      {!preview.data ? (
        <Message loading={!preview.error} error={preview.error} />
      ) : (
        <>
          {preview.data.warnings.map((w) => (
            <Card key={w}>
              <ThemedText style={{ color: theme.warning }}>⚠️ {w}</ThemedText>
            </Card>
          ))}
          {preview.data.weeks.length === 0 ? (
            <Message>Nothing in the plan changes.</Message>
          ) : (
            preview.data.weeks.map((week) => <WeekCard key={week.monday} week={week} isNew={isNew} />)
          )}
        </>
      )}
      <Button
        title={isNew ? 'Create plan' : 'Apply changes'}
        loading={saving}
        disabled={!preview.data}
        onPress={apply}
      />
      <Button title="Back" variant="secondary" compact onPress={() => router.back()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  session: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  day: {
    width: 56,
    paddingTop: 2,
  },
  mark: {
    width: 12,
    paddingTop: 2,
  },
});
