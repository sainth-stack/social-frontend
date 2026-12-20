import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { router } from 'expo-router';

import { AddTaskButton } from '@/components/AddTaskButton';
import { CalendarView, groupTasksByDate, WeekStrip } from '@/components/CalendarView';
import { EmptyState } from '@/components/EmptyState';
import { ProgressBar } from '@/components/GoalCard';
import { Clock, Plus } from '@/components/icons';
import { RescheduleSheet } from '@/components/RescheduleSheet';
import { TaskCard } from '@/components/TaskCard';
import { Button, Chip, Feedback, Header } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import { useTheme } from '@/theme/tokens';
import type { TaskWithCategory } from '@/types';
import { completionPercent } from '@/utils/analytics';
import { addDays, addMonths, combineDateAndTime, formatLongDate, formatTimeLabel, parseDateKey, toDateKey, toTimeKey } from '@/utils/date';

type ViewMode = 'month' | 'week';
const NO_GOAL = '__none__';

function defaultQuickTime(date: string): string {
  const now = new Date();
  if (date !== toDateKey(now)) return '09:00';
  const next = new Date(now);
  next.setMinutes(0, 0, 0);
  next.setHours(Math.min(now.getHours() + 1, 23));
  return toTimeKey(next);
}

export function CalendarScreen() {
  const theme = useTheme();
  const { settings, tasks, categories, goals, setStatus, removeTask, moveTask, saveTask } = usePlanner();
  const today = toDateKey(new Date());
  const [mode, setMode] = useState<ViewMode>('month');
  const [month, setMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(today);
  const [categoryFilter, setCategoryFilter] = useState<number | null>(null);
  const [goalFilter, setGoalFilter] = useState<string | null>(null);
  const [rescheduleTask, setRescheduleTask] = useState<TaskWithCategory | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickTime, setQuickTime] = useState(() => defaultQuickTime(today));
  const [pickingTime, setPickingTime] = useState(false);
  const [adding, setAdding] = useState(false);

  const activeGoals = useMemo(() => goals.filter((goal) => goal.status === 'active'), [goals]);
  const filtered = useMemo(
    () =>
      tasks.filter((task) => {
        if (categoryFilter !== null && task.categoryId !== categoryFilter) return false;
        if (goalFilter === NO_GOAL) return !task.goalId;
        if (goalFilter !== null && task.goalId !== goalFilter) return false;
        return true;
      }),
    [tasks, categoryFilter, goalFilter],
  );
  const byDate = useMemo(() => groupTasksByDate(filtered), [filtered]);
  const dayTasks = useMemo(
    () => [...(byDate[selectedDate] ?? [])].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.id - b.id),
    [byDate, selectedDate],
  );
  const dayCompleted = dayTasks.filter((task) => task.status === 'completed').length;
  const dayEligible = dayTasks.filter((task) => task.status !== 'skipped').length;
  const dayPercent = completionPercent(dayCompleted, dayEligible);
  const filtersActive = categoryFilter !== null || goalFilter !== null;

  const selectDate = (date: string) => {
    setSelectedDate(date);
    setQuickTime(defaultQuickTime(date));
    const parsed = parseDateKey(date);
    if (parsed.getMonth() !== month.getMonth() || parsed.getFullYear() !== month.getFullYear()) setMonth(parsed);
  };

  const run = async (action: () => Promise<void>) => {
    setActionError(null);
    try {
      await action();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not update your task.');
    }
  };

  const confirmDelete = (task: TaskWithCategory) => {
    if (task.seriesId) {
      Alert.alert('Delete repeating task?', `“${task.title}” repeats. What should be removed?`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'This occurrence', onPress: () => void run(() => removeTask(task.id, 'occurrence')) },
        { text: 'This and future', style: 'destructive', onPress: () => void run(() => removeTask(task.id, 'series')) },
      ]);
      return;
    }
    Alert.alert('Delete task?', `Remove “${task.title}” from this day?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void run(() => removeTask(task.id)) },
    ]);
  };

  const quickAdd = async () => {
    const title = quickTitle.trim();
    if (!title || adding) return;
    setAdding(true);
    await run(async () => {
      await saveTask({
        title,
        scheduledDate: selectedDate,
        startTime: quickTime,
        endTime: null,
        categoryId: categoryFilter,
        priority: 'medium',
        repeatType: 'none',
        repeatDays: [],
        reminderMinutes: settings.defaultReminderMinutes,
        reminderEnabled: settings.notificationsEnabled,
        goalId: goalFilter && goalFilter !== NO_GOAL ? goalFilter : null,
      });
      setQuickTitle('');
    });
    setAdding(false);
  };

  const goToday = () => {
    setMonth(new Date());
    selectDate(today);
  };

  return (
    <View className="flex-1 bg-canvas dark:bg-canvas-dark">
      <Screen>
        <Header
          eyebrow="Make time for your priorities"
          title="Calendar"
          subtitle="See every day at a glance, filter by category or goal, and plan ahead."
          right={<Button title="Today" variant="secondary" onPress={goToday} />}
        />
        {actionError ? <Feedback message={actionError} error /> : null}

        <View className="mt-5 flex-row rounded-full bg-card p-1 dark:bg-card-dark">
          {(['month', 'week'] as const).map((value) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === value }}
              onPress={() => setMode(value)}
              className={`min-h-9 flex-1 items-center justify-center rounded-full ${mode === value ? 'bg-accent' : ''}`}>
              <Text className={`text-sm font-semibold ${mode === value ? 'text-white' : 'text-ink dark:text-white'}`}>{value === 'month' ? 'Month' : 'Week'}</Text>
            </Pressable>
          ))}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-3" contentContainerStyle={{ gap: 8 }}>
          <Chip label="All categories" selected={categoryFilter === null} onPress={() => setCategoryFilter(null)} />
          {categories.map((category) => (
            <Chip key={category.id} label={category.name} selected={categoryFilter === category.id} onPress={() => setCategoryFilter(categoryFilter === category.id ? null : category.id)} />
          ))}
        </ScrollView>
        {goals.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-2" contentContainerStyle={{ gap: 8 }}>
            <Chip label="All goals" selected={goalFilter === null} onPress={() => setGoalFilter(null)} />
            {activeGoals.map((goal) => (
              <Chip key={goal.id} label={goal.title} selected={goalFilter === goal.id} onPress={() => setGoalFilter(goalFilter === goal.id ? null : goal.id)} />
            ))}
            <Chip label="No goal" selected={goalFilter === NO_GOAL} onPress={() => setGoalFilter(goalFilter === NO_GOAL ? null : NO_GOAL)} />
          </ScrollView>
        ) : null}

        <View className="mt-4">
          {mode === 'month' ? (
            <CalendarView
              month={month}
              selectedDate={selectedDate}
              weekStartsOn={settings.weekStartsOn}
              byDate={byDate}
              onSelectDate={selectDate}
              onChangeMonth={(direction) => setMonth((current) => addMonths(current, direction))}
            />
          ) : (
            <WeekStrip
              anchor={selectedDate}
              selectedDate={selectedDate}
              weekStartsOn={settings.weekStartsOn}
              byDate={byDate}
              onSelectDate={selectDate}
              onShift={(direction) => selectDate(addDays(selectedDate, 7 * direction))}
            />
          )}
        </View>

        <View className="mt-5 rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
          <View className="flex-row items-center justify-between">
            <View className="flex-1">
              <Text className="text-base font-semibold text-ink dark:text-white">{formatLongDate(selectedDate)}</Text>
              <Text className="mt-1 text-xs text-ink-muted">
                {dayTasks.length === 0
                  ? filtersActive ? 'Nothing matches these filters' : 'Nothing planned yet'
                  : `${dayTasks.length} task${dayTasks.length === 1 ? '' : 's'} · ${dayCompleted} done · ${dayPercent}%`}
              </Text>
            </View>
            <Pressable accessibilityRole="button" className="min-h-11 justify-center px-2" onPress={() => router.push({ pathname: '/task/new', params: { date: selectedDate, ...(goalFilter && goalFilter !== NO_GOAL ? { goalId: goalFilter } : {}) } })}>
              <Text className="text-sm font-medium text-accent dark:text-accent-dark">Full form</Text>
            </Pressable>
          </View>
          {dayTasks.length > 0 ? <View className="mt-3"><ProgressBar percent={dayPercent} /></View> : null}
          <View className="mt-3 flex-row items-center gap-2">
            <TextInput
              accessibilityLabel="Quick add task title"
              placeholder={selectedDate < today ? 'Log a task for this day' : 'Quick add a task'}
              placeholderTextColor={theme.muted}
              value={quickTitle}
              onChangeText={setQuickTitle}
              onSubmitEditing={() => void quickAdd()}
              returnKeyType="done"
              maxLength={120}
              className="min-h-11 flex-1 rounded-2xl border border-line px-3 text-base text-ink dark:border-line-dark dark:text-white"
            />
            <Pressable accessibilityRole="button" accessibilityLabel={`Time ${quickTime}`} onPress={() => setPickingTime(true)} className="min-h-11 flex-row items-center gap-1 rounded-2xl border border-line px-3 dark:border-line-dark">
              <Clock size={14} color={theme.muted} />
              <Text className="text-sm text-ink dark:text-white">{formatTimeLabel(quickTime)}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add task"
              disabled={!quickTitle.trim() || adding}
              onPress={() => void quickAdd()}
              className={`min-h-11 min-w-11 items-center justify-center rounded-2xl bg-accent ${!quickTitle.trim() || adding ? 'opacity-40' : ''}`}>
              <Plus size={18} color="#FFFFFF" />
            </Pressable>
          </View>
          {pickingTime ? (
            <DateTimePicker
              value={combineDateAndTime(selectedDate, quickTime)}
              mode="time"
              onChange={(_event, value) => {
                setPickingTime(false);
                if (value) setQuickTime(toTimeKey(value));
              }}
            />
          ) : null}
        </View>

        <View className="mt-4">
          {dayTasks.length === 0 ? (
            <EmptyState
              title={filtersActive ? 'No matching tasks' : 'Your day is open'}
              message={filtersActive ? 'Clear the filters to see everything on this day.' : 'Give your priorities a place in your day.'}
              actionLabel={filtersActive ? 'Clear filters' : 'Add a task'}
              onAction={() => {
                if (filtersActive) {
                  setCategoryFilter(null);
                  setGoalFilter(null);
                } else {
                  router.push({ pathname: '/task/new', params: { date: selectedDate } });
                }
              }}
            />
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
            selectDate(date);
            setRescheduleTask(null);
          } catch (error) {
            Alert.alert('Could not reschedule', error instanceof Error ? error.message : 'Try another date.');
          }
        }}
      />
    </View>
  );
}
