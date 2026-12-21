import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';

import { Plus, Settings as SettingsIcon, Smartphone } from '@/components/icons';
import { AiBadge, AiSpark } from '@/components/Brand';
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
import { palette, useTheme } from '@/theme/tokens';
import type { DailyReview, TaskWithCategory } from '@/types';
import { formatLongDate, greetingForHour, minutesFromTime, toDateKey, toTimeKey } from '@/utils/date';
import { timeLabel } from '@/utils/planPrompt';

export function TodayScreen() {
  const today = toDateKey(new Date());
  const theme = useTheme();
  const { settings, tasks: allTasks, goals, setStatus, removeTask, moveTask, loadReview, refresh, reminderError } = usePlanner();
  const { anytime, grouped, stats, tasks } = useDayTasks(today);
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [review, setReview] = useState<DailyReview | null>(null);
  const [rescheduleTask, setRescheduleTask] = useState<TaskWithCategory | null>(null);
  const now = new Date();
  const afterEndOfDay = minutesFromTime(toTimeKey(now)) >= minutesFromTime(settings.endOfDay);
  const nextTask = tasks.find((task) => task.status === 'pending' && !task.anytime) ?? tasks.find((task) => task.status === 'pending');
  const firstRun = goals.length === 0 && allTasks.length === 0;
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
        <Header eyebrow={formatLongDate(today)} title={greetingForHour(now.getHours(), settings.displayName)}
          right={
            <View className="flex-row gap-2">
              <IconButton label="Settings" onPress={() => router.push('/settings')}><SettingsIcon size={20} color={theme.text} /></IconButton>
              <IconButton label="New goal" tone="accent" onPress={() => router.push({ pathname: '/task/new', params: { date: today } })}><Plus size={22} color={palette.white} /></IconButton>
            </View>
          } />
        <NotificationManager />
        {actionError ? <Feedback message={actionError} error /> : null}
        {reminderError ? <Feedback message={reminderError} error /> : null}
        {nextTask ? (
          <Card className="mb-4">
            <Text className="text-xs font-bold uppercase tracking-widest text-accent dark:text-accent-dark">Up next</Text>
            <Text className="mt-3 text-2xl font-semibold text-ink dark:text-white">{nextTask.title}</Text>
            <Text className="mb-4 mt-2 text-sm text-ink-muted">{timeLabel(nextTask.startTime, nextTask.endTime, nextTask.anytime)}{nextTask.categoryName ? ` · ${nextTask.categoryName}` : ''}</Text>
            <View className="flex-row flex-wrap gap-3">
              <Button title="Check off" onPress={() => void run(() => setStatus(nextTask.id, 'completed'))} />
              <Button title={nextTask.goalId ? 'Open goal' : 'Open'} variant="secondary" onPress={() => openTask(nextTask)} />
            </View>
          </Card>
        ) : null}
        {firstRun ? <Welcome /> : <DashboardSummary tasks={allTasks} goals={goals} weekStartsOn={settings.weekStartsOn} startOfDay={settings.startOfDay} />}

        {afterEndOfDay || stats.total > 0 ? (
          <View className="mt-4">
            <DailySummary stats={stats} reviewed={Boolean(review)} onPress={() => router.push('/review')} />
          </View>
        ) : null}

        <View className="mt-6">
          {firstRun ? null : tasks.length === 0 ? (
            <View className="mb-5">
              <EmptyState title="Nothing due today" message="Enjoy the free day, or add something you want to get done." actionLabel="New goal" onAction={() => router.push({ pathname: '/task/new', params: { date: today } })} />
            </View>
          ) : (
            (['anytime', ...TIME_OF_DAY_ORDER] as const).map((slot) => {
              const slotTasks = slot === 'anytime' ? anytime : grouped[slot];
              return slotTasks.length === 0 ? null : (
                <View key={slot} className="mb-5">
                  <Text className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">
                    {slot === 'anytime' ? 'Any time today' : TIME_OF_DAY_LABELS[slot]}
                  </Text>
                  {slotTasks.map((task) => (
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
              );
            })
          )}
        </View>
        <View className="mb-4 flex-row gap-3">
          {firstRun ? null : <QuickLink title="Goals with AI" subtitle="Describe them, get a schedule" icon={<AiSpark size={20} />} onPress={() => router.push('/task/new')} />}
          <QuickLink title="Screen time" subtitle="See where your day goes" icon={<Smartphone size={18} color={theme.accent} />} onPress={() => router.push('/screentime')} />
        </View>
      </Screen>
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

function Welcome() {
  return (
    <Card>
      <AiBadge size={44} />
      <Text className="mt-4 text-xl font-semibold text-ink dark:text-white">Plan your first goal</Text>
      <Text className="mt-1.5 text-sm leading-5 text-ink-muted">
        {'Say what you want to do, like “run three times a week”. Dayflow AI fits it around your day and reminds you when it’s time.'}
      </Text>
      <View className="mt-5 gap-2.5">
        <Button title="Create with AI" onPress={() => router.push('/task/new')} />
        <Button title="Add one myself" variant="secondary" onPress={() => router.push({ pathname: '/task/new', params: { mode: 'manual' } })} />
      </View>
    </Card>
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
