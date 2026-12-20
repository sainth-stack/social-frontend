import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { ChevronLeft, ChevronRight } from '@/components/icons';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppUsageRow } from '@/components/AppUsageRow';
import { EmptyState } from '@/components/EmptyState';
import { ScreenTimeChart } from '@/components/ScreenTimeChart';
import { usePlanner } from '@/contexts/PlannerContext';
import { useScreenTime } from '@/contexts/ScreenTimeContext';
import type { ScreenTimeOverview, ScreenTimePeriod } from '@/types';
import { toDateKey } from '@/utils/date';
import { formatDuration, shiftScreenTimeAnchor } from '@/utils/screenTime';

const PERIODS: { value: ScreenTimePeriod; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
];

const SECTIONS = [
  { value: 'dashboard', label: 'Dashboard' },
  { value: 'history', label: 'History' },
  { value: 'insights', label: 'Insights' },
] as const;

type Section = (typeof SECTIONS)[number]['value'];

export function ScreenTimeScreen() {
  const { settings } = usePlanner();
  const {
    supported,
    granted,
    onboardingCompleted,
    syncing,
    lastSyncedAt,
    batteryUnrestricted,
    error,
    icons,
    completeOnboarding,
    openSettings,
    openBatterySettings,
    refreshUsage,
    loadOverview,
  } = useScreenTime();
  const [section, setSection] = useState<Section>('dashboard');
  const [period, setPeriod] = useState<ScreenTimePeriod>('today');
  const [anchor, setAnchor] = useState(toDateKey(new Date()));
  const [overview, setOverview] = useState<ScreenTimeOverview | null>(null);
  const [trend, setTrend] = useState<ScreenTimeOverview['trend']>([]);

  const reload = useCallback(async () => {
    const today = toDateKey(new Date());
    if (section === 'dashboard') {
      const [todayOverview, weekOverview] = await Promise.all([
        loadOverview('today', today, settings.weekStartsOn),
        loadOverview('week', today, settings.weekStartsOn),
      ]);
      return { overview: todayOverview, trend: weekOverview.trend };
    }

    const next = await loadOverview(period, anchor, settings.weekStartsOn);
    return { overview: next, trend: next.trend };
  }, [anchor, loadOverview, period, section, settings.weekStartsOn]);

  useEffect(() => {
    if (!granted) return;
    let cancelled = false;
    void reload().then((result) => {
      if (cancelled) return;
      setOverview(result.overview);
      setTrend(result.trend);
    });
    return () => {
      cancelled = true;
    };
  }, [granted, lastSyncedAt, reload]);

  if (!supported) {
    return (
      <Gate
        title="Android screen time"
        message="Dayflow reads usage statistics from Android Usage Access. This feature needs a development or release build on an Android device."
      />
    );
  }

  if (!onboardingCompleted && !granted) {
    return (
      <PermissionExplainer
        title="See how you spend time on this phone"
        message="Dayflow needs Android Usage Access to read how long each app stays in the foreground. This stays on your device. Dayflow does not collect passwords, messages, or browsing content, and it never uploads usage data."
        primaryLabel="Open usage access settings"
        onPrimary={async () => {
          await completeOnboarding();
          await openSettings();
        }}
        secondaryLabel="Not now"
        onSecondary={() => void completeOnboarding()}
      />
    );
  }

  if (!granted) {
    return (
      <PermissionExplainer
        title="Usage access is turned off"
        message="Android requires a special Usage Access permission before any app can read screen time. Open Settings, find Dayflow, and turn on Permit usage access. Then return here and refresh."
        primaryLabel="Open usage access settings"
        onPrimary={() => void openSettings()}
        secondaryLabel="I enabled access"
        onSecondary={() => void refreshUsage()}
      />
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-canvas dark:bg-canvas-dark" edges={['top']}>
      <ScrollView
        className="flex-1 px-5"
        contentContainerClassName="pb-28"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={syncing} onRefresh={() => void refreshUsage()} />
        }>
        <Text className="mt-2 text-3xl font-semibold tracking-tight text-ink dark:text-white">Screen Time</Text>
        <Text className="mt-1 text-sm text-ink-muted">
          On-device usage from Android. Nothing is uploaded.
          {lastSyncedAt ? ` Last refresh ${new Date(lastSyncedAt).toLocaleTimeString()}.` : ''}
        </Text>

        <View className="mt-5 flex-row rounded-full bg-card p-1 dark:bg-card-dark">
          {SECTIONS.map((item) => (
            <Pressable
              key={item.value}
              onPress={() => setSection(item.value)}
              className={`flex-1 items-center rounded-full py-2 ${section === item.value ? 'bg-accent' : ''}`}>
              <Text className={`text-sm font-semibold ${section === item.value ? 'text-white' : 'text-ink dark:text-white'}`}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {error ? <Text className="mt-4 text-sm text-danger">{error}</Text> : null}

        {section !== 'dashboard' ? (
          <HistoryControls
            period={period}
            rangeLabel={overview?.rangeLabel ?? ''}
            onChangePeriod={(next) => {
              setPeriod(next);
              setAnchor(toDateKey(new Date()));
            }}
            onShift={(direction) => setAnchor((current) => shiftScreenTimeAnchor(period, current, direction))}
          />
        ) : null}

        {!overview ? (
          <Text className="mt-6 text-sm text-ink-muted">Loading usage from this device…</Text>
        ) : overview.apps.length === 0 ? (
          <View className="mt-6">
            <EmptyState
              title="No usage history"
              message="Android has not reported foreground app usage for this period yet. Use other apps, then refresh."
            />
          </View>
        ) : section === 'insights' ? (
          <Insights overview={overview} />
        ) : (
          <Dashboard overview={overview} icons={icons} trend={trend} showTrend={section === 'dashboard'} />
        )}

        <Pressable
          onPress={() => router.push('/screentime/categories')}
          className="mt-4 rounded-2xl bg-card px-4 py-4 dark:bg-card-dark">
          <Text className="text-base text-ink dark:text-white">Categorize applications</Text>
        </Pressable>

        {!batteryUnrestricted ? (
          <Pressable
            onPress={() => void openBatterySettings()}
            className="mt-3 rounded-2xl border border-line px-4 py-4 dark:border-line-dark">
            <Text className="text-sm leading-5 text-ink-muted">
              Android battery optimization can delay background refreshes. Opening Dayflow always refreshes usage. You
              can review battery settings if you want more frequent background updates.
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Dashboard({
  overview,
  icons,
  trend,
  showTrend,
}: {
  overview: ScreenTimeOverview;
  icons: Record<string, string | null>;
  trend: ScreenTimeOverview['trend'];
  showTrend: boolean;
}) {
  return (
    <View className="mt-5">
      <View className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
        <Text className="text-sm text-ink-muted">Total screen time</Text>
        <Text className="mt-1 text-5xl font-semibold tracking-tight text-ink dark:text-white">
          {formatDuration(overview.totalMs)}
        </Text>
        <Text className="mt-2 text-sm text-ink-muted">
          {overview.appsUsed} apps used
          {overview.mostUsedApp ? ` · Most used ${overview.mostUsedApp.appName}` : ''}
        </Text>
      </View>

      {showTrend ? (
        <View className="mt-4">
          <ScreenTimeChart data={trend} title="Daily screen-time trend" />
        </View>
      ) : null}

      <Text className="mb-3 mt-6 text-sm font-semibold uppercase tracking-wide text-ink-muted">App usage</Text>
      {overview.apps.map((app) => (
        <AppUsageRow key={app.packageName} app={app} iconBase64={icons[app.packageName]} />
      ))}
    </View>
  );
}

function Insights({ overview }: { overview: ScreenTimeOverview }) {
  const comparison = overview.insights.comparisonPercent;
  const comparisonLabel =
    comparison == null
      ? 'No previous period to compare yet.'
      : comparison === 0
        ? 'Same as the previous period.'
        : `${Math.abs(comparison)}% ${comparison > 0 ? 'higher' : 'lower'} than the previous period.`;

  return (
    <View className="mt-5 gap-3">
      <InsightCard label="Most-used application" value={overview.insights.mostUsedApp?.appName ?? 'None'} />
      <InsightCard label="Social media" value={formatDuration(overview.insights.socialMediaMs)} />
      <InsightCard label="Entertainment" value={formatDuration(overview.insights.entertainmentMs)} />
      <InsightCard label="Daily average" value={formatDuration(overview.insights.dailyAverageMs)} />
      <InsightCard label="Compared with previous period" value={comparisonLabel} />
      <View className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
        <Text className="text-sm text-ink-muted">Most distracting applications</Text>
        {overview.insights.distractingApps.length === 0 ? (
          <Text className="mt-2 text-sm text-ink-muted">Categorize social and entertainment apps to refine this list.</Text>
        ) : (
          overview.insights.distractingApps.map((app) => (
            <Text key={app.packageName} className="mt-2 text-base text-ink dark:text-white">
              {app.appName} · {formatDuration(app.totalForegroundDuration)} · {app.launchCount} launches
            </Text>
          ))
        )}
      </View>
    </View>
  );
}

function HistoryControls({
  period,
  rangeLabel,
  onChangePeriod,
  onShift,
}: {
  period: ScreenTimePeriod;
  rangeLabel: string;
  onChangePeriod: (period: ScreenTimePeriod) => void;
  onShift: (direction: -1 | 1) => void;
}) {
  const canShift = period !== 'today' && period !== 'yesterday';

  return (
    <View className="mt-5">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
        {PERIODS.map((item) => (
          <Pressable
            key={item.value}
            onPress={() => onChangePeriod(item.value)}
            className={`rounded-full px-4 py-2 ${period === item.value ? 'bg-accent' : 'bg-card dark:bg-card-dark'}`}>
            <Text className={period === item.value ? 'text-white' : 'text-ink dark:text-white'}>{item.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View className="mt-3 flex-row items-center justify-between rounded-3xl border border-line bg-card px-3 py-3 dark:border-line-dark dark:bg-card-dark">
        <Pressable onPress={() => onShift(-1)} className="p-2" disabled={!canShift} accessibilityLabel="Previous period">
          <ChevronLeft size={20} color={canShift ? '#6B6F76' : '#C5C8CE'} />
        </Pressable>
        <Text className="text-base font-semibold text-ink dark:text-white">{rangeLabel}</Text>
        <Pressable onPress={() => onShift(1)} className="p-2" disabled={!canShift} accessibilityLabel="Next period">
          <ChevronRight size={20} color={canShift ? '#6B6F76' : '#C5C8CE'} />
        </Pressable>
      </View>
    </View>
  );
}

function InsightCard({ label, value }: { label: string; value: string }) {
  return (
    <View className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
      <Text className="text-sm text-ink-muted">{label}</Text>
      <Text className="mt-1 text-xl font-semibold text-ink dark:text-white">{value}</Text>
    </View>
  );
}

function PermissionExplainer({
  title,
  message,
  primaryLabel,
  onPrimary,
  secondaryLabel,
  onSecondary,
}: {
  title: string;
  message: string;
  primaryLabel: string;
  onPrimary: () => void | Promise<void>;
  secondaryLabel: string;
  onSecondary: () => void;
}) {
  return (
    <SafeAreaView className="flex-1 bg-canvas px-5 dark:bg-canvas-dark" edges={['top']}>
      <Text className="mt-8 text-3xl font-semibold tracking-tight text-ink dark:text-white">{title}</Text>
      <Text className="mt-4 text-base leading-6 text-ink-muted">{message}</Text>
      <Pressable onPress={() => void onPrimary()} className="mt-8 items-center rounded-full bg-accent py-4">
        <Text className="text-base font-semibold text-white">{primaryLabel}</Text>
      </Pressable>
      <Pressable onPress={onSecondary} className="mt-3 items-center rounded-full py-4">
        <Text className="text-base font-semibold text-ink dark:text-white">{secondaryLabel}</Text>
      </Pressable>
    </SafeAreaView>
  );
}

function Gate({ title, message }: { title: string; message: string }) {
  return (
    <SafeAreaView className="flex-1 bg-canvas px-5 dark:bg-canvas-dark" edges={['top']}>
      <Text className="mt-8 text-3xl font-semibold tracking-tight text-ink dark:text-white">{title}</Text>
      <Text className="mt-4 text-base leading-6 text-ink-muted">{message}</Text>
    </SafeAreaView>
  );
}
