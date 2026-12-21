import { useMemo, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';

import { EmptyState } from '@/components/EmptyState';
import { daysLeftLabel, ProgressBar } from '@/components/GoalCard';
import { GoalForm } from '@/components/GoalForm';
import { Bell, Check, Circle, MoreHorizontal, Repeat, X } from '@/components/icons';
import { RescheduleSheet } from '@/components/RescheduleSheet';
import { Button, Card, Feedback, Header, IconButton, Section, Sheet } from '@/components/ui/Controls';
import { ErrorState, Screen } from '@/components/ui/Screen';
import { STATUS_LABELS } from '@/constants/planner';
import { usePlanner } from '@/contexts/PlannerContext';
import { palette, useTheme } from '@/theme/tokens';
import type { GoalPlanInput, GoalWithProgress, TaskWithCategory } from '@/types';
import { formatLongDate, formatShortDate, nextStartSlot, toDateKey } from '@/utils/date';
import { describeSchedule, reminderLabel, timeLabel } from '@/utils/planPrompt';

const PAGE = 20;

const STATUS_STYLE: Record<TaskWithCategory['status'], string> = {
  pending: 'bg-accent-soft text-accent dark:bg-canvas-dark dark:text-accent-dark',
  completed: 'bg-green-50 text-success dark:bg-green-950',
  skipped: 'bg-slate-100 text-skip dark:bg-slate-800',
  missed: 'bg-red-50 text-danger dark:bg-red-950',
};

function formInput(goal: GoalWithProgress): GoalPlanInput {
  const slot = nextStartSlot();
  return {
    title: goal.title,
    description: goal.description,
    categoryId: goal.categoryId,
    reminderMinutes: goal.reminderMinutes,
    schedule: goal.schedule ?? { startDate: slot.date, anytime: false, startTime: slot.time, endTime: null, repeatType: 'daily', repeatDays: [], untilDate: goal.targetDate },
  };
}

export function GoalDetailScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { goals, tasks, categories, settings, updateGoal, changeGoalStatus, removeGoal, setStatus, removeTask, moveTask } = usePlanner();
  const goal = goals.find((item) => item.id === id) ?? null;
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionsFor, setActionsFor] = useState<TaskWithCategory | null>(null);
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

  const confirmDelete = () => Alert.alert('Delete goal?', `“${goal.title}” and its upcoming check-ins will be removed.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void run(async () => { await removeGoal(goal.id, true); router.back(); }) },
  ]);

  const renderCheckIn = (task: TaskWithCategory) => {
    const done = task.status === 'completed';
    const locked = !done && task.scheduledDate > today;
    return (
      <View key={task.id} className="mb-2 flex-row items-center rounded-2xl border border-line bg-card py-1 pl-1 pr-2 dark:border-line-dark dark:bg-card-dark">
        <Pressable accessibilityRole="checkbox" accessibilityLabel={`${done ? 'Undo' : 'Check off'} ${formatLongDate(task.scheduledDate)}`} accessibilityState={{ checked: done, disabled: locked }}
          disabled={locked}
          onPress={() => {
            void Haptics.selectionAsync().catch(() => undefined);
            void run(() => setStatus(task.id, done ? 'pending' : 'completed'));
          }}
          className="min-h-11 min-w-11 items-center justify-center">
          {done ? <Check size={22} color={palette.success} /> : <Circle size={22} color={locked ? theme.line : theme.muted} />}
        </Pressable>
        <View className="flex-1 py-2">
          <Text className="text-[15px] font-medium text-ink dark:text-white">
            {task.scheduledDate === today ? 'Today' : formatShortDate(task.scheduledDate)} · {timeLabel(task.startTime, task.endTime, task.anytime)}
          </Text>
          {task.title !== goal.title ? <Text className="mt-0.5 text-xs text-ink-muted" numberOfLines={1}>{task.title}</Text> : null}
        </View>
        <Text className={`overflow-hidden rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLE[task.status]}`}>{STATUS_LABELS[task.status]}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`More for ${formatLongDate(task.scheduledDate)}`} onPress={() => setActionsFor(task)} className="min-h-11 min-w-10 items-center justify-center">
          <MoreHorizontal size={18} color={theme.muted} />
        </Pressable>
      </View>
    );
  };

  const schedule = goal.schedule;
  return (
    <View className="flex-1 bg-canvas dark:bg-canvas-dark">
      <Screen>
        <Header
          eyebrow={goal.status === 'completed' ? 'Goal completed' : goal.status === 'archived' ? 'Archived goal' : 'Goal'}
          title={goal.title}
          subtitle={goal.description ?? undefined}
          right={<IconButton label="Close" onPress={() => router.back()}><X size={20} color={theme.text} /></IconButton>}
        />
        {error ? <Feedback message={error} error /> : null}

        <Card>
          <View className="flex-row items-end justify-between">
            <View>
              <Text className="text-sm text-ink-muted">Progress</Text>
              <Text className="mt-1 text-4xl font-semibold text-ink dark:text-white">{progress.percent}%</Text>
            </View>
            <Text className="text-right text-xs text-ink-muted">
              {[goal.categoryName, goal.targetDate ? `Until ${formatLongDate(goal.targetDate)}` : null, goal.status === 'active' ? daysLeftLabel(goal.targetDate) : null].filter(Boolean).join('\n')}
            </Text>
          </View>
          <View className="mt-4"><ProgressBar percent={progress.percent} color={goal.status === 'completed' ? palette.success : undefined} /></View>
          <View className="mt-4 flex-row justify-between">
            <Stat label="Done" value={progress.completed} className="text-success" />
            <Stat label="To go" value={progress.pending} className="text-accent dark:text-accent-dark" />
            <Stat label="Missed" value={progress.missed} className="text-danger" />
            <Stat label="Skipped" value={progress.skipped} className="text-skip" />
          </View>
        </Card>

        <Pressable accessibilityRole="button" accessibilityLabel="Edit goal and schedule" onPress={() => setEditing(true)}
          className="mt-3 flex-row items-center gap-3 rounded-3xl border border-line bg-card p-4 active:opacity-80 dark:border-line-dark dark:bg-card-dark">
          <View className="h-10 w-10 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark">
            <Repeat size={18} color={theme.accent} />
          </View>
          <View className="flex-1">
            {schedule && goal.scheduleCount <= 1 ? (
              <>
                <Text className="text-[15px] font-semibold text-ink dark:text-white">{describeSchedule(schedule)}</Text>
                <Text className="mt-0.5 text-xs text-ink-muted">
                  {schedule.repeatType === 'none' ? 'One time' : `${formatShortDate(schedule.startDate)} – ${schedule.untilDate ? formatShortDate(schedule.untilDate) : 'no end'}`}
                </Text>
              </>
            ) : (
              <Text className="text-[15px] font-semibold text-ink dark:text-white">{goal.scheduleCount > 1 ? `${goal.scheduleCount} schedules` : 'No schedule yet'}</Text>
            )}
            <View className="mt-1 flex-row items-center gap-1">
              <Bell size={11} color={theme.muted} />
              <Text className="text-xs text-ink-muted">{goal.reminderMinutes === null ? 'No reminder' : `Reminder: ${reminderLabel(goal.reminderMinutes, schedule?.anytime ?? false).toLowerCase()}`}</Text>
            </View>
          </View>
          <Text className="text-sm font-semibold text-accent dark:text-accent-dark">Edit</Text>
        </Pressable>

        {readyToComplete ? <Feedback message="Every check-in for this goal is done. Mark it complete to celebrate it." /> : null}

        <View className="mt-4 flex-row gap-3">
          <View className="flex-1">
            {goal.status === 'completed' || goal.status === 'archived'
              ? <Button title="Reopen" variant="secondary" onPress={() => void run(() => changeGoalStatus(goal.id, 'active'))} />
              : <Button title="Mark complete" variant={readyToComplete ? 'primary' : 'secondary'} onPress={() => void run(() => changeGoalStatus(goal.id, 'completed'))} />}
          </View>
          {goal.status === 'active' ? <View className="flex-1"><Button title="Archive" variant="secondary" onPress={() => void run(() => changeGoalStatus(goal.id, 'archived'))} /></View> : null}
        </View>

        <Section title={`Upcoming (${upcoming.length})`}>
          {upcoming.length === 0 ? (
            <EmptyState title="Nothing scheduled" message="Edit the goal to give it a schedule." actionLabel="Edit goal" onAction={() => setEditing(true)} />
          ) : (
            <>
              {upcoming.slice(0, upcomingLimit).map(renderCheckIn)}
              {upcoming.length > upcomingLimit ? <Button title="Show more" variant="secondary" onPress={() => setUpcomingLimit((value) => value + PAGE)} /> : null}
            </>
          )}
        </Section>

        {history.length > 0 ? (
          <Section title={`History (${history.length})`}>
            {history.slice(0, historyLimit).map(renderCheckIn)}
            {history.length > historyLimit ? <Button title="Show more" variant="secondary" onPress={() => setHistoryLimit((value) => value + PAGE)} /> : null}
          </Section>
        ) : null}

        <View className="mt-8">
          <Button title="Delete goal" variant="danger" onPress={confirmDelete} />
        </View>
      </Screen>

      <Sheet visible={editing} title="Edit goal" onClose={() => setEditing(false)} showCancel={false}>
        {editing ? (
          <GoalForm
            categories={categories}
            initial={formInput(goal)}
            defaultReminderMinutes={settings.defaultReminderMinutes}
            remindByDefault={settings.notificationsEnabled}
            scheduleLocked={goal.scheduleCount > 1}
            submitLabel="Save changes"
            onSubmit={async (input) => {
              await updateGoal(goal.id, input);
              setEditing(false);
            }}
          />
        ) : null}
      </Sheet>

      <Sheet visible={actionsFor !== null} title={actionsFor ? formatLongDate(actionsFor.scheduledDate) : ''} onClose={() => setActionsFor(null)}>
        {actionsFor ? (
          <>
            {actionsFor.status === 'completed' || actionsFor.scheduledDate <= today ? (
              <Button title={actionsFor.status === 'completed' ? 'Undo check-in' : 'Check off'}
                onPress={() => { const task = actionsFor; setActionsFor(null); void run(() => setStatus(task.id, task.status === 'completed' ? 'pending' : 'completed')); }} />
            ) : null}
            {actionsFor.status === 'pending' || actionsFor.status === 'missed' ? (
              <Button title="Skip this day" variant="secondary" onPress={() => { const task = actionsFor; setActionsFor(null); void run(() => setStatus(task.id, 'skipped')); }} />
            ) : null}
            <Button title="Move to another time" variant="secondary" onPress={() => { const task = actionsFor; setActionsFor(null); setRescheduleTask(task); }} />
            <Button title="Remove this day" variant="danger" onPress={() => { const task = actionsFor; setActionsFor(null); void run(() => removeTask(task.id, 'occurrence')); }} />
          </>
        ) : null}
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
            Alert.alert('Could not move this day', err instanceof Error ? err.message : 'Try another date.');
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
