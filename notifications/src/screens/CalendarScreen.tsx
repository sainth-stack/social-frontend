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
import { Button, Header, Feedback } from '@/components/ui/Controls';

export function CalendarScreen() {
  const { settings, tasks, setStatus, removeTask, moveTask } = usePlanner();
  const [month, setMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(toDateKey(new Date()));
  const [rescheduleTask, setRescheduleTask] = useState<TaskWithCategory | null>(null);
  const { tasks: dayTasks } = useDayTasks(selectedDate);
  const [actionError, setActionError] = useState<string | null>(null);
  const run = async (action: () => Promise<void>) => {
    setActionError(null);
    try { await action(); } catch (error) { setActionError(error instanceof Error ? error.message : 'Could not update your task.'); }
  };
  const confirmDelete = (task: TaskWithCategory) => Alert.alert('Delete task?', `Remove “${task.title}” from this day?`, [
    { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void run(() => removeTask(task.id, 'occurrence')) },
  ]);

  const monthTasks = useMemo(() => tasks, [tasks]);

  return (
    <View className="flex-1 bg-canvas dark:bg-canvas-dark">
      <Screen>
        <Header eyebrow="Make time for your priorities" title="Calendar" subtitle="A clear view of your days. Tap a date to plan ahead." right={<Button title="Today" variant="secondary" onPress={() => { setMonth(new Date()); setSelectedDate(toDateKey(new Date())); }} />} />
        {actionError ? <Feedback message={actionError} error /> : null}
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
          <Pressable accessibilityRole="button" className="min-h-11 justify-center px-3" onPress={() => router.push({ pathname: '/task/new', params: { date: selectedDate } })}>
            <Text className="text-sm font-medium text-accent">Add task</Text>
          </Pressable>
        </View>
        <View className="mt-4">
          {dayTasks.length === 0 ? (
            <EmptyState title="Your day is open" message="Give your priorities a place in your day." actionLabel="Add a task" onAction={() => router.push({ pathname: '/task/new', params: { date: selectedDate } })} />
          ) : (
            dayTasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                onToggleComplete={() => void run(() => setStatus(task.id, task.status === 'completed' ? 'pending' : 'completed'))}
                onEdit={() => router.push(`/task/${task.id}`)}
                onDelete={() => confirmDelete(task)}
                onSkip={() => void run(() => setStatus(task.id, 'skipped'))}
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
