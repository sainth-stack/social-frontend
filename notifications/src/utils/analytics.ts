import type {
  ChartPoint,
  DayStats,
  MonthStats,
  PeriodAnalytics,
  PeriodFilter,
  ProductivityOverview,
  TaskStatus,
} from '../types';
import {
  formatMonthKey,
  formatMonthYear,
  formatWeekRange,
  getMonthDateKeys,
  getWeekDates,
  getYearDateKeys,
  getYearMonthKeys,
  parseDateKey,
} from './date';

export interface AnalyticsTask {
  scheduledDate: string;
  status: TaskStatus;
}

export function completionPercent(completed: number, eligible: number): number {
  if (eligible <= 0) return 0;
  return Math.round((completed / eligible) * 100);
}

export function summarizeDay(date: string, tasks: AnalyticsTask[]): DayStats {
  const dayTasks = tasks.filter((task) => task.scheduledDate === date);
  const completed = dayTasks.filter((task) => task.status === 'completed').length;
  const missed = dayTasks.filter((task) => task.status === 'missed').length;
  const skipped = dayTasks.filter((task) => task.status === 'skipped').length;
  const pending = dayTasks.filter((task) => task.status === 'pending').length;
  const total = dayTasks.length;
  const eligible = total - skipped;

  return {
    date,
    total,
    completed,
    missed,
    skipped,
    pending,
    eligible,
    completionPercent: completionPercent(completed, eligible),
  };
}

export function summarizePeriod(dates: string[], tasks: AnalyticsTask[]): PeriodAnalytics {
  const daily = dates.map((date) => summarizeDay(date, tasks));
  const completed = daily.reduce((sum, day) => sum + day.completed, 0);
  const missed = daily.reduce((sum, day) => sum + day.missed, 0);
  const skipped = daily.reduce((sum, day) => sum + day.skipped, 0);
  const pending = daily.reduce((sum, day) => sum + day.pending, 0);
  const total = daily.reduce((sum, day) => sum + day.total, 0);
  const eligible = total - skipped;
  const daysWithEligible = daily.filter((day) => day.eligible > 0);
  const averageCompletionRate =
    daysWithEligible.length === 0
      ? 0
      : Math.round(
          daysWithEligible.reduce((sum, day) => sum + day.completionPercent, 0) / daysWithEligible.length,
        );

  const bestDay =
    daysWithEligible.length === 0
      ? null
      : [...daysWithEligible].sort((a, b) => {
          if (b.completionPercent !== a.completionPercent) {
            return b.completionPercent - a.completionPercent;
          }
          return b.completed - a.completed;
        })[0] ?? null;

  return {
    total,
    completed,
    missed,
    skipped,
    pending,
    eligible,
    completionPercent: completionPercent(completed, eligible),
    daily,
    bestDay,
    averageCompletionRate,
  };
}

export function summarizeMonth(monthKey: string, tasks: AnalyticsTask[]): MonthStats {
  const dates = getMonthDateKeys(parseDateKey(`${monthKey}-01`));
  const period = summarizePeriod(dates, tasks);
  return {
    monthKey,
    label: formatMonthKey(monthKey),
    total: period.total,
    completed: period.completed,
    missed: period.missed,
    skipped: period.skipped,
    pending: period.pending,
    eligible: period.eligible,
    completionPercent: period.completionPercent,
  };
}

export function getPeriodBounds(
  period: PeriodFilter,
  anchor: string,
  weekStartsOn: 0 | 1,
): { startDate: string; endDate: string; dates: string[]; rangeLabel: string } {
  if (period === 'week') {
    const dates = getWeekDates(anchor, weekStartsOn);
    const startDate = dates[0] ?? anchor;
    const endDate = dates[dates.length - 1] ?? anchor;
    return { startDate, endDate, dates, rangeLabel: formatWeekRange(startDate, endDate) };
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

function toChartPoints(period: PeriodFilter, daily: DayStats[], monthly: MonthStats[]): ChartPoint[] {
  if (period === 'year') {
    return monthly.map((month) => ({
      label: month.label,
      completionPercent: month.completionPercent,
      completed: month.completed,
      missed: month.missed,
    }));
  }

  return daily.map((day) => ({
    label: day.date.slice(8),
    completionPercent: day.completionPercent,
    completed: day.completed,
    missed: day.missed,
  }));
}

export function buildProductivityOverview(
  period: PeriodFilter,
  anchor: string,
  weekStartsOn: 0 | 1,
  tasks: AnalyticsTask[],
): ProductivityOverview {
  const bounds = getPeriodBounds(period, anchor, weekStartsOn);
  const summary = summarizePeriod(bounds.dates, tasks);
  const year = parseDateKey(anchor).getFullYear();
  const monthly = period === 'year' ? getYearMonthKeys(year).map((monthKey) => summarizeMonth(monthKey, tasks)) : [];
  const monthsWithEligible = monthly.filter((month) => month.eligible > 0);
  const bestMonth =
    monthsWithEligible.length === 0
      ? null
      : [...monthsWithEligible].sort((a, b) => {
          if (b.completionPercent !== a.completionPercent) {
            return b.completionPercent - a.completionPercent;
          }
          return b.completed - a.completed;
        })[0] ?? null;

  const weekdayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const chart =
    period === 'week'
      ? summary.daily.map((day) => ({
          label: weekdayLabels[parseDateKey(day.date).getDay()] ?? day.date.slice(8),
          completionPercent: day.completionPercent,
          completed: day.completed,
          missed: day.missed,
        }))
      : toChartPoints(period, summary.daily, monthly);

  return {
    period,
    startDate: bounds.startDate,
    endDate: bounds.endDate,
    rangeLabel: bounds.rangeLabel,
    score: summary.completionPercent,
    total: summary.total,
    completed: summary.completed,
    missed: summary.missed,
    skipped: summary.skipped,
    pending: summary.pending,
    eligible: summary.eligible,
    averageDailyProductivity: summary.averageCompletionRate,
    bestDay: summary.bestDay,
    bestMonth,
    daily: summary.daily,
    monthly,
    chart,
  };
}

export function isMissedCandidate(status: TaskStatus): boolean {
  return status === 'pending';
}

export function taskDeadline(dateKey: string, startTime: string, endTime: string | null, anytime = false): Date {
  const time = anytime ? '23:59' : endTime && endTime.length > 0 ? endTime : startTime;
  const [year, month, day] = dateKey.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1, hours ?? 0, minutes ?? 0, 0, 0);
}

export function shouldMarkMissed(
  status: TaskStatus,
  dateKey: string,
  startTime: string,
  endTime: string | null,
  now: Date,
  anytime = false,
): boolean {
  if (!isMissedCandidate(status)) return false;
  // An anytime check-in can still be done until the day is over.
  return now.getTime() > taskDeadline(dateKey, startTime, endTime, anytime).getTime() + (anytime ? 60_000 : 0);
}
