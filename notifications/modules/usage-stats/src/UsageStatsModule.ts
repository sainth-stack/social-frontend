import { NativeModule, requireNativeModule } from 'expo';

import type { NativeAppMetadata, NativeDailyUsage, UsageAccessStatus } from './UsageStats.types';

declare class UsageStatsModule extends NativeModule<Record<string, never>> {
  getUsageAccessStatus(): Promise<UsageAccessStatus>;
  openUsageAccessSettings(): Promise<void>;
  openBatteryOptimizationSettings(): Promise<void>;
  isIgnoringBatteryOptimizations(): Promise<boolean>;
  queryDailyUsage(dateKey: string): Promise<NativeDailyUsage>;
  getAppMetadata(packageNames: string[], includeIcons: boolean): Promise<NativeAppMetadata[]>;
}

export default requireNativeModule<UsageStatsModule>('UsageStats');
