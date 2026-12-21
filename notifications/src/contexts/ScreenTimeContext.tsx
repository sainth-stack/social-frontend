import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import {
  deleteUsageHistory,
  getAppCategoryMap,
  getEarliestUsageDate,
  getUsageSettings,
  listKnownApps,
  listUsageInRange,
  setAppCategory,
  setUsageOnboardingCompleted,
} from '@/database/usage';
import { registerUsageBackgroundTask } from '@/services/usageBackgroundTask';
import { syncUsageStats } from '@/services/UsageSyncService';
import {
  getAppMetadata,
  getUsageAccessStatus,
  isIgnoringBatteryOptimizations,
  openBatteryOptimizationSettings,
  openUsageAccessSettings,
} from '@/services/UsageStatsService';
import type { AppUsageCategory, ScreenTimeOverview, ScreenTimePeriod } from '@/types';
import { toDateKey } from '@/utils/date';
import {
  aggregateUsage,
  buildAppUsageReport,
  buildInsights,
  buildScreenTimeReport,
  buildTrend,
  getScreenTimeRange,
  inferAppCategory,
  previousScreenTimeRange,
  type AppUsageReport,
  type ScreenTimeReport,
  type UsageRange,
} from '@/utils/screenTime';

interface ScreenTimeContextValue {
  ready: boolean;
  supported: boolean;
  granted: boolean;
  nativeAvailable: boolean;
  onboardingCompleted: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  batteryUnrestricted: boolean;
  error: string | null;
  icons: Record<string, string | null>;
  refreshPermission: () => Promise<boolean>;
  completeOnboarding: () => Promise<void>;
  openSettings: () => Promise<void>;
  openBatterySettings: () => Promise<void>;
  refreshUsage: (lookbackDays?: number) => Promise<void>;
  loadOverview: (period: ScreenTimePeriod, anchor: string, weekStartsOn: 0 | 1) => Promise<ScreenTimeOverview>;
  loadTodaySnapshot: () => Promise<ScreenTimeOverview>;
  loadReport: (range: UsageRange, previous: UsageRange) => Promise<ScreenTimeReport>;
  loadAppReport: (packageName: string, range: UsageRange, previous: UsageRange) => Promise<AppUsageReport>;
  earliestDate: () => Promise<string | null>;
  listAppsForCategorization: () => Promise<{ packageName: string; appName: string; category: AppUsageCategory }[]>;
  updateCategory: (packageName: string, appName: string, category: AppUsageCategory) => Promise<void>;
  clearHistory: () => Promise<void>;
}

const ScreenTimeContext = createContext<ScreenTimeContextValue | null>(null);

