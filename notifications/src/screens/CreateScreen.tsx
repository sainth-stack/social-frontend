import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeInDown, LinearTransition } from 'react-native-reanimated';

import { Bell, ChevronRight, PenLine, Target, Trash2, X } from '@/components/icons';
import { AiSpark } from '@/components/Brand';
import { GoalForm } from '@/components/GoalForm';
import { Button, Chip, Feedback, IconButton, SegmentedControl, Sheet } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import { requestAiPlans } from '@/services/AiPlanner';
import { palette, useTheme } from '@/theme/tokens';
import type { Goal, GoalPlanInput } from '@/types';
import { addDays, formatShortDate, toDateKey, weekdayOf } from '@/utils/date';
import { describeSchedule, goalsFromPlan, planLengthLabel } from '@/utils/planPrompt';

type Mode = 'ai' | 'manual';

const IDEAS = [
  { label: 'Run a 10K', prompt: 'Run a 10K in 8 weeks, 3 runs a week before work' },
  { label: 'Learn Spanish', prompt: 'Learn basic Spanish, 30 minutes every weekday evening' },
  { label: 'Read more', prompt: 'Read 20 pages every night for a month' },
  { label: 'Meditate', prompt: 'Meditate for 10 minutes every morning' },
  { label: 'Spend less', prompt: 'Review my spending every Sunday evening' },
  { label: 'Ship a project', prompt: 'Work on my portfolio website for an hour on weekdays for 3 weeks' },
];
const LENGTHS = [7, 14, 28, 56, 84];
const LOADING_STEPS = ['Reading your goals…', 'Finding free time in your week…', 'Scheduling each goal…', 'Checking nothing overlaps…'];

interface DraftGoal {
  key: string;
  input: GoalPlanInput;
}

function nextMonday(from: string): string {
  const weekday = weekdayOf(from);
  return addDays(from, weekday === 1 ? 7 : (8 - weekday) % 7 || 7);
}

function appendIdea(prompt: string, idea: string): string {
  const current = prompt.trim().replace(/[.;,]+$/, '');
  return current ? `${current}. ${idea}` : idea;
}

