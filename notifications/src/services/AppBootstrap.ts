import { materializeSeries, reconcileMissedTasks } from '@/database/tasks';
import { getDatabase } from '@/database/client';
import { syncPlannerWithCloud } from '@/services/CloudSync';
import { initializeNotifications, rescheduleAllNotifications } from '@/services/NotificationManager';

export async function bootstrapApp(): Promise<void> {
  await getDatabase();
  try {
    await syncPlannerWithCloud();
  } catch {
    // Keep the local planner usable if the network or Supabase is unavailable.
  }
  await materializeSeries();
  await reconcileMissedTasks();
  await initializeNotifications();
  await rescheduleAllNotifications();
}

export async function reconcileAppState(): Promise<void> {
  await materializeSeries();
  await reconcileMissedTasks();
  await rescheduleAllNotifications();
}
