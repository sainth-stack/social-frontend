import { useMemo, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { EmptyState } from '@/components/EmptyState';
import { daysLeftLabel, ProgressBar } from '@/components/GoalCard';
import { GoalForm } from '@/components/GoalForm';
import { RescheduleSheet } from '@/components/RescheduleSheet';
import { TaskCard } from '@/components/TaskCard';
import { Button, Card, Feedback, Header, Section, Sheet } from '@/components/ui/Controls';
import { ErrorState, Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import type { TaskWithCategory } from '@/types';
import { formatLongDate, toDateKey } from '@/utils/date';
import { palette } from '@/theme/tokens';

const PAGE = 20;

export function GoalDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { goals, tasks, categories, saveGoal, changeGoalStatus, removeGoal, setStatus, removeTask, moveTask } = usePlanner();
  const goal = goals.find((item) => item.id === id) ?? null;
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rescheduleTask, setRescheduleTask] = useState<TaskWithCategory | null>(null);
  const [upcomingLimit, setUpcomingLimit] = useState(PAGE);
  const [historyLimit, setHistoryLimit] = useState(PAGE);
  const today = toDateKey(new Date());

  const { upcoming, history } = useMemo(() => {
    const linked = tasks.filter((task) => task.goalId === id);
    return {
      upcoming: linked.filter((task) => task.status === 'pending'),
      history: linked.filter((task) => task.status !== 'pending').reverse(),
    };
  }, [tasks, id]);

  if (!goal) return <ErrorState message="This goal no longer exists." onRetry={() => router.back()} />;
  const { progress } = goal;
  const readyToComplete = goal.status === 'active' && progress.total > 0 && progress.pending === 0 && progress.missed === 0;

  const run = async (action: () => Promise<void>) => {
    setError(null);
    try { await action(); } catch (err) { setError(err instanceof Error ? err.message : 'Could not update this goal.'); }
  };

  const confirmDelete = () => Alert.alert('Delete goal', `What should happen to the unfinished tasks of “${goal.title}”?`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Keep tasks', onPress: () => void run(async () => { await removeGoal(goal.id, false); router.back(); }) },
    { text: 'Delete tasks too', style: 'destructive', onPress: () => void run(async () => { await removeGoal(goal.id, true); router.back(); }) },
  ]);

  const confirmTaskDelete = (task: TaskWithCategory) => {
    if (task.seriesId) {
      Alert.alert('Delete repeating task', 'Delete only this occurrence or the rest of the series?', [
        { text: 'This occurrence', onPress: () => void run(() => removeTask(task.id, 'occurrence')) },
        { text: 'This and future', style: 'destructive', onPress: () => void run(() => removeTask(task.id, 'series')) },
        { text: 'Cancel', style: 'cancel' },
      ]);
      return;
    }
    Alert.alert('Delete task', `Delete “${task.title}”?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void run(() => removeTask(task.id)) },
    ]);
  };

  const renderTask = (task: TaskWithCategory) => (
    <View key={task.id}>
      <Text className="mb-1 text-xs font-medium text-ink-muted">{task.scheduledDate === today ? 'Today' : formatLongDate(task.scheduledDate)}</Text>
      <TaskCard
        task={task}
        onToggleComplete={() => void run(() => setStatus(task.id, task.status === 'completed' ? 'pending' : 'completed'))}
        onEdit={() => router.push(`/task/${task.id}`)}
        onDelete={() => confirmTaskDelete(task)}
        onSkip={() => void run(() => setStatus(task.id, 'skipped'))}
        onReschedule={() => setRescheduleTask(task)}
      />
    </View>
  );

  return (
    <View className="flex-1 bg-canvas dark:bg-canvas-dark">
      <Screen>
        <Header
          eyebrow={goal.status === 'completed' ? 'Goal completed' : goal.status === 'archived' ? 'Archived goal' : 'Goal'}
          title={goal.title}
          subtitle={goal.description ?? undefined}
          right={<Button title="Close" variant="secondary" onPress={() => router.back()} />}
        />
        {error ? <Feedback message={error} error /> : null}

        <Card>
          <View className="flex-row items-end justify-between">
            <View>
              <Text className="text-sm text-ink-muted">Progress</Text>
              <Text className="mt-1 text-4xl font-semibold text-ink dark:text-white">{progress.percent}%</Text>
            </View>
            <Text className="text-right text-xs text-ink-muted">
              {[goal.categoryName, goal.targetDate ? `Target ${formatLongDate(goal.targetDate)}` : null, goal.status === 'active' ? daysLeftLabel(goal.targetDate) : null].filter(Boolean).join('\n')}
            </Text>
          </View>
          <View className="mt-4"><ProgressBar percent={progress.percent} color={goal.status === 'completed' ? palette.success : undefined} /></View>
          <View className="mt-4 flex-row justify-between">
            <Stat label="Done" value={progress.completed} className="text-success" />
            <Stat label="To do" value={progress.pending} className="text-accent dark:text-accent-dark" />
            <Stat label="Missed" value={progress.missed} className="text-danger" />
            <Stat label="Skipped" value={progress.skipped} className="text-skip" />
          </View>
        </Card>

        {readyToComplete ? <Feedback message="Every task for this goal is done. Mark it complete to celebrate it in your progress." /> : null}

        <View className="mt-4 gap-3">
          <Button title="Add a task to this goal" onPress={() => router.push({ pathname: '/task/new', params: { goalId: goal.id } })} />
          <View className="flex-row gap-3">
            <View className="flex-1">
              {goal.status === 'completed' || goal.status === 'archived'
                ? <Button title="Reopen" variant="secondary" onPress={() => void run(() => changeGoalStatus(goal.id, 'active'))} />
                : <Button title="Mark complete" variant="secondary" onPress={() => void run(() => changeGoalStatus(goal.id, 'completed'))} />}
            </View>
            <View className="flex-1"><Button title="Edit" variant="secondary" onPress={() => setEditing(true)} /></View>
          </View>
          {goal.status === 'active' ? <Button title="Archive" variant="secondary" onPress={() => void run(() => changeGoalStatus(goal.id, 'archived'))} /> : null}
        </View>

        <Section title={`Upcoming (${upcoming.length})`}>
          {upcoming.length === 0 ? (
            <EmptyState title="Nothing scheduled" message="Add a task so this goal keeps moving." />
          ) : (
            <>
              {upcoming.slice(0, upcomingLimit).map(renderTask)}
              {upcoming.length > upcomingLimit ? <Button title="Show more" variant="secondary" onPress={() => setUpcomingLimit((value) => value + PAGE)} /> : null}
            </>
          )}
        </Section>

        {history.length > 0 ? (
          <Section title={`History (${history.length})`}>
            {history.slice(0, historyLimit).map(renderTask)}
            {history.length > historyLimit ? <Button title="Show more" variant="secondary" onPress={() => setHistoryLimit((value) => value + PAGE)} /> : null}
          </Section>
        ) : null}

        <View className="mt-8">
          <Button title="Delete goal" variant="danger" onPress={confirmDelete} />
        </View>
      </Screen>

      <Sheet visible={editing} title="Edit goal" onClose={() => setEditing(false)}>
        <GoalForm
          categories={categories}
          goal={goal}
          submitLabel="Save changes"
          onSubmit={async (input) => {
            await saveGoal(input, goal.id);
            setEditing(false);
          }}
        />
      </Sheet>
      <RescheduleSheet
        key={rescheduleTask?.id ?? 'none'}
        task={rescheduleTask}
        onClose={() => setRescheduleTask(null)}
        onSave={async (date, startTime) => {
          if (!rescheduleTask) return;
          try {
            await moveTask(rescheduleTask.id, date, startTime);
            setRescheduleTask(null);
          } catch (err) {
            Alert.alert('Could not reschedule', err instanceof Error ? err.message : 'Try another date.');
          }
        }}
      />
    </View>
  );
}

function Stat({ label, value, className }: { label: string; value: number; className: string }) {
  return (
    <View>
      <Text className={`text-lg font-semibold ${className}`}>{value}</Text>
      <Text className="text-xs text-ink-muted">{label}</Text>
    </View>
  );
}
