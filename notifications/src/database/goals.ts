import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getDatabase, withTransaction } from '@/database/client';
import { RECURRENCE_LOOKAHEAD_DAYS } from '@/constants/planner';
import type { Goal, GoalPlanInput, GoalProgress, GoalSchedule, GoalStatus, GoalWithProgress, RepeatType } from '@/types';
import { addDays, nowIso, toDateKey } from '@/utils/date';
import { mapGoal, type GoalRow } from '@/utils/mappers';
import { enumerateOccurrenceDates, parseRepeatDays, serializeRepeatDays } from '@/utils/recurrence';

const GOAL_SELECT = `
  SELECT goals.*, categories.name AS category_name, categories.color AS category_color
  FROM goals
  LEFT JOIN categories ON categories.id = goals.category_id
`;

type GoalJoinRow = GoalRow & { category_name: string | null; category_color: string | null };

interface ScheduleInfo {
  schedule: GoalSchedule | null;
  scheduleCount: number;
  reminderMinutes: number | null;
}

export function emptyProgress(): GoalProgress {
  return { total: 0, completed: 0, skipped: 0, missed: 0, pending: 0, percent: 0 };
}

export function progressFromCounts(counts: Partial<Record<string, number>>): GoalProgress {
  const completed = counts.completed ?? 0;
  const skipped = counts.skipped ?? 0;
  const missed = counts.missed ?? 0;
  const pending = counts.pending ?? 0;
  const total = completed + skipped + missed + pending;
  const counted = total - skipped;
  return { total, completed, skipped, missed, pending, percent: counted > 0 ? Math.round((completed / counted) * 100) : 0 };
}

async function progressByGoal(): Promise<Map<string, GoalProgress>> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ goal_id: string; status: string; total: number }>(
    'SELECT goal_id, status, COUNT(*) AS total FROM tasks WHERE goal_id IS NOT NULL GROUP BY goal_id, status',
  );
  const counts = new Map<string, Record<string, number>>();
  for (const row of rows) {
    const entry = counts.get(row.goal_id) ?? {};
    entry[row.status] = row.total;
    counts.set(row.goal_id, entry);
  }
  return new Map([...counts].map(([goalId, entry]) => [goalId, progressFromCounts(entry)]));
}

interface ScheduleRow {
  goal_id: string;
  start_date: string;
  start_time: string;
  end_time: string | null;
  repeat_type: string;
  repeat_days: string | null;
  until_date: string | null;
  reminder_minutes: number | null;
  reminder_enabled: number;
  anytime: number;
  created_at: string;
}

/** A goal's current schedule: its running repeat, else its next one-time check-in, else the latest one it had. */
async function schedulesByGoal(): Promise<Map<string, ScheduleInfo>> {
  const db = await getDatabase();
  const today = toDateKey(new Date());
  const series = await db.getAllAsync<ScheduleRow>(
    `SELECT goal_id, start_date, start_time, end_time, repeat_type, repeat_days, until_date, reminder_minutes, reminder_enabled, anytime, created_at
     FROM task_series WHERE goal_id IS NOT NULL ORDER BY created_at ASC`,
  );
  const once = await db.getAllAsync<ScheduleRow & { status: string }>(
    `SELECT goal_id, scheduled_date AS start_date, start_time, end_time, 'none' AS repeat_type, NULL AS repeat_days, NULL AS until_date,
       reminder_minutes, reminder_enabled, anytime, created_at, status
     FROM tasks WHERE goal_id IS NOT NULL AND series_id IS NULL ORDER BY scheduled_date ASC, start_time ASC`,
  );
  const grouped = new Map<string, { active: ScheduleRow[]; ended: ScheduleRow[] }>();
  const bucket = (goalId: string) => {
    const entry = grouped.get(goalId) ?? { active: [], ended: [] };
    grouped.set(goalId, entry);
    return entry;
  };
  for (const row of series) {
    const running = row.until_date === null || row.until_date >= today && row.until_date >= row.start_date;
    bucket(row.goal_id)[running ? 'active' : 'ended'].push(row);
  }
  for (const row of once) {
    bucket(row.goal_id)[row.start_date >= today && row.status === 'pending' ? 'active' : 'ended'].push(row);
  }
  const result = new Map<string, ScheduleInfo>();
  for (const [goalId, { active, ended }] of grouped) {
    const row = active.at(-1) ?? ended.at(-1);
    result.set(goalId, {
      scheduleCount: active.length,
      reminderMinutes: row && row.reminder_enabled === 1 ? row.reminder_minutes : null,
      schedule: row
        ? {
            startDate: row.start_date,
            anytime: row.anytime === 1,
            startTime: row.start_time,
            endTime: row.end_time,
            repeatType: row.repeat_type as RepeatType,
            repeatDays: parseRepeatDays(row.repeat_days),
            untilDate: row.until_date,
          }
        : null,
    });
  }
  return result;
}

