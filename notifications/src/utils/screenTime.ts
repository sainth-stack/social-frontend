import type {
  AppUsageCategory,
  AppUsageSummary,
  DailyUsageRecord,
  ScreenTimeInsights,
  ScreenTimePeriod,
  ScreenTimeTrendPoint,
} from '@/types';
import {
  addDays,
  addMonthKeys,
  addWeeks,
  addYears,
  formatLongDate,
  formatMonthYear,
  formatShortDate,
  formatWeekRange,
  getMonthDateKeys,
  getWeekDates,
  getYearDateKeys,
  parseDateKey,
  toDateKey,
} from '@/utils/date';

export const APP_USAGE_CATEGORIES: { value: AppUsageCategory; label: string }[] = [
  { value: 'social', label: 'Social' },
  { value: 'entertainment', label: 'Entertainment' },
  { value: 'productivity', label: 'Productivity' },
  { value: 'communication', label: 'Communication' },
  { value: 'other', label: 'Other' },
];

const SOCIAL_HINTS = [
  'instagram',
  'facebook',
  'fb.',
  'twitter',
  'x.android',
  'snapchat',
  'tiktok',
  'musically',
  'reddit',
  'pinterest',
  'linkedin',
  'threads',
  'tumblr',
];

const ENTERTAINMENT_HINTS = [
  'youtube',
  'netflix',
  'spotify',
  'twitch',
  'disney',
  'hotstar',
  'primevideo',
  'hulu',
  'hbo',
  'sonyliv',
  'jiocinema',
  'zee5',
  'mxplayer',
  'vlc',
];

const COMMUNICATION_HINTS = [
  'whatsapp',
  'telegram',
  'messenger',
  'signal',
  'discord',
  'slack',
  'gmail',
  'outlook',
  'messages',
  'mms',
  'dialer',
  'contacts',
];

const PRODUCTIVITY_HINTS = [
  'docs',
  'sheets',
  'office',
  'notion',
  'calendar',
  'keep',
  'todo',
  'drive',
  'dropbox',
  'chrome',
  'browser',
];

