import type { TimeOfDay } from '../types';

export function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function toTimeKey(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseDateKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1, 0, 0, 0, 0);
}

export function combineDateAndTime(dateKey: string, timeKey: string): Date {
  const date = parseDateKey(dateKey);
  const [hours, minutes] = timeKey.split(':').map(Number);
  date.setHours(hours ?? 0, minutes ?? 0, 0, 0);
  return date;
}

export function addDays(dateKey: string, amount: number): string {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + amount);
  return toDateKey(date);
}

/** Default slot for something new: the next half hour today, or 09:00 tomorrow once it is late. */
export function nextStartSlot(initialDate?: string, now = new Date()): { date: string; time: string } {
  const today = toDateKey(now);
  if (initialDate && initialDate !== today) return { date: initialDate, time: '09:00' };
  const next = new Date(now);
  next.setMinutes(now.getMinutes() < 30 ? 30 : 60, 0, 0);
  if (toDateKey(next) !== today || next.getHours() >= 23) return { date: addDays(today, 1), time: '09:00' };
  return { date: today, time: toTimeKey(next) };
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function addMonths(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

export function addWeeks(dateKey: string, amount: number): string {
  return addDays(dateKey, amount * 7);
}

export function addMonthKeys(dateKey: string, amount: number): string {
  const date = parseDateKey(dateKey);
  return toDateKey(new Date(date.getFullYear(), date.getMonth() + amount, 1));
}

export function addYears(dateKey: string, amount: number): string {
  const date = parseDateKey(dateKey);
  return toDateKey(new Date(date.getFullYear() + amount, 0, 1));
}

export function formatShortDate(dateKey: string): string {
  return parseDateKey(dateKey).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function formatWeekRange(startDate: string, endDate: string): string {
  const start = parseDateKey(startDate);
  const end = parseDateKey(endDate);
  const sameYear = start.getFullYear() === end.getFullYear();
  const startLabel = start.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: sameYear ? undefined : 'numeric',
  });
  const endLabel = end.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return `${startLabel} – ${endLabel}`;
}

export function getYearDateKeys(year: number): string[] {
  const dates: string[] = [];
  for (let month = 0; month < 12; month += 1) {
    dates.push(...getMonthDateKeys(new Date(year, month, 1)));
  }
  return dates;
}

export function getYearMonthKeys(year: number): string[] {
  return Array.from({ length: 12 }, (_, index) => `${year}-${pad(index + 1)}`);
}

export function formatMonthKey(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, 1).toLocaleDateString(undefined, {
    month: 'short',
  });
}

export function daysInMonth(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
}

export function weekdayOf(dateKey: string): number {
  return parseDateKey(dateKey).getDay();
}

export function compareDateKeys(a: string, b: string): number {
  return a.localeCompare(b);
}

export function isSameDateKey(a: string, b: string): boolean {
  return a === b;
}

export function formatLongDate(dateKey: string): string {
  return parseDateKey(dateKey).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

export function formatMonthYear(date: Date): string {
  return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function formatTimeLabel(timeKey: string): string {
  const [hours, minutes] = timeKey.split(':').map(Number);
  const date = new Date();
  date.setHours(hours ?? 0, minutes ?? 0, 0, 0);
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function greetingForHour(hour: number, name?: string): string {
  const suffix = name?.trim() ? `, ${name.trim()}` : '';
  if (hour < 12) return `Good Morning${suffix}!`;
  if (hour < 17) return `Good Afternoon${suffix}!`;
  if (hour < 21) return `Good Evening${suffix}!`;
  return `Good Night${suffix}!`;
}

export function timeOfDayFor(timeKey: string, startOfDay = '05:00'): TimeOfDay {
  const minutes = minutesFromTime(timeKey);
  const start = minutesFromTime(startOfDay);
  if (minutes < start || minutes >= 21 * 60) return 'night';
  if (minutes < 12 * 60) return 'morning';
  if (minutes < 17 * 60) return 'afternoon';
  return 'evening';
}

export function minutesFromTime(timeKey: string): number {
  const [hours, minutes] = timeKey.split(':').map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}

export function getWeekDates(anchor: string, weekStartsOn: 0 | 1): string[] {
  const date = parseDateKey(anchor);
  const current = date.getDay();
  const diff = (current - weekStartsOn + 7) % 7;
  const start = addDays(anchor, -diff);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

export function getMonthDateKeys(date: Date): string[] {
  const count = daysInMonth(date);
  const prefix = `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
  return Array.from({ length: count }, (_, index) => `${prefix}-${pad(index + 1)}`);
}

export function getCalendarGrid(month: Date, weekStartsOn: 0 | 1): (string | null)[] {
  const first = startOfMonth(month);
  const firstWeekday = first.getDay();
  const leading = (firstWeekday - weekStartsOn + 7) % 7;
  const keys = getMonthDateKeys(month);
  const cells: (string | null)[] = [
    ...Array.from({ length: leading }, () => null),
    ...keys,
  ];
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}

export function nowIso(): string {
  return new Date().toISOString();
}
