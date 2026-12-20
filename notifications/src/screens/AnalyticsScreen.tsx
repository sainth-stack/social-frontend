import { useMemo, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { AnalyticsChart } from '@/components/AnalyticsChart';
import { ProgressBar } from '@/components/GoalCard';
import { Flame, Sparkles, TrendingDown, TrendingUp, Trophy } from '@/components/icons';
import { RangeSelector } from '@/components/RangeSelector';
import { ScreenTimeSummaryCard } from '@/components/ScreenTimeSummaryCard';
import { Button, Card, Chip, Header, Section } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import { palette } from '@/theme/tokens';
import { formatLongDate, toDateKey } from '@/utils/date';
import { buildRangeInsights, computeStreaks, type Breakdown } from '@/utils/insights';
import { buildRange, previousRange, type DateRange } from '@/utils/ranges';

type Metric = 'completionPercent' | 'completed' | 'missed';
const METRICS: { value: Metric; label: string }[] = [
  { value: 'completionPercent', label: 'Completion %' },
  { value: 'completed', label: 'Completed' },
  { value: 'missed', label: 'Missed' },
];

const PREVIOUS_LABEL: Record<DateRange['preset'], string> = {
  day: 'the previous day',
  week: 'last week',
  month: 'last month',
  year: 'last year',
  custom: 'the previous period',
};

export function AnalyticsScreen() {
  const { tasks, goals, settings } = usePlanner();
  const [range, setRange] = useState(() => buildRange('week', toDateKey(new Date()), settings.weekStartsOn));
  const [metric, setMetric] = useState<Metric>('completionPercent');

  const insights = useMemo(
    () =>
      buildRangeInsights(range, previousRange(range, settings.weekStartsOn), tasks, goals, settings.startOfDay, (goal) =>
        goal.completedAt ? toDateKey(new Date(goal.completedAt)) : null,
      ),
    [range, tasks, goals, settings.weekStartsOn, settings.startOfDay],
  );
  const streaks = useMemo(() => computeStreaks(tasks, toDateKey(new Date())), [tasks]);
  const { totals } = insights;
  const chartTitle =
    insights.chartGranularity === 'timeOfDay' ? 'By time of day' : insights.chartGranularity === 'month' ? 'Month by month' : 'Day by day';

  return (
    <Screen>
      <Header eyebrow="Build your momentum" title="Your progress" subtitle="Pick any period to see what's working and where time slips." right={<Button title="Settings" variant="secondary" onPress={() => router.push('/settings')} />} />
      <View className="mt-5">
        <RangeSelector range={range} presets={['day', 'week', 'month', 'year', 'custom']} weekStartsOn={settings.weekStartsOn} onChange={setRange} />
      </View>

      <Animated.View entering={FadeInDown.duration(280)} className="mt-4 gap-3">
        <Card>
          <View className="flex-row items-start justify-between">
            <View>
              <Text className="text-sm text-ink-muted">Completion rate</Text>
              <Text className="mt-1 text-5xl font-semibold tracking-tight text-ink dark:text-white">{totals.percent}%</Text>
            </View>
            <Delta value={insights.percentDelta} suffix=" pts" against={PREVIOUS_LABEL[range.preset]} />
          </View>
          <Text className="mt-2 text-sm text-ink-muted">
            {totals.total === 0 ? 'No tasks in this period yet.' : `${totals.completed} of ${totals.eligible} tasks completed`}
          </Text>
          <View className="mt-4"><ProgressBar percent={totals.percent} /></View>
          <View className="mt-4 flex-row justify-between">
            <Stat label="Completed" value={totals.completed} className="text-success" />
            <Stat label="Pending" value={totals.pending} className="text-accent dark:text-accent-dark" />
            <Stat label="Missed" value={totals.missed} className="text-danger" />
            <Stat label="Skipped" value={totals.skipped} className="text-skip" />
          </View>
        </Card>

        <View className="flex-row gap-3">
          <MiniCard icon={<Flame size={18} color="#F97316" />} label="Current streak" value={`${streaks.current} day${streaks.current === 1 ? '' : 's'}`} />
          <MiniCard icon={<Trophy size={18} color={palette.success} />} label="Best streak" value={`${streaks.longest} day${streaks.longest === 1 ? '' : 's'}`} />
        </View>
        {range.dates.length > 1 ? (
          <View className="flex-row gap-3">
            <MiniCard label="Active days" value={`${totals.activeDays}/${range.dates.length}`} />
            <MiniCard label="Daily average" value={`${totals.averageDaily}%`} />
          </View>
        ) : null}
        <View className="flex-row gap-3">
          <MiniCard label="Goals completed" value={String(insights.goalsCompleted)} />
          <MiniCard label="Goal tasks done" value={insights.goalTaskPercent === null ? '–' : `${insights.goalTaskPercent}%`} />
        </View>
        {insights.bestDay ? (
          <Card>
            <Text className="text-sm text-ink-muted">Best day</Text>
            <Text className="mt-1 text-lg font-semibold text-ink dark:text-white">{formatLongDate(insights.bestDay.date)}</Text>
            <Text className="mt-1 text-sm text-ink-muted">{insights.bestDay.percent}% · {insights.bestDay.completed} completed</Text>
          </Card>
        ) : null}
      </Animated.View>

      <Section title={chartTitle}>
        <View className="mb-3 flex-row flex-wrap gap-2">
          {METRICS.map((item) => (
            <Chip key={item.value} label={item.label} selected={metric === item.value} onPress={() => setMetric(item.value)} />
          ))}
        </View>
        <AnalyticsChart data={insights.chart} yKey={metric} title={METRICS.find((item) => item.value === metric)?.label ?? ''} />
      </Section>

      {insights.tips.length > 0 ? (
        <Section title="Insights">
          <Card className="gap-3">
            {insights.tips.map((tip) => (
              <View key={tip} className="flex-row gap-2">
                <Sparkles size={16} color={palette.brand} />
                <Text className="flex-1 text-sm leading-5 text-ink dark:text-white">{tip}</Text>
              </View>
            ))}
          </Card>
        </Section>
      ) : null}

      {insights.byCategory.length > 0 ? (
        <Section title="By category">
          <BreakdownCard items={insights.byCategory} showShare total={totals.total} />
        </Section>
      ) : null}
      {totals.total > 0 ? (
        <>
          <Section title="By priority">
            <BreakdownCard items={insights.byPriority} />
          </Section>
          <Section title="By time of day">
            <BreakdownCard items={insights.byTimeOfDay} />
          </Section>
        </>
      ) : null}
      {insights.byWeekday.some((item) => item.total > 0) ? (
        <Section title="By weekday">
          <BreakdownCard items={insights.byWeekday} />
        </Section>
      ) : null}

      <Section title="Find your balance">
        <Button title="Explore screen time" variant="secondary" onPress={() => router.push('/screentime')} />
        <ScreenTimeSummaryCard />
      </Section>
    </Screen>
  );
}

function Delta({ value, suffix, against }: { value: number | null; suffix: string; against: string }) {
  if (value === null) return <Text className="max-w-[45%] text-right text-xs text-ink-faint">No data for {against}</Text>;
  const up = value >= 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <View className="max-w-[45%] items-end">
      <View className="flex-row items-center gap-1">
        <Icon size={16} color={up ? palette.success : palette.danger} />
        <Text className={`text-sm font-semibold ${up ? 'text-success' : 'text-danger'}`}>{up ? '+' : ''}{value}{suffix}</Text>
      </View>
      <Text className="text-right text-xs text-ink-faint">vs {against}</Text>
    </View>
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

function MiniCard({ icon, label, value }: { icon?: ReactNode; label: string; value: string }) {
  return (
    <View className="flex-1 rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
      <View className="flex-row items-center gap-1.5">
        {icon}
        <Text className="text-xs text-ink-muted">{label}</Text>
      </View>
      <Text className="mt-1 text-xl font-semibold text-ink dark:text-white">{value}</Text>
    </View>
  );
}

function BreakdownCard({ items, showShare = false, total = 0 }: { items: Breakdown[]; showShare?: boolean; total?: number }) {
  return (
    <Card className="gap-3">
      {items.map((item) => (
        <View key={item.key}>
          <View className="mb-1 flex-row items-center justify-between gap-2">
            <View className="flex-1 flex-row items-center gap-2">
              {item.color ? <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} /> : null}
              <Text className="flex-1 text-sm text-ink dark:text-white" numberOfLines={1}>{item.label}</Text>
            </View>
            <Text className="text-xs text-ink-muted">
              {item.total === 0
                ? 'No tasks'
                : `${item.percent}% · ${item.completed}/${item.eligible}${showShare && total > 0 ? ` · ${Math.round((item.total / total) * 100)}% of tasks` : ''}`}
            </Text>
          </View>
          <ProgressBar percent={item.percent} color={item.color} />
        </View>
      ))}
    </Card>
  );
}
