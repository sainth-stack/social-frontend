import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';

import type { TaskWithCategory } from '@/types';
import { combineDateAndTime, formatShortDate, formatTimeLabel, toDateKey, toTimeKey } from '@/utils/date';

interface RescheduleSheetProps {
  task: TaskWithCategory | null;
  onClose: () => void;
  onSave: (date: string, startTime: string) => Promise<void>;
}

export function RescheduleSheet({ task, onClose, onSave }: RescheduleSheetProps) {
  const [date, setDate] = useState(task?.scheduledDate ?? toDateKey(new Date()));
  const [time, setTime] = useState(task?.startTime ?? '09:00');
  const [picker, setPicker] = useState<'date' | 'time' | null>(null);

  if (!task) return null;

  const onChange = (_event: DateTimePickerEvent, value?: Date) => {
    if (value && picker === 'date') setDate(toDateKey(value));
    if (value && picker === 'time') setTime(toTimeKey(value));
    setPicker(null);
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/40">
        <View className="rounded-t-3xl bg-card p-5 dark:bg-card-dark">
          <Text className="text-lg font-semibold text-ink dark:text-white">{task.anytime ? 'Move to another day' : 'Move to another time'}</Text>
          <Text className="mt-1 text-sm text-ink-muted">{task.title} · only this day changes</Text>
          <View className="mt-4 flex-row gap-3">
            <Pressable
              accessibilityRole="button"
              onPress={() => setPicker('date')}
              className="flex-1 rounded-2xl border border-line px-4 py-3 dark:border-line-dark">
              <Text className="text-xs text-ink-muted">Date</Text>
              <Text className="mt-1 text-ink dark:text-white">{formatShortDate(date)}</Text>
            </Pressable>
            {task.anytime ? null : (
              <Pressable
                accessibilityRole="button"
                onPress={() => setPicker('time')}
                className="flex-1 rounded-2xl border border-line px-4 py-3 dark:border-line-dark">
                <Text className="text-xs text-ink-muted">Time</Text>
                <Text className="mt-1 text-ink dark:text-white">{formatTimeLabel(time)}</Text>
              </Pressable>
            )}
          </View>
          <Pressable
            onPress={() => void onSave(date, time)}
            className="mt-5 items-center rounded-2xl bg-accent py-3">
            <Text className="font-semibold text-white">Save</Text>
          </Pressable>
          <Pressable onPress={onClose} className="mt-3 items-center py-2">
            <Text className="text-ink-muted">Cancel</Text>
          </Pressable>
          {picker ? (
            <DateTimePicker
              value={combineDateAndTime(date, time)}
              mode={picker}
              onChange={onChange}
            />
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
