import type { SQLiteDatabase } from 'expo-sqlite';

import { currentUserId, getDatabase, withTransaction } from '@/database/client';
import { ApiError, apiRequest } from '@/lib/api';
import { createAsyncQueue } from '@/utils/asyncQueue';
import { nowIso } from '@/utils/date';
import { parseRepeatDays, serializeRepeatDays } from '@/utils/recurrence';
import { remoteWinsDeletion } from '@/utils/syncPolicy';

const enqueueSync = createAsyncQueue();

type Resource = 'categories' | 'series' | 'tasks' | 'goals' | 'reviews';

const PUSH_BATCH_SIZE = 400;
const PULL_OVERLAP_MS = 2 * 60 * 1000;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// ── Server shapes ────────────────────────────────────────────────────────────

interface RemoteBase {
  id: string;
  created_at?: string | null;
  updated_at: string;
  deleted_at?: string | null;
}

interface RemoteCategory extends RemoteBase {
  name: string;
  color: string;
  is_default: boolean;
}

interface RemoteGoal extends RemoteBase {
  title: string;
  description: string | null;
  category_id: string | null;
  target_date: string | null;
  status: string;
  completed_at: string | null;
}

interface RemoteSeries extends RemoteBase {
  title: string;
  description: string | null;
  start_time: string;
  end_time: string | null;
  category_id: string | null;
  goal_id: string | null;
  priority: string;
  repeat_type: string;
  repeat_days: number[];
  reminder_minutes: number | null;
  reminder_enabled: boolean;
  anytime?: boolean;
  start_date: string;
  until_date: string | null;
  exceptions: string[];
}

interface RemoteTask extends RemoteBase {
  title: string;
  description: string | null;
  scheduled_date: string;
  start_time: string;
  end_time: string | null;
  category_id: string | null;
  goal_id: string | null;
  series_id: string | null;
  priority: string;
  status: string;
  repeat_type: string;
  repeat_days: number[];
  reminder_minutes: number | null;
  reminder_enabled: boolean;
  anytime?: boolean;
  completed_at: string | null;
}

interface RemoteReview extends RemoteBase {
  review_date: string;
  went_well: string | null;
  could_improve: string | null;
  tomorrow_priority: string | null;
  productivity_percent: number;
  completed_count: number;
  missed_count: number;
  skipped_count: number;
}

interface RemoteSettings {
  notifications_enabled: boolean;
  notify_before: boolean;
  notify_at_time: boolean;
  default_reminder_minutes: number;
  start_of_day: string;
  end_of_day: string;
  week_starts_on: 0 | 1;
  theme: string;
  display_name: string;
  updated_at: string | null;
}

interface PullResponse {
  server_time: string;
  categories: RemoteCategory[];
  goals: RemoteGoal[];
  series: RemoteSeries[];
  tasks: RemoteTask[];
  reviews: RemoteReview[];
  settings: RemoteSettings | null;
}

interface PushResponse {
  server_time: string;
  applied: number;
  stale: { resource: Resource | 'settings'; id: string }[];
}

// ── Local shapes ─────────────────────────────────────────────────────────────

interface Synced {
  updated_at: string | null;
  synced_at: string | null;
}

interface CategoryLocal extends Synced {
  id: number;
  name: string;
  color: string;
  is_default: number;
  created_at: string;
  remote_id: string | null;
}

interface GoalLocal extends Synced {
  id: string;
  title: string;
  description: string | null;
  category_id: number | null;
  target_date: string | null;
  status: string;
  completed_at: string | null;
  created_at: string;
}

interface SeriesLocal extends Synced {
  id: string;
  title: string;
  description: string | null;
  start_time: string;
  end_time: string | null;
  category_id: number | null;
  goal_id: string | null;
  priority: string;
  repeat_type: string;
  repeat_days: string | null;
  reminder_minutes: number | null;
  reminder_enabled: number;
  anytime: number;
  start_date: string;
  until_date: string | null;
  created_at: string;
}

interface TaskLocal extends Synced {
  id: number;
  title: string;
  description: string | null;
  scheduled_date: string;
  start_time: string;
  end_time: string | null;
  category_id: number | null;
  goal_id: string | null;
  series_id: string | null;
  priority: string;
  status: string;
  repeat_type: string;
  repeat_days: string | null;
  reminder_minutes: number | null;
  reminder_enabled: number;
  anytime: number;
  created_at: string;
  completed_at: string | null;
  remote_id: string | null;
}

