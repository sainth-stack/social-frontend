import { Pressable, Text } from 'react-native';

import type { DayStats } from '@/types';

interface DailySummaryProps {
  stats: DayStats;
  reviewed: boolean;
  onPress: () => void;
}

export function DailySummary({ stats, reviewed, onPress }: DailySummaryProps) {
  return (
    <Pressable
      onPress={onPress}
      className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
      <Text className="text-sm font-medium text-ink-muted">Daily review</Text>
      <Text className="mt-1 text-lg font-semibold text-ink dark:text-white">
        {stats.completed} completed · {stats.missed} missed
      </Text>
      <Text className="mt-1 text-sm text-ink-muted">
        Productivity {stats.completionPercent}%. {reviewed ? 'Reflection saved.' : 'Capture what went well today.'}
      </Text>
    </Pressable>
  );
}
