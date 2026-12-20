import {
  replaceDailyUsage,
  setUsageLastSyncedAt,
} from '@/database/usage';
import { getUsageAccessStatus, queryDailyUsage } from '@/services/UsageStatsService';
import { nowIso } from '@/utils/date';
import { lastNDateKeys } from '@/utils/screenTime';

export const USAGE_SYNC_LOOKBACK_DAYS = 14;

export async function syncUsageStats(lookbackDays = USAGE_SYNC_LOOKBACK_DAYS): Promise<{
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

  const dates = lastNDateKeys(lookbackDays);
  for (const dateKey of dates) {
    const daily = await queryDailyUsage(dateKey);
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