function withDetails(row: GoalJoinRow, progress: Map<string, GoalProgress>, schedules: Map<string, ScheduleInfo>): GoalWithProgress {
  const info = schedules.get(row.id);
  return {
    ...mapGoal(row),
    categoryName: row.category_name,
    categoryColor: row.category_color,
    progress: progress.get(row.id) ?? emptyProgress(),
    schedule: info?.schedule ?? null,
    scheduleCount: info?.scheduleCount ?? 0,
    reminderMinutes: info?.reminderMinutes ?? null,
  };
}

export async function listGoals(): Promise<GoalWithProgress[]> {
  const db = await getDatabase();
  const [rows, progress, schedules] = await Promise.all([
    db.getAllAsync<GoalJoinRow>(`${GOAL_SELECT} ORDER BY CASE goals.status WHEN 'active' THEN 0 WHEN 'completed' THEN 1 ELSE 2 END, goals.created_at DESC`),
    progressByGoal(),
    schedulesByGoal(),
  ]);
  return rows.map((row) => withDetails(row, progress, schedules));
}

export async function getGoal(id: string): Promise<GoalWithProgress | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<GoalJoinRow>(`${GOAL_SELECT} WHERE goals.id = ?`, id);
  if (!row) return null;
  return withDetails(row, await progressByGoal(), await schedulesByGoal());
}

export async function setGoalStatus(id: string, status: GoalStatus): Promise<void> {
  const db = await getDatabase();
  const timestamp = nowIso();
  await db.runAsync(
    'UPDATE goals SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?',
    status,
    status === 'completed' ? timestamp : null,
    timestamp,
    id,
  );
}

/** Deletes a goal. Its upcoming check-ins are either removed too or kept on the calendar without a goal. */
export async function deleteGoal(id: string, removeOpenTasks: boolean): Promise<void> {
  const db = await getDatabase();
  await withTransaction(db, async () => {
    if (removeOpenTasks) {
      const timestamp = nowIso();
      const series = await db.getAllAsync<{ id: string }>('SELECT id FROM task_series WHERE goal_id = ?', id);
      for (const item of series) {
        await db.runAsync(
          `UPDATE task_series SET until_date = ?, updated_at = ? WHERE id = ?`,
          addDays(toDateKey(new Date()), -1),
          timestamp,
          item.id,
        );
      }
      await db.runAsync(
        `DELETE FROM task_notifications WHERE task_id IN (SELECT id FROM tasks WHERE goal_id = ? AND status IN ('pending', 'missed'))`,
        id,
      );
      await db.runAsync(`DELETE FROM tasks WHERE goal_id = ? AND status IN ('pending', 'missed')`, id);
    }
    await db.runAsync('DELETE FROM goals WHERE id = ?', id);
  });
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Anytime check-ins keep a start time so they sort first in the day. */
export const ANYTIME_START = '00:00';

function isDateKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && toDateKey(new Date(`${value}T12:00:00`)) === value;
}

