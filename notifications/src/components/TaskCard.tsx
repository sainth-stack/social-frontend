import { Alert, Pressable, Text, View } from 'react-native';
import { Check, Circle, MoreHorizontal } from '@/components/icons';
import * as Haptics from 'expo-haptics';

import { STATUS_LABELS } from '@/constants/planner';
import type { TaskWithCategory } from '@/types';
import { formatTimeLabel } from '@/utils/date';

interface TaskCardProps {
  task: TaskWithCategory;
  onToggleComplete: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSkip: () => void;
  onReschedule: () => void;
}

const STATUS_STYLES: Record<TaskWithCategory['status'], string> = {
  pending: 'bg-accent-soft dark:bg-[#23283A]',
  completed: 'bg-[#E5F6EC] dark:bg-[#173323]',
  skipped: 'bg-[#EEEFF2] dark:bg-[#2A2D34]',
  missed: 'bg-[#FDECEC] dark:bg-[#3A1E1E]',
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

  const openActions = () => {
    Alert.alert(task.title, 'Choose an action', [
      { text: 'Edit', onPress: onEdit },
      { text: task.status === 'missed' ? 'Complete later' : 'Skip', onPress: task.status === 'missed' ? onToggleComplete : onSkip },
      { text: 'Reschedule', onPress: onReschedule },
      { text: 'Delete', style: 'destructive', onPress: onDelete },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  return (
    <View className="mb-3 rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
      <View className="flex-row items-start">
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: completed }}
          onPress={() => {
            void Haptics.selectionAsync();
            onToggleComplete();
          }}
          className="mr-3 mt-0.5">
          {completed ? <Check size={22} color="#1F8A4C" /> : <Circle size={22} color="#9A9EA6" />}
        </Pressable>
        <View className="flex-1">
          <Text
            className={`text-base font-semibold ${
              completed ? 'text-ink-muted line-through' : 'text-ink dark:text-white'
            }`}>
            {task.title}
          </Text>
          <Text className="mt-1 text-sm text-ink-muted">
            {formatTimeLabel(task.startTime)}
            {task.endTime ? ` – ${formatTimeLabel(task.endTime)}` : ''}
          </Text>
          <View className="mt-3 flex-row flex-wrap items-center gap-2">
            {task.categoryName ? (
              <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: `${task.categoryColor ?? '#6B7280'}22` }}>
                <Text className="text-xs font-medium" style={{ color: task.categoryColor ?? '#6B7280' }}>
                  {task.categoryName}
                </Text>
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
        <Pressable onPress={openActions} hitSlop={8} className="p-1">
          <MoreHorizontal size={18} color="#9A9EA6" />
        </Pressable>
      </View>
    </View>
  );
}
