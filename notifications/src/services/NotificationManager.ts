import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

import { NOTIFICATION_CHANNEL_ID, NOTIFICATION_HORIZON_DAYS } from '@/constants/planner';
import {
  clearTaskNotifications,
  getAllTaskNotificationIds,
  getTaskNotificationIds,
  listUpcomingReminderTasks,
  saveTaskNotifications,
} from '@/database/tasks';
import { getSettings } from '@/database/settings';
import type { Task } from '@/types';
import { addDays, combineDateAndTime, toDateKey } from '@/utils/date';

export type PermissionState = 'granted' | 'denied' | 'undetermined';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNEL_ID, {
    name: 'Task reminders',
    importance: 6,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#3D5AFE',
    sound: 'default',
  });
}

export async function getNotificationPermission(): Promise<PermissionState> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || current.status === 'granted') return 'granted';
  if (current.status === 'denied') return 'denied';
  return 'undetermined';
}

export async function requestNotificationPermission(): Promise<PermissionState> {
  await ensureAndroidChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || current.status === 'granted') return 'granted';
  const requested = await Notifications.requestPermissionsAsync();
  if (requested.granted || requested.status === 'granted') return 'granted';
  return requested.status === 'denied' ? 'denied' : 'undetermined';
}

export async function initializeNotifications(): Promise<PermissionState> {
  await ensureAndroidChannel();
  return getNotificationPermission();
}

async function cancelIds(ids: string[]): Promise<void> {
  await Promise.all(ids.map((id) => Notifications.cancelScheduledNotificationAsync(id)));
}

export async function cancelTaskNotifications(taskId: number): Promise<void> {
  const ids = await getTaskNotificationIds(taskId);
  await cancelIds(ids);
  await clearTaskNotifications(taskId);
}

export async function cancelAllTaskNotifications(): Promise<void> {
  const ids = await getAllTaskNotificationIds();
  await cancelIds(ids);
  await Notifications.cancelAllScheduledNotificationsAsync();
  await clearTaskNotifications();
}

function reminderMoments(task: Task, notifyBefore: boolean, notifyAtTime: boolean): { kind: string; date: Date }[] {
  const start = combineDateAndTime(task.scheduledDate, task.startTime);
  const moments: { kind: string; date: Date }[] = [];
  const minutes = task.reminderMinutes ?? 0;

  if (notifyBefore && minutes > 0) {
    moments.push({
      kind: 'before',
      date: new Date(start.getTime() - minutes * 60_000),
    });
  }

  if (notifyAtTime) {
    moments.push({ kind: 'at_time', date: start });
  } else if (notifyBefore && minutes === 0) {
    moments.push({ kind: 'at_time', date: start });
  }

  return moments;
}

export async function scheduleTaskNotifications(task: Task): Promise<void> {
  await cancelTaskNotifications(task.id);

  const settings = await getSettings();
  if (!settings.notificationsEnabled || !task.reminderEnabled || task.status !== 'pending') {
    return;
  }

  const permission = await getNotificationPermission();
  if (permission !== 'granted') return;

  const now = Date.now();
  const records: { notificationId: string; kind: string }[] = [];

  for (const moment of reminderMoments(task, settings.notifyBefore, settings.notifyAtTime)) {
    if (moment.date.getTime() <= now + 5_000) continue;

    const identifier = await Notifications.scheduleNotificationAsync({
      content: {
        title: moment.kind === 'before' ? 'Upcoming task' : 'Task starting now',
        body: `${task.title} · ${task.startTime}`,
        sound: 'default',
        data: { taskId: task.id, date: task.scheduledDate },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: moment.date,
        channelId: NOTIFICATION_CHANNEL_ID,
      },
    });

    records.push({ notificationId: identifier, kind: moment.kind });
  }

  await saveTaskNotifications(task.id, records);
}

export async function rescheduleAllNotifications(): Promise<void> {
  await cancelAllTaskNotifications();
  const settings = await getSettings();
  if (!settings.notificationsEnabled) return;

  const permission = await getNotificationPermission();
  if (permission !== 'granted') return;

  const today = toDateKey(new Date());
  const horizon = addDays(today, NOTIFICATION_HORIZON_DAYS);
  const tasks = await listUpcomingReminderTasks(today, horizon);

  for (const task of tasks) {
    await scheduleTaskNotifications(task);
  }
}

export const NotificationManager = {
  initialize: initializeNotifications,
  requestPermission: requestNotificationPermission,
  getPermission: getNotificationPermission,
  scheduleTask: scheduleTaskNotifications,
  cancelTask: cancelTaskNotifications,
  cancelAll: cancelAllTaskNotifications,
  rescheduleAll: rescheduleAllNotifications,
};
