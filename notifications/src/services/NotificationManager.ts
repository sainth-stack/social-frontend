import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, IosAuthorizationStatus } from 'expo-notifications';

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
import { addDays, toDateKey } from '@/utils/date';
import { reminderMoments } from '@/utils/reminders';
import { createAsyncQueue } from '@/utils/asyncQueue';

const enqueueNotifications = createAsyncQueue();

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
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#3D5AFE',
    sound: 'default',
  });
}

export async function getNotificationPermission(): Promise<PermissionState> {
  if (Platform.OS === 'web') return 'denied';
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || current.status === 'granted' || current.ios?.status === IosAuthorizationStatus.PROVISIONAL || current.ios?.status === IosAuthorizationStatus.EPHEMERAL) return 'granted';
  if (current.status === 'denied') return 'denied';
  return 'undetermined';
}

export async function requestNotificationPermission(): Promise<PermissionState> {
  if (Platform.OS === 'web') return 'denied';
  await ensureAndroidChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || current.status === 'granted' || current.ios?.status === IosAuthorizationStatus.PROVISIONAL || current.ios?.status === IosAuthorizationStatus.EPHEMERAL) return 'granted';
  const requested = await Notifications.requestPermissionsAsync();
  if (requested.granted || requested.status === 'granted' || requested.ios?.status === IosAuthorizationStatus.PROVISIONAL || requested.ios?.status === IosAuthorizationStatus.EPHEMERAL) return 'granted';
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
  if (Platform.OS === 'web') return;
  return enqueueNotifications(async () => {
  const ids = await getTaskNotificationIds(taskId);
  await cancelIds(ids);
  await clearTaskNotifications(taskId);
  });
}

export async function cancelAllTaskNotifications(): Promise<void> {
  if (Platform.OS === 'web') return;
  return enqueueNotifications(async () => {
  const ids = await getAllTaskNotificationIds();
  await cancelIds(ids);
  await Notifications.cancelAllScheduledNotificationsAsync();
  await clearTaskNotifications();
  });
}

export async function scheduleTaskNotifications(task: Task): Promise<void> {
  void task;
  await rescheduleAllNotifications();
}

export async function rescheduleAllNotifications(): Promise<void> {
  if (Platform.OS === 'web') return;
  return enqueueNotifications(reconcileNotifications);
}

async function reconcileNotifications(): Promise<void> {
  const settings = await getSettings();
  const permission = await getNotificationPermission();
  const today = toDateKey(new Date());
  const horizon = addDays(today, NOTIFICATION_HORIZON_DAYS);
  const tasks = settings.notificationsEnabled && permission === 'granted' ? await listUpcomingReminderTasks(today, horizon) : [];
  const existing = await Notifications.getAllScheduledNotificationsAsync();
  const desired = tasks.flatMap((task) => reminderMoments(task, settings.notifyBefore, settings.notifyAtTime)
    .filter((moment) => moment.date.getTime() > Date.now() + 5000)
    .map((moment) => ({ task, ...moment, key: `dayflow:${task.id}:${moment.kind}:${moment.date.getTime()}:${task.updatedAt}` })))
    .sort((a, b) => a.date.getTime() - b.date.getTime()).slice(0, 60);
  const desiredKeys = new Set(desired.map((item) => item.key));
  const kept = new Set<string>();
  for (const request of existing) {
    const key = request.content.data?.scheduleKey;
    if (typeof key === 'string' && desiredKeys.has(key) && !kept.has(key)) { kept.add(key); continue; }
    if (request.content.data?.taskId != null) await Notifications.cancelScheduledNotificationAsync(request.identifier);
  }
  const records = new Map<number, { notificationId: string; kind: string }[]>();
  for (const item of desired) {
    const identifier = kept.has(item.key)
      ? existing.find((request) => request.content.data?.scheduleKey === item.key)!.identifier
      : await Notifications.scheduleNotificationAsync({
        content: { title: item.kind === 'before' ? 'Coming up next' : 'Time for your task', body: `${item.task.title} · ${item.task.startTime}`, sound: 'default', data: { taskId: item.task.id, date: item.task.scheduledDate, scheduleKey: item.key } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: item.date, channelId: NOTIFICATION_CHANNEL_ID },
      });
    const taskRecords = records.get(item.task.id) ?? [];
    taskRecords.push({ notificationId: identifier, kind: item.kind }); records.set(item.task.id, taskRecords);
  }
  await clearTaskNotifications();
  for (const [taskId, taskRecords] of records) await saveTaskNotifications(taskId, taskRecords);
}

export async function sendTestNotification(): Promise<void> {
  if (Platform.OS === 'web') throw new Error('Local reminders are available in the Android and iOS app.');
  await ensureAndroidChannel();
  if (await getNotificationPermission() !== 'granted') throw new Error('Enable notification permission first.');
  await Notifications.scheduleNotificationAsync({ content: { title: 'Your reminders are ready', body: 'Dayflow will help you make time for what matters.', sound: 'default' }, trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 3, channelId: NOTIFICATION_CHANNEL_ID } });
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