function validatePlan(input: GoalPlanInput): void {
  const { schedule } = input;
  if (!input.title.trim()) throw new Error('Give your goal a short title.');
  if (!isDateKey(schedule.startDate)) throw new Error('Choose a valid start date.');
  if (!schedule.anytime && !TIME_PATTERN.test(schedule.startTime)) throw new Error('Choose a valid time.');
  if (!schedule.anytime && schedule.endTime && (!TIME_PATTERN.test(schedule.endTime) || schedule.endTime <= schedule.startTime)) throw new Error('The end time must be later than the start time.');
  if (schedule.repeatDays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) throw new Error('Choose valid repeat days.');
  if (schedule.repeatType === 'custom' && schedule.repeatDays.length === 0) throw new Error('Choose at least one day to repeat on.');
  if (schedule.untilDate && (!isDateKey(schedule.untilDate) || schedule.untilDate < schedule.startDate)) throw new Error('The end date must be on or after the start date.');
}

function targetDateOf(schedule: GoalSchedule): string | null {
  return schedule.repeatType === 'none' ? schedule.startDate : schedule.untilDate;
}

function sameSchedule(a: GoalSchedule, b: GoalSchedule): boolean {
  if (a.anytime !== b.anytime) return false;
  return a.startDate === b.startDate && (a.anytime || a.startTime === b.startTime) && (a.endTime ?? null) === (b.endTime ?? null) && a.repeatType === b.repeatType
    && serializeRepeatDays(a.repeatDays) === serializeRepeatDays(b.repeatDays) && (a.untilDate ?? null) === (b.untilDate ?? null);
}

