import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { router } from 'expo-router';

import { AddTaskButton } from '@/components/AddTaskButton';
import { DailySummary } from '@/components/DailySummary';
import { EmptyState } from '@/components/EmptyState';
import { NotificationManager } from '@/components/NotificationManager';
import { ProductivityOverview } from '@/components/ProductivityOverview';
import { ScreenTimeSummaryCard } from '@/components/ScreenTimeSummaryCard';
import { ProgressCard } from '@/components/ProgressCard';
import { RescheduleSheet } from '@/components/RescheduleSheet';
import { TaskCard } from '@/components/TaskCard';
import { Screen } from '@/components/ui/Screen';
import { TIME_OF_DAY_LABELS, TIME_OF_DAY_ORDER } from '@/constants/planner';
import { usePlanner } from '@/contexts/PlannerContext';
import { useDayTasks } from '@/hooks/useDayTasks';
import { useProductivityPeriod } from '@/hooks/useProductivityPeriod';
import type { DailyReview, TaskWithCategory } from '@/types';
import { formatLongDate, greetingForHour, minutesFromTime, toDateKey, toTimeKey } from '@/utils/date';

export function TodayScreen() {
  const today = toDateKey(new Date());
  const { settings, setStatus, removeTask, moveTask, loadReview } = usePlanner();
  const { grouped, stats, tasks } = useDayTasks(today);
  const { period, overview, changePeriod, shift } = useProductivityPeriod('week');
  const [review, setReview] = useState<DailyReview | null>(null);
  const [rescheduleTask, setRescheduleTask] = useState<TaskWithCategory | null>(null);
  const now = new Date();
  const afterEndOfDay = minutesFromTime(toTimeKey(now)) >= minutesFromTime(settings.endOfDay);

  useEffect(() => {
    void loadReview(today).then(setReview);
  }, [loadReview, today, tasks]);

  const confirmDelete = (task: TaskWithCategory) => {
    if (task.seriesId) {
      Alert.alert('Delete repeating task', 'Delete only this occurrence or the rest of the series?', [
        { text: 'This occurrence', onPress: () => void removeTask(task.id, 'occurrence') },
        { text: 'This and future', style: 'destructive', onPress: () => void removeTask(task.id, 'series') },
        { text: 'Cancel', style: 'cancel' },
      ]);
      return;
    }
    Alert.alert('Delete task', `Delete “${task.title}”?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void removeTask(task.id) },
    ]);
  };

  return (
    <View className="flex-1 bg-canvas dark:bg-canvas-dark">
      <Screen>
        <Text className="mt-2 text-sm text-ink-muted">{formatLongDate(today)}</Text>
        <Text className="mt-1 text-3xl font-semibold tracking-tight text-ink dark:text-white">
          {greetingForHour(now.getHours(), settings.displayName)}
        </Text>

        <View className="mt-5">
          <NotificationManager />
          <Text className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">
            Productivity overview
          </Text>
          <ProductivityOverview
            period={period}
            overview={overview}
            onChangePeriod={changePeriod}
            onShift={shift}
          />
        </View>

        <View className="mt-5">
          <Text className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">Screen time</Text>
          <ScreenTimeSummaryCard />
        </View>

        <View className="mt-5">
          <Text className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">Today</Text>
          <ProgressCard
            percent={stats.completionPercent}
            completed={stats.completed}
            pending={stats.pending}
            missed={stats.missed}
          />
        </View>

        {afterEndOfDay || stats.total > 0 ? (
          <View className="mt-4">
            <DailySummary stats={stats} reviewed={Boolean(review)} onPress={() => router.push('/review')} />
          </View>
        ) : null}

        <View className="mt-6">
          {tasks.length === 0 ? (
            <EmptyState title="Nothing scheduled" message="Add a task to plan your day and start tracking progress." />
          ) : (
            TIME_OF_DAY_ORDER.map((slot) =>
              grouped[slot].length === 0 ? null : (
                <View key={slot} className="mb-5">
                  <Text className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">
                    {TIME_OF_DAY_LABELS[slot]}
                  </Text>
                  {grouped[slot].map((task) => (
                    <TaskCard
                      key={task.id}
                      task={task}
                      onToggleComplete={() =>
                        void setStatus(task.id, task.status === 'completed' ? 'pending' : 'completed')
                      }
                      onEdit={() => router.push(`/task/${task.id}`)}
                      onDelete={() => confirmDelete(task)}
                      onSkip={() => void setStatus(task.id, 'skipped')}
                      onReschedule={() => setRescheduleTask(task)}
                    />
                  ))}
                </View>
              ),
            )
          )}
        </View>
      </Screen>
      <AddTaskButton date={today} />
      <RescheduleSheet
        key={rescheduleTask?.id ?? 'none'}
        task={rescheduleTask}
        onClose={() => setRescheduleTask(null)}
        onSave={async (date, startTime) => {
          if (!rescheduleTask) return;
          try {
            await moveTask(rescheduleTask.id, date, startTime);
            setRescheduleTask(null);
          } catch (error) {
            Alert.alert('Could not reschedule', error instanceof Error ? error.message : 'Try another date.');
          }
        }}
      />
    </View>
  );
}
