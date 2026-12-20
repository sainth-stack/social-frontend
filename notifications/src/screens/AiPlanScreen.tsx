import { useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Switch, Text, TextInput, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';

import { Sparkles } from '@/components/icons';
import { Button, Card, Chip, Feedback, Header, TextField } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { PRIORITIES, WEEKDAYS } from '@/constants/planner';
import { usePlanner } from '@/contexts/PlannerContext';
import type { PlanTaskDraft } from '@/database/goals';
import { requestAiPlan } from '@/services/AiPlanner';
import type { TaskPriority } from '@/types';
import { addDays, combineDateAndTime, formatShortDate, toDateKey, toTimeKey, weekdayOf } from '@/utils/date';
import { useTheme } from '@/theme/tokens';

const EXAMPLES = [
  'Get ready for a 10K run in 6 weeks, 3 runs a week before work',
  'Learn basic Spanish: 30 minutes every weekday evening',
  'Finish my portfolio website in 2 weeks',
  'Build a morning routine: meditate, stretch and plan my day',
];

const HORIZONS = [
  { days: 7, label: '1 week' },
  { days: 14, label: '2 weeks' },
  { days: 28, label: '4 weeks' },
  { days: 56, label: '8 weeks' },
  { days: 84, label: '12 weeks' },
];

const REMINDERS: { value: number | null; label: string }[] = [
  { value: null, label: 'No reminders' },
  { value: 0, label: 'At start time' },
  { value: 15, label: '15 min before' },
];

interface DraftTask extends PlanTaskDraft {
  key: string;
  include: boolean;
}

function nextMonday(from: string): string {
  const weekday = weekdayOf(from);
  return addDays(from, weekday === 1 ? 7 : (8 - weekday) % 7 || 7);
}

function repeatLabel(task: DraftTask): string {
  const until = task.untilDate ? ` until ${formatShortDate(task.untilDate)}` : '';
  switch (task.repeatType) {
    case 'daily': return `Every day${until}`;
    case 'weekdays': return `Weekdays${until}`;
    case 'weekends': return `Weekends${until}`;
    case 'weekly':
    case 'custom': {
      const days = task.repeatDays.map((day) => WEEKDAYS[day]?.short).filter(Boolean).join(', ');
      return `Every ${days || 'week'}${until}`;
    }
    default: return 'Once';
  }
}

export function AiPlanScreen() {
  const theme = useTheme();
  const { categories, tasks, settings, savePlan } = usePlanner();
  const today = toDateKey(new Date());
  const [prompt, setPrompt] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [horizon, setHorizon] = useState(14);
  const [reminder, setReminder] = useState<number | null>(settings.defaultReminderMinutes > 0 ? 15 : 0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalDescription, setGoalDescription] = useState('');
  const [goalTarget, setGoalTarget] = useState<string | null>(null);
  const [goalCategoryId, setGoalCategoryId] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<DraftTask[] | null>(null);
  const [picker, setPicker] = useState<{ key: string; mode: 'date' | 'time' } | null>(null);

  const categoryByName = useMemo(() => new Map(categories.map((category) => [category.name.toLowerCase(), category.id])), [categories]);
  const included = drafts?.filter((task) => task.include) ?? [];

  const generate = async () => {
    if (prompt.trim().length < 3) {
      setError('Describe what you want to plan in a few words.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const end = addDays(startDate, horizon - 1);
      const plan = await requestAiPlan({
        prompt: prompt.trim(),
        startDate,
        horizonDays: horizon,
        dayStart: settings.startOfDay,
        dayEnd: settings.endOfDay,
        categories: categories.map((category) => category.name),
        busySlots: tasks
          .filter((task) => task.status === 'pending' && task.scheduledDate >= startDate && task.scheduledDate <= end)
          .map((task) => ({ date: task.scheduledDate, startTime: task.startTime, endTime: task.endTime })),
      });
      setSummary(plan.summary);
      setDraftId(Crypto.randomUUID());
      setWarnings(plan.warnings);
      setGoalTitle(plan.goal.title);
      setGoalDescription(plan.goal.description ?? '');
      setGoalTarget(plan.goal.targetDate);
      setGoalCategoryId(plan.goal.category ? categoryByName.get(plan.goal.category.toLowerCase()) ?? null : null);
      setDrafts(plan.tasks.map((task, index) => ({
        key: `${index}-${task.date}-${task.startTime}`,
        include: true,
        title: task.title,
        description: task.description,
        date: task.date,
        startTime: task.startTime,
        endTime: task.endTime,
        priority: task.priority,
        repeatType: task.repeatType,
        repeatDays: task.repeatDays,
        untilDate: task.untilDate,
        categoryId: task.category ? categoryByName.get(task.category.toLowerCase()) ?? null : null,
      })));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The AI planner could not create a plan. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const updateDraft = (key: string, patch: Partial<DraftTask>) => {
    setDrafts((current) => current?.map((task) => (task.key === key ? { ...task, ...patch } : task)) ?? null);
  };

  const save = async () => {
    if (saving) return;
    if (!goalTitle.trim()) {
      setError('Give the goal a title.');
      return;
    }
    if (included.length === 0) {
      setError('Keep at least one task in the plan.');
      return;
    }
    if (included.some((task) => !task.title.trim())) {
      setError('Every task needs a title.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const goal = await savePlan({
        draftId: draftId ?? undefined,
        goal: { title: goalTitle.trim(), description: goalDescription.trim() || null, categoryId: goalCategoryId, targetDate: goalTarget },
        tasks: included.map((task) => ({
          ...task,
          title: task.title.trim(),
          endTime: task.endTime && task.endTime > task.startTime ? task.endTime : null,
          untilDate: task.untilDate && task.untilDate >= task.date ? task.untilDate : null,
        })),
        reminderMinutes: reminder,
      });
      router.replace(`/goals/${goal.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the plan.');
      setSaving(false);
    }
  };

  const pickerTask = picker ? drafts?.find((task) => task.key === picker.key) : null;

  return (
    <Screen>
      <Header
        eyebrow="AI planner"
        title={drafts ? 'Review your plan' : 'What do you want to achieve?'}
        subtitle={drafts ? 'Edit anything below. Nothing is saved until you confirm.' : 'Describe a goal, habit or project. AI drafts a goal with scheduled tasks around your existing plans.'}
        right={<Button title="Close" variant="secondary" onPress={() => router.back()} />}
      />
      {error ? <Feedback message={error} error /> : null}
      {drafts && warnings.length > 0 ? <Feedback message={`Some suggested tasks were left out to protect your schedule:\n${warnings.join('\n')}`} /> : null}

      {!drafts ? (
        <View className="gap-4">
          <TextInput
            accessibilityLabel="Describe your plan"
            value={prompt}
            onChangeText={setPrompt}
            placeholder="e.g. Prepare for my driving test in 3 weeks, practice 4 evenings a week"
            placeholderTextColor={theme.muted}
            multiline
            maxLength={2000}
            editable={!loading}
            className="min-h-[120px] rounded-2xl border border-line bg-card px-4 py-3 text-base text-ink dark:border-line-dark dark:bg-card-dark dark:text-white"
          />
          <View className="flex-row flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <Pressable key={example} accessibilityRole="button" onPress={() => setPrompt(example)} className="rounded-2xl border border-line px-3 py-2 dark:border-line-dark">
                <Text className="text-xs text-ink-muted">{example}</Text>
              </Pressable>
            ))}
          </View>
          <Option label="Start">
            <Chip label="Today" selected={startDate === today} onPress={() => setStartDate(today)} />
            <Chip label="Tomorrow" selected={startDate === addDays(today, 1)} onPress={() => setStartDate(addDays(today, 1))} />
            <Chip label="Next Monday" selected={startDate === nextMonday(today)} onPress={() => setStartDate(nextMonday(today))} />
          </Option>
          <Option label="Plan length">
            {HORIZONS.map((item) => <Chip key={item.days} label={item.label} selected={horizon === item.days} onPress={() => setHorizon(item.days)} />)}
          </Option>
          <Option label="Reminders">
            {REMINDERS.map((item) => <Chip key={String(item.value)} label={item.label} selected={reminder === item.value} onPress={() => setReminder(item.value)} />)}
          </Option>
          {loading ? (
            <Card>
              <View className="flex-row items-center gap-3">
                <ActivityIndicator color={theme.accent} />
                <Text className="flex-1 text-sm text-ink dark:text-white">Drafting your plan. This usually takes 5–20 seconds.</Text>
              </View>
            </Card>
          ) : (
            <Pressable accessibilityRole="button" onPress={() => void generate()} className="min-h-12 flex-row items-center justify-center gap-2 rounded-2xl bg-accent px-5 py-3 active:opacity-80">
              <Sparkles size={18} color="#FFFFFF" />
              <Text className="text-base font-semibold text-white">Create plan</Text>
            </Pressable>
          )}
        </View>
      ) : (
        <View className="gap-4">
          {summary ? <Card><Text className="text-sm leading-6 text-ink dark:text-white">{summary}</Text></Card> : null}
          <Card>
            <View className="gap-4">
              <TextField label="Goal" value={goalTitle} onChangeText={setGoalTitle} maxLength={200} />
              <TextField label="Description" value={goalDescription} onChangeText={setGoalDescription} multiline maxLength={2000} />
              <Text className="text-sm text-ink-muted">Target date: {goalTarget ? formatShortDate(goalTarget) : 'none'}</Text>
              <Option label="Category">
                <Chip label="None" selected={goalCategoryId === null} onPress={() => setGoalCategoryId(null)} />
                {categories.map((category) => (
                  <Chip key={category.id} label={category.name} selected={goalCategoryId === category.id} onPress={() => setGoalCategoryId(category.id)} />
                ))}
              </Option>
            </View>
          </Card>

          <Text className="text-base font-semibold text-ink dark:text-white">Tasks ({included.length} of {drafts.length} kept)</Text>
          {drafts.map((task) => (
            <View key={task.key} className={`rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark ${task.include ? '' : 'opacity-50'}`}>
              <View className="flex-row items-center gap-3">
                <TextInput
                  accessibilityLabel="Task title"
                  value={task.title}
                  onChangeText={(value) => updateDraft(task.key, { title: value })}
                  maxLength={200}
                  className="flex-1 text-base font-semibold text-ink dark:text-white"
                />
                <Switch accessibilityLabel={`Keep ${task.title}`} value={task.include} onValueChange={(value) => updateDraft(task.key, { include: value })} />
              </View>
              {task.description ? <Text className="mt-1 text-xs leading-5 text-ink-muted">{task.description}</Text> : null}
              <View className="mt-3 flex-row flex-wrap items-center gap-2">
                <Pill label={formatShortDate(task.date)} onPress={() => setPicker({ key: task.key, mode: 'date' })} />
                <Pill label={`${task.startTime}${task.endTime ? `–${task.endTime}` : ''}`} onPress={() => setPicker({ key: task.key, mode: 'time' })} />
                <Pill
                  label={PRIORITIES.find((item) => item.value === task.priority)?.label ?? 'Medium'}
                  onPress={() => {
                    const order: TaskPriority[] = ['low', 'medium', 'high'];
                    updateDraft(task.key, { priority: order[(order.indexOf(task.priority) + 1) % order.length] });
                  }}
                />
                <Text className="text-xs text-ink-muted">{repeatLabel(task)}</Text>
              </View>
            </View>
          ))}

          <Button title={`Save goal and ${included.length} task${included.length === 1 ? '' : 's'}`} loading={saving} onPress={() => void save()} />
          <Button title="Change request" variant="secondary" disabled={saving} onPress={() => { setDrafts(null); setSummary(null); }} />
        </View>
      )}

      {picker && pickerTask ? (
        <DateTimePicker
          value={combineDateAndTime(pickerTask.date, pickerTask.startTime)}
          mode={picker.mode}
          minimumDate={picker.mode === 'date' ? new Date() : undefined}
          onChange={(_event, value) => {
            const key = picker.key;
            setPicker(null);
            if (!value) return;
            if (picker.mode === 'date') {
              const date = toDateKey(value);
              updateDraft(key, {
                date,
                repeatDays: pickerTask.repeatType === 'weekly' && pickerTask.repeatDays.length <= 1 ? [weekdayOf(date)] : pickerTask.repeatDays,
              });
            } else {
              const start = toTimeKey(value);
              const duration = pickerTask.endTime
                ? combineDateAndTime(pickerTask.date, pickerTask.endTime).getTime() - combineDateAndTime(pickerTask.date, pickerTask.startTime).getTime()
                : 0;
              const end = duration > 0 ? toTimeKey(new Date(value.getTime() + duration)) : null;
              updateDraft(key, { startTime: start, endTime: end && end > start ? end : null });
            }
          }}
        />
      ) : null}
    </Screen>
  );
}

function Option({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View>
      <Text className="mb-2 text-sm font-medium text-ink dark:text-white">{label}</Text>
      <View className="flex-row flex-wrap gap-2">{children}</View>
    </View>
  );
}

function Pill({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="min-h-9 justify-center rounded-full bg-accent-soft px-3 dark:bg-canvas-dark">
      <Text className="text-xs font-medium text-accent dark:text-accent-dark">{label}</Text>
    </Pressable>
  );
}
