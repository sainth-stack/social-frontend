export const SYNC_MIGRATION = `
CREATE TABLE IF NOT EXISTS cloud_deletions (
  table_name TEXT NOT NULL,
  remote_id TEXT NOT NULL,
  PRIMARY KEY (table_name, remote_id)
);
CREATE INDEX IF NOT EXISTS idx_tasks_status_date ON tasks(status, scheduled_date);
CREATE TRIGGER IF NOT EXISTS queue_deleted_task AFTER DELETE ON tasks
WHEN OLD.remote_id IS NOT NULL BEGIN
  INSERT OR IGNORE INTO cloud_deletions VALUES ('dayflow_tasks', OLD.remote_id);
END;
CREATE TRIGGER IF NOT EXISTS queue_deleted_series AFTER DELETE ON task_series
WHEN OLD.remote_id IS NOT NULL BEGIN
  INSERT OR IGNORE INTO cloud_deletions VALUES ('dayflow_task_series', OLD.remote_id);
END;
CREATE TRIGGER IF NOT EXISTS queue_deleted_review AFTER DELETE ON daily_reviews
WHEN OLD.remote_id IS NOT NULL BEGIN
  INSERT OR IGNORE INTO cloud_deletions VALUES ('dayflow_reviews', OLD.remote_id);
END;
CREATE TRIGGER IF NOT EXISTS queue_deleted_category AFTER DELETE ON categories
WHEN OLD.remote_id IS NOT NULL BEGIN
  INSERT OR IGNORE INTO cloud_deletions VALUES ('dayflow_categories', OLD.remote_id);
END;
`;

/**
 * v5: goals, Dayflow-backend sync bookkeeping.
 * A row needs pushing when synced_at differs from updated_at. Ids that several devices create on their own
 * (default categories, series occurrences, daily reviews) are deterministic so they merge instead of duplicating.
 */
export const GOALS_AND_SYNC_MIGRATION = `
CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  target_date TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  synced_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_goals_status ON goals(status);

ALTER TABLE tasks ADD COLUMN goal_id TEXT REFERENCES goals(id) ON DELETE SET NULL;
ALTER TABLE task_series ADD COLUMN goal_id TEXT REFERENCES goals(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_goal ON tasks(goal_id);

ALTER TABLE categories ADD COLUMN updated_at TEXT;
UPDATE categories SET updated_at = created_at;
ALTER TABLE categories ADD COLUMN synced_at TEXT;
ALTER TABLE task_series ADD COLUMN synced_at TEXT;
ALTER TABLE tasks ADD COLUMN synced_at TEXT;
ALTER TABLE daily_reviews ADD COLUMN synced_at TEXT;
ALTER TABLE notification_settings ADD COLUMN updated_at TEXT;
ALTER TABLE notification_settings ADD COLUMN synced_at TEXT;
UPDATE notification_settings SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');

CREATE TABLE IF NOT EXISTS sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_pulled_at TEXT,
  last_synced_at TEXT
);
INSERT OR IGNORE INTO sync_state (id) VALUES (1);

UPDATE categories SET remote_id = 'default-' || lower(replace(name, ' ', '-')) WHERE is_default = 1;
UPDATE categories SET remote_id = lower(hex(randomblob(16))) WHERE remote_id IS NULL;
UPDATE task_series SET remote_id = id;
UPDATE tasks SET remote_id = series_id || '_' || scheduled_date WHERE series_id IS NOT NULL;
UPDATE tasks SET remote_id = lower(hex(randomblob(16))) WHERE remote_id IS NULL;
UPDATE daily_reviews SET remote_id = 'review-' || review_date;

DROP TRIGGER IF EXISTS queue_deleted_task;
DROP TRIGGER IF EXISTS queue_deleted_series;
DROP TRIGGER IF EXISTS queue_deleted_review;
DROP TRIGGER IF EXISTS queue_deleted_category;
DELETE FROM cloud_deletions;
ALTER TABLE cloud_deletions ADD COLUMN deleted_at TEXT;

CREATE TRIGGER queue_deleted_task AFTER DELETE ON tasks
WHEN OLD.remote_id IS NOT NULL BEGIN
  INSERT OR REPLACE INTO cloud_deletions (table_name, remote_id, deleted_at)
  VALUES ('tasks', OLD.remote_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER queue_deleted_series AFTER DELETE ON task_series
BEGIN
  INSERT OR REPLACE INTO cloud_deletions (table_name, remote_id, deleted_at)
  VALUES ('series', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER queue_deleted_review AFTER DELETE ON daily_reviews
WHEN OLD.remote_id IS NOT NULL BEGIN
  INSERT OR REPLACE INTO cloud_deletions (table_name, remote_id, deleted_at)
  VALUES ('reviews', OLD.remote_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER queue_deleted_category AFTER DELETE ON categories
WHEN OLD.remote_id IS NOT NULL BEGIN
  INSERT OR REPLACE INTO cloud_deletions (table_name, remote_id, deleted_at)
  VALUES ('categories', OLD.remote_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER queue_deleted_goal AFTER DELETE ON goals
BEGIN
  INSERT OR REPLACE INTO cloud_deletions (table_name, remote_id, deleted_at)
  VALUES ('goals', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER touch_series_on_exception AFTER INSERT ON series_exceptions
BEGIN
  UPDATE task_series SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.series_id;
END;
`;
