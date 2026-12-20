import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { TaskForm } from '@/components/TaskForm';
import { ErrorState, LoadingState, Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import type { TaskWithCategory } from '@/types';

export function TaskEditorScreen({ mode }: { mode: 'create' | 'edit' }) {
  const params = useLocalSearchParams<{ id?: string; date?: string }>();
  const { categories, settings, saveTask, removeTask, getTask } = usePlanner();
  const [task, setTask] = useState<TaskWithCategory | null>(null);
  const [loading, setLoading] = useState(mode === 'edit');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== 'edit' || !params.id) return;
    void getTask(Number(params.id))
      .then((result) => {
        if (!result) setError('Task not found.');
        setTask(result);
      })
      .finally(() => setLoading(false));
  }, [getTask, mode, params.id]);

  if (loading) return <LoadingState label="Loading task" />;
  if (error) return <ErrorState message={error} />;

  return (
    <Screen>
      <Text className="mt-2 text-3xl font-semibold tracking-tight text-ink dark:text-white">
        {mode === 'create' ? 'New task' : 'Edit task'}
      </Text>
      <View className="mt-5">
        <TaskForm
          categories={categories}
          defaultReminderMinutes={settings.defaultReminderMinutes}
          initialDate={typeof params.date === 'string' ? params.date : undefined}
          task={task}
          submitLabel={mode === 'create' ? 'Save task' : 'Update task'}
          onSubmit={async (input) => {
            await saveTask(input, task?.id);
            router.back();
          }}
          onDelete={
            task
              ? () =>
                  Alert.alert('Delete task', 'This cannot be undone.', [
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
