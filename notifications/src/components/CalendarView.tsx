import { Pressable, Text, View } from 'react-native';
import { ChevronLeft, ChevronRight } from '@/components/icons';

import { WEEKDAYS } from '@/constants/planner';
import { palette, useTheme } from '@/theme/tokens';
import type { TaskWithCategory } from '@/types';
import { completionPercent } from '@/utils/analytics';
import { formatMonthYear, formatWeekRange, getCalendarGrid, getWeekDates, toDateKey } from '@/utils/date';

type DayState = 'empty' | 'done' | 'partial' | 'missed' | 'planned';

interface DaySummary {
  total: number;
  completed: number;
  percent: number;
  state: DayState;
  colors: string[];
}

export function groupTasksByDate(tasks: TaskWithCategory[]): Record<string, TaskWithCategory[]> {
  const byDate: Record<string, TaskWithCategory[]> = {};
  for (const task of tasks) (byDate[task.scheduledDate] ??= []).push(task);
  return byDate;
}

export function summarizeCalendarDay(date: string, tasks: TaskWithCategory[], today: string): DaySummary {
  const completed = tasks.filter((task) => task.status === 'completed').length;
  const missed = tasks.filter((task) => task.status === 'missed').length;
  const eligible = tasks.filter((task) => task.status !== 'skipped').length;
  const percent = completionPercent(completed, eligible);
  const colors = [...new Set(tasks.map((task) => task.categoryColor ?? '#9AA0A6'))].slice(0, 3);
  let state: DayState = 'empty';
  if (tasks.length > 0) {
    if (eligible > 0 && completed === eligible) state = 'done';
    else if (completed > 0) state = 'partial';
    else if (missed > 0 || date < today) state = 'missed';
    else state = 'planned';
  }
  return { total: tasks.length, completed, percent, state, colors };
}

const STATE_COLOR: Record<DayState, string> = {
  empty: 'transparent',
  done: palette.success,
  partial: palette.brand,
  missed: palette.danger,
  planned: palette.faint,
};

export function CalendarLegend() {
  return (
    <View className="mt-3 flex-row flex-wrap justify-center gap-x-4 gap-y-1">
      {(['done', 'partial', 'missed', 'planned'] as const).map((state) => (
        <View key={state} className="flex-row items-center gap-1">
          <View className="h-2 w-2 rounded-full" style={{ backgroundColor: STATE_COLOR[state] }} />
          <Text className="text-xs text-ink-muted">{state === 'done' ? 'All done' : state === 'partial' ? 'In progress' : state === 'missed' ? 'Missed' : 'Planned'}</Text>
        </View>
      ))}
    </View>
  );
}

function headersFor(weekStartsOn: 0 | 1) {
  return WEEKDAYS.slice(weekStartsOn).concat(WEEKDAYS.slice(0, weekStartsOn));
}

interface CalendarViewProps {
  month: Date;
  selectedDate: string;
  weekStartsOn: 0 | 1;
  byDate: Record<string, TaskWithCategory[]>;
  onSelectDate: (date: string) => void;
  onChangeMonth: (direction: -1 | 1) => void;
}

export function CalendarView({ month, selectedDate, weekStartsOn, byDate, onSelectDate, onChangeMonth }: CalendarViewProps) {
  const theme = useTheme();
  const cells = getCalendarGrid(month, weekStartsOn);
  const today = toDateKey(new Date());

  return (
    <View className="rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
      <View className="mb-4 flex-row items-center justify-between">
        <Pressable accessibilityLabel="Previous month" onPress={() => onChangeMonth(-1)} className="min-h-11 min-w-11 items-center justify-center">
          <ChevronLeft size={20} color={theme.muted} />
        </Pressable>
        <Text className="text-base font-semibold text-ink dark:text-white">{formatMonthYear(month)}</Text>
        <Pressable accessibilityLabel="Next month" onPress={() => onChangeMonth(1)} className="min-h-11 min-w-11 items-center justify-center">
          <ChevronRight size={20} color={theme.muted} />
        </Pressable>
      </View>
      <View className="mb-2 flex-row">
        {headersFor(weekStartsOn).map((day) => (
          <Text key={day.value} className="flex-1 text-center text-xs text-ink-muted">{day.short}</Text>
        ))}
      </View>
      <View className="flex-row flex-wrap">
        {cells.map((date, index) => {
          if (!date) return <View key={`empty-${index}`} className="h-14 w-[14.28%]" />;
          const summary = summarizeCalendarDay(date, byDate[date] ?? [], today);
          const selected = date === selectedDate;
          return (
            <Pressable
              key={date}
              accessibilityRole="button"
              accessibilityLabel={`${date}, ${summary.total} check-in${summary.total === 1 ? '' : 's'}, ${summary.completed} done`}
              accessibilityState={{ selected }}
              onPress={() => onSelectDate(date)}
              className="h-14 w-[14.28%] items-center justify-center">
              <View className={`h-9 w-9 items-center justify-center rounded-full ${selected ? 'bg-accent' : date === today ? 'bg-accent-soft dark:bg-[#23283A]' : ''}`}>
                <Text className={`text-sm ${selected ? 'font-semibold text-white' : date < today ? 'text-ink-muted' : 'text-ink dark:text-white'}`}>{Number(date.slice(-2))}</Text>
              </View>
              <DayIndicator summary={summary} />
            </Pressable>
          );
        })}
      </View>
      <CalendarLegend />
    </View>
  );
}