/** One place to create goals: describe them for AI to schedule (default), or set one up by hand. */
export function CreateScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ date?: string; mode?: string }>();
  const { categories, tasks, settings, createGoal } = usePlanner();
  const today = toDateKey(new Date());
  const paramDate = typeof params.date === 'string' && params.date >= today ? params.date : undefined;
  const reminder = settings.notificationsEnabled ? settings.defaultReminderMinutes : null;

  const [mode, setMode] = useState<Mode>(params.mode === 'manual' ? 'manual' : 'ai');
  const [prompt, setPrompt] = useState('');
  const [startDate, setStartDate] = useState(paramDate ?? today);
  const [planDays, setPlanDays] = useState<number | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<DraftGoal[] | null>(null);
  const [summary, setSummary] = useState('');
  const [skipped, setSkipped] = useState(0);
  const [saving, setSaving] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);

  const categoryByName = useMemo(() => new Map(categories.map((item) => [item.name.toLowerCase(), item.id])), [categories]);
  const editing = drafts?.find((goal) => goal.key === editingKey) ?? null;
  const startLabel = startDate === today ? 'Today' : startDate === addDays(today, 1) ? 'Tomorrow' : formatShortDate(startDate);

  useEffect(() => {
    if (!loading) return;
    const timer = setInterval(() => setLoadingStep((step) => Math.min(step + 1, LOADING_STEPS.length - 1)), 4000);
    return () => clearInterval(timer);
  }, [loading]);

  const generate = async () => {
    if (prompt.trim().length < 3 || loading) return;
    setLoadingStep(0);
    setLoading(true);
    setError(null);
    try {
      const windowEnd = addDays(startDate, (planDays ?? 90) - 1);
      const result = await requestAiPlans({
        prompt: prompt.trim(),
        startDate,
        planDays,
        dayStart: settings.startOfDay,
        dayEnd: settings.endOfDay,
        categories: categories.map((item) => item.name),
        busySlots: tasks
          .filter((item) => item.status === 'pending' && item.scheduledDate >= startDate && item.scheduledDate <= windowEnd)
          .map((item) => ({ date: item.scheduledDate, startTime: item.startTime, endTime: item.endTime })),
      });
      const categoryId = (name: string | null) => (name ? categoryByName.get(name.toLowerCase()) ?? null : null);
      setSummary(result.summary);
      setSkipped(result.warnings.length);
      setDrafts(result.goals.flatMap((plan) => goalsFromPlan(plan.goal, plan.tasks)).map((goal) => ({
        key: Crypto.randomUUID(),
        input: { title: goal.title, description: goal.description, categoryId: categoryId(goal.category), schedule: goal.schedule, reminderMinutes: reminder },
      })));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create your goals. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const removeDraft = (goal: DraftGoal) => {
    Alert.alert('Remove this goal?', `“${goal.input.title}” won't be added.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          setEditingKey(null);
          setDrafts((current) => {
            const next = current?.filter((item) => item.key !== goal.key) ?? [];
            return next.length > 0 ? next : null;
          });
        },
      },
    ]);
  };

  const save = async () => {
    if (saving || !drafts?.length) return;
    setSaving(true);
    setError(null);
    try {
      const saved: Goal[] = [];
      for (const draft of drafts) saved.push(await createGoal(draft.input, draft.key));
      if (saved.length === 1 && saved[0]) router.replace(`/goals/${saved[0].id}`);
      else router.replace('/goals');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your goals.');
      setSaving(false);
    }
  };

  const showFooter = mode === 'ai' && drafts !== null && !loading;

  return (
    <View className="flex-1 bg-canvas dark:bg-canvas-dark">
      <Screen>
        <View className="mt-3 flex-row items-center justify-between">
          <Text accessibilityRole="header" className="text-3xl font-bold tracking-tight text-ink dark:text-white">New goal</Text>
          <IconButton label="Close" onPress={() => router.back()}><X size={20} color={theme.text} /></IconButton>
        </View>
        <Text className="mt-1 text-sm leading-5 text-ink-muted">
          {mode === 'ai' ? 'Describe what you want to achieve. Add as many goals as you like in one go.' : 'Set what you want to do, when, and for how long.'}
        </Text>

        <View className="mt-5">
          <SegmentedControl<Mode>
            value={mode}
            onChange={setMode}
            options={[
              { value: 'ai', label: 'With AI', icon: (selected) => <AiSpark size={16} color={selected ? palette.white : theme.accent} /> },
              { value: 'manual', label: 'Manual', icon: (selected) => <PenLine size={16} color={selected ? palette.white : theme.text} /> },
            ]}
          />
        </View>

        {mode === 'manual' ? (
          <Animated.View entering={FadeIn.duration(200)} className="mt-6 pb-8">
            <GoalForm
              categories={categories}
              initialDate={paramDate}
              defaultReminderMinutes={settings.defaultReminderMinutes}
              remindByDefault={settings.notificationsEnabled}
              submitLabel="Create goal"
              onSubmit={async (input) => {
                const goal = await createGoal(input);
                router.replace(`/goals/${goal.id}`);
              }}
            />
          </Animated.View>
        ) : (
          <Animated.View entering={FadeIn.duration(200)}>
            <TextInput
              accessibilityLabel="Describe your goals"
              value={prompt}
              onChangeText={setPrompt}
              editable={!loading && !saving}
              placeholder={'e.g. Run 3 times a week, learn Spanish on weekday evenings and read every night'}
              placeholderTextColor={theme.muted}
              multiline
              maxLength={2000}
              textAlignVertical="top"
              className={`mt-5 rounded-3xl border border-line bg-card px-4 py-4 text-base leading-6 text-ink dark:border-line-dark dark:bg-card-dark dark:text-white ${drafts ? 'min-h-[88px]' : 'min-h-[132px]'}`}
            />

            {!drafts && !loading ? (
              <View className="mt-3 flex-row flex-wrap gap-2">
                {IDEAS.filter((idea) => !prompt.includes(idea.prompt)).map((idea) => (
                  <Pressable
                    key={idea.label}
                    accessibilityRole="button"
                    accessibilityLabel={`Add idea: ${idea.prompt}`}
                    onPress={() => setPrompt((current) => appendIdea(current, idea.prompt))}
                    className="rounded-full border border-line bg-card px-3.5 py-2 active:opacity-70 dark:border-line-dark dark:bg-card-dark">
                    <Text className="text-[13px] font-medium text-ink dark:text-white">+ {idea.label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Starts ${startLabel}, length ${planDays ? planLengthLabel(planDays) : 'automatic'}. Change`}
              disabled={loading}
              onPress={() => setOptionsOpen(true)}
              className="mt-4 flex-row items-center justify-between rounded-2xl border border-line bg-card px-4 py-3 active:opacity-70 dark:border-line-dark dark:bg-card-dark">
              <Text className="text-sm text-ink dark:text-white">
                Starts <Text className="font-semibold">{startLabel}</Text> · <Text className="font-semibold">{planDays ? planLengthLabel(planDays) : 'Length from your goals'}</Text>
              </Text>
              <ChevronRight size={18} color={theme.muted} />
            </Pressable>

            {error ? <Feedback message={error} error /> : null}

            <View className="mt-4">
              <Button
                title={drafts ? 'Regenerate' : 'Create with AI'}
                variant={drafts ? 'secondary' : 'primary'}
                icon={<AiSpark size={16} color={drafts ? theme.accent : palette.white} />}
                loading={loading}
                disabled={prompt.trim().length < 3 || saving}
                onPress={() => void generate()}
              />
            </View>

            {loading ? (
              <Animated.View entering={FadeInDown.duration(240)} className="mt-5 items-center rounded-3xl border border-line bg-card px-6 py-8 dark:border-line-dark dark:bg-card-dark">
                <View className="h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark">
                  <AiSpark size={22} color={theme.accent} />
                </View>
                <Text className="mt-4 text-base font-semibold text-ink dark:text-white">{LOADING_STEPS[loadingStep]}</Text>
                <Text className="mt-1 text-center text-xs text-ink-muted">Fitting each goal around your day and the goals you already have</Text>
                <ActivityIndicator style={{ marginTop: 16 }} color={theme.accent} />
              </Animated.View>
            ) : null}

            {drafts && !loading ? (
              <Animated.View entering={FadeInDown.duration(260)} className="mt-7">
                <View className="flex-row items-end justify-between">
                  <Text className="text-lg font-bold text-ink dark:text-white">Your goals</Text>
                  <Text className="text-xs font-medium text-ink-muted">{drafts.length} goal{drafts.length === 1 ? '' : 's'}</Text>
                </View>
                {summary ? <Text className="mt-1 text-sm leading-5 text-ink-muted">{summary}</Text> : null}
                {drafts.map((goal) => {
                  const category = categories.find((item) => item.id === goal.input.categoryId) ?? null;
                  return (
                    <DraftCard
                      key={goal.key}
                      goal={goal.input}
                      categoryName={category?.name ?? null}
                      categoryColor={category?.color ?? null}
                      onEdit={() => setEditingKey(goal.key)}
                      onDelete={() => removeDraft(goal)}
                    />
                  );
                })}
                {skipped > 0 ? (
                  <Text className="mt-3 text-xs leading-5 text-ink-faint">{skipped} suggestion{skipped === 1 ? ' was' : 's were'} left out because there was no free time for {skipped === 1 ? 'it' : 'them'}.</Text>
                ) : null}
              </Animated.View>
            ) : null}
          </Animated.View>
        )}
      </Screen>

      {showFooter ? (
        <SafeAreaView edges={['bottom']} className="border-t border-line bg-canvas px-5 pt-3 dark:border-line-dark dark:bg-canvas-dark">
          <View className="pb-2">
            <Button
              title={`Add ${drafts.length === 1 ? 'goal' : `${drafts.length} goals`}`}
              loading={saving}
              onPress={() => void save()}
            />
          </View>
        </SafeAreaView>
      ) : null}

      <Sheet visible={optionsOpen} title="Options" onClose={() => setOptionsOpen(false)} showCancel={false}>
        <Text className="text-sm font-medium text-ink dark:text-white">Start</Text>
        <View className="flex-row flex-wrap gap-2">
          <Chip label="Today" selected={startDate === today} onPress={() => setStartDate(today)} />
          <Chip label="Tomorrow" selected={startDate === addDays(today, 1)} onPress={() => setStartDate(addDays(today, 1))} />
          <Chip label="Next Monday" selected={startDate === nextMonday(today)} onPress={() => setStartDate(nextMonday(today))} />
        </View>
        <Text className="mt-2 text-sm font-medium text-ink dark:text-white">Length</Text>
        <View className="flex-row flex-wrap gap-2">
          <Chip label="From my goals" selected={planDays === null} onPress={() => setPlanDays(null)} />
          {LENGTHS.map((days) => (
            <Chip key={days} label={planLengthLabel(days)} selected={planDays === days} onPress={() => setPlanDays(days)} />
          ))}
        </View>
        <Text className="text-xs leading-5 text-ink-muted">“From my goals” uses the timeframe you mention for each goal, or 4 weeks when you don&apos;t.</Text>
        <Button title="Done" onPress={() => setOptionsOpen(false)} />
      </Sheet>

      <Sheet visible={editing !== null} title="Edit goal" onClose={() => setEditingKey(null)} showCancel={false}>
        {editing ? (
          <GoalForm
            key={editing.key}
            categories={categories}
            initial={editing.input}
            defaultReminderMinutes={settings.defaultReminderMinutes}
            remindByDefault={settings.notificationsEnabled}
            submitLabel="Save changes"
            onSubmit={(input) => {
              setDrafts((current) => current?.map((goal) => (goal.key === editing.key ? { ...goal, input } : goal)) ?? null);
              setEditingKey(null);
            }}
            deleteLabel="Remove goal"
            onDelete={() => removeDraft(editing)}
          />
        ) : null}
      </Sheet>
    </View>
  );
}

