import * as Crypto from 'expo-crypto';

import { RECURRENCE_LOOKAHEAD_DAYS } from '@/constants/planner';
import { getDatabase, withTransaction } from '@/database/client';
import type { Task, TaskInput, TaskSeries, TaskStatus, TaskWithCategory } from '@/types';
import { shouldMarkMissed } from '@/utils/analytics';
import { addDays, nowIso, toDateKey } from '@/utils/date';
import {
  mapSeries,
  mapTask,
  mapTaskWithCategory,
  type SeriesRow,
  type TaskRow,
} from '@/utils/mappers';
import { enumerateOccurrenceDates, serializeRepeatDays } from '@/utils/recurrence';

const TASK_SELECT = `
  SELECT tasks.*, categories.name AS category_name, categories.color AS category_color, goals.title AS goal_title
  FROM tasks
  LEFT JOIN categories ON categories.id = tasks.category_id
  LEFT JOIN goals ON goals.id = tasks.goal_id
`;

export function seriesOccurrenceId(seriesId: string, dateKey: string): string {
  return `${seriesId}_${dateKey}`;
}

export async function listTasks(): Promise<TaskWithCategory[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<TaskRow>(
    `${TASK_SELECT} ORDER BY tasks.scheduled_date ASC, tasks.start_time ASC, tasks.id ASC`,
  );
  return rows.map(mapTaskWithCategory);
}

export async function listTasksByDate(dateKey: string): Promise<TaskWithCategory[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<TaskRow>(
    `${TASK_SELECT} WHERE tasks.scheduled_date = ? ORDER BY tasks.start_time ASC, tasks.id ASC`,
    dateKey,
  );
  return rows.map(mapTaskWithCategory);
}

export async function listTasksInRange(startDate: string, endDate: string): Promise<TaskWithCategory[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<TaskRow>(
    `${TASK_SELECT}
     WHERE tasks.scheduled_date >= ? AND tasks.scheduled_date <= ?
     ORDER BY tasks.scheduled_date ASC, tasks.start_time ASC`,
    startDate,
    endDate,
  );
  return rows.map(mapTaskWithCategory);
}

export async function getTaskById(id: number): Promise<TaskWithCategory | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<TaskRow>(`${TASK_SELECT} WHERE tasks.id = ?`, id);
  return row ? mapTaskWithCategory(row) : null;
}

