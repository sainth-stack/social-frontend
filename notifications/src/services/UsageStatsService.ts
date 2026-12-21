import { Platform } from 'react-native';

import type {
  NativeAppMetadata,
  NativeDailyUsage,
  UsageAccessStatus,
} from '../../modules/usage-stats/src/UsageStats.types';

type UsageStatsNativeModule = {
  getUsageAccessStatus(): Promise<UsageAccessStatus>;
  openUsageAccessSettings(): Promise<void>;
  openBatteryOptimizationSettings(): Promise<void>;
  isIgnoringBatteryOptimizations(): Promise<boolean>;
  queryDailyUsage(dateKey: string): Promise<NativeDailyUsage>;
  getAppMetadata(packageNames: string[], includeIcons: boolean): Promise<NativeAppMetadata[]>;
};

let cachedModule: UsageStatsNativeModule | null | undefined;

function loadNativeModule(): UsageStatsNativeModule | null {
  if (cachedModule !== undefined) return cachedModule;
  try {
    // Local Expo module. Missing native code means Expo Go or a stale build.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedModule = require('../../modules/usage-stats').default as UsageStatsNativeModule;
  } catch {
    cachedModule = null;
  }
  return cachedModule;
}

export function isUsageStatsNativeAvailable(): boolean {
  return loadNativeModule() != null;
}

export async function getUsageAccessStatus(): Promise<UsageAccessStatus> {
  const native = loadNativeModule();
  const platform = Platform.OS === 'android' || Platform.OS === 'ios' ? Platform.OS : Platform.OS === 'web' ? 'web' : 'unknown';
  if (!native || (platform !== 'android' && platform !== 'ios')) {
    return { supported: false, granted: false, sdkInt: 0, platform };
  }

  try {
    return await native.getUsageAccessStatus();
  } catch {
    return { supported: false, granted: false, sdkInt: 0, platform };
  }
}

export async function openUsageAccessSettings(): Promise<void> {
  const native = loadNativeModule();
  if (!native) {
    throw new Error('Screen time access requires a development or release build of the app.');
  }
  await native.openUsageAccessSettings();
}

export async function openBatteryOptimizationSettings(): Promise<void> {
  const native = loadNativeModule();
  if (!native) {
    throw new Error('Battery settings require a development or release build of the app.');
  }
  await native.openBatteryOptimizationSettings();
}

export async function isIgnoringBatteryOptimizations(): Promise<boolean> {
  const native = loadNativeModule();
  if (!native) return true;
  try {
    return await native.isIgnoringBatteryOptimizations();
  } catch {
    return true;
  }
}

export async function queryDailyUsage(dateKey: string): Promise<NativeDailyUsage> {
  const native = loadNativeModule();
  if (!native) {
    throw new Error('USAGE_MODULE_UNAVAILABLE');
  }
  return native.queryDailyUsage(dateKey);
}

export async function getAppMetadata(packageNames: string[], includeIcons = true): Promise<NativeAppMetadata[]> {
  const native = loadNativeModule();
  if (!native || packageNames.length === 0) return [];
  try {
    return await native.getAppMetadata(packageNames, includeIcons);
  } catch {
    return [];
  }
}
