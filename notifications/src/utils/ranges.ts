import {
  addDays,
  addMonthKeys,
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
} from './date';

export type RangePreset = 'day' | 'week' | 'month' | 'year' | 'custom';

export interface DateRange {
  preset: RangePreset;
  startDate: string;
  endDate: string;
  label: string;
  dates: string[];
}

export const MAX_CUSTOM_RANGE_DAYS = 366;

export function enumerateDates(startDate: string, endDate: string, limit = MAX_CUSTOM_RANGE_DAYS * 2): string[] {
  const dates: string[] = [];
  let cursor = startDate;
  while (cursor <= endDate && dates.length < limit) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

export function rangeLength(range: Pick<DateRange, 'startDate' | 'endDate'>): number {
  return Math.round((parseDateKey(range.endDate).getTime() - parseDateKey(range.startDate).getTime()) / 86_400_000) + 1;
}

export function customRange(startDate: string, endDate: string): DateRange {
  const [start, end] = startDate <= endDate ? [startDate, endDate] : [endDate, startDate];
  const capped = enumerateDates(start, end, MAX_CUSTOM_RANGE_DAYS);
  const last = capped[capped.length - 1] ?? start;
  return {
    preset: 'custom',
    startDate: start,
    endDate: last,
    label: start === last ? formatLongDate(start) : formatWeekRange(start, last),
    dates: capped,
  };
}

export function buildRange(preset: RangePreset, anchor: string, weekStartsOn: 0 | 1): DateRange {
  const today = toDateKey(new Date());
  if (preset === 'day') {
    const label = anchor === today ? 'Today' : anchor === addDays(today, -1) ? 'Yesterday' : formatLongDate(anchor);
    return { preset, startDate: anchor, endDate: anchor, label, dates: [anchor] };
  }
  if (preset === 'week') {
    const dates = getWeekDates(anchor, weekStartsOn);
    const startDate = dates[0] ?? anchor;
    const endDate = dates[dates.length - 1] ?? anchor;
    return { preset, startDate, endDate, label: formatWeekRange(startDate, endDate), dates };
  }
  if (preset === 'month') {
    const date = parseDateKey(anchor);
    const dates = getMonthDateKeys(date);
    return { preset, startDate: dates[0] ?? anchor, endDate: dates[dates.length - 1] ?? anchor, label: formatMonthYear(date), dates };
  }
  if (preset === 'year') {
    const year = parseDateKey(anchor).getFullYear();
    const dates = getYearDateKeys(year);
    return { preset, startDate: dates[0] ?? anchor, endDate: dates[dates.length - 1] ?? anchor, label: String(year), dates };
  }
  return customRange(anchor, anchor);
}

export function shiftRange(range: DateRange, direction: -1 | 1, weekStartsOn: 0 | 1): DateRange {
  switch (range.preset) {
    case 'day':
      return buildRange('day', addDays(range.startDate, direction), weekStartsOn);
    case 'week':
      return buildRange('week', addDays(range.startDate, 7 * direction), weekStartsOn);
    case 'month':
      return buildRange('month', addMonthKeys(range.startDate, direction), weekStartsOn);
    case 'year':
      return buildRange('year', addYears(range.startDate, direction), weekStartsOn);
    default: {
      const length = rangeLength(range);
      return customRange(addDays(range.startDate, length * direction), addDays(range.endDate, length * direction));
    }
  }
}

/** The period of the same length immediately before `range`, used for "vs previous" comparisons. */
export function previousRange(range: DateRange, weekStartsOn: 0 | 1): DateRange {
  if (range.preset === 'custom') {
    const length = rangeLength(range);
    return customRange(addDays(range.startDate, -length), addDays(range.startDate, -1));
  }
  return shiftRange(range, -1, weekStartsOn);
}

export function isCurrentRange(range: DateRange): boolean {
  const today = toDateKey(new Date());
  return range.startDate <= today && today <= range.endDate;
}

export function compactRangeLabel(range: DateRange): string {
  if (range.preset === 'custom' && range.startDate !== range.endDate) {
    return `${formatShortDate(range.startDate)} – ${formatShortDate(range.endDate)}`;
  }
  return range.label;
}

export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}
