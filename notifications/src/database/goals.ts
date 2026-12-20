import * as Crypto from 'expo-crypto';

import { getDatabase } from '@/database/client';
import { RECURRENCE_LOOKAHEAD_DAYS } from '@/constants/planner';
import type { Goal, GoalInput, GoalProgress, GoalStatus, GoalWithProgress, RepeatType, TaskPriority } from '@/types';
import { addDays, nowIso, toDateKey } from '@/utils/date';
import { mapGoal, type GoalRow } from '@/utils/mappers';
import { enumerateOccurrenceDates, serializeRepeatDays } from '@/utils/recurrence';

const GOAL_SELECT = `
  SELECT goals.*, categories.name AS category_name, categories.color AS category_color
  FROM goals
  LEFT JOIN categories ON categories.id = goals.category_id
`;

type GoalJoinRow = GoalRow & { category_name: string | null; category_color: string | null };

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

function withProgress(row: GoalJoinRow, progress: Map<string, GoalProgress>): GoalWithProgress {
  return {
    ...mapGoal(row),
    categoryName: row.category_name,
    categoryColor: row.category_color,
    progress: progress.get(row.id) ?? emptyProgress(),
  };
}

export async function listGoals(): Promise<GoalWithProgress[]> {
  const db = await getDatabase();
  const [rows, progress] = await Promise.all([
    db.getAllAsync<GoalJoinRow>(`${GOAL_SELECT} ORDER BY CASE goals.status WHEN 'active' THEN 0 WHEN 'completed' THEN 1 ELSE 2 END, goals.created_at DESC`),
    progressByGoal(),
  ]);
  return rows.map((row) => withProgress(row, progress));
}

export async function getGoal(id: string): Promise<GoalWithProgress | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<GoalJoinRow>(`${GOAL_SELECT} WHERE goals.id = ?`, id);
  if (!row) return null;
  return withProgress(row, await progressByGoal());
}

export async function createGoal(input: GoalInput): Promise<Goal> {
  const title = input.title.trim();
  if (!title) throw new Error('Goal title is required.');
  const db = await getDatabase();
  const id = Crypto.randomUUID();
  const timestamp = nowIso();
  await db.runAsync(
    `INSERT INTO goals (id, title, description, category_id, target_date, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
    id,
    title,
    input.description?.trim() || null,
    input.categoryId,
    input.targetDate,
    timestamp,
    timestamp,
  );
  const row = await db.getFirstAsync<GoalRow>('SELECT * FROM goals WHERE id = ?', id);
  if (!row) throw new Error('Failed to create goal.');
  return mapGoal(row);
}

export async function updateGoal(id: string, input: GoalInput): Promise<void> {
  const title = input.title.trim();
  if (!title) throw new Error('Goal title is required.');
  const db = await getDatabase();
  await db.runAsync(
    'UPDATE goals SET title = ?, description = ?, category_id = ?, target_date = ?, updated_at = ? WHERE id = ?',
    title,
    input.description?.trim() || null,
    input.categoryId,
    input.targetDate,
    nowIso(),
    id,
  );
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

/** Deletes a goal. Its unfinished tasks are either removed too or kept as ordinary tasks. */
export async function deleteGoal(id: string, removeOpenTasks: boolean): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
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

export interface PlanTaskDraft {
  title: string;
  description: string | null;
  date: string;
  startTime: string;
  endTime: string | null;
  priority: TaskPriority;
  repeatType: RepeatType;
  repeatDays: number[];
  untilDate: string | null;
  categoryId: number | null;
}

export interface PlanDraft {
  draftId?: string;
  goal: GoalInput;
  tasks: PlanTaskDraft[];
  reminderMinutes: number | null;
}

/** Saves an AI plan the user reviewed: one goal plus its tasks (repeating ones become series). */
export async function savePlan(plan: PlanDraft): Promise<Goal> {
  if (!plan.goal.title.trim() || plan.tasks.length === 0) throw new Error('A plan needs a goal and at least one task.');
  const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && toDateKey(new Date(`${value}T12:00:00`)) === value;
  for (const task of plan.tasks) {
    if (!task.title.trim() || !validDate(task.date)) throw new Error('Every task needs a title and valid date.');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(task.startTime) || task.endTime && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(task.endTime) || task.endTime <= task.startTime)) throw new Error('Task end times must be later than start times.');
    if (task.repeatType === 'custom' && task.repeatDays.length === 0 || task.repeatDays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) throw new Error('Choose valid repeat weekdays.');
    if (task.untilDate && (!validDate(task.untilDate) || task.untilDate < task.date)) throw new Error('Repeat end dates must not precede the task date.');
  }
  const db = await getDatabase();
  const id = plan.draftId ?? Crypto.randomUUID();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    if (await db.getFirstAsync('SELECT id FROM goals WHERE id = ?', id)) return;
    await db.runAsync(`INSERT INTO goals (id, title, description, category_id, target_date, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`, id, plan.goal.title.trim(), plan.goal.description?.trim() || null, plan.goal.categoryId, plan.goal.targetDate, timestamp, timestamp);
    for (const task of plan.tasks) {
      const seriesId = task.repeatType === 'none' ? null : Crypto.randomUUID();
      const categoryId = task.categoryId ?? plan.goal.categoryId;
      const repeatDays = serializeRepeatDays(task.repeatDays);
      if (seriesId) {
        await db.runAsync(`INSERT INTO task_series (id, title, description, start_time, end_time, category_id, priority, repeat_type, repeat_days,
          reminder_minutes, reminder_enabled, start_date, until_date, created_at, updated_at, goal_id, remote_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, seriesId, task.title.trim(), task.description, task.startTime, task.endTime, categoryId, task.priority, task.repeatType, repeatDays, plan.reminderMinutes, plan.reminderMinutes !== null ? 1 : 0, task.date, task.untilDate, timestamp, timestamp, id, seriesId);
      }
      const horizon = addDays(toDateKey(new Date()), RECURRENCE_LOOKAHEAD_DAYS);
      const last = task.untilDate && task.untilDate < horizon ? task.untilDate : horizon;
      const dates = seriesId ? enumerateOccurrenceDates(task.date, last, task.repeatType, task.repeatDays) : [task.date];
      if (dates.length === 0) throw new Error('A repeating task has no occurrences in the scheduling window. Choose an earlier start date.');
      for (const date of dates) {
        await db.runAsync(`INSERT INTO tasks (title, description, scheduled_date, start_time, end_time, category_id, priority, status, repeat_type, repeat_days,
          reminder_minutes, reminder_enabled, series_id, created_at, updated_at, goal_id, remote_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`, task.title.trim(), task.description, date, task.startTime, task.endTime, categoryId, task.priority, task.repeatType, repeatDays, plan.reminderMinutes, plan.reminderMinutes !== null ? 1 : 0, seriesId, timestamp, timestamp, id, seriesId ? `${seriesId}_${date}` : Crypto.randomUUID());
      }
    }
  });
  const row = await db.getFirstAsync<GoalRow>('SELECT * FROM goals WHERE id = ?', id);
  if (!row) throw new Error('Could not save the plan. Please try again.');
  return mapGoal(row);
}
