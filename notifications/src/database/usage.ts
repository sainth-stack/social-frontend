import { getDatabase, withTransaction } from '@/database/client';
import type { AppUsageCategory, DailyUsageRecord } from '@/types';
import { nowIso } from '@/utils/date';

interface UsageRow {
  package_name: string;
  app_name: string;
  usage_date: string;
  total_foreground_duration: number;
  launch_count: number;
  last_used_at: string | null;
  updated_at: string;
}

interface CategoryRow {
  package_name: string;
  app_name: string;
  category: string;
  updated_at: string;
}

function mapUsage(row: UsageRow): DailyUsageRecord {
  return {
    packageName: row.package_name,
    appName: row.app_name,
    usageDate: row.usage_date,
    totalForegroundDuration: row.total_foreground_duration,
    launchCount: row.launch_count,
    lastUsedAt: row.last_used_at,
    updatedAt: row.updated_at,
  };
}

export async function replaceDailyUsage(dateKey: string, records: Omit<DailyUsageRecord, 'updatedAt'>[]): Promise<void> {
  const db = await getDatabase();
  const updatedAt = nowIso();

  await withTransaction(db, async () => {
    await db.runAsync('DELETE FROM usage_daily WHERE usage_date = ?', dateKey);
    for (const record of records) {
      await db.runAsync(
        `INSERT INTO usage_daily (
          package_name, app_name, usage_date, total_foreground_duration, launch_count, last_used_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        record.packageName,
        record.appName,
        record.usageDate,
        Math.max(0, Math.round(record.totalForegroundDuration)),
        Math.max(0, Math.round(record.launchCount)),
        record.lastUsedAt,
        updatedAt,
      );
    }
  });
}

export async function listUsageInRange(startDate: string, endDate: string): Promise<DailyUsageRecord[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<UsageRow>(
    `SELECT * FROM usage_daily
     WHERE usage_date >= ? AND usage_date <= ?
     ORDER BY usage_date ASC, total_foreground_duration DESC`,
    startDate,
    endDate,
  );
  return rows.map(mapUsage);
}

export async function getEarliestUsageDate(): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ first: string | null }>('SELECT MIN(usage_date) AS first FROM usage_daily');
  return row?.first ?? null;
}

export async function listKnownApps(): Promise<{ packageName: string; appName: string }[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ package_name: string; app_name: string }>(
    `SELECT package_name, MAX(app_name) AS app_name
     FROM usage_daily
     GROUP BY package_name
     ORDER BY app_name COLLATE NOCASE ASC`,
  );
  return rows.map((row) => ({ packageName: row.package_name, appName: row.app_name }));
}

export async function getAppCategoryMap(): Promise<Record<string, AppUsageCategory>> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<CategoryRow>('SELECT * FROM usage_app_categories');
  const map: Record<string, AppUsageCategory> = {};
  for (const row of rows) {
    map[row.package_name] = row.category as AppUsageCategory;
  }
  return map;
}

export async function setAppCategory(packageName: string, appName: string, category: AppUsageCategory): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO usage_app_categories (package_name, app_name, category, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(package_name) DO UPDATE SET
       app_name = excluded.app_name,
       category = excluded.category,
       updated_at = excluded.updated_at`,
    packageName,
    appName,
    category,
    nowIso(),
  );
}

export async function getUsageSettings(): Promise<{ onboardingCompleted: boolean; lastSyncedAt: string | null }> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ onboarding_completed: number; last_synced_at: string | null }>(
    'SELECT onboarding_completed, last_synced_at FROM usage_settings WHERE id = 1',
  );
  return {
    onboardingCompleted: (row?.onboarding_completed ?? 0) === 1,
    lastSyncedAt: row?.last_synced_at ?? null,
  };
}

export async function setUsageOnboardingCompleted(completed: boolean): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'UPDATE usage_settings SET onboarding_completed = ? WHERE id = 1',
    completed ? 1 : 0,
  );
}

export async function setUsageLastSyncedAt(timestamp: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('UPDATE usage_settings SET last_synced_at = ? WHERE id = 1', timestamp);
}

export async function deleteUsageHistory(): Promise<void> {
  const db = await getDatabase();
  await withTransaction(db, async () => {
    await db.runAsync('DELETE FROM usage_daily');
    await db.runAsync('DELETE FROM usage_app_categories');
    await db.runAsync('UPDATE usage_settings SET last_synced_at = NULL WHERE id = 1');
  });
}