/** Writes the goal's schedule and its check-ins up to the lookahead horizon, leaving out `skipDates`. */
async function insertSchedule(db: SQLiteDatabase, goalId: string, input: GoalPlanInput, timestamp: string, skipDates: Set<string> = new Set()): Promise<void> {
  const { schedule } = input;
  const title = input.title.trim();
  const description = input.description?.trim() || null;
  const anytime = schedule.anytime ? 1 : 0;
  const startTime = schedule.anytime ? ANYTIME_START : schedule.startTime;
  const endTime = schedule.anytime ? null : schedule.endTime;
  const repeatDays = serializeRepeatDays(schedule.repeatType === 'weekly' || schedule.repeatType === 'custom' ? schedule.repeatDays : []);
  const reminderEnabled = input.reminderMinutes !== null ? 1 : 0;
  const seriesId = schedule.repeatType === 'none' ? null : Crypto.randomUUID();
  if (seriesId) {
    await db.runAsync(`INSERT INTO task_series (id, title, description, start_time, end_time, category_id, priority, repeat_type, repeat_days,
      reminder_minutes, reminder_enabled, start_date, until_date, created_at, updated_at, goal_id, remote_id, anytime)
      VALUES (?, ?, ?, ?, ?, ?, 'medium', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, seriesId, title, description, startTime, endTime, input.categoryId,
      schedule.repeatType, repeatDays, input.reminderMinutes, reminderEnabled, schedule.startDate, schedule.untilDate, timestamp, timestamp, goalId, seriesId, anytime);
    for (const date of skipDates) {
      await db.runAsync('INSERT OR IGNORE INTO series_exceptions (series_id, scheduled_date, created_at) VALUES (?, ?, ?)', seriesId, date, timestamp);
    }
  }
  const horizon = addDays(toDateKey(new Date()), RECURRENCE_LOOKAHEAD_DAYS);
  const last = schedule.untilDate && schedule.untilDate < horizon ? schedule.untilDate : horizon;
  const dates = seriesId ? enumerateOccurrenceDates(schedule.startDate, last, schedule.repeatType, schedule.repeatDays) : [schedule.startDate];
  if (dates.length === 0) throw new Error('This schedule has no days to check in. Pick another start date or repeat.');
  for (const date of dates) {
    if (skipDates.has(date)) continue;
    await db.runAsync(`INSERT INTO tasks (title, description, scheduled_date, start_time, end_time, category_id, priority, status, repeat_type, repeat_days,
      reminder_minutes, reminder_enabled, series_id, created_at, updated_at, goal_id, remote_id, anytime)
      VALUES (?, ?, ?, ?, ?, ?, 'medium', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, title, description, date, startTime, endTime, input.categoryId,
      schedule.repeatType, repeatDays, input.reminderMinutes, reminderEnabled, seriesId, timestamp, timestamp, goalId, seriesId ? `${seriesId}_${date}` : Crypto.randomUUID(), anytime);
  }
}

/** Creates a goal with its schedule. Passing the same `id` twice is a no-op, so a retried save never duplicates. */
export async function createGoalPlan(input: GoalPlanInput, id: string = Crypto.randomUUID()): Promise<Goal> {
  validatePlan(input);
  const db = await getDatabase();
  const timestamp = nowIso();
  await withTransaction(db, async () => {
    if (await db.getFirstAsync('SELECT id FROM goals WHERE id = ?', id)) return;
    await db.runAsync(`INSERT INTO goals (id, title, description, category_id, target_date, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`, id, input.title.trim(), input.description?.trim() || null, input.categoryId, targetDateOf(input.schedule), timestamp, timestamp);
    await insertSchedule(db, id, input, timestamp);
  });
  const row = await db.getFirstAsync<GoalRow>('SELECT * FROM goals WHERE id = ?', id);
  if (!row) throw new Error('Could not save the goal. Please try again.');
  return mapGoal(row);
}

/**
 * Updates a goal. A changed schedule replaces upcoming check-ins from today on; finished ones stay as history.
 * Goals that still run several schedules (made before goals had one) only get their details updated.
 */
export async function updateGoalPlan(id: string, input: GoalPlanInput): Promise<void> {
  const current = await getGoal(id);
  if (!current) throw new Error('This goal no longer exists.');
  const single = current.scheduleCount <= 1;
  const today = toDateKey(new Date());
  const changed = single && (!current.schedule || !sameSchedule(current.schedule, input.schedule) || current.reminderMinutes !== input.reminderMinutes);
  if (changed) validatePlan(input);
  else if (!input.title.trim()) throw new Error('Give your goal a short title.');
  const title = input.title.trim();
  const db = await getDatabase();
  const timestamp = nowIso();
  await withTransaction(db, async () => {
    await db.runAsync('UPDATE goals SET title = ?, description = ?, category_id = ?, target_date = ?, updated_at = ? WHERE id = ?',
      title, input.description?.trim() || null, input.categoryId, single ? targetDateOf(input.schedule) : current.targetDate, timestamp, id);
    if (single) {
      await db.runAsync('UPDATE task_series SET title = ?, description = ?, category_id = ?, updated_at = ? WHERE goal_id = ?', title, input.description?.trim() || null, input.categoryId, timestamp, id);
      await db.runAsync('UPDATE tasks SET title = ?, description = ?, category_id = ?, updated_at = ? WHERE goal_id = ?', title, input.description?.trim() || null, input.categoryId, timestamp, id);
    }
    if (!changed) return;
    const startDate = input.schedule.startDate < today ? today : input.schedule.startDate;
    await db.runAsync(`DELETE FROM task_notifications WHERE task_id IN (SELECT id FROM tasks WHERE goal_id = ? AND status = 'pending' AND scheduled_date >= ?)`, id, today);
    await db.runAsync(`DELETE FROM tasks WHERE goal_id = ? AND status = 'pending' AND scheduled_date >= ?`, id, today);
    await db.runAsync('UPDATE task_series SET until_date = ?, updated_at = ? WHERE goal_id = ? AND (until_date IS NULL OR until_date >= ?)', addDays(today, -1), timestamp, id, today);
    const kept = await db.getAllAsync<{ scheduled_date: string }>('SELECT DISTINCT scheduled_date FROM tasks WHERE goal_id = ? AND scheduled_date >= ?', id, startDate);
    await insertSchedule(db, id, { ...input, schedule: { ...input.schedule, startDate } }, timestamp, new Set(kept.map((row) => row.scheduled_date)));
  });
}
