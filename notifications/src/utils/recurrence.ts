import type { RepeatType } from '../types';
import { addDays, weekdayOf } from './date';

export function occursOnDate(
  dateKey: string,
  repeatType: RepeatType,
  repeatDays: number[],
  seriesStartDate: string,
): boolean {
  if (dateKey < seriesStartDate) return false;
  const weekday = weekdayOf(dateKey);

  switch (repeatType) {
    case 'none':
      return dateKey === seriesStartDate;
    case 'daily':
      return true;
    case 'weekdays':
      return weekday >= 1 && weekday <= 5;
    case 'weekends':
      return weekday === 0 || weekday === 6;
    case 'weekly':
      return weekday === weekdayOf(seriesStartDate);
    case 'custom':
      return repeatDays.includes(weekday);
    default:
      return false;
  }
}

export function enumerateOccurrenceDates(
  startDate: string,
  endDate: string,
  repeatType: RepeatType,
  repeatDays: number[],
): string[] {
  const dates: string[] = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    if (occursOnDate(cursor, repeatType, repeatDays, startDate)) {
      dates.push(cursor);
    }
    cursor = addDays(cursor, 1);
  }
  return dates;
}

export function parseRepeatDays(value: string | null | undefined): number[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is number => typeof item === 'number' && item >= 0 && item <= 6);
  } catch {
    return [];
  }
}

export function serializeRepeatDays(days: number[]): string {
  return JSON.stringify([...new Set(days)].sort((a, b) => a - b));
}
