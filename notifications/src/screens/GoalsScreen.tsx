import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';

import { EmptyState } from '@/components/EmptyState';
import { GoalCard } from '@/components/GoalCard';
import { AiBadge } from '@/components/Brand';
import { ChevronRight, Plus } from '@/components/icons';
import { Card, Chip, Header, IconButton } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import { palette, useTheme } from '@/theme/tokens';
import type { GoalStatus } from '@/types';

type Filter = GoalStatus | 'all';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed' },
  { value: 'archived', label: 'Archived' },
  { value: 'all', label: 'All' },
];

const newGoal = () => router.push({ pathname: '/task/new', params: { mode: 'manual' } });

export function GoalsScreen() {
  const theme = useTheme();
  const { goals, refresh } = usePlanner();
  const [filter, setFilter] = useState<Filter>('active');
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
      <Header title="Goals" right={<IconButton label="New goal" tone="accent" onPress={() => router.push('/task/new')}><Plus size={22} color={palette.white} /></IconButton>} />

      <Pressable accessibilityRole="button" accessibilityLabel="Create goals with AI" onPress={() => router.push('/task/new')}
        className="mb-4 flex-row items-center gap-3.5 rounded-3xl border border-line bg-card p-4 active:opacity-80 dark:border-line-dark dark:bg-card-dark">
        <AiBadge size={40} />
        <View className="flex-1">
          <Text className="text-base font-semibold text-ink dark:text-white">Create goals with AI</Text>
          <Text className="mt-0.5 text-[13px] leading-5 text-ink-muted">Describe a few; AI schedules each around your day.</Text>
        </View>
        <ChevronRight size={20} color={theme.muted} />
      </Pressable>

      {goals.length === 0 ? (
        <EmptyState
          title="No goals yet"
          message="Goals you create show up here with their schedule and progress."
          actionLabel="Add one myself"
          onAction={newGoal}
        />
      ) : (
        <>
          <Card className="mb-4">
            <View className="flex-row justify-between">
              <Metric label="Active" value={String(active.length)} />
              <Metric label="Completed" value={String(completed)} />
              <Metric label="Avg. progress" value={`${averageActive}%`} />
            </View>
          </Card>

          <View className="mb-4 flex-row flex-wrap gap-2">
            {FILTERS.map((item) => (
              <Chip key={item.value} small label={item.label} selected={filter === item.value} onPress={() => setFilter(item.value)} />
            ))}
          </View>

          {visible.length === 0 ? (
            <EmptyState
              title={filter === 'completed' ? 'No completed goals yet' : 'Nothing in this list'}
              message={filter === 'completed' ? 'Mark a goal complete when you reach it and it will show here.' : 'Try another filter.'}
            />
          ) : (
            visible.map((goal) => <GoalCard key={goal.id} goal={goal} onPress={() => router.push(`/goals/${goal.id}`)} />)
          )}
        </>
      )}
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
