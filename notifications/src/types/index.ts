export type TaskStatus = 'pending' | 'completed' | 'skipped' | 'missed';
export type TaskPriority = 'low' | 'medium' | 'high';
export type RepeatType = 'none' | 'daily' | 'weekdays' | 'weekends' | 'weekly' | 'custom';
export type ThemePreference = 'system' | 'light' | 'dark';
export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'night';
export type AnalyticsRange = 'daily' | 'weekly' | 'monthly';
export type PeriodFilter = 'week' | 'month' | 'year';
export type ScreenTimePeriod = 'today' | 'yesterday' | 'week' | 'month' | 'year';
export type AppUsageCategory = 'social' | 'entertainment' | 'productivity' | 'communication' | 'other';

export interface Category {
  id: number;
  name: string;
  color: string;
  isDefault: boolean;
  createdAt: string;
}

export interface TaskSeries {
  id: string;
  title: string;
  description: string | null;
  startTime: string;
  endTime: string | null;
  categoryId: number | null;
  priority: TaskPriority;
  repeatType: RepeatType;
  repeatDays: number[];
  reminderMinutes: number | null;
  reminderEnabled: boolean;
  /** Done whenever suits the user that day; reminders repeat until it's checked off. */
  anytime: boolean;
  startDate: string;
  untilDate: string | null;
  goalId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type GoalStatus = 'active' | 'completed' | 'archived';

export interface Goal {
  id: string;
  title: string;
  description: string | null;
  categoryId: number | null;
  targetDate: string | null;
  status: GoalStatus;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GoalProgress {
  total: number;
  completed: number;
  skipped: number;
  missed: number;
  pending: number;
  percent: number;
}

/** When a goal happens. Each scheduled day becomes a check-in the user ticks off. */
export interface GoalSchedule {
  startDate: string;
  /** No set time: reminders come every few hours through the day until it's checked off. */
  anytime: boolean;
  startTime: string;
  endTime: string | null;
  repeatType: RepeatType;
  repeatDays: number[];
  untilDate: string | null;
}

export interface GoalWithProgress extends Goal {
  categoryName: string | null;
  categoryColor: string | null;
  progress: GoalProgress;
  schedule: GoalSchedule | null;
  /** Goals made before schedules were part of goals can still have several. */
  scheduleCount: number;
  reminderMinutes: number | null;
}

export interface GoalPlanInput {
  title: string;
  description: string | null;
  categoryId: number | null;
  schedule: GoalSchedule;
  reminderMinutes: number | null;
}

export interface Task {
  id: number;
  title: string;
  description: string | null;
  scheduledDate: string;
  startTime: string;
  endTime: string | null;
  categoryId: number | null;
  priority: TaskPriority;
  status: TaskStatus;
  repeatType: RepeatType;
  repeatDays: number[];
  reminderMinutes: number | null;
  reminderEnabled: boolean;
  anytime: boolean;
  seriesId: string | null;
  goalId: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface TaskWithCategory extends Task {
  categoryName: string | null;
  categoryColor: string | null;
  goalTitle: string | null;
}

export interface TaskInput {
  title: string;
  description?: string | null;
  scheduledDate: string;
  startTime: string;
  endTime?: string | null;
  categoryId: number | null;
  priority: TaskPriority;
  repeatType: RepeatType;
  repeatDays: number[];
  reminderMinutes: number | null;
  reminderEnabled: boolean;
  anytime?: boolean;
  goalId?: string | null;
  untilDate?: string | null;
}

export interface DailyReview {
  id: number;
  reviewDate: string;
  wentWell: string | null;
  couldImprove: string | null;
  tomorrowPriority: string | null;
  productivityPercent: number;
  completedCount: number;
  missedCount: number;
  skippedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DailyReviewInput {
  reviewDate: string;
  wentWell: string;
  couldImprove: string;
  tomorrowPriority: string;
}

export interface AppSettings {
  notificationsEnabled: boolean;
  notifyBefore: boolean;
  notifyAtTime: boolean;
  defaultReminderMinutes: number;
  startOfDay: string;
  endOfDay: string;
  weekStartsOn: 0 | 1;
  theme: ThemePreference;
  displayName: string;
}

export interface DayStats {
  date: string;
  total: number;
  completed: number;
  missed: number;
  skipped: number;
  pending: number;
  eligible: number;
  completionPercent: number;
}

export interface PeriodAnalytics {
  total: number;
  completed: number;
  missed: number;
  skipped: number;
  pending: number;
  eligible: number;
  completionPercent: number;
  daily: DayStats[];
  bestDay: DayStats | null;
  averageCompletionRate: number;
}

export interface MonthStats {
  monthKey: string;
  label: string;
  total: number;
  completed: number;
  missed: number;
  skipped: number;
  pending: number;
  eligible: number;
  completionPercent: number;
}

export interface ChartPoint {
  label: string;
  completionPercent: number;
  completed: number;
  missed: number;
}

export interface DailyUsageRecord {
  packageName: string;
  appName: string;
  usageDate: string;
  totalForegroundDuration: number;
  launchCount: number;
  lastUsedAt: string | null;
  updatedAt: string;
}

export interface AppUsageSummary {
  packageName: string;
  appName: string;
  totalForegroundDuration: number;
  launchCount: number;
  lastUsedAt: string | null;
  percentage: number;
  category: AppUsageCategory;
  iconBase64: string | null;
}

export interface ScreenTimeTrendPoint {
  label: string;
  date: string;
  durationMs: number;
}

export interface ScreenTimeInsights {
  mostUsedApp: AppUsageSummary | null;
  socialMediaMs: number;
  entertainmentMs: number;
  dailyAverageMs: number;
  distractingApps: AppUsageSummary[];
  previousPeriodMs: number;
  currentPeriodMs: number;
  comparisonPercent: number | null;
}

export interface ScreenTimeOverview {
  period: ScreenTimePeriod;
  startDate: string;
  endDate: string;
  rangeLabel: string;
  totalMs: number;
  appsUsed: number;
  mostUsedApp: AppUsageSummary | null;
  apps: AppUsageSummary[];
  trend: ScreenTimeTrendPoint[];
  insights: ScreenTimeInsights;
  lastSyncedAt: string | null;
}

export interface ProductivityOverview {
  period: PeriodFilter;
  startDate: string;
  endDate: string;
  rangeLabel: string;
  score: number;
  total: number;
  completed: number;
  missed: number;
  skipped: number;
  pending: number;
  eligible: number;
  averageDailyProductivity: number;
  bestDay: DayStats | null;
  bestMonth: MonthStats | null;
  daily: DayStats[];
  monthly: MonthStats[];
  chart: ChartPoint[];
}
