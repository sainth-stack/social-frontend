export type UsagePlatform = 'android' | 'ios' | 'web' | 'unknown';

export interface UsageAccessStatus {
  supported: boolean;
  granted: boolean;
  sdkInt: number;
  platform: UsagePlatform;
}

export interface NativeAppUsage {
  packageName: string;
  appName: string;
  totalForegroundMs: number;
  lastUsedAt: number;
  launchCount: number;
}

export interface NativeDailyUsage {
  date: string;
  totalForegroundMs: number;
  eventsSupported: boolean;
  apps: NativeAppUsage[];
}

export interface NativeAppMetadata {
  packageName: string;
  appName: string;
  iconBase64: string | null;
}
