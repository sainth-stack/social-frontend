import { useState, type ReactNode } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';

import { Button, Chip, TextField } from '@/components/ui/Controls';
import { REMINDER_OPTIONS, WEEKDAYS } from '@/constants/planner';
import { usePlanner } from '@/contexts/PlannerContext';
import { palette, useTheme } from '@/theme/tokens';
import type { Category, GoalPlanInput, RepeatType } from '@/types';
import { addDays, combineDateAndTime, formatShortDate, formatTimeLabel, minutesFromTime, nextStartSlot, toDateKey, toTimeKey, weekdayOf } from '@/utils/date';
import { describeSchedule, timeLabel } from '@/utils/planPrompt';
import { ANYTIME_REMINDER_HOURS } from '@/utils/reminders';

type Frequency = 'none' | 'daily' | 'weekdays' | 'weekends' | 'custom';
type Picker = 'date' | 'start' | 'end' | 'until' | null;

const FREQUENCIES: { value: Frequency; label: string }[] = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekends', label: 'Weekends' },
  { value: 'custom', label: 'Pick days' },
  { value: 'none', label: 'Once' },
];
const RUNS = [
  { label: '2 weeks', days: 14 },
  { label: '1 month', days: 30 },
  { label: '3 months', days: 90 },
];

interface GoalFormProps {
  categories: Category[];
  initial?: GoalPlanInput | null;
  initialDate?: string;
  defaultReminderMinutes: number;
  remindByDefault: boolean;
  /** Older goals can run several schedules; only their details are editable. */
  scheduleLocked?: boolean;
  submitLabel: string;
  onSubmit: (input: GoalPlanInput) => Promise<void> | void;
  deleteLabel?: string;
  onDelete?: () => void;
}

