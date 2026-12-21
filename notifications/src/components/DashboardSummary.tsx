import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { ProgressBar } from '@/components/GoalCard';
import { Flame, Lightbulb, Trophy } from '@/components/icons';
import { RangeSelector } from '@/components/RangeSelector';
import { progressFromCounts } from '@/database/goals';
import type { GoalWithProgress, TaskWithCategory } from '@/types';
import { completionPercent } from '@/utils/analytics';
import { formatShortDate, toDateKey } from '@/utils/date';
import { buildRangeInsights, computeStreaks } from '@/utils/insights';
import { buildRange, previousRange, type DateRange } from '@/utils/ranges';
import { palette, useTheme } from '@/theme/tokens';

interface DashboardSummaryProps {
  tasks: TaskWithCategory[];
  goals: GoalWithProgress[];
  weekStartsOn: 0 | 1;
  startOfDay: string;
}

export function summarizeRange(tasks: TaskWithCategory[], goals: GoalWithProgress[], range: DateRange) {
  const inRange = tasks.filter((task) => task.scheduledDate >= range.startDate && task.scheduledDate <= range.endDate);
  const count = (status: TaskWithCategory['status']) => inRange.filter((task) => task.status === status).length;
  const completed = count('completed');
  const skipped = count('skipped');
  const eligible = inRange.length - skipped;

  const goalTasks = inRange.filter((task) => task.goalId);
  const goalCounts: Record<string, number> = {};
  for (const task of goalTasks) goalCounts[task.status] = (goalCounts[task.status] ?? 0) + 1;

  const byGoal = new Map<string, Record<string, number>>();
  for (const task of goalTasks) {
    const entry = byGoal.get(task.goalId as string) ?? {};
    entry[task.status] = (entry[task.status] ?? 0) + 1;
    byGoal.set(task.goalId as string, entry);
  }
  const goalsInRange = goals
    .filter((goal) => byGoal.has(goal.id))
    .map((goal) => ({ goal, progress: progressFromCounts(byGoal.get(goal.id) ?? {}) }))
    .sort((a, b) => b.progress.percent - a.progress.percent);

  const completedGoals = goals.filter((goal) => {
    if (goal.status !== 'completed' || !goal.completedAt) return false;
    const day = toDateKey(new Date(goal.completedAt));
    return day >= range.startDate && day <= range.endDate;
  });

  return {
    total: inRange.length,
    completed,
    pending: count('pending'),
    missed: count('missed'),
    skipped,
    percent: completionPercent(completed, eligible),
    goalTaskPercent: progressFromCounts(goalCounts).percent,
    goalsInRange,
    completedGoals,
  };
}

