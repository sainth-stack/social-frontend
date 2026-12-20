import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';

import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import { useDayTasks } from '@/hooks/useDayTasks';
import { toDateKey } from '@/utils/date';

export function DailyReviewScreen() {
  const today = toDateKey(new Date());
  const { loadReview, saveReview } = usePlanner();
  const { tasks, stats } = useDayTasks(today);
  const [wentWell, setWentWell] = useState('');
  const [couldImprove, setCouldImprove] = useState('');
  const [tomorrowPriority, setTomorrowPriority] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void loadReview(today).then((review) => {
      if (!review) return;
      setWentWell(review.wentWell ?? '');
      setCouldImprove(review.couldImprove ?? '');
      setTomorrowPriority(review.tomorrowPriority ?? '');
    });
  }, [loadReview, today]);

  const completed = tasks.filter((task) => task.status === 'completed');
  const missed = tasks.filter((task) => task.status === 'missed');

  return (
    <Screen>
      <Text className="mt-2 text-3xl font-semibold tracking-tight text-ink dark:text-white">Daily review</Text>
      <Text className="mt-1 text-sm text-ink-muted">A short close to the day, saved on this device.</Text>

      <View className="mt-5 rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
        <Text className="text-sm text-ink-muted">Overall productivity</Text>
        <Text className="mt-1 text-4xl font-semibold text-ink dark:text-white">{stats.completionPercent}%</Text>
        <Text className="mt-2 text-sm text-ink-muted">
          {stats.completed} completed · {stats.missed} missed · {stats.skipped} skipped
        </Text>
      </View>

      <Section title="What was completed?">
        {completed.length === 0 ? (
          <Text className="text-sm text-ink-muted">No completed tasks yet.</Text>
        ) : (
          completed.map((task) => (
            <Text key={task.id} className="mb-1 text-base text-ink dark:text-white">
              {task.title}
            </Text>
          ))
        )}
      </Section>

      <Section title="What was missed?">
        {missed.length === 0 ? (
          <Text className="text-sm text-ink-muted">Nothing missed today.</Text>
        ) : (
          missed.map((task) => (
            <Text key={task.id} className="mb-1 text-base text-danger">
              {task.title}
            </Text>
          ))
        )}
      </Section>

      <Section title="What went well today?">
        <TextInput
          value={wentWell}
          onChangeText={setWentWell}
          multiline
          placeholder="Wins, focus, consistency…"
          placeholderTextColor="#9A9EA6"
          className="min-h-[80px] rounded-2xl border border-line bg-card px-4 py-3 text-ink dark:border-line-dark dark:bg-card-dark dark:text-white"
        />
      </Section>
      <Section title="What could be improved?">
        <TextInput
          value={couldImprove}
          onChangeText={setCouldImprove}
          multiline
          placeholder="Friction, delays, distractions…"
          placeholderTextColor="#9A9EA6"
          className="min-h-[80px] rounded-2xl border border-line bg-card px-4 py-3 text-ink dark:border-line-dark dark:bg-card-dark dark:text-white"
        />
      </Section>
      <Section title="Main priority for tomorrow">
        <TextInput
          value={tomorrowPriority}
          onChangeText={setTomorrowPriority}
          placeholder="The one thing that matters most"
          placeholderTextColor="#9A9EA6"
          className="rounded-2xl border border-line bg-card px-4 py-3 text-ink dark:border-line-dark dark:bg-card-dark dark:text-white"
        />
      </Section>

      <Pressable
        disabled={saving}
        onPress={() => {
          setSaving(true);
          void saveReview({
            reviewDate: today,
            wentWell,
            couldImprove,
            tomorrowPriority,
          }).finally(() => {
            setSaving(false);
            router.back();
          });
        }}
        className="mt-6 items-center rounded-2xl bg-accent py-4">
        <Text className="font-semibold text-white">{saving ? 'Saving…' : 'Save reflection'}</Text>
      </Pressable>
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="mt-6">
      <Text className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">{title}</Text>
      {children}
    </View>
  );
}
