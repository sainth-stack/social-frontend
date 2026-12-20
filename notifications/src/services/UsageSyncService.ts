import {
  getUsageSettings,
  replaceDailyUsage,
  setUsageLastSyncedAt,
} from '@/database/usage';
import { getUsageAccessStatus, queryDailyUsage } from '@/services/UsageStatsService';
import { nowIso } from '@/utils/date';
import { lastNDateKeys } from '@/utils/screenTime';

export const USAGE_SYNC_LOOKBACK_DAYS = 14;
export const USAGE_FIRST_SYNC_DAYS = 90;

/** First sync reaches back as far as Android allows; later syncs cover the gap since the last run. */
export function usageLookbackDays(lastSyncedAt: string | null, now = Date.now()): number {
  if (!lastSyncedAt) return USAGE_FIRST_SYNC_DAYS;
  const elapsed = Math.ceil((now - new Date(lastSyncedAt).getTime()) / 86_400_000) + 1;
  if (!Number.isFinite(elapsed)) return USAGE_FIRST_SYNC_DAYS;
  return Math.min(USAGE_FIRST_SYNC_DAYS, Math.max(USAGE_SYNC_LOOKBACK_DAYS, elapsed));
}

export async function syncUsageStats(lookbackDays?: number): Promise<{
  synced: boolean;
  reason?: string;
}> {
  const status = await getUsageAccessStatus();
  if (!status.supported) {
    return { synced: false, reason: 'unsupported' };
  }
  if (!status.granted) {
    return { synced: false, reason: 'permission' };
  }

  const days = lookbackDays ?? usageLookbackDays((await getUsageSettings()).lastSyncedAt);
  const dates = lastNDateKeys(days);
  for (const dateKey of dates) {
    const daily = await queryDailyUsage(dateKey);
    // Android prunes old per-day history; an empty answer must not erase days already stored on this device.
    if (daily.apps.length === 0) continue;
    await replaceDailyUsage(
      dateKey,
      daily.apps.map((app) => ({
        packageName: app.packageName,
        appName: app.appName,
        usageDate: dateKey,
        totalForegroundDuration: app.totalForegroundMs,
        launchCount: app.launchCount,
        lastUsedAt: app.lastUsedAt > 0 ? new Date(app.lastUsedAt).toISOString() : null,
      })),
    );
  }

  await setUsageLastSyncedAt(nowIso());
  return { synced: true };
}