function DayIndicator({ summary }: { summary: DaySummary }) {
  if (summary.state === 'empty') return <View className="mt-1 h-1" />;
  const width = summary.state === 'partial' ? Math.max(20, summary.percent) : 100;
  return (
    <View className="mt-1 h-1 w-6 overflow-hidden rounded-full bg-line dark:bg-line-dark">
      <View className="h-1 rounded-full" style={{ width: `${width}%`, backgroundColor: STATE_COLOR[summary.state] }} />
    </View>
  );
}

interface WeekStripProps {
  anchor: string;
  selectedDate: string;
  weekStartsOn: 0 | 1;
  byDate: Record<string, TaskWithCategory[]>;
  onSelectDate: (date: string) => void;
  onShift: (direction: -1 | 1) => void;
}

export function WeekStrip({ anchor, selectedDate, weekStartsOn, byDate, onSelectDate, onShift }: WeekStripProps) {
  const theme = useTheme();
  const dates = getWeekDates(anchor, weekStartsOn);
  const today = toDateKey(new Date());

  return (
    <View className="rounded-3xl border border-line bg-card p-3 dark:border-line-dark dark:bg-card-dark">
      <View className="mb-2 flex-row items-center justify-between">
        <Pressable accessibilityLabel="Previous week" onPress={() => onShift(-1)} className="min-h-11 min-w-11 items-center justify-center">
          <ChevronLeft size={20} color={theme.muted} />
        </Pressable>
        <Text className="text-base font-semibold text-ink dark:text-white">{formatWeekRange(dates[0] ?? anchor, dates[6] ?? anchor)}</Text>
        <Pressable accessibilityLabel="Next week" onPress={() => onShift(1)} className="min-h-11 min-w-11 items-center justify-center">
          <ChevronRight size={20} color={theme.muted} />
        </Pressable>
      </View>
      <View className="flex-row gap-1">
        {dates.map((date) => {
          const summary = summarizeCalendarDay(date, byDate[date] ?? [], today);
          const selected = date === selectedDate;
          const weekday = WEEKDAYS[new Date(`${date}T12:00:00`).getDay()]?.short ?? '';
          return (
            <Pressable
              key={date}
              accessibilityRole="button"
              accessibilityLabel={`${date}, ${summary.total} check-in${summary.total === 1 ? '' : 's'}`}
              accessibilityState={{ selected }}
              onPress={() => onSelectDate(date)}
              className={`flex-1 items-center rounded-2xl py-2 ${selected ? 'bg-accent' : date === today ? 'bg-accent-soft dark:bg-[#23283A]' : ''}`}>
              <Text className={`text-[11px] ${selected ? 'text-white' : 'text-ink-muted'}`}>{weekday}</Text>
              <Text className={`mt-1 text-base font-semibold ${selected ? 'text-white' : 'text-ink dark:text-white'}`}>{Number(date.slice(-2))}</Text>
              <Text className={`mt-1 text-[11px] ${selected ? 'text-white' : 'text-ink-faint'}`}>{summary.total > 0 ? `${summary.completed}/${summary.total}` : '–'}</Text>
              <View className="mt-1 flex-row gap-0.5">
                {summary.colors.map((color) => <View key={color} className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />)}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