async function insertTaskRow(
  input: TaskInput,
  extras: { seriesId: string | null; status?: TaskStatus; updatedAt?: string },
): Promise<number> {
  const db = await getDatabase();
  const timestamp = nowIso();
  const remoteId = extras.seriesId ? seriesOccurrenceId(extras.seriesId, input.scheduledDate) : Crypto.randomUUID();
  const result = await db.runAsync(
    `INSERT INTO tasks (
      title, description, scheduled_date, start_time, end_time, category_id, priority, status,
      repeat_type, repeat_days, reminder_minutes, reminder_enabled, series_id, created_at, updated_at, completed_at,
      goal_id, remote_id, anytime
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
    input.title.trim(),
    input.description?.trim() || null,
    input.scheduledDate,
    input.startTime,
    input.endTime || null,
    input.categoryId,
    input.priority,
    extras.status ?? 'pending',
    input.repeatType,
    serializeRepeatDays(input.repeatDays),
    input.reminderMinutes,
    input.reminderEnabled ? 1 : 0,
    extras.seriesId,
    timestamp,
    extras.updatedAt ?? timestamp,
    input.goalId ?? null,
    remoteId,
    input.anytime ? 1 : 0,
  );
  return result.lastInsertRowId;
}

export async function createTask(input: TaskInput): Promise<Task> {
  if (!input.title.trim()) {
    throw new Error('Task title is required.');
  }

  const db = await getDatabase();

  if (input.repeatType === 'none') {
    const id = await insertTaskRow(input, { seriesId: null });
    const created = await getTaskById(id);
    if (!created) throw new Error('Failed to create task.');
    return created;
  }

  const seriesId = Crypto.randomUUID();
  const timestamp = nowIso();

  await withTransaction(db, async () => {
    await db.runAsync(
      `INSERT INTO task_series (
        id, title, description, start_time, end_time, category_id, priority, repeat_type, repeat_days,
        reminder_minutes, reminder_enabled, start_date, until_date, created_at, updated_at, goal_id, remote_id, anytime
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      seriesId,
      input.title.trim(),
      input.description?.trim() || null,
      input.startTime,
      input.endTime || null,
      input.categoryId,
      input.priority,
      input.repeatType,
      serializeRepeatDays(input.repeatDays),
      input.reminderMinutes,
      input.reminderEnabled ? 1 : 0,
      input.scheduledDate,
      input.untilDate ?? null,
      timestamp,
      timestamp,
      input.goalId ?? null,
      seriesId,
      input.anytime ? 1 : 0,
    );
  });

  await materializeSeries(seriesId);
  const first = await db.getFirstAsync<TaskRow>(
    `${TASK_SELECT} WHERE tasks.series_id = ? AND tasks.scheduled_date = ?`,
    seriesId,
    input.scheduledDate,
  );
  if (first) return mapTask(first);

  const fallback = await db.getFirstAsync<TaskRow>(
    `${TASK_SELECT} WHERE tasks.series_id = ? ORDER BY tasks.scheduled_date ASC LIMIT 1`,
    seriesId,
  );
  if (!fallback) throw new Error('Failed to create recurring task.');
  return mapTask(fallback);
}

export async function updateTask(id: number, input: TaskInput): Promise<Task> {
  const existing = await getTaskById(id);
  if (!existing) throw new Error('Task not found.');
  if (!input.title.trim()) throw new Error('Task title is required.');

  const db = await getDatabase();
  if (existing.seriesId && existing.scheduledDate !== input.scheduledDate) {
    const clash = await db.getFirstAsync<{ id: number }>(
      'SELECT id FROM tasks WHERE series_id = ? AND scheduled_date = ? AND id != ?',
      existing.seriesId,
      input.scheduledDate,
      id,
    );
    if (clash) throw new Error('This series already has a task on the selected date.');
    await db.runAsync(
      `INSERT OR REPLACE INTO series_exceptions (series_id, scheduled_date, created_at) VALUES (?, ?, ?)`,
      existing.seriesId,
      existing.scheduledDate,
      nowIso(),
    );
  }

  await db.runAsync(
    `UPDATE tasks SET
      title = ?, description = ?, scheduled_date = ?, start_time = ?, end_time = ?, category_id = ?,
      priority = ?, repeat_type = ?, repeat_days = ?, reminder_minutes = ?, reminder_enabled = ?, goal_id = ?, updated_at = ?
     WHERE id = ?`,
    input.title.trim(),
    input.description?.trim() || null,
    input.scheduledDate,
    input.startTime,
    input.endTime || null,
    input.categoryId,
    input.priority,
    existing.repeatType,
    serializeRepeatDays(existing.repeatDays),
    input.reminderMinutes,
    input.reminderEnabled ? 1 : 0,
    input.goalId === undefined ? existing.goalId : input.goalId,
    nowIso(),
    id,
  );

  const updated = await getTaskById(id);
  if (!updated) throw new Error('Failed to update task.');
  return updated;
}

export async function updateTaskStatus(id: number, status: TaskStatus): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `UPDATE tasks SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?`,
    status,
    status === 'completed' ? nowIso() : null,
    nowIso(),
    id,
  );
}

