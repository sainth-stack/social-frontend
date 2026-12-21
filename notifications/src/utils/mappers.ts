import type {
  AppSettings,
  Category,
  DailyReview,
  Goal,
  GoalStatus,
  RepeatType,
  Task,
  TaskPriority,
  TaskSeries,
  TaskStatus,
  TaskWithCategory,
  ThemePreference,
} from '@/types';
import { parseRepeatDays } from '@/utils/recurrence';

type SqlValue = string | number | null;

export interface CategoryRow {
  id: number;
  name: string;
  color: string;
  is_default: number;
  created_at: string;
}

export interface SeriesRow {
  id: string;
  title: string;
  description: string | null;
  start_time: string;
  end_time: string | null;
  category_id: number | null;
  priority: string;
  repeat_type: string;
  repeat_days: string | null;
  reminder_minutes: number | null;
  reminder_enabled: number;
  anytime?: number;
  start_date: string;
  until_date: string | null;
  goal_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskRow {
  id: number;
  title: string;
  description: string | null;
  scheduled_date: string;
  start_time: string;
  end_time: string | null;
  category_id: number | null;
  priority: string;
  status: string;
  repeat_type: string;
  repeat_days: string | null;
  reminder_minutes: number | null;
  reminder_enabled: number;
  anytime?: number;
  series_id: string | null;
  goal_id?: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  category_name?: string | null;
  category_color?: string | null;
  goal_title?: string | null;
}

export interface GoalRow {
  id: string;
  title: string;
  description: string | null;
  category_id: number | null;
  target_date: string | null;
  status: string;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReviewRow {
  id: number;
  review_date: string;
  went_well: string | null;
  could_improve: string | null;
  tomorrow_priority: string | null;
  productivity_percent: number;
  completed_count: number;
  missed_count: number;
  skipped_count: number;
  created_at: string;
  updated_at: string;
}

export interface SettingsRow {
  notifications_enabled: number;
  notify_before: number;
  notify_at_time: number;
  default_reminder_minutes: number;
  start_of_day: string;
  end_of_day: string;
  week_starts_on: number;
  theme: string;
  display_name: string;
}

export function mapCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    isDefault: row.is_default === 1,
    createdAt: row.created_at,
  };
}

export function mapSeries(row: SeriesRow): TaskSeries {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    startTime: row.start_time,
    endTime: row.end_time,
    categoryId: row.category_id,
    priority: row.priority as TaskPriority,
    repeatType: row.repeat_type as RepeatType,
    repeatDays: parseRepeatDays(row.repeat_days),
    reminderMinutes: row.reminder_minutes,
    reminderEnabled: row.reminder_enabled === 1,
    anytime: row.anytime === 1,
    startDate: row.start_date,
    untilDate: row.until_date,
    goalId: row.goal_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapTask(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    scheduledDate: row.scheduled_date,
    startTime: row.start_time,
    endTime: row.end_time,
    categoryId: row.category_id,
    priority: row.priority as TaskPriority,
    status: row.status as TaskStatus,
    repeatType: row.repeat_type as RepeatType,
    repeatDays: parseRepeatDays(row.repeat_days),
    reminderMinutes: row.reminder_minutes,
    reminderEnabled: row.reminder_enabled === 1,
    anytime: row.anytime === 1,
    seriesId: row.series_id,
    goalId: row.goal_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

export function mapTaskWithCategory(row: TaskRow): TaskWithCategory {
  return {
    ...mapTask(row),
    categoryName: row.category_name ?? null,
    categoryColor: row.category_color ?? null,
    goalTitle: row.goal_title ?? null,
  };
}

export function mapGoal(row: GoalRow): Goal {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    categoryId: row.category_id,
    targetDate: row.target_date,
    status: (row.status as GoalStatus) ?? 'active',
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapReview(row: ReviewRow): DailyReview {
  return {
    id: row.id,
    reviewDate: row.review_date,
    wentWell: row.went_well,
    couldImprove: row.could_improve,
    tomorrowPriority: row.tomorrow_priority,
    productivityPercent: row.productivity_percent,
    completedCount: row.completed_count,
    missedCount: row.missed_count,
    skippedCount: row.skipped_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapSettings(row: SettingsRow): AppSettings {
  return {
    notificationsEnabled: row.notifications_enabled === 1,
    notifyBefore: row.notify_before === 1,
    notifyAtTime: row.notify_at_time === 1,
    defaultReminderMinutes: row.default_reminder_minutes,
    startOfDay: row.start_of_day,
    endOfDay: row.end_of_day,
    weekStartsOn: row.week_starts_on === 0 ? 0 : 1,
    theme: (row.theme as ThemePreference) ?? 'system',
    displayName: row.display_name ?? '',
  };
}

export function boolToInt(value: boolean): number {
  return value ? 1 : 0;
}

export function asSql(value: SqlValue | undefined): SqlValue {
  return value ?? null;
}
