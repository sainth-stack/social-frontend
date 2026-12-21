import type { SQLiteDatabase } from 'expo-sqlite';

import { DEFAULT_CATEGORIES } from '@/constants/planner';
import { nowIso } from '@/utils/date';
import { GOALS_AND_SYNC_MIGRATION, SYNC_MIGRATION } from '@/database/syncMigration';

const MIGRATION_1 = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS task_series (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  start_time TEXT NOT NULL,
  end_time TEXT,
  category_id INTEGER,
  priority TEXT NOT NULL DEFAULT 'medium',
  repeat_type TEXT NOT NULL,
  repeat_days TEXT,
  reminder_minutes INTEGER,
  reminder_enabled INTEGER NOT NULL DEFAULT 1,
  start_date TEXT NOT NULL,
  until_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT,
  scheduled_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT,
  category_id INTEGER,
  priority TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'pending',
  repeat_type TEXT NOT NULL DEFAULT 'none',
  repeat_days TEXT,
  reminder_minutes INTEGER,
  reminder_enabled INTEGER NOT NULL DEFAULT 1,
  series_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
  FOREIGN KEY (series_id) REFERENCES task_series(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_series_date
  ON tasks(series_id, scheduled_date)
  WHERE series_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_scheduled_date ON tasks(scheduled_date);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_category ON tasks(category_id);
CREATE INDEX IF NOT EXISTS idx_tasks_series ON tasks(series_id);

CREATE TABLE IF NOT EXISTS series_exceptions (
  series_id TEXT NOT NULL,
  scheduled_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (series_id, scheduled_date),
  FOREIGN KEY (series_id) REFERENCES task_series(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS daily_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  review_date TEXT NOT NULL UNIQUE,
  went_well TEXT,
  could_improve TEXT,
  tomorrow_priority TEXT,
  productivity_percent REAL NOT NULL DEFAULT 0,
  completed_count INTEGER NOT NULL DEFAULT 0,
  missed_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  notifications_enabled INTEGER NOT NULL DEFAULT 1,
  notify_before INTEGER NOT NULL DEFAULT 1,
  notify_at_time INTEGER NOT NULL DEFAULT 1,
  default_reminder_minutes INTEGER NOT NULL DEFAULT 15,
  start_of_day TEXT NOT NULL DEFAULT '06:00',
  end_of_day TEXT NOT NULL DEFAULT '22:00',
  week_starts_on INTEGER NOT NULL DEFAULT 1,
  theme TEXT NOT NULL DEFAULT 'system',
  display_name TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS task_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL,
  notification_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_task_notifications_task ON task_notifications(task_id);
`;

async function seedDefaults(db: SQLiteDatabase): Promise<void> {
  const createdAt = nowIso();
  for (const category of DEFAULT_CATEGORIES) {
    await db.runAsync(
      `INSERT OR IGNORE INTO categories (name, color, is_default, created_at) VALUES (?, ?, 1, ?)`,
      category.name,
      category.color,
      createdAt,
    );
  }

  await db.runAsync(
    `INSERT OR IGNORE INTO notification_settings (
      id, notifications_enabled, notify_before, notify_at_time, default_reminder_minutes,
      start_of_day, end_of_day, week_starts_on, theme, display_name
    ) VALUES (1, 1, 1, 1, 15, '06:00', '22:00', 1, 'system', '')`,
  );
}

export async function migrateDb(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const current = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = current?.user_version ?? 0;

  if (version < 1) {
    await db.execAsync(MIGRATION_1);
    await seedDefaults(db);
    await db.runAsync(
      'INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
      1,
      nowIso(),
    );
    await db.execAsync('PRAGMA user_version = 1');
  }

  if (version < 2) {
    await db.execAsync(MIGRATION_2);
    await db.runAsync(
      'INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
      2,
      nowIso(),
    );
    await db.execAsync('PRAGMA user_version = 2');
  }

  if (version < 3) {
    await db.execAsync(MIGRATION_3);
    await db.runAsync(
      'INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
      3,
      nowIso(),
    );
    await db.execAsync('PRAGMA user_version = 3');
  }
  if (version < 4) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(SYNC_MIGRATION);
      await db.runAsync('INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)', 4, nowIso());
      await db.execAsync('PRAGMA user_version = 4');
    });
  }
  if (version < 5) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(GOALS_AND_SYNC_MIGRATION);
      await db.runAsync('INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)', 5, nowIso());
      await db.execAsync('PRAGMA user_version = 5');
    });
  }
  if (version < 6) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(ANYTIME_MIGRATION);
      await db.runAsync('INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)', 6, nowIso());
      await db.execAsync('PRAGMA user_version = 6');
    });
  }
}

const ANYTIME_MIGRATION = `
ALTER TABLE task_series ADD COLUMN anytime INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN anytime INTEGER NOT NULL DEFAULT 0;
`;

const MIGRATION_2 = `
CREATE TABLE IF NOT EXISTS usage_daily (
  package_name TEXT NOT NULL,
  app_name TEXT NOT NULL,
  usage_date TEXT NOT NULL,
  total_foreground_duration INTEGER NOT NULL DEFAULT 0,
  launch_count INTEGER NOT NULL DEFAULT 0,
  last_used_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (package_name, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_usage_daily_date ON usage_daily(usage_date);

CREATE TABLE IF NOT EXISTS usage_app_categories (
  package_name TEXT PRIMARY KEY NOT NULL,
  app_name TEXT NOT NULL,
  category TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  onboarding_completed INTEGER NOT NULL DEFAULT 0,
  last_synced_at TEXT
);

INSERT OR IGNORE INTO usage_settings (id, onboarding_completed, last_synced_at)
VALUES (1, 0, NULL);
`;

const MIGRATION_3 = `
ALTER TABLE categories ADD COLUMN remote_id TEXT;
ALTER TABLE task_series ADD COLUMN remote_id TEXT;
ALTER TABLE tasks ADD COLUMN remote_id TEXT;
ALTER TABLE daily_reviews ADD COLUMN remote_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_remote_id ON categories(remote_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_remote_id ON tasks(remote_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_remote_id ON daily_reviews(remote_id);
`;
