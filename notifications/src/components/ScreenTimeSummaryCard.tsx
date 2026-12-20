import { useEffect, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { router } from 'expo-router';

import { useScreenTime } from '@/contexts/ScreenTimeContext';
import type { ScreenTimeOverview } from '@/types';
import { formatDuration } from '@/utils/screenTime';

export function ScreenTimeSummaryCard() {
  const { supported, granted, loadTodaySnapshot, lastSyncedAt } = useScreenTime();
  const [overview, setOverview] = useState<ScreenTimeOverview | null>(null);

  useEffect(() => {
    if (!granted) return;
    let cancelled = false;
    void loadTodaySnapshot().then((next) => {
      if (!cancelled) setOverview(next);
    });
    return () => {
      cancelled = true;
    };
  }, [granted, lastSyncedAt, loadTodaySnapshot]);

  const snapshot = granted ? overview : null;

  return (
    <Pressable
      onPress={() => router.push('/screentime')}
      className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
      <Text className="text-sm text-ink-muted">Screen time today</Text>
      {!supported ? (
        <Text className="mt-2 text-sm leading-5 text-ink-muted">
          App usage tracking is available on Android development and release builds.
        </Text>
      ) : !granted ? (
        <Text className="mt-2 text-sm leading-5 text-ink-muted">
          Enable usage access to include device screen time in your productivity overview.
        </Text>
      ) : (
        <>
          <Text className="mt-1 text-3xl font-semibold tracking-tight text-ink dark:text-white">
            {formatDuration(snapshot?.totalMs ?? 0)}
          </Text>
          <Text className="mt-2 text-sm text-ink-muted">
            {snapshot?.mostUsedApp
              ? `Most used: ${snapshot.mostUsedApp.appName} · ${snapshot.appsUsed} apps`
              : 'No app usage recorded yet today.'}
          </Text>
        </>
      )}
    </Pressable>
  );
}
