import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';

import { Button, Chip, TextField } from '@/components/ui/Controls';
import type { Category, Goal, GoalInput } from '@/types';
import { addDays, combineDateAndTime, formatShortDate, toDateKey } from '@/utils/date';

interface GoalFormProps {
  categories: Category[];
  goal?: Goal | null;
  submitLabel: string;
  onSubmit: (input: GoalInput) => Promise<void>;
}

export function GoalForm({ categories, goal, submitLabel, onSubmit }: GoalFormProps) {
  const [title, setTitle] = useState(goal?.title ?? '');
  const [description, setDescription] = useState(goal?.description ?? '');
  const [categoryId, setCategoryId] = useState<number | null>(goal?.categoryId ?? null);
  const [targetDate, setTargetDate] = useState<string | null>(goal?.targetDate ?? null);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = toDateKey(new Date());

  const submit = async () => {
    if (!title.trim()) {
      setError('Give your goal a short title.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit({ title: title.trim(), description: description.trim() || null, categoryId, targetDate });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the goal.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View className="gap-4">
      <TextField label="Goal" value={title} onChangeText={setTitle} placeholder="e.g. Run a 10K" maxLength={200} />
      <TextField label="Why it matters (optional)" value={description} onChangeText={setDescription} placeholder="What does success look like?" multiline maxLength={2000} />
      <View>
        <Text className="mb-2 text-sm font-medium text-ink dark:text-white">Category</Text>
        <View className="flex-row flex-wrap gap-2">
          <Chip label="None" selected={categoryId === null} onPress={() => setCategoryId(null)} />
          {categories.map((category) => (
            <Chip key={category.id} label={category.name} selected={categoryId === category.id} onPress={() => setCategoryId(category.id)} />
          ))}
        </View>
      </View>
      <View>
        <Text className="mb-2 text-sm font-medium text-ink dark:text-white">Target date</Text>
        <View className="flex-row flex-wrap gap-2">
          <Chip label="None" selected={targetDate === null} onPress={() => setTargetDate(null)} />
          <Chip label="In 2 weeks" selected={targetDate === addDays(today, 14)} onPress={() => setTargetDate(addDays(today, 14))} />
          <Chip label="In 30 days" selected={targetDate === addDays(today, 30)} onPress={() => setTargetDate(addDays(today, 30))} />
          <Pressable accessibilityRole="button" onPress={() => setPicking(true)} className="min-h-11 justify-center rounded-full border border-line px-4 dark:border-line-dark">
            <Text className="text-sm font-medium text-accent dark:text-accent-dark">{targetDate ? formatShortDate(targetDate) : 'Pick a date'}</Text>
          </Pressable>
        </View>
      </View>
      {picking ? (
        <DateTimePicker
          value={combineDateAndTime(targetDate ?? addDays(today, 7), '00:00')}
          mode="date"
          minimumDate={new Date()}
          onChange={(_event, date) => {
            setPicking(false);
            if (date) setTargetDate(toDateKey(date));
          }}
        />
      ) : null}
      {error ? <Text accessibilityLiveRegion="polite" className="text-sm text-danger">{error}</Text> : null}
      <Button title={submitLabel} loading={saving} onPress={() => void submit()} />
    </View>
  );
}
