import { NativeModule, registerWebModule } from 'expo';

import type { NativeAppMetadata, NativeDailyUsage, UsageAccessStatus } from './UsageStats.types';

class UsageStatsModule extends NativeModule<Record<string, never>> {
  async getUsageAccessStatus(): Promise<UsageAccessStatus> {
    return { supported: false, granted: false, sdkInt: 0, platform: 'web' };
  }

  async openUsageAccessSettings(): Promise<void> {
    throw new Error('Screen time tracking is available on Android.');
  }

  async openBatteryOptimizationSettings(): Promise<void> {
    throw new Error('Screen time tracking is available on Android.');
  }

  async isIgnoringBatteryOptimizations(): Promise<boolean> {
    return true;
  }

  async queryDailyUsage(): Promise<NativeDailyUsage> {
    throw new Error('Screen time tracking is available on Android.');
  }

  async getAppMetadata(): Promise<NativeAppMetadata[]> {
    return [];
  }
}

export default registerWebModule(UsageStatsModule, 'UsageStatsModule');
