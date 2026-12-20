import { materializeSeries, reconcileMissedTasks } from '@/database/tasks';
import { getDatabase } from '@/database/client';
import { initializeNotifications, rescheduleAllNotifications } from '@/services/NotificationManager';

export async function bootstrapApp(): Promise<void> {
  await getDatabase();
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