/** A goal is what the user tracks: what it is, when it happens, until when, and a reminder. */
export function GoalForm({
  categories, initial, initialDate, defaultReminderMinutes, remindByDefault, scheduleLocked = false, submitLabel, onSubmit, deleteLabel = 'Delete goal', onDelete,
}: GoalFormProps) {
  const theme = useTheme();
  const { settings } = usePlanner();
  const [slot] = useState(() => nextStartSlot(initialDate));
  const today = toDateKey(new Date());
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [categoryId, setCategoryId] = useState<number | null>(initial?.categoryId ?? null);
  const [frequency, setFrequency] = useState<Frequency>(initial ? (initial.schedule.repeatType === 'weekly' ? 'custom' : initial.schedule.repeatType) : 'daily');
  const [days, setDays] = useState<number[]>(initial?.schedule.repeatDays ?? [weekdayOf(slot.date)]);
  const [startDate, setStartDate] = useState(initial?.schedule.startDate ?? slot.date);
  const [anytime, setAnytime] = useState(initial?.schedule.anytime ?? false);
  const [startTime, setStartTime] = useState(initial && !initial.schedule.anytime ? initial.schedule.startTime : slot.time);
  const [endTime, setEndTime] = useState<string | null>(initial && !initial.schedule.anytime ? initial.schedule.endTime : null);
  const [untilDate, setUntilDate] = useState<string | null>(initial ? initial.schedule.untilDate : addDays(slot.date, 29));
  const [reminderMinutes, setReminderMinutes] = useState<number | null>(initial ? initial.reminderMinutes : remindByDefault ? defaultReminderMinutes : null);
  const [lastReminder, setLastReminder] = useState(initial?.reminderMinutes ?? defaultReminderMinutes);
  const [picker, setPicker] = useState<Picker>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const repeatType: RepeatType = frequency;
  const repeating = frequency !== 'none';
  const firstDate = startDate < today && !initial ? today : startDate;

  const build = (): GoalPlanInput => ({
    title: title.trim(),
    description: description.trim() || null,
    categoryId,
    reminderMinutes,
    schedule: {
      startDate: firstDate,
      anytime,
      startTime: anytime ? '00:00' : startTime,
      endTime: anytime ? null : endTime,
      repeatType,
      repeatDays: frequency === 'custom' ? [...days].sort((a, b) => a - b) : [],
      untilDate: repeating ? untilDate : null,
    },
  });

  const submit = async () => {
    if (saving) return;
    const input = build();
    if (!input.title) return setError('Give your goal a short name.');
    if (!scheduleLocked) {
      if (frequency === 'custom' && days.length === 0) return setError('Pick at least one day.');
      if (repeating && untilDate && untilDate < firstDate) return setError('The end date must be after the start date.');
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(input);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the goal.');
    } finally {
      setSaving(false);
    }
  };

  const setStart = (value: string) => {
    if (endTime) {
      const duration = minutesFromTime(endTime) - minutesFromTime(startTime);
      const end = toTimeKey(new Date(combineDateAndTime(firstDate, value).getTime() + Math.max(duration, 0) * 60_000));
      setEndTime(duration > 0 && end > value ? end : null);
    }
    setStartTime(value);
  };

  const pickerValue = picker === 'until'
    ? combineDateAndTime(untilDate ?? addDays(firstDate, 29), '00:00')
    : picker === 'date' ? combineDateAndTime(firstDate, '00:00')
      : combineDateAndTime(firstDate, picker === 'end' ? endTime ?? startTime : startTime);

  return (
    <View className="gap-5">
      <TextField label="Goal" value={title} onChangeText={setTitle} placeholder="e.g. Read 20 pages" maxLength={120} returnKeyType="done" />
      <TextField label="Why it matters (optional)" value={description} onChangeText={setDescription} placeholder="What does success look like?" multiline maxLength={1000} />

      {scheduleLocked ? (
        <Text className="text-sm leading-5 text-ink-muted">This goal has several schedules from an older version. Move single days from the goal page.</Text>
      ) : (
        <>
          <Field label="How often">
            <View className="flex-row flex-wrap gap-2">
              {FREQUENCIES.map((item) => <Chip small key={item.value} label={item.label} selected={frequency === item.value} onPress={() => setFrequency(item.value)} />)}
            </View>
            {frequency === 'custom' ? (
              <View className="mt-3 flex-row justify-between">
                {WEEKDAYS.map((day) => {
                  const selected = days.includes(day.value);
                  return (
                    <Pressable key={day.value} accessibilityRole="checkbox" accessibilityLabel={day.label} accessibilityState={{ checked: selected }}
                      onPress={() => setDays((current) => (selected ? current.filter((value) => value !== day.value) : [...current, day.value]))}
                      className={`h-10 w-10 items-center justify-center rounded-full border ${selected ? 'border-accent bg-accent' : 'border-line bg-card dark:border-line-dark dark:bg-card-dark'}`}>
                      <Text className={`text-[13px] font-semibold ${selected ? 'text-white' : 'text-ink dark:text-white'}`}>{day.short.slice(0, 2)}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </Field>

          <Field label="When in the day">
            <View className="flex-row flex-wrap gap-2">
              <Chip small label="At a set time" selected={!anytime} onPress={() => setAnytime(false)} />
              <Chip small label="Any time of day" selected={anytime} onPress={() => setAnytime(true)} />
            </View>
          </Field>

          <View className="flex-row gap-2">
            <PickerField label={repeating ? 'Starts' : 'Date'} value={firstDate === today ? 'Today' : formatShortDate(firstDate)} onPress={() => setPicker('date')} />
            {anytime ? null : <PickerField label="Time" value={timeLabel(startTime, endTime)} onPress={() => setPicker('start')} />}
          </View>
          {anytime ? null : (
            <View className="-mt-2 flex-row flex-wrap items-center gap-x-4 gap-y-1">
              <Pressable accessibilityRole="button" onPress={() => setPicker('end')} hitSlop={8}>
                <Text className="text-sm font-medium text-accent dark:text-accent-dark">{endTime ? 'Change end time' : 'Add end time'}</Text>
              </Pressable>
              {endTime ? (
                <Pressable accessibilityRole="button" onPress={() => setEndTime(null)} hitSlop={8}>
                  <Text className="text-sm font-medium text-ink-muted">Remove end time</Text>
                </Pressable>
              ) : null}
            </View>
          )}

          {repeating ? (
            <Field label="Keep going until">
              <View className="flex-row flex-wrap gap-2">
                {RUNS.map((run) => {
                  const value = addDays(firstDate, run.days - 1);
                  return <Chip small key={run.days} label={run.label} selected={untilDate === value} onPress={() => setUntilDate(value)} />;
                })}
                <Chip small label="No end" selected={untilDate === null} onPress={() => setUntilDate(null)} />
                <Chip small label={untilDate && !RUNS.some((run) => addDays(firstDate, run.days - 1) === untilDate) ? formatShortDate(untilDate) : 'Pick date'}
                  selected={Boolean(untilDate) && !RUNS.some((run) => addDays(firstDate, run.days - 1) === untilDate)} onPress={() => setPicker('until')} />
              </View>
            </Field>
          ) : null}

          <View className="rounded-2xl bg-accent-soft px-4 py-3 dark:bg-canvas-dark">
            <Text className="text-sm text-ink dark:text-white">
              {describeSchedule(build().schedule)}
              {repeating ? (untilDate ? ` · until ${formatShortDate(untilDate)}` : ' · no end date') : ''}
            </Text>
          </View>
        </>
      )}

      {categories.length > 0 ? (
        <Field label="Category">
          <View className="flex-row flex-wrap gap-2">
            <Chip small label="None" selected={categoryId === null} onPress={() => setCategoryId(null)} />
            {categories.map((item) => <Chip small key={item.id} label={item.name} dot={item.color} selected={categoryId === item.id} onPress={() => setCategoryId(item.id)} />)}
          </View>
        </Field>
      ) : null}

      {scheduleLocked ? null : (
        <View>
          <View className="flex-row items-center justify-between rounded-2xl border border-line bg-card px-4 py-3 dark:border-line-dark dark:bg-card-dark">
            <View className="mr-3 flex-1">
              <Text className="text-base font-medium text-ink dark:text-white">Reminder</Text>
              <Text className="text-sm text-ink-muted">
                {anytime
                  ? `Every ${ANYTIME_REMINDER_HOURS} hours, ${formatTimeLabel(settings.startOfDay)} to ${formatTimeLabel(settings.endOfDay)}, until it’s done`
                  : 'A nudge each time it’s due'}
              </Text>
            </View>
            <Switch accessibilityLabel="Reminder" value={reminderMinutes !== null} thumbColor={palette.white} trackColor={{ true: theme.accent, false: theme.line }}
              onValueChange={(on) => setReminderMinutes(on ? lastReminder : null)} />
          </View>
          {reminderMinutes !== null && !anytime ? (
            <View className="mt-3 flex-row flex-wrap gap-2">
              {REMINDER_OPTIONS.map((item) => (
                <Chip small key={String(item.value)} label={item.label} selected={reminderMinutes === item.value}
                  onPress={() => { if (item.value !== null) { setReminderMinutes(item.value); setLastReminder(item.value); } }} />
              ))}
            </View>
          ) : null}
        </View>
      )}

      {error ? <Text accessibilityLiveRegion="polite" className="text-sm text-danger">{error}</Text> : null}
      <View className="gap-3">
        <Button title={submitLabel} loading={saving} onPress={() => void submit()} />
        {onDelete ? <Button title={deleteLabel} variant="danger" onPress={onDelete} /> : null}
      </View>

      {picker ? (
        <DateTimePicker
          value={pickerValue}
          mode={picker === 'date' || picker === 'until' ? 'date' : 'time'}
          minimumDate={picker === 'date' ? new Date() : picker === 'until' ? combineDateAndTime(firstDate, '00:00') : undefined}
          onChange={(_event, value) => {
            const kind = picker;
            setPicker(null);
            if (!value) return;
            if (kind === 'date') {
              const next = toDateKey(value);
              if (untilDate) setUntilDate(addDays(untilDate, Math.round((Date.parse(`${next}T12:00:00`) - Date.parse(`${firstDate}T12:00:00`)) / 86_400_000)));
              setStartDate(next);
              if (frequency === 'custom' && days.length === 0) setDays([weekdayOf(next)]);
            } else if (kind === 'until') {
              setUntilDate(toDateKey(value));
            } else if (kind === 'start') {
              setStart(toTimeKey(value));
            } else {
              const end = toTimeKey(value);
              if (end <= startTime) setError('The end time must be later than the start time.');
              else { setError(null); setEndTime(end); }
            }
          }}
        />
      ) : null}
    </View>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View>
      <Text className="mb-2 text-sm font-medium text-ink dark:text-white">{label}</Text>
      {children}
    </View>
  );
}

function PickerField({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={onPress}
      className="flex-1 rounded-2xl border border-line bg-card px-4 py-3 active:opacity-70 dark:border-line-dark dark:bg-card-dark">
      <Text className="text-xs text-ink-muted">{label}</Text>
      <Text className="mt-1 text-base font-medium text-ink dark:text-white">{value}</Text>
    </Pressable>
  );
}
