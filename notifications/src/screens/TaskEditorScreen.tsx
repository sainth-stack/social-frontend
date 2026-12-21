import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';

import { TaskForm } from '@/components/TaskForm';
import { ErrorState, LoadingState, Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import type { TaskWithCategory } from '@/types';
import { Header, IconButton } from '@/components/ui/Controls';
import { X } from '@/components/icons';
import { useTheme } from '@/theme/tokens';

export function TaskEditorScreen({ mode }: { mode: 'create' | 'edit' }) {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string; date?: string; goalId?: string }>();
  const { categories, goals, settings, saveTask, removeTask, getTask } = usePlanner();
  const [task, setTask] = useState<TaskWithCategory | null>(null);
  const [loading, setLoading] = useState(mode === 'edit');
  const [error, setError] = useState<string | null>(null);
  const invalidId = mode === 'edit' && (!params.id || !Number.isSafeInteger(Number(params.id)) || Number(params.id) <= 0);

  useEffect(() => {
    if (mode !== 'edit') return;
    if (invalidId) return;
    let active = true;
    void getTask(Number(params.id))
      .then((result) => {
        if (!active) return;
        if (!result) setError('Task not found.');
        setTask(result);
      })
      .catch((error) => { if (active) setError(error instanceof Error ? error.message : 'Could not load this task.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [getTask, mode, params.id, invalidId]);

  if (invalidId) return <ErrorState message="This link is invalid." />;
  if (loading) return <LoadingState label="Loading" />;
  if (error) return <ErrorState message={error} />;
  if (task?.goalId) return <Redirect href={`/goals/${task.goalId}`} />;

  return (
    <Screen>
      <Header title={mode === 'create' ? 'New item' : 'Edit'} subtitle="Change the time, reminder or details." right={<IconButton label="Close" onPress={() => router.back()}><X size={20} color={theme.text} /></IconButton>} />
      <View className="mt-5">
        <TaskForm
          categories={categories}
          goals={goals}
          initialGoalId={typeof params.goalId === 'string' ? params.goalId : undefined}
          defaultReminderMinutes={settings.defaultReminderMinutes}
          initialDate={typeof params.date === 'string' ? params.date : undefined}
          task={task}
          submitLabel={mode === 'create' ? 'Save' : 'Save changes'}
          onSubmit={async (input) => {
            await saveTask(input, task?.id);
            router.back();
          }}
          onDelete={
            task
              ? () =>
                  Alert.alert('Delete', 'This cannot be undone.', [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Delete',
                      style: 'destructive',
                      onPress: () => {
                        void removeTask(task.id).then(() => router.back());
                      },
                    },
                  ])
              : undefined
          }
        />
      </View>
    </Screen>
  );
}