function DraftCard({ goal, categoryName, categoryColor, onEdit, onDelete }: {
  goal: GoalPlanInput;
  categoryName: string | null;
  categoryColor: string | null;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const theme = useTheme();
  const { schedule } = goal;
  return (
    <Animated.View layout={LinearTransition.duration(200)} className="mt-3 rounded-3xl border border-line bg-card dark:border-line-dark dark:bg-card-dark">
      <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${goal.title}`} onPress={onEdit} className="flex-row items-start gap-3 p-4 active:opacity-80">
        <View className="h-10 w-10 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark">
          <Target size={18} color={categoryColor ?? theme.accent} />
        </View>
        <View className="flex-1">
          <Text className="text-base font-semibold leading-5 text-ink dark:text-white" numberOfLines={2}>{goal.title || 'Untitled goal'}</Text>
          <Text className="mt-1 text-[13px] text-ink dark:text-white">{describeSchedule(schedule)}</Text>
          <View className="mt-1.5 flex-row flex-wrap items-center gap-x-3 gap-y-1">
            {schedule.repeatType !== 'none' ? (
              <Text className="text-xs text-ink-muted">
                {formatShortDate(schedule.startDate)} – {schedule.untilDate ? formatShortDate(schedule.untilDate) : 'no end'}
              </Text>
            ) : null}
            {categoryName ? (
              <View className="flex-row items-center gap-1">
                <View className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: categoryColor ?? theme.accent }} />
                <Text className="text-xs text-ink-muted">{categoryName}</Text>
              </View>
            ) : null}
            {goal.reminderMinutes !== null ? (
              <View className="flex-row items-center gap-1">
                <Bell size={11} color={theme.muted} />
                <Text className="text-xs text-ink-muted">{goal.reminderMinutes === 0 ? 'On time' : `${goal.reminderMinutes} min before`}</Text>
              </View>
            ) : null}
          </View>
        </View>
        <CardAction label={`Edit ${goal.title}`} onPress={onEdit}><PenLine size={17} color={theme.muted} /></CardAction>
        <CardAction label={`Delete ${goal.title}`} onPress={onDelete}><Trash2 size={17} color={palette.danger} /></CardAction>
      </Pressable>
    </Animated.View>
  );
}

function CardAction({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={onPress} className="h-9 w-9 items-center justify-center rounded-full active:bg-line/60 dark:active:bg-line-dark">
      {children}
    </Pressable>
  );
}