export function DashboardSummary({ tasks, goals, weekStartsOn, startOfDay }: DashboardSummaryProps) {
  const theme = useTheme();
  const today = toDateKey(new Date());
  const [range, setRange] = useState(() => buildRange('day', today, weekStartsOn));
  const summary = useMemo(() => summarizeRange(tasks, goals, range), [tasks, goals, range]);
  const streaks = useMemo(() => computeStreaks(tasks, today), [tasks, today]);
  const insights = useMemo(
    () => buildRangeInsights(range, previousRange(range, weekStartsOn), tasks, goals, startOfDay, (goal) => (goal.completedAt ? toDateKey(new Date(goal.completedAt)) : null)),
    [tasks, goals, range, weekStartsOn, startOfDay],
  );
  const delta = insights.percentDelta;

  return (
    <Animated.View entering={FadeInDown.duration(280)} className="gap-3">
      <RangeSelector range={range} presets={['day', 'week', 'month', 'custom']} labels={{ day: 'Today' }} weekStartsOn={weekStartsOn} onChange={setRange} />

      <View className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
        <View className="flex-row items-end justify-between">
          <View>
            <Text className="text-sm text-ink-muted">Check-ins done</Text>
            <Text className="mt-1 text-4xl font-semibold tracking-tight text-ink dark:text-white">{summary.percent}%</Text>
          </View>
          <View className="items-end">
            <Text className="text-xs text-ink-faint">{summary.completed} of {summary.total - summary.skipped} check-in{summary.total - summary.skipped === 1 ? '' : 's'}</Text>
            {delta !== null && delta !== 0 ? (
              <Text className={`mt-1 text-xs font-semibold ${delta > 0 ? 'text-success' : 'text-danger'}`}>{delta > 0 ? '+' : ''}{delta} pts vs previous</Text>
            ) : null}
          </View>
        </View>
        <View className="mt-4"><ProgressBar percent={summary.percent} /></View>
        <View className="mt-4 flex-row justify-between">
          <Stat label="Done" value={summary.completed} className="text-success" />
          <Stat label="To go" value={summary.pending} className="text-accent dark:text-accent-dark" />
          <Stat label="Missed" value={summary.missed} className="text-danger" />
          <Stat label="Skipped" value={summary.skipped} className="text-skip" />
        </View>
        {streaks.longest > 0 ? (
          <View className="mt-4 flex-row items-center gap-2 rounded-2xl bg-canvas px-3 py-2.5 dark:bg-canvas-dark">
            <Flame size={16} color={streaks.current > 0 ? palette.warning : theme.muted} />
            <Text className="flex-1 text-sm text-ink dark:text-white">
              {streaks.current > 0 ? `${streaks.current}-day streak` : 'No active streak'}
              <Text className="text-ink-muted"> · best {streaks.longest} day{streaks.longest === 1 ? '' : 's'}</Text>
            </Text>
          </View>
        ) : null}
      </View>

      {range.preset !== 'day' && insights.tips.length > 0 ? (
        <View className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
          <View className="mb-2 flex-row items-center gap-2">
            <Lightbulb size={16} color={theme.accent} />
            <Text className="text-sm font-semibold text-ink dark:text-white">What stands out</Text>
          </View>
          <View className="gap-2">
            {insights.tips.slice(0, 3).map((tip) => (
              <View key={tip} className="flex-row gap-2">
                <View className="mt-2 h-1.5 w-1.5 rounded-full bg-accent" />
                <Text className="flex-1 text-sm leading-5 text-ink-muted">{tip}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <View className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
        <View className="flex-row items-start justify-between">
          <View className="flex-1">
            <Text className="text-sm text-ink-muted">Goals completed</Text>
            <Text className="mt-1 text-3xl font-semibold text-ink dark:text-white">{summary.completedGoals.length}</Text>
          </View>
          <View className="flex-1 items-end">
            <Text className="text-sm text-ink-muted">On track</Text>
            <Text className="mt-1 text-3xl font-semibold text-ink dark:text-white">{summary.goalsInRange.length > 0 ? `${summary.goalTaskPercent}%` : '–'}</Text>
          </View>
        </View>

        {summary.completedGoals.length > 0 ? (
          <View className="mt-4 gap-2">
            {summary.completedGoals.slice(0, 5).map((goal) => (
              <Pressable key={goal.id} accessibilityRole="button" onPress={() => router.push(`/goals/${goal.id}`)} className="flex-row items-center gap-2">
                <Trophy size={16} color={palette.success} />
                <Text className="flex-1 text-sm text-ink dark:text-white" numberOfLines={1}>{goal.title}</Text>
                <Text className="text-xs text-ink-muted">{goal.completedAt ? formatShortDate(toDateKey(new Date(goal.completedAt))) : ''}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {summary.goalsInRange.length > 0 ? (
          <View className="mt-4 gap-3">
            {summary.goalsInRange.slice(0, 4).map(({ goal, progress }) => (
              <Pressable key={goal.id} accessibilityRole="button" onPress={() => router.push(`/goals/${goal.id}`)}>
                <View className="mb-1 flex-row justify-between">
                  <Text className="flex-1 text-sm text-ink dark:text-white" numberOfLines={1}>{goal.title}</Text>
                  <Text className="text-xs text-ink-muted">{progress.percent}% · {progress.completed}/{progress.total - progress.skipped}</Text>
                </View>
                <ProgressBar percent={progress.percent} color={goal.categoryColor ?? undefined} />
              </Pressable>
            ))}
          </View>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => router.push('/goals')} className="mt-3">
            <Text className="text-sm text-accent dark:text-accent-dark">
              {goals.some((goal) => goal.status === 'active') ? 'No check-ins in this period. View goals ↗' : 'Create your first goal ↗'}
            </Text>
          </Pressable>
        )}
      </View>
    </Animated.View>
  );
}

function Stat({ label, value, className }: { label: string; value: number; className: string }) {
  return (
    <View>
      <Text className={`text-lg font-semibold ${className}`}>{value}</Text>
      <Text className="text-xs text-ink-muted">{label}</Text>
    </View>
  );
}
