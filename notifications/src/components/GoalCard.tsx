import { Pressable, Text, View } from 'react-native';

import { Target, Trophy } from '@/components/icons';
import type { GoalWithProgress } from '@/types';
import { formatShortDate, toDateKey } from '@/utils/date';
import { describeSchedule } from '@/utils/planPrompt';
import { palette, useTheme } from '@/theme/tokens';

export function ProgressBar({ percent, color }: { percent: number; color?: string }) {
  const theme = useTheme();
  return (
    <View className="h-2 overflow-hidden rounded-full bg-line dark:bg-line-dark">
      <View className="h-2 rounded-full" style={{ width: `${Math.max(0, Math.min(percent, 100))}%`, backgroundColor: color ?? theme.accent }} />
    </View>
  );
}

export function daysLeftLabel(targetDate: string | null): string | null {
  if (!targetDate) return null;
  const today = toDateKey(new Date());
  const diff = Math.round((Date.parse(`${targetDate}T00:00:00`) - Date.parse(`${today}T00:00:00`)) / 86_400_000);
  if (diff === 0) return 'Last day';
  if (diff < 0) return 'Ended';
  return `${diff} day${diff === 1 ? '' : 's'} left`;
}

export function GoalCard({ goal, onPress }: { goal: GoalWithProgress; onPress: () => void }) {
  const theme = useTheme();
  const done = goal.status === 'completed';
  const { progress } = goal;
  const due = goal.status === 'active' ? daysLeftLabel(goal.targetDate) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${goal.title}, ${progress.percent}% complete`}
      onPress={onPress}
      className="mb-3 rounded-3xl border border-line bg-card p-4 active:opacity-80 dark:border-line-dark dark:bg-card-dark">
      <View className="flex-row items-start gap-3">
        <View className="h-10 w-10 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark">
          {done ? <Trophy size={20} color={palette.success} /> : <Target size={20} color={goal.categoryColor ?? theme.accent} />}
        </View>
        <View className="flex-1">
          <Text className="text-base font-semibold text-ink dark:text-white" numberOfLines={2}>{goal.title}</Text>
          {goal.schedule && goal.scheduleCount <= 1 ? (
            <Text className="mt-1 text-[13px] text-ink dark:text-white" numberOfLines={1}>{describeSchedule(goal.schedule)}</Text>
          ) : null}
          <Text className="mt-1 text-xs text-ink-muted">
            {[goal.categoryName, goal.targetDate ? `Until ${formatShortDate(goal.targetDate)}` : null, due].filter(Boolean).join(' · ') || 'No end date'}
          </Text>
        </View>
        <Text className={`text-lg font-semibold ${done ? 'text-success' : 'text-ink dark:text-white'}`}>{progress.percent}%</Text>
      </View>
      <View className="mt-3">
        <ProgressBar percent={progress.percent} color={done ? palette.success : goal.categoryColor ?? undefined} />
      </View>
      <View className="mt-2 flex-row justify-between">
        <Text className="text-xs text-ink-muted">{progress.completed} of {progress.total - progress.skipped} check-in{progress.total - progress.skipped === 1 ? '' : 's'} done</Text>
        <Text className="text-xs text-ink-muted">
          {done ? 'Completed' : goal.status === 'archived' ? 'Archived' : progress.total > 0 && progress.pending === 0 && progress.missed === 0 ? 'Ready to complete' : `${progress.pending} to go`}
        </Text>
      </View>
    </Pressable>
  );
}
