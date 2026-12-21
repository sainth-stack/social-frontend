import { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppUsageRow } from '@/components/AppUsageRow';
import { EmptyState } from '@/components/EmptyState';
import { ProgressBar } from '@/components/GoalCard';
import { ChevronRight } from '@/components/icons';
import { AiSpark } from '@/components/Brand';
import { RangeSelector } from '@/components/RangeSelector';
import { ScreenTimeChart } from '@/components/ScreenTimeChart';
import { CATEGORY_COLORS, Change, MiniCard } from '@/components/UsageWidgets';
import { BackButton, Button, Card, Chip, Header, Section } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import { useScreenTime } from '@/contexts/ScreenTimeContext';
import { palette, useTheme } from '@/theme/tokens';
import { formatLongDate, formatShortDate, toDateKey } from '@/utils/date';
import { buildRange, previousRange, type DateRange } from '@/utils/ranges';
import { formatDuration, type ScreenTimeReport } from '@/utils/screenTime';

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'apps', label: 'Apps' },
  { value: 'insights', label: 'Insights' },
] as const;
type Tab = (typeof TABS)[number]['value'];

const IOS = Platform.OS === 'ios';

const COPY = IOS
  ? {
      unsupportedTitle: 'Screen time',
      unsupportedMessage:
        'Dayflow AI reads screen time through Apple Screen Time. This needs iOS 26.4 or newer and a development or release build of the app.',
      onboardingMessage:
        'Dayflow AI uses Apple Screen Time to read how long you use each app on this iPhone. This stays on your device. Dayflow AI does not collect passwords, messages, or browsing content, and it never uploads usage data.',
      grantLabel: 'Allow Screen Time access',
      deniedTitle: 'Screen Time access is off',
      deniedMessage:
        'Allow Dayflow AI to read Screen Time data. If you declined earlier, turn it back on in Settings → Screen Time → Apps With Screen Time Access. iOS lets only one app read this data at a time, so allowing another app switches it off here.',
      historyNote: 'Screen Time only shares recent days',
      emptyMessage: 'Screen Time has not reported app usage for this period. Pick another range, or use other apps and pull to refresh.',
    }
  : {
      unsupportedTitle: 'Android screen time',
      unsupportedMessage:
        'Dayflow AI reads usage statistics from Android Usage Access. This feature needs a development or release build on an Android device.',
      onboardingMessage:
        'Dayflow AI needs Android Usage Access to read how long each app stays in the foreground. This stays on your device. Dayflow AI does not collect passwords, messages, or browsing content, and it never uploads usage data.',
      grantLabel: 'Open usage access settings',
      deniedTitle: 'Usage access is turned off',
      deniedMessage:
        'Android requires a special Usage Access permission before any app can read screen time. Open Settings, find Dayflow AI, and turn on Permit usage access. Then return here and refresh.',
      historyNote: 'Android only keeps about a week of daily detail',
      emptyMessage: 'Android has not reported foreground app usage for this period. Pick another range, or use other apps and pull to refresh.',
    };

const PREVIOUS_LABEL: Record<DateRange['preset'], string> = {
  day: 'the day before',
  week: 'last week',
  month: 'last month',
  year: 'last year',
  custom: 'the previous period',
};

