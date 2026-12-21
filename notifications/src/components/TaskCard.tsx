import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Check, Circle, MoreHorizontal, Repeat, Target } from '@/components/icons';
import * as Haptics from 'expo-haptics';

import { STATUS_LABELS } from '@/constants/planner';
import type { TaskWithCategory } from '@/types';
import { formatTimeLabel, toDateKey } from '@/utils/date';
import { ANYTIME_LABEL, scheduleLabel } from '@/utils/planPrompt';
import { Button, Sheet } from '@/components/ui/Controls';
import { palette, useTheme } from '@/theme/tokens';

interface TaskCardProps {
  task: TaskWithCategory;
  onToggleComplete: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSkip: () => void;
  onReschedule: () => void;
}

const STATUS_STYLES: Record<TaskWithCategory['status'], string> = {
  pending: 'bg-accent-soft dark:bg-canvas-dark',
  completed: 'bg-green-50 dark:bg-green-950',
  skipped: 'bg-slate-100 dark:bg-slate-800',
  missed: 'bg-red-50 dark:bg-red-950',
};

const STATUS_TEXT: Record<TaskWithCategory['status'], string> = {
  pending: 'text-accent dark:text-accent-dark',
  completed: 'text-success',
  skipped: 'text-skip',
  missed: 'text-danger',
};

/** A check-in belongs to its goal, so opening one shows the goal. */
export function openTask(task: TaskWithCategory): void {
  router.push(task.goalId ? `/goals/${task.goalId}` : `/task/${task.id}`);
}

export function confirmRemoveTask(task: TaskWithCategory, remove: (scope: 'occurrence' | 'series') => void): void {
  if (task.seriesId) {
    Alert.alert(`Remove “${task.title}”?`, 'Remove only this day, or this day and every one after it?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Only this day', onPress: () => remove('occurrence') },
      { text: 'This and later', style: 'destructive', onPress: () => remove('series') },
    ]);
    return;
  }
  Alert.alert(`Remove “${task.title}”?`, 'It will be taken off your schedule.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => remove('occurrence') },
  ]);
}

export function TaskCard({
  task,
  onToggleComplete,
  onEdit,
  onDelete,
  onSkip,
  onReschedule,
}: TaskCardProps) {
  const completed = task.status === 'completed';
  const canCheckOff = completed || task.scheduledDate <= toDateKey(new Date());
  const theme = useTheme();
  const [actionsOpen, setActionsOpen] = useState(false);
  const action = (callback: () => void) => { setActionsOpen(false); callback(); };

  return (
    <View className="mb-3 rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
      <View className="flex-row items-start">
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`${completed ? 'Undo' : 'Check off'} ${task.title}`}
          accessibilityState={{ checked: completed, disabled: !canCheckOff }}
          disabled={!canCheckOff}
          onPress={() => {
            void Haptics.selectionAsync().catch(() => undefined);
            onToggleComplete();
          }}
          className="mr-2 min-h-11 min-w-11 items-center justify-center">
          {completed ? <Check size={24} color={palette.success} /> : <Circle size={24} color={canCheckOff ? theme.muted : theme.line} />}
        </Pressable>
        <View className="flex-1">
          <Pressable accessibilityRole="button" accessibilityLabel={`Open ${task.title}`} onPress={onEdit} className="min-h-11 justify-center">
          <Text
            className={`text-base font-semibold ${
              completed ? 'text-ink-muted line-through' : 'text-ink dark:text-white'
            }`}>
            {task.title}
          </Text>
          </Pressable>
          <Text className="mt-1 text-sm text-ink-muted">
            {task.anytime ? ANYTIME_LABEL : `${formatTimeLabel(task.startTime)}${task.endTime ? ` – ${formatTimeLabel(task.endTime)}` : ''}`}
          </Text>
          <View className="mt-3 flex-row flex-wrap items-center gap-2">
            {task.categoryName ? (
              <View className="rounded-full border border-line px-2.5 py-1 dark:border-line-dark">
                <Text className="text-xs font-medium text-ink dark:text-white">
                  {task.categoryName}
                </Text>
              </View>
            ) : null}
            {task.goalTitle && task.goalTitle !== task.title ? (
              <View className="max-w-[180px] flex-row items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 dark:bg-canvas-dark">
                <Target size={12} color={theme.accent} />
                <Text numberOfLines={1} className="text-xs font-medium text-accent dark:text-accent-dark">{task.goalTitle}</Text>
              </View>
            ) : null}
            {task.repeatType !== 'none' ? (
              <View className="flex-row items-center gap-1 rounded-full bg-canvas px-2.5 py-1 dark:bg-canvas-dark">
                <Repeat size={11} color={theme.muted} />
                <Text className="text-xs text-ink-muted">{scheduleLabel({ date: task.scheduledDate, repeatType: task.repeatType, repeatDays: task.repeatDays })}</Text>
              </View>
            ) : null}
            <View className={`rounded-full px-2.5 py-1 ${STATUS_STYLES[task.status]}`}>
              <Text className={`text-xs font-medium ${STATUS_TEXT[task.status]}`}>{STATUS_LABELS[task.status]}</Text>
            </View>
          </View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Actions for ${task.title}`} onPress={() => setActionsOpen(true)} className="min-h-11 min-w-11 items-center justify-center">
          <MoreHorizontal size={20} color={theme.muted} />
        </Pressable>
      </View>
      <Sheet visible={actionsOpen} title={task.title} onClose={() => setActionsOpen(false)}>
        {canCheckOff ? <Button title={completed ? 'Undo check-in' : 'Check off'} onPress={() => action(onToggleComplete)} /> : null}
        <Button title={task.goalId ? 'Open goal' : 'Edit'} variant="secondary" onPress={() => action(onEdit)} />
        <Button title={task.anytime ? 'Move to another day' : 'Move to another time'} variant="secondary" onPress={() => action(onReschedule)} />
        {task.status === 'pending' || task.status === 'missed' ? <Button title="Skip this day" variant="secondary" onPress={() => action(onSkip)} /> : null}
        <Button title="Remove" variant="danger" onPress={() => action(onDelete)} />
      </Sheet>
    </View>
  );
}
