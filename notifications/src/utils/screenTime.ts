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

export interface UsageRange {
  startDate: string;
  endDate: string;
  dates: string[];
}

export interface CategoryUsage {
  category: AppUsageCategory;
  label: string;
  durationMs: number;
  percent: number;
  apps: number;
}

export interface UsageDay {
  date: string;
  durationMs: number;
}

export interface ScreenTimeReport {
  totalMs: number;
  previousMs: number;
  changePercent: number | null;
  dailyAverageMs: number;
  previousDailyAverageMs: number;
  daysWithData: number;
  appsUsed: number;
  opens: number;
  apps: AppUsageSummary[];
  trend: ScreenTimeTrendPoint[];
  byCategory: CategoryUsage[];
  busiestDay: UsageDay | null;
  lightestDay: UsageDay | null;
  mostUsedApp: AppUsageSummary | null;
  mostOpenedApp: AppUsageSummary | null;
  distractingApps: AppUsageSummary[];
  distractingMs: number;
  tips: string[];
}

export interface AppUsageReport {
  packageName: string;
  appName: string;
  category: AppUsageCategory;
  totalMs: number;
  previousMs: number;
  changePercent: number | null;
  opens: number;
  daysUsed: number;
  dailyAverageMs: number;
  averageSessionMs: number;
  sharePercent: number;
  lastUsedAt: string | null;
  busiestDay: UsageDay | null;
  trend: ScreenTimeTrendPoint[];
}

const MAX_DAILY_TREND_POINTS = 62;

const MIN_COMPARABLE_MS = 60_000;

/** Percentage change, or null when the earlier period is too small (under a minute) to compare against meaningfully. */
function changeOf(current: number, previous: number): number | null {
  if (previous < MIN_COMPARABLE_MS) return null;
  return Math.round(((current - previous) / previous) * 100);
}

function totalsByDate(records: DailyUsageRecord[]): Map<string, number> {
  const byDate = new Map<string, number>();
  for (const record of records) {
    byDate.set(record.usageDate, (byDate.get(record.usageDate) ?? 0) + record.totalForegroundDuration);
  }
  return byDate;
}

/** Days that Dayflow actually has usage for; Android only keeps per-day history for about a week, so averages ignore untracked days. */
function trackedDays(range: UsageRange, byDate: Map<string, number>): UsageDay[] {
  return range.dates.filter((date) => byDate.has(date)).map((date) => ({ date, durationMs: byDate.get(date) ?? 0 }));
}

export function buildUsageTrend(range: UsageRange, records: DailyUsageRecord[]): ScreenTimeTrendPoint[] {
  const byDate = totalsByDate(records);
  if (range.dates.length > MAX_DAILY_TREND_POINTS) {
    const months = new Map<string, number>();
    for (const date of range.dates) {
      const monthKey = date.slice(0, 7);
      months.set(monthKey, (months.get(monthKey) ?? 0) + (byDate.get(date) ?? 0));
    }
    return [...months.entries()].map(([monthKey, durationMs]) => ({
      label: parseDateKey(`${monthKey}-01`).toLocaleDateString(undefined, { month: 'short' }),
      date: monthKey,
      durationMs,
    }));
  }
  return range.dates.map((date) => ({
    label: range.dates.length <= 7 ? formatLongDate(date).slice(0, 3) : String(Number(date.slice(8))),
    date,
    durationMs: byDate.get(date) ?? 0,
  }));
}

function extremes(days: UsageDay[]): { busiestDay: UsageDay | null; lightestDay: UsageDay | null } {
  if (days.length < 2) return { busiestDay: null, lightestDay: null };
  const sorted = [...days].sort((a, b) => b.durationMs - a.durationMs);
  return { busiestDay: sorted[0] ?? null, lightestDay: sorted[sorted.length - 1] ?? null };
}

