import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';

import { EmptyState } from '@/components/EmptyState';
import { GoalCard } from '@/components/GoalCard';
import { GoalForm } from '@/components/GoalForm';
import { Sparkles } from '@/components/icons';
import { Button, Card, Chip, Header, Sheet } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import type { GoalStatus } from '@/types';

type Filter = GoalStatus | 'all';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed' },
  { value: 'archived', label: 'Archived' },
  { value: 'all', label: 'All' },
];

export function GoalsScreen() {
  const { goals, categories, saveGoal, refresh } = usePlanner();
  const [filter, setFilter] = useState<Filter>('active');
  const [creating, setCreating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const visible = useMemo(() => goals.filter((goal) => filter === 'all' || goal.status === filter), [goals, filter]);
  const active = goals.filter((goal) => goal.status === 'active');
  const completed = goals.filter((goal) => goal.status === 'completed').length;
  const averageActive = active.length > 0 ? Math.round(active.reduce((sum, goal) => sum + goal.progress.percent, 0) / active.length) : 0;

  return (
    <Screen refreshing={refreshing} onRefresh={() => {
      setRefreshing(true);
      void refresh().finally(() => setRefreshing(false));
    }}>
      <Header eyebrow="Turn intentions into plans" title="Goals" subtitle="Group tasks under a goal and watch your progress add up." />

      <Pressable accessibilityRole="button" onPress={() => router.push('/ai/plan')} className="mb-4 rounded-3xl bg-accent p-5 active:opacity-90">
        <View className="flex-row items-center gap-3">
          <Sparkles size={22} color="#FFFFFF" />
          <Text className="flex-1 text-lg font-semibold text-white">Plan with AI</Text>
        </View>
        <Text className="mt-2 text-sm leading-5 text-white/90">Describe what you want to achieve. Dayflow drafts a goal and a schedule you can edit before saving.</Text>
      </Pressable>

      <Card className="mb-4">
        <View className="flex-row justify-between">
          <Metric label="Active" value={String(active.length)} />
          <Metric label="Completed" value={String(completed)} />
          <Metric label="Avg. progress" value={`${averageActive}%`} />
        </View>
      </Card>

      <View className="mb-4 flex-row flex-wrap gap-2">
        {FILTERS.map((item) => (
          <Chip key={item.value} label={item.label} selected={filter === item.value} onPress={() => setFilter(item.value)} />
        ))}
      </View>

      {visible.length === 0 ? (
        <EmptyState
          title={filter === 'completed' ? 'No completed goals yet' : 'No goals here yet'}
          message={filter === 'completed' ? 'Finish the tasks of a goal and mark it complete to see it here.' : 'Create a goal yourself or let AI draft one for you.'}
          actionLabel="New goal"
          onAction={() => setCreating(true)}
        />
      ) : (
        visible.map((goal) => <GoalCard key={goal.id} goal={goal} onPress={() => router.push(`/goals/${goal.id}`)} />)
      )}

      <View className="mt-2">
        <Button title="New goal" variant="secondary" onPress={() => setCreating(true)} />
      </View>

      <Sheet visible={creating} title="New goal" onClose={() => setCreating(false)}>
        <GoalForm
          categories={categories}
          submitLabel="Create goal"
          onSubmit={async (input) => {
            const goal = await saveGoal(input);
            setCreating(false);
            if (goal) router.push(`/goals/${goal.id}`);
          }}
        />
      </Sheet>
    </Screen>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text className="text-2xl font-semibold text-ink dark:text-white">{value}</Text>
      <Text className="text-xs text-ink-muted">{label}</Text>
    </View>
  );
}
