import {
  buildProductivityOverview,
  completionPercent,
  shouldMarkMissed,
  summarizeDay,
  summarizePeriod,
} from './analytics';
import { enumerateOccurrenceDates, occursOnDate } from './recurrence';
import { aggregateUsage, formatDuration, inferAppCategory } from './screenTime';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

assert(completionPercent(6, 9) === 67, 'completion percent rounds correctly');
assert(completionPercent(0, 0) === 0, 'empty eligible set is 0');

const day = summarizeDay('2026-12-19', [
  { scheduledDate: '2026-12-19', status: 'completed' },
  { scheduledDate: '2026-12-19', status: 'completed' },
  { scheduledDate: '2026-12-19', status: 'skipped' },
  { scheduledDate: '2026-12-19', status: 'missed' },
  { scheduledDate: '2026-12-19', status: 'pending' },
]);
assert(day.eligible === 4, 'skipped tasks are excluded from eligible count');
assert(day.completionPercent === 50, 'skipped tasks do not reduce completion');

const week = summarizePeriod(
  ['2026-12-14', '2026-12-15'],
  [
    { scheduledDate: '2026-12-14', status: 'completed' },
    { scheduledDate: '2026-12-15', status: 'missed' },
  ],
);
assert(week.bestDay?.date === '2026-12-14', 'best day uses completion rate');

const overviewTasks = [
  { scheduledDate: '2026-12-14', status: 'completed' as const },
  { scheduledDate: '2026-12-15', status: 'skipped' as const },
  { scheduledDate: '2026-12-16', status: 'missed' as const },
  { scheduledDate: '2026-12-16', status: 'completed' as const },
];
const weekOverview = buildProductivityOverview('week', '2026-12-16', 1, overviewTasks);
assert(weekOverview.score === 67, 'weekly score excludes skipped tasks');
assert(weekOverview.completed === 2, 'weekly completed count uses sqlite-shaped records');
assert(weekOverview.bestDay?.date === '2026-12-14', 'weekly best day is calculated');
assert(weekOverview.daily.length === 7, 'week view includes seven days');
assert(weekOverview.daily.some((day) => day.eligible === 0 && day.completionPercent === 0), 'empty days stay at 0%');

const monthOverview = buildProductivityOverview('month', '2026-12-16', 1, overviewTasks);
assert(monthOverview.rangeLabel.includes('2026'), 'month range is labeled');
assert(monthOverview.averageDailyProductivity === 75, 'monthly average ignores empty days');

const yearOverview = buildProductivityOverview('year', '2026-12-16', 1, overviewTasks);
assert(yearOverview.monthly.length === 12, 'year view includes twelve months');
assert(yearOverview.bestMonth?.monthKey === '2026-12', 'most productive month is calculated');
assert(yearOverview.score === monthOverview.score, 'year and month scores stay consistent for the same records');

const now = new Date(2026, 11, 19, 10, 0, 0);
assert(shouldMarkMissed('pending', '2026-12-19', '09:00', null, now), 'pending past start is missed');
assert(!shouldMarkMissed('completed', '2026-12-19', '09:00', null, now), 'completed is never missed');
assert(!shouldMarkMissed('skipped', '2026-12-19', '09:00', null, now), 'skipped is never missed');
assert(!shouldMarkMissed('pending', '2026-12-19', '09:00', '11:00', now), 'end time extends the deadline');
assert(!shouldMarkMissed('pending', '2026-12-19', '00:00', null, now, true), 'anytime check-ins stay open all day');
assert(!shouldMarkMissed('pending', '2026-12-19', '00:00', null, new Date(2026, 11, 19, 23, 59, 30), true), 'anytime is open until midnight');
assert(shouldMarkMissed('pending', '2026-12-18', '00:00', null, now, true), 'anytime is missed once the day is over');

assert(occursOnDate('2026-12-21', 'weekdays', [], '2026-12-19'), 'Monday is a weekday');
assert(!occursOnDate('2026-12-20', 'weekdays', [], '2026-12-19'), 'Sunday is not a weekday');
assert(occursOnDate('2026-12-20', 'weekends', [], '2026-12-19'), 'Sunday is a weekend');
assert(occursOnDate('2026-12-26', 'weekly', [], '2026-12-19'), 'weekly repeats on the start weekday');
assert(
  enumerateOccurrenceDates('2026-12-19', '2026-12-21', 'daily', []).join(',') === '2026-12-19,2026-12-20,2026-12-21',
  'daily recurrence enumerates each date',
);

assert(formatDuration(0) === '0m', 'zero duration formats as 0m');
assert(formatDuration(90_000) === '1m', 'durations round to minutes');
assert(formatDuration(3_600_000) === '1h', 'hour-only durations omit minutes');
assert(inferAppCategory('com.instagram.android', 'Instagram') === 'social', 'instagram is social');
assert(inferAppCategory('com.google.android.youtube', 'YouTube') === 'entertainment', 'youtube is entertainment');

const aggregated = aggregateUsage(
  [
    {
      packageName: 'com.instagram.android',
      appName: 'Instagram',
      usageDate: '2026-12-19',
      totalForegroundDuration: 120_000,
      launchCount: 2,
      lastUsedAt: null,
      updatedAt: '2026-12-19T00:00:00.000Z',
    },
    {
      packageName: 'com.instagram.android',
      appName: 'Instagram',
      usageDate: '2026-12-18',
      totalForegroundDuration: 60_000,
      launchCount: 1,
      lastUsedAt: null,
      updatedAt: '2026-12-18T00:00:00.000Z',
    },
  ],
  {},
);
assert(aggregated[0]?.totalForegroundDuration === 180_000, 'usage aggregates across days');
assert(aggregated[0]?.launchCount === 3, 'launch counts sum across days');

console.log('planner unit tests passed');
