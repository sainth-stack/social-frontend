import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, Switch, Text, TextInput, View } from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';

import { PRIORITIES, REMINDER_OPTIONS, REPEAT_OPTIONS, WEEKDAYS } from '@/constants/planner';
import type { Category, Goal, RepeatType, TaskInput, TaskPriority, TaskWithCategory } from '@/types';
import { combineDateAndTime, nextStartSlot, toDateKey, toTimeKey } from '@/utils/date';
import { Button, Chip } from '@/components/ui/Controls';
import { useTheme } from '@/theme/tokens';

interface TaskFormProps {
  categories: Category[];
  goals?: Goal[];
  defaultReminderMinutes: number;
  initialDate?: string;
  initialGoalId?: string;
  task?: TaskWithCategory | null;
  submitLabel: string;
  onSubmit: (input: TaskInput) => Promise<void>;
  onDelete?: () => void;
}

type PickerMode = 'date' | 'start' | 'end' | null;

export function TaskForm({
  categories,
  goals = [],
  defaultReminderMinutes,
  initialDate,
  initialGoalId,
  task,
  submitLabel,
  onSubmit,
  onDelete,
}: TaskFormProps) {
  const theme = useTheme();
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [slot] = useState(() => nextStartSlot(initialDate));
  const [scheduledDate, setScheduledDate] = useState(task?.scheduledDate ?? slot.date);
  const [startTime, setStartTime] = useState(task?.startTime ?? slot.time);
  const [endTime, setEndTime] = useState(task?.endTime ?? '');
  const [categoryId, setCategoryId] = useState<number | null>(task?.categoryId ?? categories[0]?.id ?? null);
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? 'medium');
  const [goalId, setGoalId] = useState<string | null>(task ? task.goalId : initialGoalId ?? null);
  const goalOptions = goals.filter((goal) => goal.status === 'active' || goal.id === goalId);
  const [repeatType, setRepeatType] = useState<RepeatType>(task?.repeatType ?? 'none');
  const [repeatDays, setRepeatDays] = useState<number[]>(task?.repeatDays ?? []);
  const [reminderEnabled, setReminderEnabled] = useState(task?.reminderEnabled ?? true);
  const [reminderMinutes, setReminderMinutes] = useState<number | null>(
    task?.reminderMinutes ?? defaultReminderMinutes,
  );
  const [picker, setPicker] = useState<PickerMode>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickerValue = useMemo(() => {
    if (picker === 'date') return combineDateAndTime(scheduledDate, '00:00');
    if (picker === 'end') return combineDateAndTime(scheduledDate, endTime || startTime);
    return combineDateAndTime(scheduledDate, startTime);
  }, [picker, scheduledDate, startTime, endTime]);

  const onPickerChange = (_event: DateTimePickerEvent, date?: Date) => {
    if (!date || !picker) {
      setPicker(null);
      return;
    }
    if (picker === 'date') setScheduledDate(toDateKey(date));
    if (picker === 'start') setStartTime(toTimeKey(date));
    if (picker === 'end') setEndTime(toTimeKey(date));
    setPicker(null);
  };

  const toggleDay = (day: number) => {
    setRepeatDays((current) => (current.includes(day) ? current.filter((item) => item !== day) : [...current, day]));
  };

  const handleSubmit = async () => {
    if (saving) return;
    if (!title.trim()) {
      setError('Task title is required.');
      return;
    }
    if (repeatType === 'custom' && repeatDays.length === 0) {
      setError('Choose at least one custom day.');
      return;
    }
    if (endTime && endTime <= startTime) {
      setError('End time must be later than start time.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSubmit({
        title: title.trim(),
        description,
        scheduledDate,
        startTime,
        endTime: endTime || null,
        categoryId,
        priority,
        repeatType: task ? task.repeatType : repeatType,
        repeatDays: task ? task.repeatDays : repeatDays,
        reminderMinutes,
        reminderEnabled,
        goalId,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save task.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View className="gap-4 pb-10">
      <Field label="Title">
        <TextInput
          accessibilityLabel="Task title"
          value={title}
          onChangeText={setTitle}
          placeholder="What needs to get done?"
          placeholderTextColor={theme.muted}
          className="rounded-2xl border border-line bg-card px-4 py-3 text-base text-ink dark:border-line-dark dark:bg-card-dark dark:text-white"
        />
      </Field>

      <Field label="Description">
        <TextInput
          accessibilityLabel="Task description"
          value={description}
          onChangeText={setDescription}
          placeholder="Optional details"
          placeholderTextColor={theme.muted}
          multiline
          className="min-h-[88px] rounded-2xl border border-line bg-card px-4 py-3 text-base text-ink dark:border-line-dark dark:bg-card-dark dark:text-white"
        />
      </Field>

      <View className="flex-row gap-3">
        <PickerButton label="Date" value={scheduledDate} onPress={() => setPicker('date')} />
        <PickerButton label="Start" value={startTime} onPress={() => setPicker('start')} />
        <PickerButton label="End" value={endTime || 'Optional'} onPress={() => setPicker('end')} />
      </View>
      {endTime ? <Button title="Remove end time" variant="secondary" onPress={() => setEndTime('')} /> : null}
      {!task ? <View className="flex-row flex-wrap gap-2">
        <Chip label="Today" selected={scheduledDate === toDateKey(new Date())} onPress={() => setScheduledDate(toDateKey(new Date()))} />
        <Chip label="In 15 minutes" selected={false} onPress={() => {
          const next = new Date(Date.now() + 15 * 60_000);
          setScheduledDate(toDateKey(next)); setStartTime(toTimeKey(next)); setEndTime('');
        }} />
      </View> : null}

      <Field label="Category">
        <View className="flex-row flex-wrap gap-2">
          {categories.map((category) => (
            <Chip
              key={category.id}
              label={category.name}
              selected={categoryId === category.id}
              onPress={() => setCategoryId(category.id)}
            />
          ))}
        </View>
      </Field>

      {goalOptions.length > 0 ? (
        <Field label="Goal">
          <View className="flex-row flex-wrap gap-2">
            <Chip label="No goal" selected={goalId === null} onPress={() => setGoalId(null)} />
            {goalOptions.map((goal) => (
              <Chip key={goal.id} label={goal.title} selected={goalId === goal.id} onPress={() => setGoalId(goal.id)} />
            ))}
          </View>
        </Field>
      ) : null}

      <Field label="Priority">
        <View className="flex-row gap-2">
          {PRIORITIES.map((item) => (
            <Chip
              key={item.value}
              label={item.label}
              selected={priority === item.value}
              onPress={() => setPriority(item.value)}
            />
          ))}
        </View>
      </Field>

      {!task ? (
        <Field label="Repeat">
          <View className="flex-row flex-wrap gap-2">
            {REPEAT_OPTIONS.map((item) => (
              <Chip
                key={item.value}
                label={item.label}
                selected={repeatType === item.value}
                onPress={() => setRepeatType(item.value)}
              />
            ))}
          </View>
          {repeatType === 'custom' ? (
            <View className="mt-3 flex-row flex-wrap gap-2">
              {WEEKDAYS.map((day) => (
                <Chip
                  key={day.value}
                  label={day.short}
                  selected={repeatDays.includes(day.value)}
                  onPress={() => toggleDay(day.value)}
                />
              ))}
            </View>
          ) : null}
        </Field>
      ) : (
        <Text className="text-sm text-ink-muted">
          Recurring series stay intact. This edit applies to this occurrence only.
        </Text>
      )}

      <View className="flex-row items-center justify-between rounded-2xl border border-line bg-card px-4 py-3 dark:border-line-dark dark:bg-card-dark">
        <View className="mr-3 flex-1">
          <Text className="text-base font-medium text-ink dark:text-white">Reminder</Text>
          <Text className="text-sm text-ink-muted">Notify before or at the scheduled time</Text>
        </View>
        <Switch accessibilityLabel="Task reminder" value={reminderEnabled} onValueChange={setReminderEnabled} />
      </View>

      {reminderEnabled ? (
        <Field label="Reminder time">
          <View className="flex-row flex-wrap gap-2">
            {REMINDER_OPTIONS.map((item) => (
              <Chip
                key={String(item.value)}
                label={item.label}
                selected={reminderMinutes === item.value}
                onPress={() => setReminderMinutes(item.value)}
              />
            ))}
          </View>
        </Field>
      ) : null}

      {error ? <Text accessibilityLiveRegion="polite" className="text-sm text-danger">{error}</Text> : null}
      <Button title={submitLabel} loading={saving} onPress={() => void handleSubmit()} />

      {onDelete ? (
        <Pressable onPress={onDelete} className="items-center rounded-2xl border border-danger py-4">
          <Text className="text-base font-semibold text-danger">Delete task</Text>
        </Pressable>
      ) : null}

      {picker ? (
        <DateTimePicker
          value={pickerValue}
          mode={picker === 'date' ? 'date' : 'time'}
          onChange={onPickerChange}
        />
      ) : null}
    </View>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View>
      <Text className="mb-2 text-sm font-medium text-ink-muted">{label}</Text>
      {children}
    </View>
  );
}

function PickerButton({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={onPress}
      className="flex-1 rounded-2xl border border-line bg-card px-3 py-3 dark:border-line-dark dark:bg-card-dark">
      <Text className="text-xs text-ink-muted">{label}</Text>
      <Text className="mt-1 text-sm font-medium text-ink dark:text-white">{value}</Text>
    </Pressable>
  );
}
