import { useMemo, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';

import { AddTaskButton } from '@/components/AddTaskButton';
import { CalendarView } from '@/components/CalendarView';
import { EmptyState } from '@/components/EmptyState';
import { RescheduleSheet } from '@/components/RescheduleSheet';
import { TaskCard } from '@/components/TaskCard';
import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import { useDayTasks } from '@/hooks/useDayTasks';
import type { TaskWithCategory } from '@/types';
import { addMonths, formatLongDate, toDateKey } from '@/utils/date';

export function CalendarScreen() {
  const { settings, tasks, setStatus, removeTask, moveTask } = usePlanner();
  const [month, setMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(toDateKey(new Date()));
  const [rescheduleTask, setRescheduleTask] = useState<TaskWithCategory | null>(null);
  const { tasks: dayTasks } = useDayTasks(selectedDate);

  const monthTasks = useMemo(() => tasks, [tasks]);

  return (
    <View className="flex-1 bg-canvas dark:bg-canvas-dark">
      <Screen>
        <Text className="mt-2 text-3xl font-semibold tracking-tight text-ink dark:text-white">Calendar</Text>
        <Text className="mt-1 text-sm text-ink-muted">Plan ahead and review any day.</Text>
        <View className="mt-5">
          <CalendarView
            month={month}
            selectedDate={selectedDate}
            weekStartsOn={settings.weekStartsOn}
            tasks={monthTasks}
            onSelectDate={setSelectedDate}
            onChangeMonth={(direction) => setMonth((current) => addMonths(current, direction))}
          />
        </View>
        <View className="mt-5 flex-row items-center justify-between">
          <Text className="text-base font-semibold text-ink dark:text-white">{formatLongDate(selectedDate)}</Text>
          <Pressable onPress={() => router.push({ pathname: '/task/new', params: { date: selectedDate } })}>
            <Text className="text-sm font-medium text-accent">Add task</Text>
          </Pressable>
        </View>
        <View className="mt-4">
          {dayTasks.length === 0 ? (
            <EmptyState title="No tasks" message="Create a task for this date to keep the day organized." />
          ) : (
            dayTasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                onToggleComplete={() => void setStatus(task.id, task.status === 'completed' ? 'pending' : 'completed')}
                onEdit={() => router.push(`/task/${task.id}`)}
                onDelete={() => void removeTask(task.id, 'occurrence')}
                onSkip={() => void setStatus(task.id, 'skipped')}
                onReschedule={() => setRescheduleTask(task)}
              />
            ))
          )}
        </View>
      </Screen>
      <AddTaskButton date={selectedDate} />
      <RescheduleSheet
        key={rescheduleTask?.id ?? 'none'}
        task={rescheduleTask}
        onClose={() => setRescheduleTask(null)}
        onSave={async (date, startTime) => {
          if (!rescheduleTask) return;
          try {
            await moveTask(rescheduleTask.id, date, startTime);
            setSelectedDate(date);
            setRescheduleTask(null);
          } catch (error) {
            Alert.alert('Could not reschedule', error instanceof Error ? error.message : 'Try another date.');
          }
        }}
      />
    </View>
  );
}
