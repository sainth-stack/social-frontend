import * as Crypto from 'expo-crypto';

import { getDatabase } from '@/database/client';
import { supabase } from '@/lib/supabase';
import { nowIso } from '@/utils/date';
import { createAsyncQueue } from '@/utils/asyncQueue';

const enqueueSync = createAsyncQueue();

interface CategoryLocal {
  id: number;
  name: string;
  color: string;
  is_default: number;
  created_at: string;
  remote_id: string | null;
}

interface SeriesLocal {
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
  start_date: string;
  until_date: string | null;
  created_at: string;
  updated_at: string;
  remote_id: string | null;
}

interface TaskLocal {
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
  series_id: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  remote_id: string | null;
}

interface ReviewLocal {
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
  remote_id: string | null;
}

async function requireUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

async function ensureRemoteIds(db: Awaited<ReturnType<typeof getDatabase>>): Promise<void> {
  const categories = await db.getAllAsync<CategoryLocal>('SELECT * FROM categories');
  for (const category of categories) {
    if (!category.remote_id) {
      await db.runAsync('UPDATE categories SET remote_id = ? WHERE id = ?', Crypto.randomUUID(), category.id);
    }
  }

  const series = await db.getAllAsync<SeriesLocal>('SELECT * FROM task_series');
  for (const item of series) {
    if (!item.remote_id) {
      await db.runAsync('UPDATE task_series SET remote_id = ? WHERE id = ?', item.id, item.id);
    }
  }

  const tasks = await db.getAllAsync<TaskLocal>('SELECT * FROM tasks');
  for (const task of tasks) {
    if (!task.remote_id) {
      await db.runAsync('UPDATE tasks SET remote_id = ? WHERE id = ?', Crypto.randomUUID(), task.id);
    }
  }

  const reviews = await db.getAllAsync<ReviewLocal>('SELECT * FROM daily_reviews');
  for (const review of reviews) {
    if (!review.remote_id) {
      await db.runAsync('UPDATE daily_reviews SET remote_id = ? WHERE review_date = ?', Crypto.randomUUID(), review.review_date);
    }
  }
}

export async function pushPlannerToCloud(): Promise<void> {
  return enqueueSync(pushPlannerSnapshot);
}

async function pushPlannerSnapshot(): Promise<void> {
  const userId = await requireUserId();
  if (!userId) return;

  const db = await getDatabase();
  if (await requireUserId() !== userId) throw new Error('Your account changed. Sync will resume for your current account.');
  await ensureRemoteIds(db);
  const categories = await db.getAllAsync<CategoryLocal>('SELECT * FROM categories');
  const series = await db.getAllAsync<SeriesLocal>('SELECT * FROM task_series');
  const tasks = await db.getAllAsync<TaskLocal>('SELECT * FROM tasks');
  const reviews = await db.getAllAsync<ReviewLocal>('SELECT * FROM daily_reviews');
  const settings = await db.getFirstAsync<{
    notifications_enabled: number;
    notify_before: number;
    notify_at_time: number;
    default_reminder_minutes: number;
    start_of_day: string;
    end_of_day: string;
    week_starts_on: number;
    theme: string;
    display_name: string;
  }>('SELECT * FROM notification_settings WHERE id = 1');

  const categoryIdByLocal = new Map<number, string>();
  for (const category of categories) {
    categoryIdByLocal.set(category.id, category.remote_id as string);
  }

  const { error: categoryError } = await supabase.from('dayflow_categories').upsert(
    categories.map((category) => ({
      id: category.remote_id,
      user_id: userId,
      local_id: category.id,
      name: category.name,
      color: category.color,
      is_default: category.is_default === 1,
      created_at: category.created_at,
      updated_at: nowIso(),
    })),
    { onConflict: 'id' },
  );
  if (categoryError) throw categoryError;

  if (series.length > 0) {
    const { error } = await supabase.from('dayflow_task_series').upsert(
      series.map((item) => ({
        id: item.remote_id ?? item.id,
        user_id: userId,
        title: item.title,
        description: item.description,
        start_time: item.start_time,
        end_time: item.end_time,
        category_id: item.category_id ? categoryIdByLocal.get(item.category_id) ?? null : null,
        priority: item.priority,
        repeat_type: item.repeat_type,
        repeat_days: item.repeat_days,
        reminder_minutes: item.reminder_minutes,
        reminder_enabled: item.reminder_enabled === 1,
        start_date: item.start_date,
        until_date: item.until_date,
        created_at: item.created_at,
        updated_at: item.updated_at,
      })),
      { onConflict: 'id' },
    );
    if (error) throw error;
  }

  if (tasks.length > 0) {
    const { error } = await supabase.from('dayflow_tasks').upsert(
      tasks.map((task) => ({
        id: task.remote_id,
        user_id: userId,
        local_id: task.id,
        title: task.title,
        description: task.description,
        scheduled_date: task.scheduled_date,
        start_time: task.start_time,
        end_time: task.end_time,
        category_id: task.category_id ? categoryIdByLocal.get(task.category_id) ?? null : null,
        priority: task.priority,
        status: task.status,
        repeat_type: task.repeat_type,
        repeat_days: task.repeat_days,
        reminder_minutes: task.reminder_minutes,
        reminder_enabled: task.reminder_enabled === 1,
        series_id: task.series_id,
        created_at: task.created_at,
        updated_at: task.updated_at,
        completed_at: task.completed_at,
      })),
      { onConflict: 'id' },
    );
    if (error) throw error;
  }

  if (reviews.length > 0) {
    const { error } = await supabase.from('dayflow_reviews').upsert(
      reviews.map((review) => ({
        id: review.remote_id,
        user_id: userId,
        review_date: review.review_date,
        went_well: review.went_well,
        could_improve: review.could_improve,
        tomorrow_priority: review.tomorrow_priority,
        productivity_percent: review.productivity_percent,
        completed_count: review.completed_count,
        missed_count: review.missed_count,
        skipped_count: review.skipped_count,
        created_at: review.created_at,
        updated_at: review.updated_at,
      })),
      { onConflict: 'id' },
    );
    if (error) throw error;
  }

  if (settings) {
    const { error } = await supabase.from('dayflow_settings').upsert({
      user_id: userId,
      notifications_enabled: settings.notifications_enabled === 1,
      notify_before: settings.notify_before === 1,
      notify_at_time: settings.notify_at_time === 1,
      default_reminder_minutes: settings.default_reminder_minutes,
      start_of_day: settings.start_of_day,
      end_of_day: settings.end_of_day,
      week_starts_on: settings.week_starts_on,
      theme: settings.theme,
      display_name: settings.display_name,
      updated_at: nowIso(),
    });
    if (error) throw error;
  }

  const { error: profileError } = await supabase.from('dayflow_profiles').upsert({
    id: userId,
    display_name: settings?.display_name ?? '',
    updated_at: nowIso(),
  });
  if (profileError) throw profileError;

  await flushCloudDeletions(userId);
}

