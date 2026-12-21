import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';

import { AddTaskButton } from '@/components/AddTaskButton';
import { Settings as SettingsIcon, Smartphone } from '@/components/icons';
import { AiSpark } from '@/components/Brand';
import { DailySummary } from '@/components/DailySummary';
import { EmptyState } from '@/components/EmptyState';
import { NotificationManager } from '@/components/NotificationManager';
import { DashboardSummary } from '@/components/DashboardSummary';
import { RescheduleSheet } from '@/components/RescheduleSheet';
import { confirmRemoveTask, openTask, TaskCard } from '@/components/TaskCard';
import { Screen } from '@/components/ui/Screen';
import { TIME_OF_DAY_LABELS, TIME_OF_DAY_ORDER } from '@/constants/planner';
import { usePlanner } from '@/contexts/PlannerContext';
import { useDayTasks } from '@/hooks/useDayTasks';
import { Button, Card, Feedback, Header, IconButton } from '@/components/ui/Controls';
import { useTheme } from '@/theme/tokens';
import type { DailyReview, TaskWithCategory } from '@/types';
import { formatLongDate, greetingForHour, minutesFromTime, toDateKey, toTimeKey } from '@/utils/date';
import { timeLabel } from '@/utils/planPrompt';

export function TodayScreen() {
  const today = toDateKey(new Date());
  const theme = useTheme();
  const { settings, tasks: allTasks, goals, setStatus, removeTask, moveTask, loadReview, refresh, reminderError } = usePlanner();
  const { grouped, stats, tasks } = useDayTasks(today);
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [review, setReview] = useState<DailyReview | null>(null);
  const [rescheduleTask, setRescheduleTask] = useState<TaskWithCategory | null>(null);
  const now = new Date();
  const afterEndOfDay = minutesFromTime(toTimeKey(now)) >= minutesFromTime(settings.endOfDay);
  const nextTask = tasks.find((task) => task.status === 'pending');
  const run = async (action: () => Promise<void>) => {
    setActionError(null);
    try { await action(); } catch (error) { setActionError(error instanceof Error ? error.message : 'Could not update your planner. Please try again.'); }
  };

  useEffect(() => {
    let active = true;
    void loadReview(today).then((result) => { if (active) setReview(result); }).catch(() => { if (active) setReview(null); });
    return () => { active = false; };
  }, [loadReview, today, tasks]);

  const confirmDelete = (task: TaskWithCategory) => confirmRemoveTask(task, (scope) => void run(() => removeTask(task.id, scope)));

  return (
    <View className="flex-1 bg-canvas dark:bg-canvas-dark">
      <Screen refreshing={refreshing} onRefresh={() => {
        setRefreshing(true);
        void run(refresh).finally(() => setRefreshing(false));
      }}>
        <Header eyebrow={formatLongDate(today)} title={greetingForHour(now.getHours(), settings.displayName)} subtitle="Show up for your goals, one check-in at a time."
          right={<IconButton label="Settings" onPress={() => router.push('/settings')}><SettingsIcon size={20} color={theme.text} /></IconButton>} />
        <NotificationManager />
        {actionError ? <Feedback message={actionError} error /> : null}
        {reminderError ? <Feedback message={reminderError} error /> : null}
        {nextTask ? (
          <Card className="mb-4">
            <Text className="text-xs font-bold uppercase tracking-widest text-accent dark:text-accent-dark">Up next</Text>
            <Text className="mt-3 text-2xl font-semibold text-ink dark:text-white">{nextTask.title}</Text>
            <Text className="mb-4 mt-2 text-sm text-ink-muted">{timeLabel(nextTask.startTime, nextTask.endTime)}{nextTask.categoryName ? ` · ${nextTask.categoryName}` : ''}</Text>
            <View className="flex-row flex-wrap gap-3">
              <Button title="Check off" onPress={() => void run(() => setStatus(nextTask.id, 'completed'))} />
              <Button title={nextTask.goalId ? 'Open goal' : 'Open'} variant="secondary" onPress={() => openTask(nextTask)} />
            </View>
          </Card>
        ) : null}
        <DashboardSummary tasks={allTasks} goals={goals} weekStartsOn={settings.weekStartsOn} startOfDay={settings.startOfDay} />

        {afterEndOfDay || stats.total > 0 ? (
          <View className="mt-4">
            <DailySummary stats={stats} reviewed={Boolean(review)} onPress={() => router.push('/review')} />
          </View>
        ) : null}

        <View className="mt-6">
          {tasks.length === 0 ? (
            <View className="mb-5">
              <EmptyState title="Nothing due today" message="Create a goal and Dayflow AI will schedule it and remind you when it's time." actionLabel="Create a goal" onAction={() => router.push('/task/new')} />
            </View>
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
                        void run(() => setStatus(task.id, task.status === 'completed' ? 'pending' : 'completed'))
                      }
                      onEdit={() => openTask(task)}
                      onDelete={() => confirmDelete(task)}
                      onSkip={() => void run(() => setStatus(task.id, 'skipped'))}
                      onReschedule={() => setRescheduleTask(task)}
                    />
                  ))}
                </View>
              ),
            )
          )}
        </View>
        <View className="mb-4 flex-row gap-3">
          <QuickLink title="Goals with AI" subtitle="Describe them, get a schedule" icon={<AiSpark size={18} color={theme.accent} />} onPress={() => router.push('/task/new')} />
          <QuickLink title="Screen time" subtitle="See where your day goes" icon={<Smartphone size={18} color={theme.accent} />} onPress={() => router.push('/screentime')} />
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
            Alert.alert('Could not move this day', error instanceof Error ? error.message : 'Try another date.');
          }
        }}
      />
    </View>
  );
}

function QuickLink({ title, subtitle, icon, onPress }: { title: string; subtitle: string; icon: ReactNode; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress}
      className="min-h-16 flex-1 rounded-3xl border border-line bg-card p-4 active:opacity-80 dark:border-line-dark dark:bg-card-dark">
      <View className="h-9 w-9 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark">{icon}</View>
      <Text className="mt-3 font-semibold text-ink dark:text-white">{title}</Text>
      <Text className="mt-0.5 text-xs text-ink-muted">{subtitle}</Text>
    </Pressable>
  );
}
