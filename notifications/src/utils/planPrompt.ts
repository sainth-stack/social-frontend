import { WEEKDAYS } from '../constants/planner';
import type { RepeatType } from '../types';
import { formatShortDate, formatTimeLabel, minutesFromTime } from './date';

export const DEFAULT_PLAN_DAYS = 28;
const MIN_PLAN_DAYS = 7;
const MAX_PLAN_DAYS = 90;

const WORD_NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};
const UNIT_DAYS: Record<string, number> = { day: 1, week: 7, month: 30 };

/** Reads a timeframe like "in 6 weeks" or "for a month" from the prompt; returns null when none is mentioned. */
export function detectPlanDays(prompt: string): number | null {
  const match = /\b(\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(day|week|month)s?\b/i.exec(prompt);
  if (!match) return null;
  const amount = /^\d+$/.test(match[1] ?? '') ? Number(match[1]) : WORD_NUMBERS[(match[1] ?? '').toLowerCase()] ?? 0;
  const days = amount * (UNIT_DAYS[(match[2] ?? '').toLowerCase()] ?? 0);
  if (days <= 0) return null;
  return Math.min(MAX_PLAN_DAYS, Math.max(MIN_PLAN_DAYS, days));
}

export function planLengthLabel(days: number): string {
  if (days % 7 === 0) {
    const weeks = days / 7;
    return `${weeks} week${weeks === 1 ? '' : 's'}`;
  }
  return `${days} days`;
}

export function scheduleLabel(task: { date: string; repeatType: RepeatType; repeatDays: number[] }): string {
  switch (task.repeatType) {
    case 'daily':
      return 'Every day';
    case 'weekdays':
      return 'Weekdays';
    case 'weekends':
      return 'Weekends';
    case 'weekly':
    case 'custom': {
      const days = [...task.repeatDays].sort((a, b) => a - b).map((day) => WEEKDAYS[day]?.short).filter(Boolean);
      return days.length > 0 ? `Every ${days.join(', ')}` : 'Weekly';
    }
    default:
      return formatShortDate(task.date);
  }
}

export function timeLabel(startTime: string, endTime: string | null): string {
  const start = formatTimeLabel(startTime);
  if (!endTime) return start;
  const minutes = minutesFromTime(endTime) - minutesFromTime(startTime);
  if (minutes <= 0) return start;
  const duration = minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`;
  return `${start} · ${duration}`;
}
