import { TIME_OF_DAY_LABELS, TIME_OF_DAY_ORDER, WEEKDAYS } from '../constants/planner';
import type { ChartPoint, TaskPriority, TaskStatus, TimeOfDay } from '../types';
import { completionPercent, summarizeDay } from './analytics';
import { addDays, formatMonthKey, parseDateKey, timeOfDayFor } from './date';
import { rangeLength, type DateRange } from './ranges';

export interface InsightTask {
  scheduledDate: string;
  startTime: string;
  status: TaskStatus;
  priority: TaskPriority;
  categoryId: number | null;
  categoryName: string | null;
  categoryColor: string | null;
  goalId?: string | null;
  anytime?: boolean;
}

export interface InsightGoal {
  status: string;
  completedAt: string | null;
}

export interface Breakdown {
  key: string;
  label: string;
  color?: string;
  total: number;
  completed: number;
  eligible: number;
  percent: number;
}

export interface RangeTotals {
  total: number;
  completed: number;
  missed: number;
  skipped: number;
  pending: number;
  eligible: number;
  percent: number;
  activeDays: number;
  averageDaily: number;
}

export interface RangeInsights {
  totals: RangeTotals;
  previous: RangeTotals;
  percentDelta: number | null;
  completedDelta: number;
  bestDay: { date: string; percent: number; completed: number } | null;
  chart: ChartPoint[];
  chartGranularity: 'timeOfDay' | 'day' | 'month';
  byCategory: Breakdown[];
  byPriority: Breakdown[];
  byTimeOfDay: Breakdown[];
  byWeekday: Breakdown[];
  goalsCompleted: number;
  goalTaskPercent: number | null;
  tips: string[];
}

export interface Streaks {
  current: number;
  longest: number;
}

const PRIORITY_LABELS: Record<TaskPriority, string> = { high: 'High', medium: 'Medium', low: 'Low' };
const MAX_DAILY_POINTS = 62;

function inRange(tasks: InsightTask[], startDate: string, endDate: string): InsightTask[] {
  return tasks.filter((task) => task.scheduledDate >= startDate && task.scheduledDate <= endDate);
}

function breakdown(key: string, label: string, tasks: InsightTask[], color?: string): Breakdown {
  const completed = tasks.filter((task) => task.status === 'completed').length;
  const eligible = tasks.filter((task) => task.status !== 'skipped').length;
  return { key, label, color, total: tasks.length, completed, eligible, percent: completionPercent(completed, eligible) };
}

export function rangeTotals(tasks: InsightTask[], range: Pick<DateRange, 'startDate' | 'endDate' | 'dates'>): RangeTotals {
  const scoped = inRange(tasks, range.startDate, range.endDate);
  const count = (status: TaskStatus) => scoped.filter((task) => task.status === status).length;
  const completed = count('completed');
  const skipped = count('skipped');
  const eligible = scoped.length - skipped;
  const daily = range.dates.map((date) => summarizeDay(date, scoped));
  const withTasks = daily.filter((day) => day.eligible > 0);
  return {
    total: scoped.length,
    completed,
    missed: count('missed'),
    skipped,
    pending: count('pending'),
    eligible,
    percent: completionPercent(completed, eligible),
    activeDays: daily.filter((day) => day.completed > 0).length,
    averageDaily: withTasks.length === 0 ? 0 : Math.round(withTasks.reduce((sum, day) => sum + day.completionPercent, 0) / withTasks.length),
  };
}

/** A streak day is any day with at least one completed task; today does not break the streak until it ends. */
export function computeStreaks(tasks: InsightTask[], today: string): Streaks {
  const productive = new Set(tasks.filter((task) => task.status === 'completed').map((task) => task.scheduledDate));
  if (productive.size === 0) return { current: 0, longest: 0 };

  let current = 0;
  let cursor = productive.has(today) ? today : addDays(today, -1);
  while (productive.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }

  const sorted = [...productive].sort();
  let longest = 0;
  let run = 0;
  let previous: string | null = null;
  for (const date of sorted) {
    run = previous !== null && addDays(previous, 1) === date ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = date;
  }
  return { current, longest: Math.max(longest, current) };
}

function chartFor(range: DateRange, scoped: InsightTask[], startOfDay: string): Pick<RangeInsights, 'chart' | 'chartGranularity'> {
  if (range.dates.length === 1) {
    return {
      chartGranularity: 'timeOfDay',
      chart: TIME_OF_DAY_ORDER.map((slot) => {
        const slotTasks = scoped.filter((task) => !task.anytime && timeOfDayFor(task.startTime, startOfDay) === slot);
        const item = breakdown(slot, TIME_OF_DAY_LABELS[slot], slotTasks);
        return { label: item.label.slice(0, 3), completionPercent: item.percent, completed: item.completed, missed: slotTasks.filter((task) => task.status === 'missed').length };
      }),
    };
  }
  if (range.dates.length <= MAX_DAILY_POINTS) {
    const weekly = range.dates.length <= 7;
    return {
      chartGranularity: 'day',
      chart: range.dates.map((date) => {
        const day = summarizeDay(date, scoped);
        const label = weekly ? (WEEKDAYS[parseDateKey(date).getDay()]?.short ?? date.slice(8)) : String(Number(date.slice(8)));
        return { label, completionPercent: day.completionPercent, completed: day.completed, missed: day.missed };
      }),
    };
  }
  const months = [...new Set(range.dates.map((date) => date.slice(0, 7)))];
  return {
    chartGranularity: 'month',
    chart: months.map((month) => {
      const monthTasks = scoped.filter((task) => task.scheduledDate.startsWith(month));
      const item = breakdown(month, formatMonthKey(month), monthTasks);
      return { label: item.label.slice(0, 3), completionPercent: item.percent, completed: item.completed, missed: monthTasks.filter((task) => task.status === 'missed').length };
    }),
  };
}

