import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { TaskForm } from '@/components/TaskForm';
import { ErrorState, LoadingState, Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import type { TaskWithCategory } from '@/types';
import { Button, Header } from '@/components/ui/Controls';

export function TaskEditorScreen({ mode }: { mode: 'create' | 'edit' }) {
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

  if (invalidId) return <ErrorState message="This task link is invalid." />;
  if (loading) return <LoadingState label="Loading task" />;
  if (error) return <ErrorState message={error} />;

  return (
    <Screen>
      <Header title={mode === 'create' ? 'Plan something meaningful' : 'Edit your task'} subtitle="Give it a time, choose a reminder, and make it yours." right={<Button title="Close" variant="secondary" onPress={() => router.back()} />} />
      <View className="mt-5">
        <TaskForm
          categories={categories}
          goals={goals}
          initialGoalId={typeof params.goalId === 'string' ? params.goalId : undefined}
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