export function buildScreenTimeReport(
  range: UsageRange,
  previousRange: UsageRange,
  records: DailyUsageRecord[],
  previousRecords: DailyUsageRecord[],
  categories: Record<string, AppUsageCategory>,
): ScreenTimeReport {
  const apps = aggregateUsage(records, categories);
  const totalMs = apps.reduce((sum, app) => sum + app.totalForegroundDuration, 0);
  const previousMs = previousRecords.reduce((sum, record) => sum + record.totalForegroundDuration, 0);
  const days = trackedDays(range, totalsByDate(records));
  const previousDays = trackedDays(previousRange, totalsByDate(previousRecords));
  const dailyAverageMs = days.length === 0 ? 0 : Math.round(totalMs / days.length);
  const previousDailyAverageMs = previousDays.length === 0 ? 0 : Math.round(previousMs / previousDays.length);

  const byCategory = APP_USAGE_CATEGORIES.map(({ value, label }) => {
    const members = apps.filter((app) => app.category === value);
    const durationMs = members.reduce((sum, app) => sum + app.totalForegroundDuration, 0);
    return { category: value, label, durationMs, apps: members.length, percent: totalMs === 0 ? 0 : Math.round((durationMs / totalMs) * 100) };
  })
    .filter((item) => item.durationMs > 0)
    .sort((a, b) => b.durationMs - a.durationMs);

  const distractingApps = apps
    .filter((app) => app.category === 'social' || app.category === 'entertainment')
    .slice(0, 5);
  const distractingMs = apps
    .filter((app) => app.category === 'social' || app.category === 'entertainment')
    .reduce((sum, app) => sum + app.totalForegroundDuration, 0);
  const mostOpenedApp = [...apps].sort((a, b) => b.launchCount - a.launchCount)[0] ?? null;

  // Compare daily averages so partially tracked periods are not penalised.
  const changePercent = changeOf(dailyAverageMs, previousDailyAverageMs);
  const report: Omit<ScreenTimeReport, 'tips'> = {
    totalMs,
    previousMs,
    changePercent,
    dailyAverageMs,
    previousDailyAverageMs,
    daysWithData: days.length,
    appsUsed: apps.length,
    opens: apps.reduce((sum, app) => sum + app.launchCount, 0),
    apps,
    trend: buildUsageTrend(range, records),
    byCategory,
    ...extremes(days),
    mostUsedApp: apps[0] ?? null,
    mostOpenedApp: mostOpenedApp && mostOpenedApp.launchCount > 0 ? mostOpenedApp : null,
    distractingApps,
    distractingMs,
  };
  return { ...report, tips: screenTimeTips(report) };
}

function screenTimeTips(report: Omit<ScreenTimeReport, 'tips'>): string[] {
  const tips: string[] = [];
  if (report.totalMs === 0) return tips;
  const distractingShare = Math.round((report.distractingMs / report.totalMs) * 100);
  if (distractingShare >= 40) {
    tips.push(`${distractingShare}% of your screen time went to social and entertainment apps.`);
  }
  if (report.changePercent !== null && Math.abs(report.changePercent) >= 10) {
    tips.push(
      report.changePercent > 0
        ? `Your daily average is up ${report.changePercent}% on the previous period.`
        : `Nice — your daily average is down ${Math.abs(report.changePercent)}% on the previous period.`,
    );
  }
  const top = report.mostUsedApp;
  if (top && top.percentage >= 30) {
    tips.push(`${top.appName} alone took ${Math.round(top.percentage)}% of your screen time.`);
  }
  if (report.mostOpenedApp && report.daysWithData > 0) {
    const perDay = Math.round(report.mostOpenedApp.launchCount / report.daysWithData);
    if (perDay >= 20) tips.push(`You opened ${report.mostOpenedApp.appName} about ${perDay} times a day. Try turning off its notifications.`);
  }
  return tips.slice(0, 4);
}

export function buildAppUsageReport(
  packageName: string,
  range: UsageRange,
  records: DailyUsageRecord[],
  previousRecords: DailyUsageRecord[],
  categories: Record<string, AppUsageCategory>,
): AppUsageReport {
  const own = records.filter((record) => record.packageName === packageName);
  const previousOwn = previousRecords.filter((record) => record.packageName === packageName);
  const allTotal = records.reduce((sum, record) => sum + record.totalForegroundDuration, 0);
  const totalMs = own.reduce((sum, record) => sum + record.totalForegroundDuration, 0);
  const previousMs = previousOwn.reduce((sum, record) => sum + record.totalForegroundDuration, 0);
  const opens = own.reduce((sum, record) => sum + record.launchCount, 0);
  const days = trackedDays(range, totalsByDate(records));
  const usedDays = trackedDays(range, totalsByDate(own)).filter((day) => day.durationMs > 0);
  const appName = own.find((record) => record.appName)?.appName ?? previousOwn[0]?.appName ?? packageName;
  const lastUsedAt = own.reduce<string | null>((latest, record) => (record.lastUsedAt && (!latest || record.lastUsedAt > latest) ? record.lastUsedAt : latest), null);
  const sorted = [...usedDays].sort((a, b) => b.durationMs - a.durationMs);

  return {
    packageName,
    appName,
    category: categories[packageName] ?? inferAppCategory(packageName, appName),
    totalMs,
    previousMs,
    changePercent: changeOf(totalMs, previousMs),
    opens,
    daysUsed: usedDays.length,
    dailyAverageMs: days.length === 0 ? 0 : Math.round(totalMs / days.length),
    averageSessionMs: opens === 0 ? 0 : Math.round(totalMs / opens),
    sharePercent: allTotal === 0 ? 0 : Math.round((totalMs / allTotal) * 100),
    lastUsedAt,
    busiestDay: sorted[0] ?? null,
    trend: buildUsageTrend(range, own),
  };
}
