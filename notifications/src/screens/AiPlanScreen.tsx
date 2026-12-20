import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Switch, Text, TextInput, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChevronRight, Sparkles, X } from '@/components/icons';
import { Button, Chip, Feedback, Sheet, TextField } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { PRIORITIES } from '@/constants/planner';
import { usePlanner } from '@/contexts/PlannerContext';
import type { PlanTaskDraft } from '@/database/goals';
import { requestAiPlan } from '@/services/AiPlanner';
import { useTheme } from '@/theme/tokens';
import { addDays, combineDateAndTime, formatShortDate, toDateKey, toTimeKey, weekdayOf } from '@/utils/date';
import { DEFAULT_PLAN_DAYS, detectPlanDays, planLengthLabel, scheduleLabel, timeLabel } from '@/utils/planPrompt';

const IDEAS = [
  { label: 'Run a 10K', prompt: 'Run a 10K in 8 weeks, 3 runs a week before work' },
  { label: 'Learn Spanish', prompt: 'Learn basic Spanish, 30 minutes every weekday evening for 4 weeks' },
  { label: 'Morning routine', prompt: 'Build a morning routine for 2 weeks: meditate, stretch and plan my day' },
  { label: 'Ship a project', prompt: 'Finish my portfolio website in 3 weeks' },
  { label: 'Read more', prompt: 'Read 20 pages every night for a month' },
];
const LENGTHS = [7, 14, 28, 56, 84];
const LOADING_STEPS = ['Reading your goal…', 'Finding free time in your week…', 'Building your schedule…'];
const PRIORITY_DOT: Record<string, string> = { high: '#D14343', medium: '#3D5AFE', low: '#9AA0A6' };

interface DraftTask extends PlanTaskDraft {
  key: string;
  include: boolean;
}

function nextMonday(from: string): string {
  const weekday = weekdayOf(from);
  return addDays(from, weekday === 1 ? 7 : (8 - weekday) % 7 || 7);
}