export function ScreenTimeScreen() {
  const theme = useTheme();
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
    loadReport,
    earliestDate,
  } = useScreenTime();
  const [tab, setTab] = useState<Tab>('overview');
  const [range, setRange] = useState(() => buildRange('day', toDateKey(new Date()), settings.weekStartsOn));
  const [report, setReport] = useState<ScreenTimeReport | null>(null);
  const [firstDate, setFirstDate] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'time' | 'opens'>('time');
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!granted) return;
    let cancelled = false;
    Promise.all([loadReport(range, previousRange(range, settings.weekStartsOn)), earliestDate()])
      .then(([next, first]) => {
        if (cancelled) return;
        setLoadError(null);
        setReport(next);
        setFirstDate(first);
      })
      .catch(() => {
        if (!cancelled) setLoadError('Could not load usage history. Pull down to refresh and try again.');
      });
    return () => {
      cancelled = true;
    };
  }, [granted, lastSyncedAt, loadReport, earliestDate, range, settings.weekStartsOn]);

  const sortedApps = useMemo(
    () => (report ? (sortBy === 'time' ? report.apps : [...report.apps].sort((a, b) => b.launchCount - a.launchCount)) : []),
    [report, sortBy],
  );

  if (!supported) {
    return (
      <Gate title={COPY.unsupportedTitle} message={COPY.unsupportedMessage} />
    );
  }

  if (!onboardingCompleted && !granted) {
    return (
      <PermissionExplainer
        title="See how you spend time on this phone"
        message={COPY.onboardingMessage}
        primaryLabel={COPY.grantLabel}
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
        title={COPY.deniedTitle}
        message={COPY.deniedMessage}
        primaryLabel={COPY.grantLabel}
        onPrimary={() => void openSettings()}
        secondaryLabel="I enabled access"
        onSecondary={() => void refreshUsage()}
      />
    );
  }

  const multiDay = range.dates.length > 1;
  const beforeTracking = firstDate !== null && range.startDate < firstDate;

  return (
    <Screen refreshing={syncing} onRefresh={() => void refreshUsage()}>
      <BackButton />
      <Header
        eyebrow="Find a healthier balance"
        title="Screen time"
        subtitle={`Usage stays on this device.${lastSyncedAt ? ` Updated ${new Date(lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : ''}`}
      />

      <View className="mt-5">
        <RangeSelector range={range} presets={['day', 'week', 'month', 'custom']} weekStartsOn={settings.weekStartsOn} onChange={setRange} allowFuture={false} />
      </View>

      <View className="mt-3 flex-row rounded-full border border-line bg-card p-1 dark:border-line-dark dark:bg-card-dark">
        {TABS.map((item) => (
          <Pressable
            key={item.value}
            accessibilityRole="button"
            accessibilityState={{ selected: tab === item.value }}
            onPress={() => setTab(item.value)}
            className={`min-h-9 flex-1 items-center justify-center rounded-full ${tab === item.value ? 'bg-accent' : ''}`}>
            <Text className={`text-sm font-semibold ${tab === item.value ? 'text-white' : 'text-ink dark:text-white'}`}>{item.label}</Text>
          </Pressable>
        ))}
      </View>

      {error || loadError ? <Text accessibilityLiveRegion="polite" className="mt-4 text-sm text-danger">{error || loadError}</Text> : null}
      {beforeTracking && firstDate ? (
        <Text className="mt-3 text-xs leading-5 text-ink-faint">
          Usage is recorded from {formatLongDate(firstDate)}. {COPY.historyNote}, so earlier days can&apos;t be shown. Averages use tracked days only.
        </Text>
      ) : null}

      {!report ? (
        <Text className="mt-6 text-sm text-ink-muted">Loading usage from this device…</Text>
      ) : report.apps.length === 0 ? (
        <View className="mt-6">
          <EmptyState title="No usage recorded" message={COPY.emptyMessage} />
        </View>
      ) : tab === 'overview' ? (
        <Overview report={report} range={range} multiDay={multiDay} />
      ) : tab === 'apps' ? (
        <View className="mt-5">
          <View className="mb-3 flex-row gap-2">
            <Chip label="Most time" selected={sortBy === 'time'} onPress={() => setSortBy('time')} />
            <Chip label="Most opened" selected={sortBy === 'opens'} onPress={() => setSortBy('opens')} />
          </View>
          {sortedApps.map((app) => (
            <AppUsageRow
              key={app.packageName}
              app={app}
              iconBase64={icons[app.packageName]}
              onPress={() => router.push({ pathname: '/screentime/app/[pkg]', params: { pkg: app.packageName, preset: range.preset, start: range.startDate, end: range.endDate } })}
            />
          ))}
        </View>
      ) : (
        <Insights report={report} range={range} multiDay={multiDay} />
      )}

      <Pressable accessibilityRole="button" onPress={() => router.push('/screentime/categories')}
        className="mt-6 flex-row items-center gap-3 rounded-3xl border border-line bg-card p-4 active:opacity-80 dark:border-line-dark dark:bg-card-dark">
        <View className="flex-1">
          <Text className="text-base font-semibold text-ink dark:text-white">Categorize applications</Text>
          <Text className="mt-1 text-xs leading-4 text-ink-muted">Correct categories make the social and entertainment numbers accurate.</Text>
        </View>
        <ChevronRight size={18} color={theme.muted} />
      </Pressable>

      {!batteryUnrestricted ? (
        <Pressable accessibilityRole="button" onPress={() => void openBatterySettings()} className="mt-3 rounded-3xl border border-line p-4 active:opacity-80 dark:border-line-dark">
          <Text className="text-sm leading-5 text-ink-muted">
            Android battery optimization can delay background refreshes. Opening Dayflow AI always refreshes usage. You can review battery settings if you want more frequent background updates.
          </Text>
        </Pressable>
      ) : null}
    </Screen>
  );
}

function Overview({ report, range, multiDay }: { report: ScreenTimeReport; range: DateRange; multiDay: boolean }) {
  return (
    <View className="mt-5 gap-3">
      <Card>
        <View className="flex-row items-start justify-between">
          <View>
            <Text className="text-sm text-ink-muted">{multiDay ? 'Daily average' : 'Total screen time'}</Text>
            <Text className="mt-1 text-5xl font-semibold tracking-tight text-ink dark:text-white">{formatDuration(multiDay ? report.dailyAverageMs : report.totalMs)}</Text>
          </View>
          <Change value={report.changePercent} against={PREVIOUS_LABEL[range.preset]} />
        </View>
        {multiDay ? <Text className="mt-2 text-sm text-ink-muted">{formatDuration(report.totalMs)} total across {report.daysWithData} tracked day{report.daysWithData === 1 ? '' : 's'}</Text> : null}
        <View className="mt-4 flex-row justify-between">
          <Stat label="Apps used" value={String(report.appsUsed)} />
          <Stat label="App opens" value={String(report.opens)} />
          <Stat label={multiDay ? 'Opens / day' : 'Top app'} value={multiDay ? String(report.daysWithData ? Math.round(report.opens / report.daysWithData) : 0) : formatDuration(report.mostUsedApp?.totalForegroundDuration ?? 0)} />
        </View>
      </Card>

      {multiDay ? (
        <ScreenTimeChart data={report.trend} title={report.trend.length > 62 ? 'Month by month' : 'Day by day'} />
      ) : (
        <Card className="gap-3">
          <Text className="text-sm text-ink-muted">Top apps</Text>
          {report.apps.slice(0, 5).map((app) => (
            <View key={app.packageName}>
              <View className="mb-1 flex-row justify-between">
                <Text className="flex-1 text-sm text-ink dark:text-white" numberOfLines={1}>{app.appName}</Text>
                <Text className="text-xs text-ink-muted">{formatDuration(app.totalForegroundDuration)}</Text>
              </View>
              <ProgressBar percent={app.percentage} color={CATEGORY_COLORS[app.category]} />
            </View>
          ))}
        </Card>
      )}

      {report.busiestDay && report.lightestDay ? (
        <View className="flex-row gap-3">
          <MiniCard label="Busiest day" value={formatDuration(report.busiestDay.durationMs)} detail={formatShortDate(report.busiestDay.date)} />
          <MiniCard label="Lightest day" value={formatDuration(report.lightestDay.durationMs)} detail={formatShortDate(report.lightestDay.date)} />
        </View>
      ) : null}

      <Section title="By category">
        <Card className="gap-3">
          {report.byCategory.map((item) => (
            <View key={item.category}>
              <View className="mb-1 flex-row items-center justify-between">
                <View className="flex-row items-center gap-2">
                  <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: CATEGORY_COLORS[item.category] }} />
                  <Text className="text-sm text-ink dark:text-white">{item.label}</Text>
                </View>
                <Text className="text-xs text-ink-muted">{item.percent}% · {formatDuration(item.durationMs)} · {item.apps} app{item.apps === 1 ? '' : 's'}</Text>
              </View>
              <ProgressBar percent={item.percent} color={CATEGORY_COLORS[item.category]} />
            </View>
          ))}
        </Card>
      </Section>
    </View>
  );
}

function Insights({ report, range, multiDay }: { report: ScreenTimeReport; range: DateRange; multiDay: boolean }) {
  const distractingShare = report.totalMs === 0 ? 0 : Math.round((report.distractingMs / report.totalMs) * 100);
  return (
    <View className="mt-5 gap-3">
      {report.tips.length > 0 ? (
        <Card className="gap-3">
          {report.tips.map((tip) => (
            <View key={tip} className="flex-row gap-2">
              <AiSpark size={16} color={palette.brand} />
              <Text className="flex-1 text-sm leading-5 text-ink dark:text-white">{tip}</Text>
            </View>
          ))}
        </Card>
      ) : null}
      <View className="flex-row gap-3">
        <MiniCard label="Social + entertainment" value={formatDuration(report.distractingMs)} detail={`${distractingShare}% of screen time`} />
        <MiniCard label="Most opened" value={report.mostOpenedApp?.appName ?? '–'} detail={report.mostOpenedApp ? `${report.mostOpenedApp.launchCount} opens` : 'No opens recorded'} />
      </View>
      <Card>
        <Text className="text-sm text-ink-muted">Compared with {PREVIOUS_LABEL[range.preset]}</Text>
        <View className="mt-3 flex-row justify-between">
          <Stat label={multiDay ? 'This period / day' : 'This day'} value={formatDuration(multiDay ? report.dailyAverageMs : report.totalMs)} />
          <Stat label={multiDay ? 'Before / day' : 'Day before'} value={report.previousDailyAverageMs ? formatDuration(multiDay ? report.previousDailyAverageMs : report.previousMs) : '–'} />
          <Stat label="Change" value={report.changePercent === null ? '–' : `${report.changePercent > 0 ? '+' : ''}${report.changePercent}%`} />
        </View>
      </Card>
      <Card>
        <Text className="text-sm text-ink-muted">Most distracting apps</Text>
        {report.distractingApps.length === 0 ? (
          <Text className="mt-2 text-sm text-ink-muted">No social or entertainment apps in this period. Categorize apps to refine this list.</Text>
        ) : (
          report.distractingApps.map((app) => (
            <Pressable key={app.packageName} accessibilityRole="button" onPress={() => router.push({ pathname: '/screentime/app/[pkg]', params: { pkg: app.packageName, preset: range.preset, start: range.startDate, end: range.endDate } })} className="mt-3">
              <View className="mb-1 flex-row justify-between">
                <Text className="flex-1 text-sm text-ink dark:text-white" numberOfLines={1}>{app.appName}</Text>
                <Text className="text-xs text-ink-muted">{formatDuration(app.totalForegroundDuration)} · {app.launchCount} opens</Text>
              </View>
              <ProgressBar percent={app.percentage} color={CATEGORY_COLORS[app.category]} />
            </Pressable>
          ))
        )}
      </Card>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-1">
      <Text className="text-lg font-semibold text-ink dark:text-white" numberOfLines={1}>{value}</Text>
      <Text className="text-xs text-ink-muted">{label}</Text>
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
      <BackButton />
      <Text className="mt-4 text-3xl font-semibold tracking-tight text-ink dark:text-white">{title}</Text>
      <Text className="mt-4 text-base leading-6 text-ink-muted">{message}</Text>
      <View className="mt-8 gap-2">
        <Button title={primaryLabel} onPress={() => void onPrimary()} />
        <Button title={secondaryLabel} variant="ghost" onPress={onSecondary} />
      </View>
      {IOS ? null : <View className="mt-6 rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
        <Text className="text-sm font-semibold text-ink dark:text-white">
          Android says &quot;App was denied access&quot;?
        </Text>
        <Text className="mt-2 text-sm leading-5 text-ink-muted">
          Android 13 and newer block this permission for apps installed from an APK file until you allow it once:
          open Dayflow AI&apos;s App info, tap the ⋮ menu at the top right, choose &quot;Allow restricted settings&quot;,
          confirm, then turn on Usage access again.
        </Text>
        <View className="mt-4 self-start"><Button size="sm" variant="secondary" title="Open Dayflow AI app info" onPress={() => void Linking.openSettings()} /></View>
      </View>}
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