function buildTips(insights: Omit<RangeInsights, 'tips'>): string[] {
  const tips: string[] = [];
  const meaningful = (items: Breakdown[]) => items.filter((item) => item.eligible >= 3);

  const slots = meaningful(insights.byTimeOfDay);
  if (slots.length >= 2) {
    const best = [...slots].sort((a, b) => b.percent - a.percent)[0];
    const worst = [...slots].sort((a, b) => a.percent - b.percent)[0];
    if (best && worst && best.percent - worst.percent >= 15) {
      tips.push(`You finish ${best.percent}% of ${best.label.toLowerCase()} tasks but only ${worst.percent}% in the ${worst.label.toLowerCase()}. Put important work in the ${best.label.toLowerCase()}.`);
    }
  }

  const high = insights.byPriority.find((item) => item.key === 'high');
  if (high && high.eligible >= 3 && high.percent < insights.totals.percent - 10) {
    tips.push(`High-priority tasks are completed less often (${high.percent}%) than your average (${insights.totals.percent}%). Try fewer, smaller high-priority tasks.`);
  }

  const weekdays = meaningful(insights.byWeekday);
  if (weekdays.length >= 4) {
    const best = [...weekdays].sort((a, b) => b.percent - a.percent)[0];
    const worst = [...weekdays].sort((a, b) => a.percent - b.percent)[0];
    if (best && worst && best.key !== worst.key && best.percent - worst.percent >= 20) {
      tips.push(`${best.label} is your strongest day (${best.percent}%); ${worst.label} is the weakest (${worst.percent}%). Plan lighter ${worst.label}s.`);
    }
  }

  const categories = meaningful(insights.byCategory);
  const lagging = [...categories].sort((a, b) => a.percent - b.percent)[0];
  if (lagging && categories.length >= 2 && lagging.percent < 50) {
    tips.push(`${lagging.label} tasks are slipping (${lagging.percent}% completed). Consider rescheduling or breaking them down.`);
  }

  if (insights.totals.missed > 0 && insights.totals.missed >= insights.totals.completed) {
    tips.push('More tasks were missed than completed. Reschedule missed tasks or plan fewer per day.');
  }
  if (insights.percentDelta !== null && insights.percentDelta >= 10) {
    tips.push(`Completion is up ${insights.percentDelta} points on the previous period. Keep it going.`);
  }
  return tips.slice(0, 4);
}

export function buildRangeInsights(
  range: DateRange,
  previousRange: DateRange,
  tasks: InsightTask[],
  goals: InsightGoal[],
  startOfDay: string,
  completedDateOf: (goal: InsightGoal) => string | null,
): RangeInsights {
  const scoped = inRange(tasks, range.startDate, range.endDate);
  const totals = rangeTotals(tasks, range);
  const previous = rangeTotals(tasks, previousRange);

  const days = range.dates.map((date) => summarizeDay(date, scoped)).filter((day) => day.eligible > 0);
  const best = [...days].sort((a, b) => b.completionPercent - a.completionPercent || b.completed - a.completed)[0];

  const categoryGroups = new Map<string, InsightTask[]>();
  for (const task of scoped) {
    const key = task.categoryId === null ? 'none' : String(task.categoryId);
    categoryGroups.set(key, [...(categoryGroups.get(key) ?? []), task]);
  }
  const byCategory = [...categoryGroups.entries()]
    .map(([key, group]) => breakdown(key, group[0]?.categoryName ?? 'Uncategorized', group, group[0]?.categoryColor ?? undefined))
    .sort((a, b) => b.total - a.total);

  const byPriority = (['high', 'medium', 'low'] as const).map((priority) =>
    breakdown(priority, PRIORITY_LABELS[priority], scoped.filter((task) => task.priority === priority)),
  );
  const byTimeOfDay = TIME_OF_DAY_ORDER.map((slot: TimeOfDay) =>
    breakdown(slot, TIME_OF_DAY_LABELS[slot], scoped.filter((task) => !task.anytime && timeOfDayFor(task.startTime, startOfDay) === slot)),
  );
  const byWeekday =
    rangeLength(range) >= 7
      ? WEEKDAYS.map((day) => breakdown(String(day.value), day.label, scoped.filter((task) => parseDateKey(task.scheduledDate).getDay() === day.value)))
      : [];

  const goalTasks = scoped.filter((task) => task.goalId);
  const goalTotals = breakdown('goals', 'Goals', goalTasks);
  const goalsCompleted = goals.filter((goal) => {
    if (goal.status !== 'completed') return false;
    const date = completedDateOf(goal);
    return date !== null && date >= range.startDate && date <= range.endDate;
  }).length;

  const base: Omit<RangeInsights, 'tips'> = {
    totals,
    previous,
    percentDelta: previous.eligible > 0 && totals.eligible > 0 ? totals.percent - previous.percent : null,
    completedDelta: totals.completed - previous.completed,
    bestDay: best && days.length > 1 ? { date: best.date, percent: best.completionPercent, completed: best.completed } : null,
    ...chartFor(range, scoped, startOfDay),
    byCategory,
    byPriority,
    byTimeOfDay,
    byWeekday,
    goalsCompleted,
    goalTaskPercent: goalTasks.length > 0 ? goalTotals.percent : null,
  };
  return { ...base, tips: buildTips(base) };
}