export function AiPlanScreen() {
  const theme = useTheme();
  const { categories, tasks, settings, savePlan } = usePlanner();
  const today = toDateKey(new Date());

  const [prompt, setPrompt] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [chosenDays, setChosenDays] = useState<number | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [draftId, setDraftId] = useState<string | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalDescription, setGoalDescription] = useState<string | null>(null);
  const [goalTarget, setGoalTarget] = useState<string | null>(null);
  const [goalCategoryId, setGoalCategoryId] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<DraftTask[] | null>(null);
  const [remind, setRemind] = useState(settings.notificationsEnabled);
  const [saving, setSaving] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [picker, setPicker] = useState<'date' | 'time' | null>(null);

  const planDays = chosenDays ?? detectPlanDays(prompt) ?? DEFAULT_PLAN_DAYS;
  const categoryByName = useMemo(() => new Map(categories.map((category) => [category.name.toLowerCase(), category.id])), [categories]);
  const kept = drafts?.filter((task) => task.include) ?? [];
  const removed = (drafts?.length ?? 0) - kept.length;
  const editing = drafts?.find((task) => task.key === editingKey) ?? null;
  const category = categories.find((item) => item.id === goalCategoryId) ?? null;
  const startLabel = startDate === today ? 'Today' : startDate === addDays(today, 1) ? 'Tomorrow' : formatShortDate(startDate);

  useEffect(() => {
    if (!loading) return;
    const timer = setInterval(() => setLoadingStep((step) => Math.min(step + 1, LOADING_STEPS.length - 1)), 3500);
    return () => clearInterval(timer);
  }, [loading]);

  const generate = async () => {
    if (prompt.trim().length < 3 || loading) return;
    setLoadingStep(0);
    setLoading(true);
    setError(null);
    try {
      const end = addDays(startDate, planDays - 1);
      const plan = await requestAiPlan({
        prompt: prompt.trim(),
        startDate,
        horizonDays: planDays,
        dayStart: settings.startOfDay,
        dayEnd: settings.endOfDay,
        categories: categories.map((item) => item.name),
        busySlots: tasks
          .filter((task) => task.status === 'pending' && task.scheduledDate >= startDate && task.scheduledDate <= end)
          .map((task) => ({ date: task.scheduledDate, startTime: task.startTime, endTime: task.endTime })),
      });
      setDraftId(Crypto.randomUUID());
      setSkipped(plan.warnings.length);
      setGoalTitle(plan.goal.title);
      setGoalDescription(plan.goal.description);
      setGoalTarget(plan.goal.targetDate ?? end);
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
      setError(err instanceof Error ? err.message : 'Could not create a plan. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const updateDraft = (key: string, patch: Partial<DraftTask>) => {
    setDrafts((current) => current?.map((task) => (task.key === key ? { ...task, ...patch } : task)) ?? null);
  };

  const startOver = () => {
    setDrafts(null);
    setError(null);
  };

  const save = async () => {
    if (saving) return;
    if (!goalTitle.trim()) return setError('Give your goal a name.');
    if (kept.length === 0) return setError('Keep at least one task.');
    if (kept.some((task) => !task.title.trim())) return setError('Every task needs a name.');
    setSaving(true);
    setError(null);
    try {
      const goal = await savePlan({
        draftId: draftId ?? undefined,
        goal: { title: goalTitle.trim(), description: goalDescription?.trim() || null, categoryId: goalCategoryId, targetDate: goalTarget },
        tasks: kept.map((task) => ({
          ...task,
          title: task.title.trim(),
          categoryId: goalCategoryId ?? task.categoryId,
          endTime: task.endTime && task.endTime > task.startTime ? task.endTime : null,
          untilDate: task.untilDate && task.untilDate >= task.date ? task.untilDate : null,
        })),
        reminderMinutes: remind ? settings.defaultReminderMinutes : null,
      });
      router.replace(`/goals/${goal.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the plan.');
      setSaving(false);
    }
  };

  const closeButton = (
    <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => router.back()} className="min-h-11 min-w-11 items-center justify-center rounded-full bg-card dark:bg-card-dark">
      <X size={20} color={theme.text} />
    </Pressable>
  );

  if (loading) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-canvas px-8 dark:bg-canvas-dark">
        <View className="h-16 w-16 items-center justify-center rounded-full bg-accent-soft dark:bg-card-dark">
          <Sparkles size={28} color={theme.accent} />
        </View>
        <Text className="mt-6 text-center text-xl font-semibold text-ink dark:text-white">{LOADING_STEPS[loadingStep]}</Text>
        <Text className="mt-2 text-center text-sm text-ink-muted" numberOfLines={2}>“{prompt.trim()}”</Text>
        <ActivityIndicator style={{ marginTop: 24 }} color={theme.accent} />
      </SafeAreaView>
    );
  }

  if (!drafts) {
    return (
      <View className="flex-1 bg-canvas dark:bg-canvas-dark">
        <Screen>
          <View className="mt-3 flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <Sparkles size={18} color={theme.accent} />
              <Text className="text-sm font-semibold text-accent dark:text-accent-dark">Plan with AI</Text>
            </View>
            {closeButton}
          </View>
          <Text accessibilityRole="header" className="mt-4 text-3xl font-bold tracking-tight text-ink dark:text-white">What&apos;s your goal?</Text>

          <TextInput
            accessibilityLabel="Describe your goal"
            value={prompt}
            onChangeText={setPrompt}
            placeholder="e.g. Run a 10K in 8 weeks"
            placeholderTextColor={theme.muted}
            multiline
            autoFocus
            maxLength={500}
            textAlignVertical="top"
            className="mt-5 min-h-[110px] rounded-3xl border border-line bg-card px-4 py-4 text-lg text-ink dark:border-line-dark dark:bg-card-dark dark:text-white"
          />
          {error ? <Feedback message={error} error /> : null}

          <View className="mt-4 flex-row flex-wrap gap-2">
            {IDEAS.map((idea) => (
              <Pressable
                key={idea.label}
                accessibilityRole="button"
                accessibilityLabel={`Use idea: ${idea.prompt}`}
                onPress={() => setPrompt(idea.prompt)}
                className="rounded-full border border-line bg-card px-4 py-2 active:opacity-70 dark:border-line-dark dark:bg-card-dark">
                <Text className="text-sm text-ink dark:text-white">{idea.label}</Text>
              </Pressable>
            ))}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Starts ${startLabel}, ${planLengthLabel(planDays)}. Change`}
            onPress={() => setOptionsOpen(true)}
            className="mt-6 flex-row items-center justify-between rounded-2xl border border-line px-4 py-3 dark:border-line-dark">
            <Text className="text-sm text-ink dark:text-white">
              Starts <Text className="font-semibold">{startLabel}</Text> · <Text className="font-semibold">{planLengthLabel(planDays)}</Text>
            </Text>
            <ChevronRight size={18} color={theme.muted} />
          </Pressable>
        </Screen>

        <Footer>
          <Button title="Create my plan" disabled={prompt.trim().length < 3} onPress={() => void generate()} />
        </Footer>

        <Sheet visible={optionsOpen} title="Plan options" onClose={() => setOptionsOpen(false)}>
          <Text className="text-sm font-medium text-ink dark:text-white">Start</Text>
          <View className="flex-row flex-wrap gap-2">
            <Chip label="Today" selected={startDate === today} onPress={() => setStartDate(today)} />
            <Chip label="Tomorrow" selected={startDate === addDays(today, 1)} onPress={() => setStartDate(addDays(today, 1))} />
            <Chip label="Next Monday" selected={startDate === nextMonday(today)} onPress={() => setStartDate(nextMonday(today))} />
          </View>
          <Text className="mt-2 text-sm font-medium text-ink dark:text-white">Length</Text>
          <View className="flex-row flex-wrap gap-2">
            {LENGTHS.map((days) => (
              <Chip key={days} label={planLengthLabel(days)} selected={planDays === days} onPress={() => setChosenDays(days)} />
            ))}
          </View>
          <Button title="Done" onPress={() => setOptionsOpen(false)} />
        </Sheet>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-canvas dark:bg-canvas-dark">
      <Screen>
        <View className="mt-3 flex-row items-center justify-between">
          <Text className="text-sm font-semibold text-accent dark:text-accent-dark">Your plan</Text>
          {closeButton}
        </View>

        <TextInput
          accessibilityLabel="Goal name"
          value={goalTitle}
          onChangeText={setGoalTitle}
          maxLength={200}
          multiline
          className="mt-3 p-0 text-3xl font-bold tracking-tight text-ink dark:text-white"
        />
        <View className="mt-2 flex-row flex-wrap items-center gap-2">
          <Text className="text-sm text-ink-muted">
            {formatShortDate(startDate)}{goalTarget ? ` – ${formatShortDate(goalTarget)}` : ''} · {kept.length} task{kept.length === 1 ? '' : 's'}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Change category" onPress={() => setCategoryOpen(true)} className="flex-row items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 dark:bg-card-dark">
            {category ? <View className="h-2 w-2 rounded-full" style={{ backgroundColor: category.color }} /> : null}
            <Text className="text-xs font-medium text-accent dark:text-accent-dark">{category?.name ?? 'Add category'}</Text>
          </Pressable>
        </View>

        {error ? <Feedback message={error} error /> : null}

        <View className="mt-5 overflow-hidden rounded-3xl border border-line bg-card dark:border-line-dark dark:bg-card-dark">
          {kept.map((task, index) => (
            <Pressable
              key={task.key}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${task.title}`}
              onPress={() => setEditingKey(task.key)}
              className={`flex-row items-center gap-3 px-4 py-3.5 active:opacity-70 ${index > 0 ? 'border-t border-line dark:border-line-dark' : ''}`}>
              <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: PRIORITY_DOT[task.priority] }} />
              <View className="flex-1">
                <Text className="text-base font-medium text-ink dark:text-white" numberOfLines={2}>{task.title || 'Untitled task'}</Text>
                <Text className="mt-0.5 text-xs text-ink-muted">{scheduleLabel(task)} · {timeLabel(task.startTime, task.endTime)}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${task.title}`}
                hitSlop={8}
                onPress={() => updateDraft(task.key, { include: false })}
                className="min-h-9 min-w-9 items-center justify-center">
                <X size={16} color={theme.muted} />
              </Pressable>
            </Pressable>
          ))}
          {kept.length === 0 ? <Text className="px-4 py-5 text-center text-sm text-ink-muted">All tasks removed.</Text> : null}
        </View>

        {removed > 0 ? (
          <Pressable accessibilityRole="button" onPress={() => setDrafts((current) => current?.map((task) => ({ ...task, include: true })) ?? null)} className="mt-2 min-h-11 justify-center self-start">
            <Text className="text-sm text-accent dark:text-accent-dark">{removed} removed · Restore</Text>
          </Pressable>
        ) : null}
        {skipped > 0 ? <Text className="mt-2 text-xs text-ink-faint">{skipped} suggestion{skipped === 1 ? ' was' : 's were'} skipped to avoid clashes with your schedule.</Text> : null}

        <View className="mt-4 flex-row items-center justify-between rounded-2xl border border-line px-4 py-2 dark:border-line-dark">
          <Text className="text-sm text-ink dark:text-white">
            Remind me{remind && settings.defaultReminderMinutes > 0 ? ` ${settings.defaultReminderMinutes} min before` : remind ? ' at start time' : ''}
          </Text>
          <Switch accessibilityLabel="Reminders" value={remind} onValueChange={setRemind} />
        </View>
      </Screen>

      <Footer>
        <Button title="Add to my plan" loading={saving} disabled={kept.length === 0} onPress={() => void save()} />
        <Pressable accessibilityRole="button" disabled={saving} onPress={startOver} className="mt-1 min-h-11 items-center justify-center">
          <Text className="text-sm font-medium text-ink-muted">Start over</Text>
        </Pressable>
      </Footer>

      <Sheet visible={editing !== null} title="Edit task" onClose={() => { setEditingKey(null); setPicker(null); }}>
        {editing ? (
          <>
            <TextField label="Task" value={editing.title} onChangeText={(title) => updateDraft(editing.key, { title })} maxLength={200} />
            <View className="flex-row gap-2">
              <SheetField label={editing.repeatType === 'none' ? 'Date' : 'Starts'} value={formatShortDate(editing.date)} onPress={() => setPicker('date')} />
              <SheetField label="Time" value={timeLabel(editing.startTime, editing.endTime)} onPress={() => setPicker('time')} />
            </View>
            {editing.repeatType !== 'none' ? <Text className="text-xs text-ink-muted">Repeats: {scheduleLabel(editing)}{editing.untilDate ? ` until ${formatShortDate(editing.untilDate)}` : ''}</Text> : null}
            <View className="flex-row gap-2">
              {PRIORITIES.map((item) => (
                <Chip key={item.value} label={item.label} selected={editing.priority === item.value} onPress={() => updateDraft(editing.key, { priority: item.value })} />
              ))}
            </View>
            <Button title="Done" onPress={() => { setEditingKey(null); setPicker(null); }} />
            <Button title="Remove from plan" variant="danger" onPress={() => { updateDraft(editing.key, { include: false }); setEditingKey(null); }} />
            {picker ? (
              <DateTimePicker
                value={combineDateAndTime(editing.date, editing.startTime)}
                mode={picker}
                minimumDate={picker === 'date' ? new Date() : undefined}
                onChange={(_event, value) => {
                  const mode = picker;
                  setPicker(null);
                  if (!value) return;
                  if (mode === 'date') {
                    const date = toDateKey(value);
                    updateDraft(editing.key, {
                      date,
                      repeatDays: editing.repeatType === 'weekly' && editing.repeatDays.length <= 1 ? [weekdayOf(date)] : editing.repeatDays,
                    });
                    return;
                  }
                  const start = toTimeKey(value);
                  const duration = editing.endTime
                    ? combineDateAndTime(editing.date, editing.endTime).getTime() - combineDateAndTime(editing.date, editing.startTime).getTime()
                    : 0;
                  const end = duration > 0 ? toTimeKey(new Date(value.getTime() + duration)) : null;
                  updateDraft(editing.key, { startTime: start, endTime: end && end > start ? end : null });
                }}
              />
            ) : null}
          </>
        ) : null}
      </Sheet>

      <Sheet visible={categoryOpen} title="Category" onClose={() => setCategoryOpen(false)}>
        <View className="flex-row flex-wrap gap-2">
          <Chip label="None" selected={goalCategoryId === null} onPress={() => { setGoalCategoryId(null); setCategoryOpen(false); }} />
          {categories.map((item) => (
            <Chip key={item.id} label={item.name} selected={goalCategoryId === item.id} onPress={() => { setGoalCategoryId(item.id); setCategoryOpen(false); }} />
          ))}
        </View>
      </Sheet>
    </View>
  );
}

function Footer({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView edges={['bottom']} className="border-t border-line bg-canvas px-5 pt-3 dark:border-line-dark dark:bg-canvas-dark">
      <View className="pb-2">{children}</View>
    </SafeAreaView>
  );
}

function SheetField({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={onPress} className="flex-1 rounded-2xl border border-line px-4 py-3 dark:border-line-dark">
      <Text className="text-xs text-ink-muted">{label}</Text>
      <Text className="mt-1 text-base font-medium text-ink dark:text-white">{value}</Text>
    </Pressable>
  );
}
