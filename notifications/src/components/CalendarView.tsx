import { Pressable, Text, View } from 'react-native';
import { ChevronLeft, ChevronRight } from '@/components/icons';

import { WEEKDAYS } from '@/constants/planner';
import type { TaskWithCategory } from '@/types';
import { formatMonthYear, getCalendarGrid, toDateKey } from '@/utils/date';

interface CalendarViewProps {
  month: Date;
  selectedDate: string;
  weekStartsOn: 0 | 1;
  tasks: TaskWithCategory[];
  onSelectDate: (date: string) => void;
  onChangeMonth: (direction: -1 | 1) => void;
}

export function CalendarView({
  month,
  selectedDate,
  weekStartsOn,
  tasks,
  onSelectDate,
  onChangeMonth,
}: CalendarViewProps) {
  const cells = getCalendarGrid(month, weekStartsOn);
  const headers = WEEKDAYS.slice(weekStartsOn).concat(WEEKDAYS.slice(0, weekStartsOn));
  const today = toDateKey(new Date());

  const byDate = tasks.reduce<Record<string, TaskWithCategory[]>>((acc, task) => {
    acc[task.scheduledDate] = acc[task.scheduledDate] ? [...acc[task.scheduledDate], task] : [task];
    return acc;
  }, {});

  return (
    <View className="rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
      <View className="mb-4 flex-row items-center justify-between">
        <Pressable onPress={() => onChangeMonth(-1)} className="p-2">
          <ChevronLeft size={20} color="#6B6F76" />
        </Pressable>
        <Text className="text-base font-semibold text-ink dark:text-white">{formatMonthYear(month)}</Text>
        <Pressable onPress={() => onChangeMonth(1)} className="p-2">
          <ChevronRight size={20} color="#6B6F76" />
        </Pressable>
      </View>
      <View className="mb-2 flex-row">
        {headers.map((day) => (
          <Text key={day.value} className="flex-1 text-center text-xs text-ink-muted">
            {day.short}
          </Text>
        ))}
      </View>
      <View className="flex-row flex-wrap">
        {cells.map((date, index) => {
          if (!date) {
            return <View key={`empty-${index}`} className="h-12 w-[14.28%]" />;
          }
          const dayTasks = byDate[date] ?? [];
          const selected = date === selectedDate;
          const hasCompleted = dayTasks.some((task) => task.status === 'completed');
          const hasMissed = dayTasks.some((task) => task.status === 'missed');
          return (
            <Pressable
              key={date}
              onPress={() => onSelectDate(date)}
              className="h-12 w-[14.28%] items-center justify-center">
              <View
                className={`h-9 w-9 items-center justify-center rounded-full ${
                  selected ? 'bg-accent' : date === today ? 'bg-accent-soft dark:bg-[#23283A]' : ''
                }`}>
                <Text className={`text-sm ${selected ? 'text-white' : 'text-ink dark:text-white'}`}>
                  {Number(date.slice(-2))}
                </Text>
              </View>
              <View className="mt-0.5 h-1.5 flex-row gap-0.5">
                {dayTasks.length > 0 ? <View className="h-1.5 w-1.5 rounded-full bg-accent" /> : null}
                {hasCompleted ? <View className="h-1.5 w-1.5 rounded-full bg-success" /> : null}
                {hasMissed ? <View className="h-1.5 w-1.5 rounded-full bg-danger" /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
