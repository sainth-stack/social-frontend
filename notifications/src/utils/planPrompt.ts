import { WEEKDAYS } from '../constants/planner';
import type { GoalSchedule, RepeatType } from '../types';
import { formatShortDate, formatTimeLabel, minutesFromTime } from './date';
import { ANYTIME_REMINDER_HOURS } from './reminders';

export interface PlannedSchedule {
  title: string;
  description: string | null;
  date: string;
  startTime: string;
  endTime: string | null;
  anytime: boolean;
  repeatType: RepeatType;
  repeatDays: number[];
  untilDate: string | null;
  category: string | null;
}

export interface PlannedGoal {
  title: string;
  description: string | null;
  category: string | null;
  schedule: GoalSchedule;
}

function toSchedule(task: PlannedSchedule): GoalSchedule {
  return {
    startDate: task.date,
    anytime: task.anytime,
    startTime: task.startTime,
    endTime: !task.anytime && task.endTime && task.endTime > task.startTime ? task.endTime : null,
    repeatType: task.repeatType,
    repeatDays: task.repeatDays,
    untilDate: task.repeatType !== 'none' && task.untilDate && task.untilDate >= task.date ? task.untilDate : null,
  };
}

/** A goal has one schedule. Older AI replies could nest several tasks under a goal; each becomes its own goal. */
export function goalsFromPlan(goal: { title: string; description: string | null; category: string | null } | null, tasks: PlannedSchedule[]): PlannedGoal[] {
  const [only] = tasks;
  if (tasks.length === 1 && only) {
    return [{
      title: goal?.title.trim() || only.title,
      description: goal?.description ?? only.description,
      category: goal?.category ?? only.category,
      schedule: toSchedule(only),
    }];
  }
  return tasks.map((task) => ({
    title: task.title,
    description: task.description ?? goal?.description ?? null,
    category: task.category ?? goal?.category ?? null,
    schedule: toSchedule(task),
  }));
}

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
    case 'none':
      return `Once on ${formatShortDate(task.date)}`;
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

export const ANYTIME_LABEL = 'Any time of day';

/** e.g. "Every day · 9:00 PM · 30m", "Once on Dec 21 · 9:00 AM" or "Weekdays · Any time of day". */
export function describeSchedule(schedule: GoalSchedule): string {
  const when = scheduleLabel({ date: schedule.startDate, repeatType: schedule.repeatType, repeatDays: schedule.repeatDays });
  return `${when} · ${timeLabel(schedule.startTime, schedule.endTime, schedule.anytime)}`;
}

/** e.g. "15 min before", "On time" or, for anytime goals, "Every 4 hours until done". */
export function reminderLabel(reminderMinutes: number | null, anytime: boolean): string {
  if (reminderMinutes === null) return 'No reminder';
  if (anytime) return `Every ${ANYTIME_REMINDER_HOURS} hours until done`;
  return reminderMinutes === 0 ? 'On time' : `${reminderMinutes} min before`;
}

export function timeLabel(startTime: string, endTime: string | null, anytime = false): string {
  if (anytime) return ANYTIME_LABEL;
  const start = formatTimeLabel(startTime);
  if (!endTime) return start;
  const minutes = minutesFromTime(endTime) - minutesFromTime(startTime);
  if (minutes <= 0) return start;
  const duration = minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`;
  return `${start} · ${duration}`;
}
