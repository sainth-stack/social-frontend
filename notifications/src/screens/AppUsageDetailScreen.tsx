import { useEffect, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { RangeSelector } from '@/components/RangeSelector';
import { ScreenTimeChart } from '@/components/ScreenTimeChart';
import { CATEGORY_COLORS, Change, MiniCard } from '@/components/UsageWidgets';
import { Card, Chip, Feedback, Header, Section } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import { useScreenTime } from '@/contexts/ScreenTimeContext';
import type { AppUsageCategory } from '@/types';
import { formatShortDate, toDateKey } from '@/utils/date';
import { buildRange, customRange, previousRange, type DateRange, type RangePreset } from '@/utils/ranges';
import { APP_USAGE_CATEGORIES, formatDuration, type AppUsageReport } from '@/utils/screenTime';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PRESETS: RangePreset[] = ['day', 'week', 'month', 'custom'];

function initialRange(preset: string | undefined, start: string | undefined, end: string | undefined, weekStartsOn: 0 | 1): DateRange {
  const today = toDateKey(new Date());
  const validStart = start && DATE_RE.test(start) ? start : today;
  if (preset === 'custom' && end && DATE_RE.test(end)) return customRange(validStart, end);
  const known = PRESETS.includes(preset as RangePreset) && preset !== 'custom' ? (preset as RangePreset) : 'week';
  return buildRange(known, validStart, weekStartsOn);
}

export function AppUsageDetailScreen() {
  const params = useLocalSearchParams<{ pkg: string; preset?: string; start?: string; end?: string }>();
  const packageName = typeof params.pkg === 'string' ? params.pkg : '';
  const { settings } = usePlanner();
  const { loadAppReport, updateCategory, icons, lastSyncedAt } = useScreenTime();
  const [range, setRange] = useState(() => initialRange(params.preset, params.start, params.end, settings.weekStartsOn));
  const [report, setReport] = useState<AppUsageReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!packageName) return;
    let cancelled = false;
    loadAppReport(packageName, range, previousRange(range, settings.weekStartsOn))
      .then((next) => {
        if (!cancelled) {
          setReport(next);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setError('Could not load usage for this app.');
      });
    return () => {
      cancelled = true;
    };
  }, [packageName, range, loadAppReport, settings.weekStartsOn, lastSyncedAt]);

  const changeCategory = async (category: AppUsageCategory) => {
    if (!report) return;
    try {
      await updateCategory(packageName, report.appName, category);
      setReport({ ...report, category });
    } catch {
      setError('Could not save this app category.');
    }
  };

  const icon = icons[packageName];
  const multiDay = range.dates.length > 1;

  return (
    <Screen>
      <Pressable accessibilityRole="button" onPress={() => router.back()} className="mt-2 min-h-11 justify-center self-start">
        <Text className="text-sm font-semibold text-accent dark:text-accent-dark">Back</Text>
      </Pressable>
      <View className="flex-row items-center gap-3">
        {icon ? (
          <Image source={{ uri: `data:image/png;base64,${icon}` }} className="h-12 w-12 rounded-2xl" />
        ) : (
          <View className="h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft dark:bg-[#23283A]">
            <Text className="text-lg font-semibold text-accent">{(report?.appName ?? packageName).slice(0, 1).toUpperCase()}</Text>
          </View>
        )}
        <View className="flex-1">
          <Header title={report?.appName ?? 'App usage'} subtitle="Usage for this app stays on this device." />
        </View>
      </View>

      <RangeSelector range={range} presets={PRESETS} weekStartsOn={settings.weekStartsOn} onChange={setRange} allowFuture={false} />
      {error ? <Feedback error message={error} /> : null}

      {!report ? (
        <Text className="mt-6 text-sm text-ink-muted">Loading…</Text>
      ) : (
        <View className="mt-4 gap-3">
          <Card>
            <View className="flex-row items-start justify-between">
              <View>
                <Text className="text-sm text-ink-muted">{multiDay ? 'Total in period' : 'Time today'}</Text>
                <Text className="mt-1 text-4xl font-semibold tracking-tight text-ink dark:text-white">{formatDuration(report.totalMs)}</Text>
              </View>
              <Change value={report.changePercent} against="the previous period" />
            </View>
            <Text className="mt-2 text-sm text-ink-muted">{report.sharePercent}% of your screen time{report.lastUsedAt ? ` · Last used ${new Date(report.lastUsedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}</Text>
          </Card>
          <View className="flex-row gap-3">
            <MiniCard label="Opens" value={String(report.opens)} detail={multiDay && report.daysUsed ? `${Math.round(report.opens / report.daysUsed)} per active day` : undefined} />
            <MiniCard label="Avg. session" value={report.opens ? formatDuration(report.averageSessionMs) : '–'} />
          </View>
          {multiDay ? (
            <View className="flex-row gap-3">
              <MiniCard label="Daily average" value={formatDuration(report.dailyAverageMs)} detail={`Used on ${report.daysUsed} day${report.daysUsed === 1 ? '' : 's'}`} />
              <MiniCard label="Busiest day" value={report.busiestDay ? formatDuration(report.busiestDay.durationMs) : '–'} detail={report.busiestDay ? formatShortDate(report.busiestDay.date) : undefined} />
            </View>
          ) : null}
          {multiDay ? <ScreenTimeChart data={report.trend} title="Daily usage" /> : null}

          <Section title="Category">
            <View className="flex-row flex-wrap gap-2">
              {APP_USAGE_CATEGORIES.map((item) => (
                <Chip key={item.value} label={item.label} selected={report.category === item.value} onPress={() => void changeCategory(item.value)} />
              ))}
            </View>
            <View className="mt-2 flex-row items-center gap-2">
              <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: CATEGORY_COLORS[report.category] }} />
              <Text className="text-xs text-ink-muted">{packageName}</Text>
            </View>
          </Section>
        </View>
      )}
    </Screen>
  );
}