export async function rescheduleTask(id: number, scheduledDate: string, startTime: string, endTime?: string | null): Promise<void> {
  const db = await getDatabase();
  const existing = await getTaskById(id);
  if (!existing) throw new Error('Task not found.');

  if (existing.seriesId && existing.scheduledDate !== scheduledDate) {
    const clash = await db.getFirstAsync<{ id: number }>(
      'SELECT id FROM tasks WHERE series_id = ? AND scheduled_date = ? AND id != ?',
      existing.seriesId,
      scheduledDate,
      id,
    );
    if (clash) throw new Error('This series already has a task on the selected date.');
    await db.runAsync(
      `INSERT OR REPLACE INTO series_exceptions (series_id, scheduled_date, created_at) VALUES (?, ?, ?)`,
      existing.seriesId,
      existing.scheduledDate,
      nowIso(),
    );
  }

  await db.runAsync(
    `UPDATE tasks SET scheduled_date = ?, start_time = ?, end_time = ?, status = 'pending', completed_at = NULL, updated_at = ? WHERE id = ?`,
    scheduledDate,
    startTime,
    endTime === undefined ? existing.endTime : endTime,
    nowIso(),
    id,
  );
}

export async function deleteTask(id: number, scope: 'occurrence' | 'series' = 'occurrence'): Promise<void> {
  const db = await getDatabase();
  const existing = await getTaskById(id);
  if (!existing) return;

  if (scope === 'series' && existing.seriesId) {
    await withTransaction(db, async () => {
      await db.runAsync(
        `DELETE FROM tasks WHERE series_id = ? AND scheduled_date >= ? AND status IN ('pending', 'missed')`,
        existing.seriesId,
        existing.scheduledDate,
      );
      await db.runAsync(
        `UPDATE task_series SET until_date = ?, updated_at = ? WHERE id = ?`,
        addDays(existing.scheduledDate, -1),
        nowIso(),
        existing.seriesId,
      );
    });
    return;
  }

  await withTransaction(db, async () => {
    if (existing.seriesId) {
      await db.runAsync(
        `INSERT OR REPLACE INTO series_exceptions (series_id, scheduled_date, created_at) VALUES (?, ?, ?)`,
        existing.seriesId,
        existing.scheduledDate,
        nowIso(),
      );
    }
    await db.runAsync('DELETE FROM task_notifications WHERE task_id = ?', id);
    await db.runAsync('DELETE FROM tasks WHERE id = ?', id);
  });
}

export async function listSeries(): Promise<TaskSeries[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<SeriesRow>('SELECT * FROM task_series');
  return rows.map(mapSeries);
}

export async function materializeSeries(seriesId?: string): Promise<void> {
  const db = await getDatabase();
  const seriesRows = seriesId
    ? await db.getAllAsync<SeriesRow>('SELECT * FROM task_series WHERE id = ?', seriesId)
    : await db.getAllAsync<SeriesRow>('SELECT * FROM task_series');

  const today = toDateKey(new Date());
  const horizon = addDays(today, RECURRENCE_LOOKAHEAD_DAYS);

  for (const row of seriesRows) {
    const series = mapSeries(row);
    const rangeEnd = series.untilDate && series.untilDate < horizon ? series.untilDate : horizon;
    if (rangeEnd < series.startDate) continue;

    const dates = enumerateOccurrenceDates(series.startDate, rangeEnd, series.repeatType, series.repeatDays);
    const exceptions = await db.getAllAsync<{ scheduled_date: string }>(
      'SELECT scheduled_date FROM series_exceptions WHERE series_id = ?',
      series.id,
    );
    const skipped = new Set(exceptions.map((item) => item.scheduled_date));

    for (const date of dates) {
      if (skipped.has(date)) continue;
      const existing = await db.getFirstAsync<{ id: number }>(
        'SELECT id FROM tasks WHERE series_id = ? AND scheduled_date = ?',
        series.id,
        date,
      );
      if (existing) continue;

      await insertTaskRow(
        {
          title: series.title,
          description: series.description,
          scheduledDate: date,
          startTime: series.startTime,
          endTime: series.endTime,
          categoryId: series.categoryId,
          priority: series.priority,
          repeatType: series.repeatType,
          repeatDays: series.repeatDays,
          reminderMinutes: series.reminderMinutes,
          reminderEnabled: series.reminderEnabled,
          anytime: series.anytime,
          goalId: series.goalId,
        },
        // Generated occurrences carry the series' creation time, so a real edit made on another device always wins.
        { seriesId: series.id, updatedAt: series.createdAt },
      );
    }
  }
}

