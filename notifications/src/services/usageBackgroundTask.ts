import { Platform } from 'react-native';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { getDatabase } from '@/database/client';
import { syncUsageStats } from '@/services/UsageSyncService';

export const USAGE_BACKGROUND_TASK = 'dayflow-usage-sync';

if (Platform.OS !== 'web') {
  TaskManager.defineTask(USAGE_BACKGROUND_TASK, async () => {
    try {
      await getDatabase();
      const result = await syncUsageStats(2);
      if (result.synced || result.reason === 'permission' || result.reason === 'unsupported') {
        return BackgroundTask.BackgroundTaskResult.Success;
      }
      return BackgroundTask.BackgroundTaskResult.Failed;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

export async function registerUsageBackgroundTask(): Promise<void> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return;

  try {
    const available = await TaskManager.isAvailableAsync();
    if (!available) return;

    const status = await BackgroundTask.getStatusAsync();
    if (status === BackgroundTask.BackgroundTaskStatus.Restricted) return;

    const registered = await TaskManager.isTaskRegisteredAsync(USAGE_BACKGROUND_TASK);
    if (!registered) {
      await BackgroundTask.registerTaskAsync(USAGE_BACKGROUND_TASK, {
        minimumInterval: 60,
      });
    }
  } catch {
    // Background execution is best-effort. Foreground refresh remains the source of truth.
  }
}
