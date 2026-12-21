import { buildRangeInsights, computeStreaks, rangeTotals, type InsightTask } from './insights';
import { buildAppUsageReport, buildScreenTimeReport } from './screenTime';
import { describeSchedule, detectPlanDays, goalsFromPlan, planLengthLabel, scheduleLabel, type PlannedSchedule } from './planPrompt';
import type { DailyUsageRecord } from '../types';
import { buildRange, customRange, enumerateDates, previousRange, rangeLength, shiftRange } from './ranges';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function task(scheduledDate: string, status: InsightTask['status'], extra: Partial<InsightTask> = {}): InsightTask {
  return {
    scheduledDate,
    status,
    startTime: '09:00',
    priority: 'medium',
    categoryId: 1,
    categoryName: 'Work',
    categoryColor: '#3D5AFE',
    goalId: null,
    ...extra,
  };
}

const week = buildRange('week', '2026-12-16', 1);
assert(week.startDate === '2026-12-14' && week.endDate === '2026-12-20', 'week range starts on Monday');
assert(previousRange(week, 1).startDate === '2026-12-07', 'previous week is the week before');
assert(shiftRange(buildRange('month', '2026-01-31', 1), 1, 1).startDate === '2026-02-01', 'month shift handles month ends');
assert(buildRange('day', '2026-12-16', 1).dates.length === 1, 'day range has one date');

const custom = customRange('2026-12-10', '2026-12-01');
assert(custom.startDate === '2026-12-01' && custom.endDate === '2026-12-10', 'custom range orders its dates');
assert(rangeLength(custom) === 10, 'custom range length is inclusive');
const previousCustom = previousRange(custom, 1);
assert(previousCustom.startDate === '2026-11-21' && previousCustom.endDate === '2026-11-30', 'previous custom range has the same length');
assert(customRange('2025-01-01', '2026-12-31').dates.length === 366, 'custom ranges are capped');
assert(enumerateDates('2026-02-27', '2026-03-02').length === 4, 'enumerates across month ends');

const tasks: InsightTask[] = [
  task('2026-12-14', 'completed', { startTime: '08:00', priority: 'high', goalId: 'g1' }),
  task('2026-12-14', 'completed', { startTime: '09:30' }),
  task('2026-12-15', 'missed', { startTime: '19:00', priority: 'high', goalId: 'g1' }),
  task('2026-12-15', 'skipped', { categoryId: 2, categoryName: 'Health', categoryColor: '#2E9E6A' }),
  task('2026-12-16', 'completed', { categoryId: 2, categoryName: 'Health', categoryColor: '#2E9E6A' }),
  task('2026-12-17', 'pending', { startTime: '14:00' }),
  task('2026-12-08', 'missed'),
  task('2026-12-09', 'completed'),
];

const totals = rangeTotals(tasks, week);
assert(totals.total === 6 && totals.completed === 3, 'range totals only count tasks in range');
assert(totals.eligible === 5 && totals.percent === 60, 'skipped tasks are excluded from completion');
assert(totals.activeDays === 2, 'active days count days with a completion');

const insights = buildRangeInsights(week, previousRange(week, 1), tasks, [
  { status: 'completed', completedAt: '2026-12-15' },
  { status: 'completed', completedAt: '2026-12-01' },
  { status: 'active', completedAt: null },
], '05:00', (goal) => goal.completedAt);
assert(insights.previous.percent === 50, 'previous period is summarized');
assert(insights.percentDelta === 10, 'delta compares completion rates');
assert(insights.completedDelta === 2, 'completed delta compares counts');
assert(insights.chart.length === 7 && insights.chartGranularity === 'day', 'week chart has daily points');
assert(insights.byCategory[0]?.label === 'Work' && insights.byCategory.length === 2, 'categories are grouped and sorted by size');
const high = insights.byPriority.find((item) => item.key === 'high');
assert(high?.percent === 50, 'priority breakdown computes completion');
const morning = insights.byTimeOfDay.find((item) => item.key === 'morning');
assert(morning?.completed === 3 && morning.total === 4 && morning.percent === 100, 'time of day uses start time');
assert(insights.byWeekday.length === 7, 'weekday breakdown is shown for week ranges');
assert(insights.goalsCompleted === 1, 'only goals completed in range are counted');
assert(insights.goalTaskPercent === 50, 'goal task percent uses linked tasks');
assert(insights.bestDay?.date === '2026-12-14', 'best day picks the highest completion');

const dayInsights = buildRangeInsights(buildRange('day', '2026-12-14', 1), buildRange('day', '2026-12-13', 1), tasks, [], '05:00', () => null);
assert(dayInsights.chartGranularity === 'timeOfDay' && dayInsights.chart.length === 4, 'day chart groups by time of day');
assert(dayInsights.percentDelta === null, 'no delta without previous data');

const yearInsights = buildRangeInsights(buildRange('year', '2026-06-01', 1), buildRange('year', '2025-06-01', 1), tasks, [], '05:00', () => null);
assert(yearInsights.chartGranularity === 'month' && yearInsights.chart.length === 12, 'year chart is monthly');

const streaks = computeStreaks(
  [
    task('2026-12-20', 'pending'),
    task('2026-12-19', 'completed'),
    task('2026-12-18', 'completed'),
    task('2026-12-17', 'missed'),
    task('2026-12-10', 'completed'),
    task('2026-12-11', 'completed'),
    task('2026-12-12', 'completed'),
  ],
  '2026-12-20',
);
assert(streaks.current === 2, 'current streak counts back from yesterday when today is open');
assert(streaks.longest === 3, 'longest streak finds the best run');
assert(computeStreaks([], '2026-12-20').current === 0, 'empty history has no streak');