export async function reconcileMissedTasks(now = new Date()): Promise<number> {
  const db = await getDatabase();
  const pending = await db.getAllAsync<TaskRow>(`SELECT * FROM tasks WHERE status = 'pending'`);
  let updated = 0;

  for (const row of pending) {
    if (shouldMarkMissed('pending', row.scheduled_date, row.start_time, row.end_time, now, row.anytime === 1)) {
      // Missed is derived on every device, so it is not treated as an edit that needs syncing.
      await db.runAsync(`UPDATE tasks SET status = 'missed' WHERE id = ? AND status = 'pending'`, row.id);
      updated += 1;
    }
  }

  return updated;
}

export async function listUpcomingReminderTasks(fromDate: string, toDate: string): Promise<Task[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<TaskRow>(
    `SELECT * FROM tasks
     WHERE scheduled_date >= ? AND scheduled_date <= ?
       AND reminder_enabled = 1
       AND status = 'pending'
     ORDER BY scheduled_date ASC, start_time ASC`,
    fromDate,
    toDate,
  );
  return rows.map(mapTask);
}

export async function saveTaskNotifications(
  taskId: number,
  records: { notificationId: string; kind: string }[],
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM task_notifications WHERE task_id = ?', taskId);
  for (const record of records) {
    await db.runAsync(
      'INSERT INTO task_notifications (task_id, notification_id, kind) VALUES (?, ?, ?)',
      taskId,
      record.notificationId,
      record.kind,
    );
  }
}

export async function getTaskNotificationIds(taskId: number): Promise<string[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ notification_id: string }>(
    'SELECT notification_id FROM task_notifications WHERE task_id = ?',
    taskId,
  );
  return rows.map((row) => row.notification_id);
}

export async function getAllTaskNotificationIds(): Promise<string[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ notification_id: string }>('SELECT notification_id FROM task_notifications');
  return rows.map((row) => row.notification_id);
}

export async function clearTaskNotifications(taskId?: number): Promise<void> {
  const db = await getDatabase();
  if (typeof taskId === 'number') {
    await db.runAsync('DELETE FROM task_notifications WHERE task_id = ?', taskId);
    return;
  }
  await db.runAsync('DELETE FROM task_notifications');
}

export async function clearAllAppData(): Promise<void> {
  const db = await getDatabase();
  await withTransaction(db, async () => {
    await db.runAsync('DELETE FROM task_notifications');
    await db.runAsync('DELETE FROM series_exceptions');
    await db.runAsync('DELETE FROM tasks');
    await db.runAsync('DELETE FROM task_series');
    await db.runAsync('DELETE FROM daily_reviews');
    await db.runAsync('DELETE FROM goals');
    await db.runAsync('DELETE FROM usage_daily');
    await db.runAsync('DELETE FROM usage_app_categories');
    await db.runAsync('UPDATE usage_settings SET last_synced_at = NULL WHERE id = 1');
    await db.runAsync(`DELETE FROM categories WHERE is_default = 0`);
    await db.runAsync(
      `UPDATE notification_settings SET
        notifications_enabled = 1,
        notify_before = 1,
        notify_at_time = 1,
        default_reminder_minutes = 15,
        start_of_day = '06:00',
        end_of_day = '22:00',
        week_starts_on = 1,
        theme = 'system',
        display_name = '',
        updated_at = ?,
        synced_at = NULL
      WHERE id = 1`,
      nowIso(),
    );
    await db.runAsync('UPDATE categories SET synced_at = NULL');
  });
}
