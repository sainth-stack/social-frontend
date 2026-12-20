import { Text, View } from 'react-native';

import { TrendingDown, TrendingUp } from '@/components/icons';
import { palette } from '@/theme/tokens';
import type { AppUsageCategory } from '@/types';

export const CATEGORY_COLORS: Record<AppUsageCategory, string> = {
  social: '#E1306C',
  entertainment: '#F97316',
  productivity: palette.success,
  communication: palette.brand,
  other: palette.faint,
};

export function Change({ value, against }: { value: number | null; against: string }) {
  if (value === null) return <Text className="max-w-[45%] text-right text-xs text-ink-faint">No data for {against}</Text>;
  // Less screen time is the good direction.
  const better = value <= 0;
  const Icon = value > 0 ? TrendingUp : TrendingDown;
  return (
    <View className="max-w-[45%] items-end">
      <View className="flex-row items-center gap-1">
        <Icon size={16} color={better ? palette.success : palette.danger} />
        <Text className={`text-sm font-semibold ${better ? 'text-success' : 'text-danger'}`}>{value > 0 ? '+' : ''}{value}%</Text>
      </View>
      <Text className="text-right text-xs text-ink-faint">vs {against}</Text>
    </View>
  );
}

export function MiniCard({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <View className="flex-1 rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
      <Text className="text-xs text-ink-muted">{label}</Text>
      <Text className="mt-1 text-lg font-semibold text-ink dark:text-white" numberOfLines={1}>{value}</Text>
      {detail ? <Text className="mt-0.5 text-xs text-ink-faint" numberOfLines={1}>{detail}</Text> : null}
    </View>
  );
}
