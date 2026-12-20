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