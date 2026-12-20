import type { RepeatType, TaskPriority, TimeOfDay } from '@/types';

export const DATABASE_NAME = 'dayflow.db';
export const RECURRENCE_LOOKAHEAD_DAYS = 60;
export const NOTIFICATION_HORIZON_DAYS = 14;
export const NOTIFICATION_CHANNEL_ID = 'task-reminders';

export const DEFAULT_CATEGORIES = [
  { name: 'Work', color: '#3D5AFE' },
  { name: 'Personal', color: '#7C5CFC' },
  { name: 'Health', color: '#1F8A4C' },
  { name: 'Learning', color: '#C47B17' },
  { name: 'Exercise', color: '#0F8B8D' },
  { name: 'Business', color: '#C2413B' },
  { name: 'Other', color: '#6B7280' },
] as const;

export const PRIORITIES: { value: TaskPriority; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

export const REPEAT_OPTIONS: { value: RepeatType; label: string }[] = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekends', label: 'Weekends' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'custom', label: 'Custom days' },
];

export const REMINDER_OPTIONS: { value: number | null; label: string }[] = [
  { value: 0, label: 'At scheduled time' },
  { value: 5, label: '5 minutes before' },
  { value: 15, label: '15 minutes before' },
  { value: 30, label: '30 minutes before' },
  { value: 60, label: '1 hour before' },
];

export const WEEKDAYS = [
  { value: 0, short: 'Sun', label: 'Sunday' },
  { value: 1, short: 'Mon', label: 'Monday' },
  { value: 2, short: 'Tue', label: 'Tuesday' },
  { value: 3, short: 'Wed', label: 'Wednesday' },
  { value: 4, short: 'Thu', label: 'Thursday' },
  { value: 5, short: 'Fri', label: 'Friday' },
  { value: 6, short: 'Sat', label: 'Saturday' },
] as const;

export const TIME_OF_DAY_ORDER: TimeOfDay[] = ['morning', 'afternoon', 'evening', 'night'];

export const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Night',
};

export const STATUS_LABELS = {
  pending: 'Pending',
  completed: 'Completed',
  skipped: 'Skipped',
  missed: 'Missed',
} as const;
