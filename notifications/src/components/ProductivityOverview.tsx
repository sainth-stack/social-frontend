import { Pressable, Text, View } from 'react-native';
import { ChevronLeft, ChevronRight } from '@/components/icons';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { AnalyticsChart } from '@/components/AnalyticsChart';
import type { PeriodFilter, ProductivityOverview as Overview } from '@/types';
import { formatLongDate } from '@/utils/date';

const PERIODS: { value: PeriodFilter; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
];

interface ProductivityOverviewProps {
  period: PeriodFilter;
  overview: Overview;
  onChangePeriod: (period: PeriodFilter) => void;
  onShift: (direction: -1 | 1) => void;
}

export function ProductivityOverview({
  period,
  overview,
  onChangePeriod,
  onShift,
}: ProductivityOverviewProps) {
  const chartTitle =
    period === 'week'
      ? 'Weekly completion chart'
      : period === 'month'
        ? 'Daily productivity trend'
        : 'Yearly productivity trend';

  return (
    <Animated.View entering={FadeInDown.duration(280)} className="gap-4">
      <View className="flex-row rounded-full bg-card p-1 dark:bg-card-dark">
        {PERIODS.map((item) => (
          <Pressable
            key={item.value}
            onPress={() => onChangePeriod(item.value)}
            className={`flex-1 items-center rounded-full py-2 ${period === item.value ? 'bg-accent' : ''}`}>
            <Text className={`text-sm font-semibold ${period === item.value ? 'text-white' : 'text-ink dark:text-white'}`}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <View className="flex-row items-center justify-between rounded-3xl border border-line bg-card px-3 py-3 dark:border-line-dark dark:bg-card-dark">
        <Pressable onPress={() => onShift(-1)} className="p-2" accessibilityLabel="Previous period">
          <ChevronLeft size={20} color="#6B6F76" />
        </Pressable>
        <View className="items-center">
          <Text className="text-xs uppercase tracking-wide text-ink-muted">Selected range</Text>
          <Text className="mt-1 text-base font-semibold text-ink dark:text-white">{overview.rangeLabel}</Text>
        </View>
        <Pressable onPress={() => onShift(1)} className="p-2" accessibilityLabel="Next period">
          <ChevronRight size={20} color="#6B6F76" />
        </Pressable>
      </View>

      <View className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
        <Text className="text-sm text-ink-muted">Productivity score</Text>
        <Text className="mt-1 text-5xl font-semibold tracking-tight text-ink dark:text-white">{overview.score}%</Text>
        <Text className="mt-2 text-sm text-ink-muted">
          {overview.completed} completed eligible · {overview.eligible} eligible tasks
        </Text>
        <View className="mt-4 h-2 overflow-hidden rounded-full bg-line dark:bg-line-dark">
          <View className="h-2 rounded-full bg-accent" style={{ width: `${Math.min(overview.score, 100)}%` }} />
        </View>
        <View className="mt-4 flex-row justify-between">
          <Stat label="Completed" value={overview.completed} color="text-success" />
          <Stat label="Missed" value={overview.missed} color="text-danger" />
          <Stat label="Skipped" value={overview.skipped} color="text-skip" />
        </View>
      </View>

      {period === 'month' || period === 'year' ? (
        <View className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
          <Text className="text-sm text-ink-muted">Average daily productivity</Text>
          <Text className="mt-1 text-2xl font-semibold text-ink dark:text-white">
            {overview.averageDailyProductivity}%
          </Text>
        </View>
      ) : null}

      {period !== 'year' && overview.bestDay ? (
        <Highlight
          label="Best productive day"
          title={formatLongDate(overview.bestDay.date)}
          detail={`${overview.bestDay.completionPercent}% · ${overview.bestDay.completed} completed`}
        />
      ) : null}

      {period === 'year' && overview.bestMonth ? (
        <Highlight
          label="Most productive month"
          title={overview.bestMonth.label}
          detail={`${overview.bestMonth.completionPercent}% · ${overview.bestMonth.completed} completed`}
        />
      ) : null}

      {period === 'week' ? (
        <View className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
          <Text className="mb-3 text-sm font-medium text-ink-muted">Daily productivity breakdown</Text>
          {overview.daily.map((day) => (
            <BreakdownRow
              key={day.date}
              label={formatLongDate(day.date).split(',')[0] ?? day.date}
              percent={day.completionPercent}
              detail={day.eligible === 0 ? 'No eligible tasks' : `${day.completed}/${day.eligible}`}
            />
          ))}
        </View>
      ) : period === 'year' ? (
        <View className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
          <Text className="mb-3 text-sm font-medium text-ink-muted">Monthly productivity breakdown</Text>
          {overview.monthly.map((month) => (
            <BreakdownRow
              key={month.monthKey}
              label={month.label}
              percent={month.completionPercent}
              detail={month.eligible === 0 ? 'No eligible tasks' : `${month.completed}/${month.eligible}`}
            />
          ))}
        </View>
      ) : null}

      <AnalyticsChart data={overview.chart} title={chartTitle} />
    </Animated.View>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View>
      <Text className={`text-lg font-semibold ${color}`}>{value}</Text>
      <Text className="text-xs text-ink-muted">{label}</Text>
    </View>
  );
}

function Highlight({ label, title, detail }: { label: string; title: string; detail: string }) {
  return (
    <View className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
      <Text className="text-sm text-ink-muted">{label}</Text>
      <Text className="mt-1 text-lg font-semibold text-ink dark:text-white">{title}</Text>
      <Text className="mt-1 text-sm text-ink-muted">{detail}</Text>
    </View>
  );
}

function BreakdownRow({ label, percent, detail }: { label: string; percent: number; detail: string }) {
  return (
    <View className="mb-3">
      <View className="mb-1 flex-row items-center justify-between">
        <Text className="text-sm text-ink dark:text-white">{label}</Text>
        <Text className="text-xs text-ink-muted">
          {percent}% · {detail}
        </Text>
      </View>
      <View className="h-1.5 overflow-hidden rounded-full bg-line dark:bg-line-dark">
        <View className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.min(percent, 100)}%` }} />
      </View>
    </View>
  );
}
