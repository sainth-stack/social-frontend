import { getDatabase } from '@/database/client';
import { nowIso } from '@/utils/date';
import type { AppSettings } from '@/types';
import { boolToInt, mapSettings, type SettingsRow } from '@/utils/mappers';

const DEFAULT_SETTINGS: AppSettings = {
  notificationsEnabled: true,
  notifyBefore: true,
  notifyAtTime: true,
  defaultReminderMinutes: 15,
  startOfDay: '06:00',
  endOfDay: '22:00',
  weekStartsOn: 1,
  theme: 'system',
  displayName: '',
};

export async function getSettings(): Promise<AppSettings> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<SettingsRow>('SELECT * FROM notification_settings WHERE id = 1');
  return row ? mapSettings(row) : DEFAULT_SETTINGS;
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const db = await getDatabase();
  const current = await getSettings();
  const next: AppSettings = { ...current, ...patch };

  await db.runAsync(
    `UPDATE notification_settings SET
      notifications_enabled = ?,
      notify_before = ?,
      notify_at_time = ?,
      default_reminder_minutes = ?,
      start_of_day = ?,
      end_of_day = ?,
      week_starts_on = ?,
      theme = ?,
      display_name = ?,
      updated_at = ?
    WHERE id = 1`,
    boolToInt(next.notificationsEnabled),
    boolToInt(next.notifyBefore),
    boolToInt(next.notifyAtTime),
    next.defaultReminderMinutes,
    next.startOfDay,
    next.endOfDay,
    next.weekStartsOn,
    next.theme,
    next.displayName,
    nowIso(),
  );

  return next;
}
