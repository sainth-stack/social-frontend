import type { Task } from '@/types';
import { combineDateAndTime } from '@/utils/date';

export function reminderMoments(task: Task, notifyBefore: boolean, notifyAtTime: boolean): { kind: string; date: Date }[] {
  const start = combineDateAndTime(task.scheduledDate, task.startTime);
  const moments: { kind: string; date: Date }[] = [];
  const minutes = task.reminderMinutes ?? 0;
  if (notifyBefore && minutes > 0) moments.push({ kind: 'before', date: new Date(start.getTime() - minutes * 60_000) });
  if (notifyAtTime) moments.push({ kind: 'at_time', date: start });
  return moments;
}

export function notificationTaskId(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}