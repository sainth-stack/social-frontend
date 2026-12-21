import type { Task } from '../types';
import { combineDateAndTime, formatTimeLabel } from './date';

export const ANYTIME_REMINDER_HOURS = 4;

export type ReminderKind = 'before' | 'at_time' | 'anytime_first' | 'anytime_again' | 'anytime_last';

export interface ReminderPrefs {
  notifyBefore: boolean;
  notifyAtTime: boolean;
  startOfDay: string;
  endOfDay: string;
}

type ReminderTask = Pick<Task, 'title' | 'scheduledDate' | 'startTime' | 'endTime' | 'reminderMinutes' | 'anytime'>;

/** Anytime check-ins are nudged from the start of the user's day, every few hours, up to the end of it. */
function anytimeMoments(task: ReminderTask, prefs: ReminderPrefs): { kind: ReminderKind; date: Date }[] {
  const first = combineDateAndTime(task.scheduledDate, prefs.startOfDay);
  let last = combineDateAndTime(task.scheduledDate, prefs.endOfDay);
  if (last.getTime() <= first.getTime()) last = combineDateAndTime(task.scheduledDate, '22:00');
  const step = ANYTIME_REMINDER_HOURS * 3_600_000;
  const dates: Date[] = [];
  for (let time = first.getTime(); time <= last.getTime(); time += step) dates.push(new Date(time));
  return dates.map((date, index) => ({
    kind: index === 0 ? 'anytime_first' : index === dates.length - 1 ? 'anytime_last' : 'anytime_again',
    date,
  }));
}

export function reminderMoments(task: ReminderTask, prefs: ReminderPrefs): { kind: ReminderKind; date: Date }[] {
  if (task.anytime) return anytimeMoments(task, prefs);
  const start = combineDateAndTime(task.scheduledDate, task.startTime);
  const moments: { kind: ReminderKind; date: Date }[] = [];
  const minutes = task.reminderMinutes ?? 0;
  if (prefs.notifyBefore && minutes > 0) moments.push({ kind: 'before', date: new Date(start.getTime() - minutes * 60_000) });
  if (prefs.notifyAtTime) moments.push({ kind: 'at_time', date: start });
  return moments;
}

function leadLabel(minutes: number): string {
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  return `${minutes} min`;
}

export function reminderMessage(task: ReminderTask, kind: ReminderKind): { title: string; body: string } {
  const title = task.title.trim() || 'Your goal';
  const start = formatTimeLabel(task.startTime);
  switch (kind) {
    case 'before':
      return { title, body: `Starts in ${leadLabel(task.reminderMinutes ?? 0)}, at ${start}.` };
    case 'at_time':
      return { title, body: task.endTime ? `It's time. ${start} to ${formatTimeLabel(task.endTime)}.` : `It's time. Check it off once you're done.` };
    case 'anytime_first':
      return { title, body: 'On your plan for today. Do it whenever suits you.' };
    case 'anytime_again':
      return { title, body: 'Still to do today. Have a few minutes now?' };
    case 'anytime_last':
      return { title, body: "Last reminder for today. There's still time to get it done." };
  }
}

export function notificationTaskId(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
