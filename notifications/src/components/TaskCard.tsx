import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Check, Circle, MoreHorizontal, Target } from '@/components/icons';
import * as Haptics from 'expo-haptics';

import { STATUS_LABELS } from '@/constants/planner';
import type { TaskWithCategory } from '@/types';
import { formatTimeLabel } from '@/utils/date';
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

export function TaskCard({
  task,
  onToggleComplete,
  onEdit,
  onDelete,
  onSkip,
  onReschedule,
}: TaskCardProps) {
  const completed = task.status === 'completed';
  const theme = useTheme();
  const [actionsOpen, setActionsOpen] = useState(false);
  const action = (callback: () => void) => { setActionsOpen(false); callback(); };

  return (
    <View className="mb-3 rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
      <View className="flex-row items-start">
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`${completed ? 'Reopen' : 'Complete'} ${task.title}`}
          accessibilityState={{ checked: completed }}
          onPress={() => {
            void Haptics.selectionAsync().catch(() => undefined);
            onToggleComplete();
          }}
          className="mr-2 min-h-11 min-w-11 items-center justify-center">
          {completed ? <Check size={24} color={palette.success} /> : <Circle size={24} color={theme.muted} />}
        </Pressable>
        <View className="flex-1">
          <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${task.title}`} onPress={onEdit} className="min-h-11 justify-center">
          <Text
            className={`text-base font-semibold ${
              completed ? 'text-ink-muted line-through' : 'text-ink dark:text-white'
            }`}>
            {task.title}
          </Text>
          </Pressable>
          <Text className="mt-1 text-sm text-ink-muted">
            {formatTimeLabel(task.startTime)}
            {task.endTime ? ` – ${formatTimeLabel(task.endTime)}` : ''}
          </Text>
          <View className="mt-3 flex-row flex-wrap items-center gap-2">
            {task.categoryName ? (
              <View className="rounded-full border border-line px-2.5 py-1 dark:border-line-dark">
                <Text className="text-xs font-medium text-ink dark:text-white">
                  {task.categoryName}
                </Text>
              </View>
            ) : null}
            {task.goalTitle ? (
              <View className="max-w-[180px] flex-row items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 dark:bg-canvas-dark">
                <Target size={12} color={theme.accent} />
                <Text numberOfLines={1} className="text-xs font-medium text-accent dark:text-accent-dark">{task.goalTitle}</Text>
              </View>
            ) : null}
            <View className="rounded-full bg-canvas px-2.5 py-1 dark:bg-canvas-dark">
              <Text className="text-xs capitalize text-ink-muted">{task.priority}</Text>
            </View>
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
        <Button title="Edit task" variant="secondary" onPress={() => action(onEdit)} />
        <Button title={completed ? 'Mark as pending' : 'Mark complete'} onPress={() => action(onToggleComplete)} />
        <Button title="Reschedule" variant="secondary" onPress={() => action(onReschedule)} />
        {task.status === 'pending' || task.status === 'missed' ? <Button title="Skip this task" variant="secondary" onPress={() => action(onSkip)} /> : null}
        <Button title="Delete task" variant="danger" onPress={() => action(onDelete)} />
      </Sheet>
    </View>
  );
}