export function ScreenTimeProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [supported, setSupported] = useState(false);
  const [granted, setGranted] = useState(false);
  const [nativeAvailable, setNativeAvailable] = useState(false);
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [batteryUnrestricted, setBatteryUnrestricted] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [icons, setIcons] = useState<Record<string, string | null>>({});
  const syncingRef = useRef(false);

  const refreshPermission = useCallback(async () => {
    const status = await getUsageAccessStatus();
    setSupported(status.supported);
    setGranted(status.granted);
    setNativeAvailable(status.supported);
    const settings = await getUsageSettings();
    setOnboardingCompleted(settings.onboardingCompleted);
    setLastSyncedAt(settings.lastSyncedAt);
    setBatteryUnrestricted(await isIgnoringBatteryOptimizations());
    return status.granted;
  }, []);

  const hydrateIcons = useCallback(async (packageNames: string[]) => {
    if (packageNames.length === 0) return;
    const metadata = await getAppMetadata(packageNames, true);
    setIcons((current) => {
      const next = { ...current };
      for (const item of metadata) {
        next[item.packageName] = item.iconBase64;
      }
      return next;
    });
  }, []);

  const refreshUsage = useCallback(
    async (lookbackDays?: number) => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      setSyncing(true);
      setError(null);
      try {
        const allowed = await refreshPermission();
        if (!allowed) return;
        const result = await syncUsageStats(lookbackDays);
        if (!result.synced && result.reason === 'permission') {
          setGranted(false);
          return;
        }
        const settings = await getUsageSettings();
        setLastSyncedAt(settings.lastSyncedAt);
        const todayRecords = await listUsageInRange(toDateKey(new Date()), toDateKey(new Date()));
        await hydrateIcons(todayRecords.map((record) => record.packageName));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not refresh usage statistics.';
        if (message.includes('USAGE_ACCESS_DENIED')) {
          setGranted(false);
        } else {
          setError(message);
        }
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    },
    [hydrateIcons, refreshPermission],
  );

  const loadOverview = useCallback(
    async (period: ScreenTimePeriod, anchor: string, weekStartsOn: 0 | 1): Promise<ScreenTimeOverview> => {
      const range = getScreenTimeRange(period, anchor, weekStartsOn);
      const previous = previousScreenTimeRange(period, range.startDate, range.endDate);
      const [records, previousRecords, categories, settings] = await Promise.all([
        listUsageInRange(range.startDate, range.endDate),
        listUsageInRange(previous.startDate, previous.endDate),
        getAppCategoryMap(),
        getUsageSettings(),
      ]);
      const apps = aggregateUsage(records, categories);
      const previousMs = previousRecords.reduce((sum, record) => sum + record.totalForegroundDuration, 0);
      const totalMs = apps.reduce((sum, app) => sum + app.totalForegroundDuration, 0);
      void hydrateIcons(apps.map((app) => app.packageName));

      return {
        period,
        startDate: range.startDate,
        endDate: range.endDate,
        rangeLabel: range.rangeLabel,
        totalMs,
        appsUsed: apps.length,
        mostUsedApp: apps[0] ?? null,
        apps,
        trend: buildTrend(range.dates, records, period),
        insights: buildInsights(apps, range.dates, totalMs, previousMs),
        lastSyncedAt: settings.lastSyncedAt,
      };
    },
    [hydrateIcons],
  );

  const loadReport = useCallback(
    async (range: UsageRange, previous: UsageRange): Promise<ScreenTimeReport> => {
      const [records, previousRecords, categories] = await Promise.all([
        listUsageInRange(range.startDate, range.endDate),
        listUsageInRange(previous.startDate, previous.endDate),
        getAppCategoryMap(),
      ]);
      const report = buildScreenTimeReport(range, previous, records, previousRecords, categories);
      void hydrateIcons(report.apps.slice(0, 40).map((app) => app.packageName));
      return report;
    },
    [hydrateIcons],
  );

  const loadAppReport = useCallback(
    async (packageName: string, range: UsageRange, previous: UsageRange): Promise<AppUsageReport> => {
      const [records, previousRecords, categories] = await Promise.all([
        listUsageInRange(range.startDate, range.endDate),
        listUsageInRange(previous.startDate, previous.endDate),
        getAppCategoryMap(),
      ]);
      void hydrateIcons([packageName]);
      return buildAppUsageReport(packageName, range, records, previousRecords, categories);
    },
    [hydrateIcons],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await refreshPermission();
        await registerUsageBackgroundTask();
        if (!cancelled) {
          setReady(true);
        }
        await refreshUsage();
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Screen time failed to initialize.');
          setReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshPermission, refreshUsage]);

  useEffect(() => {
    const onChange = (status: AppStateStatus) => {
      if (status !== 'active') return;
      void refreshUsage();
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, [refreshUsage]);

  const value = useMemo<ScreenTimeContextValue>(
    () => ({
      ready,
      supported,
      granted,
      nativeAvailable,
      onboardingCompleted,
      syncing,
      lastSyncedAt,
      batteryUnrestricted,
      error,
      icons,
      refreshPermission,
      completeOnboarding: async () => {
        await setUsageOnboardingCompleted(true);
        setOnboardingCompleted(true);
      },
      openSettings: async () => {
        await openUsageAccessSettings();
        // The iOS permission sheet resolves in-app, so no foreground event follows it.
        if (Platform.OS === 'ios') await refreshUsage();
      },
      openBatterySettings: openBatteryOptimizationSettings,
      refreshUsage,
      loadOverview,
      loadTodaySnapshot: () => loadOverview('today', toDateKey(new Date()), 1),
      loadReport,
      loadAppReport,
      earliestDate: getEarliestUsageDate,
      listAppsForCategorization: async () => {
        const [apps, categories] = await Promise.all([listKnownApps(), getAppCategoryMap()]);
        return apps.map((app) => ({
          ...app,
          category: categories[app.packageName] ?? inferAppCategory(app.packageName, app.appName),
        }));
      },
      updateCategory: async (packageName, appName, category) => {
        await setAppCategory(packageName, appName, category);
      },
      clearHistory: async () => {
        await deleteUsageHistory();
        setLastSyncedAt(null);
        setIcons({});
      },
    }),
    [
      ready,
      supported,
      granted,
      nativeAvailable,
      onboardingCompleted,
      syncing,
      lastSyncedAt,
      batteryUnrestricted,
      error,
      icons,
      refreshPermission,
      refreshUsage,
      loadOverview,
      loadReport,
      loadAppReport,
    ],
  );

  return <ScreenTimeContext.Provider value={value}>{children}</ScreenTimeContext.Provider>;
}

export function useScreenTime(): ScreenTimeContextValue {
  const context = useContext(ScreenTimeContext);
  if (!context) {
    throw new Error('useScreenTime must be used within ScreenTimeProvider');
  }
  return context;
}