async function flushCloudDeletions(userId: string): Promise<void> {
  const db = await getDatabase();
  if (await requireUserId() !== userId) throw new Error('Your account changed. Deletions will resume for your current account.');
  const deletions = await db.getAllAsync<{ table_name: string; remote_id: string }>('SELECT * FROM cloud_deletions');
  for (const deletion of deletions) {
    if (!['dayflow_tasks', 'dayflow_task_series', 'dayflow_reviews', 'dayflow_categories'].includes(deletion.table_name)) throw new Error('Invalid cloud deletion record.');
    const { error } = await supabase.from(deletion.table_name).delete().eq('user_id', userId).eq('id', deletion.remote_id);
    if (error) throw error;
    await db.runAsync('DELETE FROM cloud_deletions WHERE table_name = ? AND remote_id = ?', deletion.table_name, deletion.remote_id);
  }
}

export async function pullPlannerFromCloud(): Promise<boolean> {
  const userId = await requireUserId();
  if (!userId) return false;
  const db = await getDatabase();
  if (await requireUserId() !== userId) throw new Error('Your account changed. Please try syncing again.');
  const hasLocalData = async () => {
    const row = await db.getFirstAsync<{ total: number }>(`SELECT
      (SELECT COUNT(*) FROM tasks) + (SELECT COUNT(*) FROM task_series) +
      (SELECT COUNT(*) FROM daily_reviews) + (SELECT COUNT(*) FROM categories WHERE is_default = 0) +
      (SELECT COUNT(*) FROM cloud_deletions) + (SELECT COUNT(*) FROM notification_settings
        WHERE display_name != '' OR notifications_enabled != 1 OR notify_before != 1 OR notify_at_time != 1
          OR default_reminder_minutes != 15 OR start_of_day != '06:00' OR end_of_day != '22:00'
          OR week_starts_on != 1 OR theme != 'system') AS total`);
    return (row?.total ?? 0) > 0;
  };
  if (await hasLocalData()) return false;

  const [categoriesResult, seriesResult, tasksResult, reviewsResult, settingsResult] = await Promise.all([
    supabase.from('dayflow_categories').select('*').eq('user_id', userId),
    supabase.from('dayflow_task_series').select('*').eq('user_id', userId),
    supabase.from('dayflow_tasks').select('*').eq('user_id', userId),
    supabase.from('dayflow_reviews').select('*').eq('user_id', userId),
    supabase.from('dayflow_settings').select('*').eq('user_id', userId).maybeSingle(),
  ]);

  if (categoriesResult.error) throw categoriesResult.error;
  if (seriesResult.error) throw seriesResult.error;
  if (tasksResult.error) throw tasksResult.error;
  if (reviewsResult.error) throw reviewsResult.error;
  if (settingsResult.error) throw settingsResult.error;

  const categories = categoriesResult.data ?? [];
  const series = seriesResult.data ?? [];
  const tasks = tasksResult.data ?? [];
  const reviews = reviewsResult.data ?? [];
  const hasCloudData = categories.length > 0 || tasks.length > 0 || series.length > 0 || reviews.length > 0 || Boolean(settingsResult.data);
  if (!hasCloudData) return false;

  let imported = false;
  await db.withTransactionAsync(async () => {
    if (await hasLocalData()) return;
    await db.runAsync('DELETE FROM task_notifications');
    await db.runAsync('DELETE FROM series_exceptions');
    await db.runAsync('DELETE FROM tasks');
    await db.runAsync('DELETE FROM task_series');
    await db.runAsync('DELETE FROM daily_reviews');
    await db.runAsync('DELETE FROM categories');

    const localCategoryId = new Map<string, number>();
    for (const category of categories) {
      const result = await db.runAsync(
        `INSERT INTO categories (name, color, is_default, created_at, remote_id) VALUES (?, ?, ?, ?, ?)`,
        category.name,
        category.color,
        category.is_default ? 1 : 0,
        category.created_at,
        category.id,
      );
      localCategoryId.set(category.id, result.lastInsertRowId);
    }

    for (const item of series) {
      await db.runAsync(
        `INSERT INTO task_series (
          id, title, description, start_time, end_time, category_id, priority, repeat_type, repeat_days,
          reminder_minutes, reminder_enabled, start_date, until_date, created_at, updated_at, remote_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        item.id,
        item.title,
        item.description,
        item.start_time,
        item.end_time,
        item.category_id ? localCategoryId.get(item.category_id) ?? null : null,
        item.priority,
        item.repeat_type,
        item.repeat_days,
        item.reminder_minutes,
        item.reminder_enabled ? 1 : 0,
        item.start_date,
        item.until_date,
        item.created_at,
        item.updated_at,
        item.id,
      );
    }

    for (const task of tasks) {
      await db.runAsync(
        `INSERT INTO tasks (
          title, description, scheduled_date, start_time, end_time, category_id, priority, status,
          repeat_type, repeat_days, reminder_minutes, reminder_enabled, series_id, created_at, updated_at, completed_at, remote_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        task.title,
        task.description,
        task.scheduled_date,
        task.start_time,
        task.end_time,
        task.category_id ? localCategoryId.get(task.category_id) ?? null : null,
        task.priority,
        task.status,
        task.repeat_type,
        task.repeat_days,
        task.reminder_minutes,
        task.reminder_enabled ? 1 : 0,
        task.series_id,
        task.created_at,
        task.updated_at,
        task.completed_at,
        task.id,
      );
    }

    for (const review of reviews) {
      await db.runAsync(
        `INSERT INTO daily_reviews (
          review_date, went_well, could_improve, tomorrow_priority, productivity_percent,
          completed_count, missed_count, skipped_count, created_at, updated_at, remote_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        review.review_date,
        review.went_well,
        review.could_improve,
        review.tomorrow_priority,
        review.productivity_percent,
        review.completed_count,
        review.missed_count,
        review.skipped_count,
        review.created_at,
        review.updated_at,
        review.id,
      );
    }

    if (settingsResult.data) {
      const settings = settingsResult.data;
      await db.runAsync(
        `UPDATE notification_settings SET
          notifications_enabled = ?, notify_before = ?, notify_at_time = ?, default_reminder_minutes = ?,
          start_of_day = ?, end_of_day = ?, week_starts_on = ?, theme = ?, display_name = ?
        WHERE id = 1`,
        settings.notifications_enabled ? 1 : 0,
        settings.notify_before ? 1 : 0,
        settings.notify_at_time ? 1 : 0,
        settings.default_reminder_minutes,
        settings.start_of_day,
        settings.end_of_day,
        settings.week_starts_on,
        settings.theme,
        settings.display_name,
      );
    }
    imported = true;
  });

  return imported;
}

export async function clearCloudPlanner(): Promise<void> {
  return enqueueSync(clearCloudSnapshot);
}

async function clearCloudSnapshot(): Promise<void> {
  const userId = await requireUserId();
  if (!userId) return;
  const tables = ['dayflow_tasks', 'dayflow_task_series', 'dayflow_reviews', 'dayflow_categories'] as const;
  for (const table of tables) {
    const { error } = await supabase.from(table).delete().eq('user_id', userId);
    if (error) throw error;
  }
  const db = await getDatabase();
  if (await requireUserId() === userId) await db.runAsync('DELETE FROM cloud_deletions');
}

export async function syncPlannerWithCloud(): Promise<void> {
  return enqueueSync(async () => {
    const pulled = await pullPlannerFromCloud();
    if (!pulled) await pushPlannerSnapshot();
  });
}
