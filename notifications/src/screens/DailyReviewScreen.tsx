import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';

import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import { useDayTasks } from '@/hooks/useDayTasks';
import { toDateKey } from '@/utils/date';
import { Button, Feedback, Header, Section } from '@/components/ui/Controls';

export function DailyReviewScreen() {
  const today = toDateKey(new Date());
  const { loadReview, saveReview } = usePlanner();
  const { tasks, stats } = useDayTasks(today);
  const [wentWell, setWentWell] = useState('');
  const [couldImprove, setCouldImprove] = useState('');
  const [tomorrowPriority, setTomorrowPriority] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void loadReview(today).then((review) => {
      if (!active) return;
      if (!review) return;
      setWentWell(review.wentWell ?? '');
      setCouldImprove(review.couldImprove ?? '');
      setTomorrowPriority(review.tomorrowPriority ?? '');
    }).catch(() => { if (active) setError('Could not load your reflection. Please reopen this screen to try again.'); });
    return () => { active = false; };
  }, [loadReview, today]);

  const completed = tasks.filter((task) => task.status === 'completed');
  const missed = tasks.filter((task) => task.status === 'missed');

  return (
    <Screen>
      <Header eyebrow="Pause. Reflect. Reset." title="Close your day" subtitle="A few honest words today can make tomorrow a little better." right={<Button title="Close" variant="secondary" onPress={() => router.back()} />} />
      {error ? <Feedback message={error} error /> : null}

      <View className="mt-5 rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
        <Text className="text-sm text-ink-muted">Overall productivity</Text>
        <Text className="mt-1 text-4xl font-semibold text-ink dark:text-white">{stats.completionPercent}%</Text>
        <Text className="mt-2 text-sm text-ink-muted">
          {stats.completed} completed · {stats.missed} missed · {stats.skipped} skipped
        </Text>
      </View>

      <Section title="What was completed?">
        {completed.length === 0 ? (
          <Text className="text-sm text-ink-muted">Nothing checked off yet.</Text>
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
          }).then(() => {
            router.back();
          }).catch((error) => {
            setError(error instanceof Error ? error.message : 'Your reflection was not saved. Please try again.');
          }).finally(() => {
            setSaving(false);
          });
        }}
        className="mt-6 items-center rounded-2xl bg-accent py-4">
        <Text className="font-semibold text-white">{saving ? 'Saving…' : 'Save reflection'}</Text>
      </Pressable>
    </Screen>
  );
}