interface ReviewLocal extends Synced {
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
  remote_id: string | null;
}

interface SettingsLocal extends Synced {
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

// ── Helpers ──────────────────────────────────────────────────────────────────

function isDirty(row: Synced): boolean {
  return !row.synced_at || row.synced_at !== row.updated_at;
}

function isNewer(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = a ? Date.parse(a) : NaN;
  const right = b ? Date.parse(b) : NaN;
  if (Number.isNaN(left)) return false;
  if (Number.isNaN(right)) return true;
  return left > right;
}

/** A local unsynced edit that is newer than the server copy wins; it will be pushed instead. */
function localWins(local: Synced | null, remoteTime: string | null | undefined): boolean {
  return Boolean(local && isDirty(local) && isNewer(local.updated_at, remoteTime));
}

function clip(value: string | null | undefined, max: number): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function time(value: string | null | undefined): string | null {
  return value && TIME_PATTERN.test(value) ? value : null;
}

function dateKey(value: string | null | undefined): string | null {
  return value && DATE_PATTERN.test(value.slice(0, 10)) ? value.slice(0, 10) : null;
}

function cleanDays(days: number[]): number[] {
  return [...new Set(days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort();
}

async function categoryMaps(db: SQLiteDatabase) {
  const rows = await db.getAllAsync<{ id: number; remote_id: string | null }>('SELECT id, remote_id FROM categories');
  const toRemote = new Map<number, string>();
  const toLocal = new Map<string, number>();
  for (const row of rows) {
    if (!row.remote_id) continue;
    toRemote.set(row.id, row.remote_id);
    toLocal.set(row.remote_id, row.id);
  }
  return { toRemote, toLocal };
}

async function exists(db: SQLiteDatabase, table: 'goals' | 'task_series', id: string | null): Promise<string | null> {
  if (!id) return null;
  const row = await db.getFirstAsync<{ id: string }>(`SELECT id FROM ${table} WHERE id = ?`, id);
  return row ? id : null;
}

async function dropQueuedDeletion(db: SQLiteDatabase, resource: Resource, id: string): Promise<void> {
  await db.runAsync('DELETE FROM cloud_deletions WHERE table_name = ? AND remote_id = ?', resource, id);
}

async function assertSameUser(userId: string): Promise<void> {
  if ((await currentUserId()) !== userId) throw new Error('Your account changed. Sync will resume for your current account.');
}

// ── Push ─────────────────────────────────────────────────────────────────────

interface Mark {
  table: 'categories' | 'goals' | 'task_series' | 'tasks' | 'daily_reviews' | 'notification_settings';
  key: string | number;
  keyColumn: 'id';
  updatedAt: string;
}

interface Change {
  resource: Resource | 'settings';
  item: Record<string, unknown>;
  mark: Mark;
}

async function ensureRemoteIds(db: SQLiteDatabase): Promise<void> {
  await db.runAsync(`UPDATE categories SET remote_id = lower(hex(randomblob(16))) WHERE remote_id IS NULL`);
  await db.runAsync(`UPDATE task_series SET remote_id = id WHERE remote_id IS NULL OR remote_id != id`);
  await db.runAsync(
    `UPDATE tasks SET remote_id = CASE WHEN series_id IS NOT NULL THEN series_id || '_' || scheduled_date ELSE lower(hex(randomblob(16))) END
     WHERE remote_id IS NULL`,
  );
  await db.runAsync(`UPDATE daily_reviews SET remote_id = 'review-' || review_date WHERE remote_id IS NULL`);
  await db.runAsync(`UPDATE categories SET updated_at = created_at WHERE updated_at IS NULL`);
  await db.runAsync(`UPDATE notification_settings SET updated_at = ? WHERE updated_at IS NULL`, nowIso());
}

async function collectChanges(db: SQLiteDatabase): Promise<Change[]> {
  const { toRemote } = await categoryMaps(db);
  const remoteCategory = (id: number | null) => (id === null ? null : toRemote.get(id) ?? null);
  const dirty = 'WHERE synced_at IS NULL OR synced_at != updated_at';
  const changes: Change[] = [];

  for (const row of await db.getAllAsync<CategoryLocal>(`SELECT * FROM categories ${dirty}`)) {
    if (!row.remote_id || !row.updated_at) continue;
    changes.push({
      resource: 'categories',
      item: {
        id: row.remote_id,
        name: clip(row.name, 60) ?? 'Untitled',
        color: row.color.slice(0, 16),
        is_default: row.is_default === 1,
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
      mark: { table: 'categories', keyColumn: 'id', key: row.id, updatedAt: row.updated_at },
    });
  }

  for (const row of await db.getAllAsync<GoalLocal>(`SELECT * FROM goals ${dirty}`)) {
    if (!row.updated_at) continue;
    changes.push({
      resource: 'goals',
      item: {
        id: row.id,
        title: clip(row.title, 200) ?? 'Untitled goal',
        description: clip(row.description, 4000),
        category_id: remoteCategory(row.category_id),
        target_date: dateKey(row.target_date),
        status: ['active', 'completed', 'archived'].includes(row.status) ? row.status : 'active',
        completed_at: row.completed_at,
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
      mark: { table: 'goals', keyColumn: 'id', key: row.id, updatedAt: row.updated_at },
    });
  }

  for (const row of await db.getAllAsync<SeriesLocal>(`SELECT * FROM task_series ${dirty}`)) {
    const start = time(row.start_time);
    if (!row.updated_at || !start || !dateKey(row.start_date)) continue;
    const exceptions = await db.getAllAsync<{ scheduled_date: string }>(
      'SELECT scheduled_date FROM series_exceptions WHERE series_id = ? ORDER BY scheduled_date DESC LIMIT 3660',
      row.id,
    );
    changes.push({
      resource: 'series',
      item: {
        id: row.id,
        title: clip(row.title, 200) ?? 'Untitled task',
        description: clip(row.description, 4000),
        start_time: start,
        end_time: time(row.end_time),
        category_id: remoteCategory(row.category_id),
        goal_id: row.goal_id,
        priority: row.priority,
        repeat_type: row.repeat_type,
        repeat_days: cleanDays(parseRepeatDays(row.repeat_days)),
        reminder_minutes: row.reminder_minutes,
        reminder_enabled: row.reminder_enabled === 1,
        anytime: row.anytime === 1,
        start_date: dateKey(row.start_date),
        until_date: dateKey(row.until_date),
        exceptions: exceptions.map((item) => item.scheduled_date).filter((value) => DATE_PATTERN.test(value)),
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
      mark: { table: 'task_series', keyColumn: 'id', key: row.id, updatedAt: row.updated_at },
    });
  }

  for (const row of await db.getAllAsync<TaskLocal>(`SELECT * FROM tasks ${dirty}`)) {
    const start = time(row.start_time);
    if (!row.updated_at || !row.remote_id || !start || !dateKey(row.scheduled_date)) continue;
    changes.push({
      resource: 'tasks',
      item: {
        id: row.remote_id,
        title: clip(row.title, 200) ?? 'Untitled task',
        description: clip(row.description, 4000),
        scheduled_date: dateKey(row.scheduled_date),
        start_time: start,
        end_time: time(row.end_time),
        category_id: remoteCategory(row.category_id),
        goal_id: row.goal_id,
        series_id: row.series_id,
        priority: row.priority,
        status: row.status,
        repeat_type: row.repeat_type,
        repeat_days: cleanDays(parseRepeatDays(row.repeat_days)),
        reminder_minutes: row.reminder_minutes,
        reminder_enabled: row.reminder_enabled === 1,
        anytime: row.anytime === 1,
        completed_at: row.completed_at,
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
      mark: { table: 'tasks', keyColumn: 'id', key: row.id, updatedAt: row.updated_at },
    });
  }

  for (const row of await db.getAllAsync<ReviewLocal>(`SELECT * FROM daily_reviews ${dirty}`)) {
    if (!row.updated_at || !row.remote_id) continue;
    changes.push({
      resource: 'reviews',
      item: {
        id: row.remote_id,
        review_date: row.review_date,
        went_well: clip(row.went_well, 4000),
        could_improve: clip(row.could_improve, 4000),
        tomorrow_priority: clip(row.tomorrow_priority, 4000),
        productivity_percent: Math.max(0, Math.min(100, row.productivity_percent)),
        completed_count: row.completed_count,
        missed_count: row.missed_count,
        skipped_count: row.skipped_count,
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
      mark: { table: 'daily_reviews', keyColumn: 'id', key: row.id, updatedAt: row.updated_at },
    });
  }

  const settings = await db.getFirstAsync<SettingsLocal>(`SELECT * FROM notification_settings WHERE id = 1`);
  if (settings?.updated_at && isDirty(settings)) {
    changes.push({
      resource: 'settings',
      item: {
        notifications_enabled: settings.notifications_enabled === 1,
        notify_before: settings.notify_before === 1,
        notify_at_time: settings.notify_at_time === 1,
        default_reminder_minutes: settings.default_reminder_minutes,
        start_of_day: time(settings.start_of_day) ?? '06:00',
        end_of_day: time(settings.end_of_day) ?? '22:00',
        week_starts_on: settings.week_starts_on === 0 ? 0 : 1,
        theme: ['system', 'light', 'dark'].includes(settings.theme) ? settings.theme : 'system',
        display_name: (settings.display_name ?? '').slice(0, 80),
        updated_at: settings.updated_at,
      },
      mark: { table: 'notification_settings', keyColumn: 'id', key: 1, updatedAt: settings.updated_at },
    });
  }
  return changes;
}

async function push(db: SQLiteDatabase, userId: string): Promise<{ resource: Resource | 'settings'; id: string }[]> {
  await ensureRemoteIds(db);
  const changes = await collectChanges(db);
  const deletions = await db.getAllAsync<{ table_name: Resource; remote_id: string; deleted_at: string | null }>(
    'SELECT * FROM cloud_deletions',
  );
  const stale: { resource: Resource | 'settings'; id: string }[] = [];

  for (let index = 0; index < changes.length; index += PUSH_BATCH_SIZE) {
    const batch = changes.slice(index, index + PUSH_BATCH_SIZE);
    const body: Record<string, unknown> = { categories: [], goals: [], series: [], tasks: [], reviews: [] };
    for (const change of batch) {
      if (change.resource === 'settings') body.settings = change.item;
      else (body[change.resource] as unknown[]).push(change.item);
    }
    await assertSameUser(userId);
    const result = await apiRequest<PushResponse>('/dayflow/sync', { method: 'POST', body, timeoutMs: 60_000 });
    await assertSameUser(userId);
    stale.push(...result.stale);
    for (const { mark, resource, item } of batch) {
      if (result.stale.some((record) => record.resource === resource && (resource === 'settings' || record.id === item.id))) continue;
      await db.runAsync(
        `UPDATE ${mark.table} SET synced_at = ? WHERE ${mark.keyColumn} = ? AND updated_at = ?`,
        mark.updatedAt,
        mark.key,
        mark.updatedAt,
      );
    }
  }

  const validDeletions = deletions.filter((row) => ['categories', 'series', 'tasks', 'goals', 'reviews'].includes(row.table_name));
  for (let index = 0; index < validDeletions.length; index += PUSH_BATCH_SIZE) {
    const batch = validDeletions.slice(index, index + PUSH_BATCH_SIZE);
    await assertSameUser(userId);
    const result = await apiRequest<PushResponse>('/dayflow/sync', {
      method: 'POST',
      body: {
        deletions: batch.map((row) => ({ resource: row.table_name, id: row.remote_id, deleted_at: row.deleted_at ?? undefined })),
      },
      timeoutMs: 60_000,
    });
    await assertSameUser(userId);
    stale.push(...result.stale);
    for (const row of batch) {
      if (result.stale.some((record) => record.resource === row.table_name && record.id === row.remote_id)) continue;
      await db.runAsync('DELETE FROM cloud_deletions WHERE table_name = ? AND remote_id = ? AND deleted_at IS ?', row.table_name, row.remote_id, row.deleted_at);
    }
  }
  return stale;
}

// ── Pull ─────────────────────────────────────────────────────────────────────

async function applyCategory(db: SQLiteDatabase, remote: RemoteCategory): Promise<boolean> {
  const local = await db.getFirstAsync<CategoryLocal>('SELECT * FROM categories WHERE remote_id = ?', remote.id)
    ?? await db.getFirstAsync<CategoryLocal>('SELECT * FROM categories WHERE name = ? COLLATE NOCASE', remote.name);
  if (remote.deleted_at) {
    if (!local || local.is_default === 1 || localWins(local, remote.deleted_at)) return false;
    const fallback = await db.getFirstAsync<{ id: number }>(`SELECT id FROM categories WHERE name = 'Other' AND id != ? LIMIT 1`, local.id);
    const replacement = fallback?.id ?? null;
    await db.runAsync('UPDATE tasks SET category_id = ? WHERE category_id = ?', replacement, local.id);
    await db.runAsync('UPDATE task_series SET category_id = ? WHERE category_id = ?', replacement, local.id);
    await db.runAsync('UPDATE goals SET category_id = ? WHERE category_id = ?', replacement, local.id);
    await db.runAsync('DELETE FROM categories WHERE id = ?', local.id);
    await dropQueuedDeletion(db, 'categories', remote.id);
    return true;
  }
  if (localWins(local, remote.updated_at)) return false;
  if (local) {
    const clash = await db.getFirstAsync<{ id: number }>('SELECT id FROM categories WHERE name = ? COLLATE NOCASE AND id != ?', remote.name, local.id);
    await db.runAsync(
      'UPDATE categories SET name = ?, color = ?, is_default = ?, remote_id = ?, updated_at = ?, synced_at = ? WHERE id = ?',
      clash ? local.name : remote.name,
      remote.color,
      remote.is_default ? 1 : 0,
      remote.id,
      remote.updated_at,
      remote.updated_at,
      local.id,
    );
  } else {
    await db.runAsync(
      'INSERT INTO categories (name, color, is_default, created_at, updated_at, synced_at, remote_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      remote.name,
      remote.color,
      remote.is_default ? 1 : 0,
      remote.created_at ?? remote.updated_at,
      remote.updated_at,
      remote.updated_at,
      remote.id,
    );
  }
  return true;
}

async function applyGoal(db: SQLiteDatabase, remote: RemoteGoal, toLocal: Map<string, number>): Promise<boolean> {
  const local = await db.getFirstAsync<GoalLocal>('SELECT * FROM goals WHERE id = ?', remote.id);
  if (remote.deleted_at) {
    if (!local || localWins(local, remote.deleted_at)) return false;
    await db.runAsync('UPDATE tasks SET goal_id = NULL WHERE goal_id = ?', remote.id);
    await db.runAsync('UPDATE task_series SET goal_id = NULL WHERE goal_id = ?', remote.id);
    await db.runAsync('DELETE FROM goals WHERE id = ?', remote.id);
    await dropQueuedDeletion(db, 'goals', remote.id);
    return true;
  }
  if (localWins(local, remote.updated_at)) return false;
  const categoryId = remote.category_id ? toLocal.get(remote.category_id) ?? null : null;
  await db.runAsync(
    `INSERT INTO goals (id, title, description, category_id, target_date, status, completed_at, created_at, updated_at, synced_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title, description = excluded.description, category_id = excluded.category_id,
       target_date = excluded.target_date, status = excluded.status, completed_at = excluded.completed_at,
       updated_at = excluded.updated_at, synced_at = excluded.synced_at`,
    remote.id,
    remote.title,
    remote.description,
    categoryId,
    remote.target_date,
    remote.status,
    remote.completed_at,
    remote.created_at ?? remote.updated_at,
    remote.updated_at,
    remote.updated_at,
  );
  return true;
}

async function applySeries(db: SQLiteDatabase, remote: RemoteSeries, toLocal: Map<string, number>): Promise<boolean> {
  const local = await db.getFirstAsync<SeriesLocal>('SELECT * FROM task_series WHERE id = ?', remote.id);
  if (remote.deleted_at) {
    if (!local || localWins(local, remote.deleted_at)) return false;
    await db.runAsync('UPDATE tasks SET series_id = NULL WHERE series_id = ?', remote.id);
    await db.runAsync('DELETE FROM series_exceptions WHERE series_id = ?', remote.id);
    await db.runAsync('DELETE FROM task_series WHERE id = ?', remote.id);
    await dropQueuedDeletion(db, 'series', remote.id);
    return true;
  }
  if (localWins(local, remote.updated_at)) return false;
  const categoryId = remote.category_id ? toLocal.get(remote.category_id) ?? null : null;
  const goalId = await exists(db, 'goals', remote.goal_id);
  await db.runAsync(
    `INSERT INTO task_series (
       id, title, description, start_time, end_time, category_id, goal_id, priority, repeat_type, repeat_days,
       reminder_minutes, reminder_enabled, start_date, until_date, created_at, updated_at, synced_at, remote_id, anytime
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title, description = excluded.description, start_time = excluded.start_time,
       end_time = excluded.end_time, category_id = excluded.category_id, goal_id = excluded.goal_id,
       priority = excluded.priority, repeat_type = excluded.repeat_type, repeat_days = excluded.repeat_days,
       reminder_minutes = excluded.reminder_minutes, reminder_enabled = excluded.reminder_enabled,
       start_date = excluded.start_date, until_date = excluded.until_date, anytime = excluded.anytime`,
    remote.id,
    remote.title,
    remote.description,
    remote.start_time,
    remote.end_time,
    categoryId,
    goalId,
    remote.priority,
    remote.repeat_type,
    serializeRepeatDays(remote.repeat_days ?? []),
    remote.reminder_minutes,
    remote.reminder_enabled ? 1 : 0,
    remote.start_date,
    remote.until_date,
    remote.created_at ?? remote.updated_at,
    remote.updated_at,
    remote.updated_at,
    remote.id,
    remote.anytime ? 1 : 0,
  );
  await db.runAsync('DELETE FROM series_exceptions WHERE series_id = ?', remote.id);
  for (const date of remote.exceptions ?? []) {
    await db.runAsync(
      'INSERT OR IGNORE INTO series_exceptions (series_id, scheduled_date, created_at) VALUES (?, ?, ?)',
      remote.id,
      date,
      remote.updated_at,
    );
  }
  // Inserting exceptions touches the series; restore the server timestamps afterwards.
  await db.runAsync('UPDATE task_series SET updated_at = ?, synced_at = ? WHERE id = ?', remote.updated_at, remote.updated_at, remote.id);
  return true;
}

async function applyTask(db: SQLiteDatabase, remote: RemoteTask, toLocal: Map<string, number>): Promise<boolean> {
  let local = await db.getFirstAsync<TaskLocal>('SELECT * FROM tasks WHERE remote_id = ?', remote.id);
  if (!local && remote.series_id) {
    local = await db.getFirstAsync<TaskLocal>(
      'SELECT * FROM tasks WHERE series_id = ? AND scheduled_date = ?',
      remote.series_id,
      remote.scheduled_date,
    );
  }
  if (remote.deleted_at) {
    if (!local || localWins(local, remote.deleted_at)) return false;
    await db.runAsync('DELETE FROM task_notifications WHERE task_id = ?', local.id);
    await db.runAsync('DELETE FROM tasks WHERE id = ?', local.id);
    await dropQueuedDeletion(db, 'tasks', remote.id);
    if (local.remote_id && local.remote_id !== remote.id) await dropQueuedDeletion(db, 'tasks', local.remote_id);
    return true;
  }
  if (localWins(local, remote.updated_at)) return false;

  const categoryId = remote.category_id ? toLocal.get(remote.category_id) ?? null : null;
  const goalId = await exists(db, 'goals', remote.goal_id);
  const seriesId = await exists(db, 'task_series', remote.series_id);
  if (seriesId) {
    // A local copy of the same occurrence created on this device must give way to the synced one.
    const clash = await db.getFirstAsync<{ id: number }>(
      'SELECT id FROM tasks WHERE series_id = ? AND scheduled_date = ? AND id != ?',
      seriesId,
      remote.scheduled_date,
      local?.id ?? -1,
    );
    if (clash) {
      await db.runAsync('DELETE FROM task_notifications WHERE task_id = ?', clash.id);
      await db.runAsync('DELETE FROM tasks WHERE id = ?', clash.id);
    }
  }

  const values = [
    remote.title,
    remote.description,
    remote.scheduled_date,
    remote.start_time,
    remote.end_time,
    categoryId,
    goalId,
    seriesId,
    remote.priority,
    remote.status,
    remote.repeat_type,
    serializeRepeatDays(remote.repeat_days ?? []),
    remote.reminder_minutes,
    remote.reminder_enabled ? 1 : 0,
    remote.anytime ? 1 : 0,
    remote.completed_at,
    remote.updated_at,
    remote.updated_at,
    remote.id,
  ];
  if (local) {
    await db.runAsync(
      `UPDATE tasks SET
         title = ?, description = ?, scheduled_date = ?, start_time = ?, end_time = ?, category_id = ?, goal_id = ?,
         series_id = ?, priority = ?, status = ?, repeat_type = ?, repeat_days = ?, reminder_minutes = ?,
         reminder_enabled = ?, anytime = ?, completed_at = ?, updated_at = ?, synced_at = ?, remote_id = ?
       WHERE id = ?`,
      ...values,
      local.id,
    );
  } else {
    await db.runAsync(
      `INSERT INTO tasks (
         title, description, scheduled_date, start_time, end_time, category_id, goal_id, series_id, priority, status,
         repeat_type, repeat_days, reminder_minutes, reminder_enabled, anytime, completed_at, updated_at, synced_at, remote_id, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ...values,
      remote.created_at ?? remote.updated_at,
    );
  }
  return true;
}

async function applyReview(db: SQLiteDatabase, remote: RemoteReview): Promise<boolean> {
  const local = await db.getFirstAsync<ReviewLocal>('SELECT * FROM daily_reviews WHERE remote_id = ?', remote.id)
    ?? await db.getFirstAsync<ReviewLocal>('SELECT * FROM daily_reviews WHERE review_date = ?', remote.review_date);
  if (remote.deleted_at) {
    if (!local || localWins(local, remote.deleted_at)) return false;
    await db.runAsync('DELETE FROM daily_reviews WHERE id = ?', local.id);
    await dropQueuedDeletion(db, 'reviews', remote.id);
    return true;
  }
  if (localWins(local, remote.updated_at)) return false;
  if (local && local.review_date !== remote.review_date) {
    await db.runAsync('DELETE FROM daily_reviews WHERE review_date = ? AND id != ?', remote.review_date, local.id);
  }
  const values = [
    remote.review_date,
    remote.went_well,
    remote.could_improve,
    remote.tomorrow_priority,
    remote.productivity_percent,
    remote.completed_count,
    remote.missed_count,
    remote.skipped_count,
    remote.updated_at,
    remote.updated_at,
    remote.id,
  ];
  if (local) {
    await db.runAsync(
      `UPDATE daily_reviews SET review_date = ?, went_well = ?, could_improve = ?, tomorrow_priority = ?,
         productivity_percent = ?, completed_count = ?, missed_count = ?, skipped_count = ?, updated_at = ?,
         synced_at = ?, remote_id = ? WHERE id = ?`,
      ...values,
      local.id,
    );
  } else {
    await db.runAsync(
      `INSERT INTO daily_reviews (
         review_date, went_well, could_improve, tomorrow_priority, productivity_percent, completed_count,
         missed_count, skipped_count, updated_at, synced_at, remote_id, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ...values,
      remote.created_at ?? remote.updated_at,
    );
  }
  return true;
}

async function applySettings(db: SQLiteDatabase, remote: RemoteSettings | null): Promise<boolean> {
  if (!remote?.updated_at) return false;
  const local = await db.getFirstAsync<SettingsLocal>('SELECT * FROM notification_settings WHERE id = 1');
  if (localWins(local, remote.updated_at)) return false;
  await db.runAsync(
    `UPDATE notification_settings SET
       notifications_enabled = ?, notify_before = ?, notify_at_time = ?, default_reminder_minutes = ?,
       start_of_day = ?, end_of_day = ?, week_starts_on = ?, theme = ?, display_name = ?, updated_at = ?, synced_at = ?
     WHERE id = 1`,
    remote.notifications_enabled ? 1 : 0,
    remote.notify_before ? 1 : 0,
    remote.notify_at_time ? 1 : 0,
    remote.default_reminder_minutes,
    remote.start_of_day,
    remote.end_of_day,
    remote.week_starts_on,
    remote.theme,
    remote.display_name,
    remote.updated_at,
    remote.updated_at,
  );
  return true;
}

async function applyPulled(db: SQLiteDatabase, data: Omit<PullResponse, 'server_time'>): Promise<number> {
  let changed = 0;
  const accept = async (resource: Resource, item: RemoteBase) => {
    const deletion = await db.getFirstAsync<{ deleted_at: string | null }>('SELECT deleted_at FROM cloud_deletions WHERE table_name = ? AND remote_id = ?', resource, item.id);
    if (!deletion) return true;
    const remoteTime = item.deleted_at ?? item.updated_at;
    if (!remoteWinsDeletion(remoteTime, deletion.deleted_at)) return false;
    await dropQueuedDeletion(db, resource, item.id);
    return true;
  };
  for (const item of data.categories ?? []) if (await accept('categories', item) && await applyCategory(db, item)) changed += 1;
  const { toLocal } = await categoryMaps(db);
  for (const item of data.goals ?? []) if (await accept('goals', item) && await applyGoal(db, item, toLocal)) changed += 1;
  for (const item of data.series ?? []) if (await accept('series', item) && await applySeries(db, item, toLocal)) changed += 1;
  for (const item of data.tasks ?? []) if (await accept('tasks', item) && await applyTask(db, item, toLocal)) changed += 1;
  for (const item of data.reviews ?? []) if (await accept('reviews', item) && await applyReview(db, item)) changed += 1;
  if (await applySettings(db, data.settings ?? null)) changed += 1;
  return changed;
}

async function pull(db: SQLiteDatabase, userId: string): Promise<number> {
  const state = await db.getFirstAsync<{ last_pulled_at: string | null }>('SELECT last_pulled_at FROM sync_state WHERE id = 1');
  const lastPulled = state?.last_pulled_at ? Date.parse(state.last_pulled_at) : NaN;
  const since = Number.isNaN(lastPulled) ? undefined : new Date(lastPulled - PULL_OVERLAP_MS).toISOString();
  const data = await apiRequest<PullResponse>('/dayflow/sync', { query: { since }, timeoutMs: 60_000 });
  await assertSameUser(userId);
  let changed = 0;
  await withTransaction(db, async () => {
    changed = await applyPulled(db, data);
    await db.runAsync(
      'INSERT INTO sync_state (id, last_pulled_at, last_synced_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET last_pulled_at = excluded.last_pulled_at, last_synced_at = excluded.last_synced_at',
      data.server_time,
      nowIso(),
    );
  });
  return changed;
}

async function refetchStale(db: SQLiteDatabase, userId: string, stale: { resource: Resource | 'settings'; id: string }[]): Promise<number> {
  const data: Omit<PullResponse, 'server_time'> = { categories: [], goals: [], series: [], tasks: [], reviews: [], settings: null };
  for (const { resource, id } of stale) {
    await assertSameUser(userId);
    try {
      if (resource === 'settings') {
        data.settings = await apiRequest<RemoteSettings>('/dayflow/settings');
        continue;
      }
      const record = await apiRequest<RemoteBase>(`/dayflow/${resource}/${encodeURIComponent(id)}`);
      (data[resource] as RemoteBase[]).push(record);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
  }
  await assertSameUser(userId);
  let changed = 0;
  await withTransaction(db, async () => {
    changed = await applyPulled(db, data);
  });
  return changed;
}

// ── Public API ───────────────────────────────────────────────────────────────

export interface SyncResult {
  /** Number of records changed on this device by the sync. */
  changed: number;
}

/** Push local changes, then pull everything that changed on the server since the last pull. */
export function syncPlannerWithCloud(): Promise<SyncResult> {
  return enqueueSync(async () => {
    const userId = await currentUserId();
    if (!userId) return { changed: 0 };
    const db = await getDatabase();
    const stale = await push(db, userId);
    let changed = await pull(db, userId);
    if (stale.length > 0) changed += await refetchStale(db, userId, stale);
    return { changed };
  });
}

export async function getLastSyncedAt(): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ last_synced_at: string | null }>('SELECT last_synced_at FROM sync_state WHERE id = 1');
  return row?.last_synced_at ?? null;
}

/** Deletes this account's planner from the server. Call after clearing local data. */
export function clearCloudPlanner(): Promise<void> {
  return enqueueSync(async () => {
    const userId = await currentUserId();
    if (!userId) return;
    await apiRequest('/dayflow/data', { method: 'DELETE' });
    await assertSameUser(userId);
    const db = await getDatabase();
    await db.runAsync('DELETE FROM cloud_deletions');
    await db.runAsync('UPDATE categories SET synced_at = NULL');
    await db.runAsync('UPDATE notification_settings SET synced_at = NULL');
  });
}