function usage(usageDate: string, packageName: string, minutes: number, launchCount: number): DailyUsageRecord {
  return { usageDate, packageName, appName: packageName.split('.').pop() ?? packageName, totalForegroundDuration: minutes * 60_000, launchCount, lastUsedAt: `${usageDate}T10:00:00.000Z`, updatedAt: '' };
}

const usageWeek = buildRange('week', '2026-12-16', 1);
const usageRecords = [
  usage('2026-12-14', 'com.instagram.android', 60, 30),
  usage('2026-12-14', 'com.google.android.gm', 20, 5),
  usage('2026-12-15', 'com.instagram.android', 30, 10),
  usage('2026-12-16', 'com.notion.id', 90, 3),
];
const previousUsage = [usage('2026-12-08', 'com.instagram.android', 100, 10)];
const report = buildScreenTimeReport(usageWeek, previousRange(usageWeek, 1), usageRecords, previousUsage, {});
assert(report.totalMs === 200 * 60_000, 'report totals all usage');
assert(report.daysWithData === 3, 'only tracked days count');
assert(report.dailyAverageMs === Math.round((200 * 60_000) / 3), 'daily average ignores untracked days');
assert(report.changePercent === Math.round(((200 / 3 - 100) / 100) * 100), 'change compares daily averages');
assert(report.opens === 48, 'opens are summed');
assert(report.busiestDay?.date === '2026-12-16' && report.lightestDay?.date === '2026-12-15', 'busiest and lightest days');
assert(report.byCategory[0]?.category === 'social' && report.byCategory[0].percent === 45, 'category share is computed');
assert(report.mostOpenedApp?.packageName === 'com.instagram.android', 'most opened app');
assert(report.trend.length === 7, 'week trend is daily');

const appReport = buildAppUsageReport('com.instagram.android', usageWeek, usageRecords, previousUsage, {});
assert(appReport.totalMs === 90 * 60_000 && appReport.opens === 40, 'app report totals');
assert(appReport.sharePercent === 45, 'app share of screen time');
assert(appReport.averageSessionMs === Math.round((90 * 60_000) / 40), 'average session length');
assert(appReport.daysUsed === 2 && appReport.busiestDay?.date === '2026-12-14', 'app busiest day');
assert(appReport.changePercent === -10, 'app change against previous period');

assert(detectPlanDays('Run a 10K in 8 weeks') === 56, 'detects weeks');
assert(detectPlanDays('read every night for a month') === 30, 'detects "a month"');
assert(detectPlanDays('finish in three weeks') === 21, 'detects word numbers');
assert(detectPlanDays('practice for 3 days') === 7, 'short plans are at least a week');
assert(detectPlanDays('get fit in 6 months') === 90, 'long plans are capped');
assert(detectPlanDays('learn guitar') === null, 'no timeframe means default');
assert(planLengthLabel(28) === '4 weeks' && planLengthLabel(7) === '1 week' && planLengthLabel(30) === '30 days', 'plan length labels');
assert(scheduleLabel({ date: '2026-12-21', repeatType: 'custom', repeatDays: [5, 1, 3] }) === 'Every Mon, Wed, Fri', 'repeat days are sorted');
assert(scheduleLabel({ date: '2026-12-21', repeatType: 'weekdays', repeatDays: [] }) === 'Weekdays', 'weekday label');

const planned = (title: string, extra: Partial<PlannedSchedule> = {}): PlannedSchedule => ({
  title, description: null, date: '2026-12-21', startTime: '21:00', endTime: '21:30', anytime: false, repeatType: 'daily', repeatDays: [], untilDate: '2027-01-20', category: null, ...extra,
});
const single = goalsFromPlan({ title: 'Read more', description: 'Finish 2 books', category: 'Personal' }, [planned('Read 20 pages')]);
assert(single.length === 1 && single[0]?.title === 'Read more' && single[0].category === 'Personal', 'one schedule keeps the goal');
assert(single[0]?.schedule.untilDate === '2027-01-20' && single[0].schedule.endTime === '21:30', 'schedule carries over');
const split = goalsFromPlan({ title: 'Get fit', description: null, category: 'Health' }, [planned('Run'), planned('Stretch', { endTime: '20:00', category: 'Exercise' })]);
assert(split.map((goal) => goal.title).join() === 'Run,Stretch', 'several schedules become separate goals');
assert(split[0]?.category === 'Health' && split[1]?.category === 'Exercise' && split[1]?.schedule.endTime === null, 'split goals inherit category; bad end times drop');
assert(goalsFromPlan(null, [planned('Pay rent', { repeatType: 'none', untilDate: '2027-01-01' })])[0]?.schedule.untilDate === null, 'one-time goals have no end date');
const summary = describeSchedule({ startDate: '2026-12-21', anytime: false, startTime: '21:00', endTime: '21:30', repeatType: 'daily', repeatDays: [], untilDate: null });
assert(summary.startsWith('Every day · ') && summary.endsWith(' · 30m'), 'schedule summary');
assert(describeSchedule({ startDate: '2026-12-21', anytime: true, startTime: '00:00', endTime: null, repeatType: 'weekdays', repeatDays: [], untilDate: null }) === 'Weekdays · Any time of day', 'anytime summary');
assert(goalsFromPlan(null, [planned('Drink water', { anytime: true })])[0]?.schedule.endTime === null, 'anytime goals have no end time');

console.log('Insight tests passed');