export function inferAppCategory(packageName: string, appName: string): AppUsageCategory {
  const haystack = `${packageName} ${appName}`.toLowerCase();
  if (SOCIAL_HINTS.some((hint) => haystack.includes(hint))) return 'social';
  if (ENTERTAINMENT_HINTS.some((hint) => haystack.includes(hint))) return 'entertainment';
  if (COMMUNICATION_HINTS.some((hint) => haystack.includes(hint))) return 'communication';
  if (PRODUCTIVITY_HINTS.some((hint) => haystack.includes(hint))) return 'productivity';
  return 'other';
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours <= 0 && minutes <= 0) return totalSeconds > 0 ? '<1m' : '0m';
  if (hours <= 0) return `${minutes}m`;
  if (minutes <= 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function getScreenTimeRange(
  period: ScreenTimePeriod,
  anchor: string,
  weekStartsOn: 0 | 1,
): { startDate: string; endDate: string; dates: string[]; rangeLabel: string } {
  if (period === 'today') {
    const today = toDateKey(new Date());
    return { startDate: today, endDate: today, dates: [today], rangeLabel: 'Today' };
  }
  if (period === 'yesterday') {
    const yesterday = addDays(toDateKey(new Date()), -1);
    return { startDate: yesterday, endDate: yesterday, dates: [yesterday], rangeLabel: 'Yesterday' };
  }
  if (period === 'week') {
    const dates = getWeekDates(anchor, weekStartsOn);
    return {
      startDate: dates[0] ?? anchor,
      endDate: dates[dates.length - 1] ?? anchor,
      dates,
      rangeLabel: formatWeekRange(dates[0] ?? anchor, dates[dates.length - 1] ?? anchor),
    };
  }
  if (period === 'month') {
    const date = parseDateKey(anchor);
    const dates = getMonthDateKeys(date);
    return {
      startDate: dates[0] ?? anchor,
      endDate: dates[dates.length - 1] ?? anchor,
      dates,
      rangeLabel: formatMonthYear(date),
    };
  }

  const year = parseDateKey(anchor).getFullYear();
  const dates = getYearDateKeys(year);
  return {
    startDate: dates[0] ?? `${year}-01-01`,
    endDate: dates[dates.length - 1] ?? `${year}-12-31`,
    dates,
    rangeLabel: String(year),
  };
}

export function shiftScreenTimeAnchor(period: ScreenTimePeriod, anchor: string, direction: -1 | 1): string {
  if (period === 'today' || period === 'yesterday') return addDays(anchor, direction);
  if (period === 'week') return addWeeks(anchor, direction);
  if (period === 'month') return addMonthKeys(anchor, direction);
  return addYears(anchor, direction);
}

export function previousScreenTimeRange(
  period: ScreenTimePeriod,
  startDate: string,
  endDate: string,
): { startDate: string; endDate: string } {
  if (period === 'today' || period === 'yesterday') {
    return { startDate: addDays(startDate, -1), endDate: addDays(endDate, -1) };
  }
  if (period === 'week') {
    return { startDate: addDays(startDate, -7), endDate: addDays(endDate, -7) };
  }
  if (period === 'month') {
    const previousStart = addMonthKeys(startDate, -1);
    const previousDates = getMonthDateKeys(parseDateKey(previousStart));
    return { startDate: previousDates[0] ?? previousStart, endDate: previousDates[previousDates.length - 1] ?? previousStart };
  }
  const previousStart = addYears(startDate, -1);
  const year = parseDateKey(previousStart).getFullYear();
  return { startDate: `${year}-01-01`, endDate: `${year}-12-31` };
}

export function aggregateUsage(
  records: DailyUsageRecord[],
  categories: Record<string, AppUsageCategory>,
  icons: Record<string, string | null> = {},
): AppUsageSummary[] {
  const totals = new Map<string, AppUsageSummary>();

  for (const record of records) {
    const current = totals.get(record.packageName);
    if (!current) {
      totals.set(record.packageName, {
        packageName: record.packageName,
        appName: record.appName,
        totalForegroundDuration: record.totalForegroundDuration,
        launchCount: record.launchCount,
        lastUsedAt: record.lastUsedAt,
        percentage: 0,
        category: categories[record.packageName] ?? inferAppCategory(record.packageName, record.appName),
        iconBase64: icons[record.packageName] ?? null,
      });
      continue;
    }

    current.totalForegroundDuration += record.totalForegroundDuration;
    current.launchCount += record.launchCount;
    current.appName = record.appName || current.appName;
    if (record.lastUsedAt && (!current.lastUsedAt || record.lastUsedAt > current.lastUsedAt)) {
      current.lastUsedAt = record.lastUsedAt;
    }
  }

  const apps = [...totals.values()].sort((a, b) => b.totalForegroundDuration - a.totalForegroundDuration);
  const total = apps.reduce((sum, app) => sum + app.totalForegroundDuration, 0);
  return apps.map((app) => ({
    ...app,
    percentage: total === 0 ? 0 : Math.round((app.totalForegroundDuration / total) * 1000) / 10,
  }));
}

export function buildTrend(dates: string[], records: DailyUsageRecord[], period: ScreenTimePeriod): ScreenTimeTrendPoint[] {
  const byDate = new Map<string, number>();
  for (const record of records) {
    byDate.set(record.usageDate, (byDate.get(record.usageDate) ?? 0) + record.totalForegroundDuration);
  }

  if (period === 'year') {
    const months = new Map<string, number>();
    for (const date of dates) {
      const monthKey = date.slice(0, 7);
      months.set(monthKey, (months.get(monthKey) ?? 0) + (byDate.get(date) ?? 0));
    }
    return [...months.entries()].map(([monthKey, durationMs]) => ({
      label: parseDateKey(`${monthKey}-01`).toLocaleDateString(undefined, { month: 'short' }),
      date: monthKey,
      durationMs,
    }));
  }

  return dates.map((date) => ({
    label: period === 'week' ? formatLongDate(date).slice(0, 3) : formatShortDate(date),
    date,
    durationMs: byDate.get(date) ?? 0,
  }));
}

export function buildInsights(
  apps: AppUsageSummary[],
  dates: string[],
  currentPeriodMs: number,
  previousPeriodMs: number,
): ScreenTimeInsights {
  const socialMediaMs = apps
    .filter((app) => app.category === 'social')
    .reduce((sum, app) => sum + app.totalForegroundDuration, 0);
  const entertainmentMs = apps
    .filter((app) => app.category === 'entertainment')
    .reduce((sum, app) => sum + app.totalForegroundDuration, 0);
  const distractingApps = [...apps]
    .filter((app) => app.category === 'social' || app.category === 'entertainment' || app.launchCount >= 8)
    .sort((a, b) => b.totalForegroundDuration - a.totalForegroundDuration)
    .slice(0, 5);
  const elapsedDays = Math.max(dates.filter((date) => date <= toDateKey(new Date())).length, 1);

  return {
    mostUsedApp: apps[0] ?? null,
    socialMediaMs,
    entertainmentMs,
    dailyAverageMs: Math.round(currentPeriodMs / elapsedDays),
    distractingApps,
    previousPeriodMs,
    currentPeriodMs,
    comparisonPercent:
      previousPeriodMs <= 0 ? null : Math.round(((currentPeriodMs - previousPeriodMs) / previousPeriodMs) * 1000) / 10,
  };
}

export function lastNDateKeys(count: number, endDate = toDateKey(new Date())): string[] {
  return Array.from({ length: count }, (_, index) => addDays(endDate, -(count - 1 - index)));
}
