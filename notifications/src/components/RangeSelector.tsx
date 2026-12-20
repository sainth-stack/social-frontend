import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';

import { ChevronLeft, ChevronRight } from '@/components/icons';
import { Button, Sheet } from '@/components/ui/Controls';
import { useTheme } from '@/theme/tokens';
import { combineDateAndTime, formatLongDate, toDateKey } from '@/utils/date';
import {
  buildRange,
  customRange,
  isCurrentRange,
  MAX_CUSTOM_RANGE_DAYS,
  shiftRange,
  type DateRange,
  type RangePreset,
} from '@/utils/ranges';

const LABELS: Record<RangePreset, string> = { day: 'Day', week: 'Week', month: 'Month', year: 'Year', custom: 'Custom' };

interface RangeSelectorProps {
  range: DateRange;
  presets: RangePreset[];
  weekStartsOn: 0 | 1;
  onChange: (range: DateRange) => void;
  labels?: Partial<Record<RangePreset, string>>;
  /** Earliest selectable date for custom ranges and navigation. */
  minDate?: string;
  allowFuture?: boolean;
}

export function RangeSelector({ range, presets, weekStartsOn, onChange, labels, minDate, allowFuture = true }: RangeSelectorProps) {
  const theme = useTheme();
  const [customOpen, setCustomOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(range.startDate);
  const [draftEnd, setDraftEnd] = useState(range.endDate);
  const [picking, setPicking] = useState<'start' | 'end' | null>(null);
  const today = toDateKey(new Date());
  const next = shiftRange(range, 1, weekStartsOn);
  const previous = shiftRange(range, -1, weekStartsOn);
  const canGoNext = allowFuture || next.startDate <= today;
  const canGoPrevious = !minDate || previous.endDate >= minDate;

  const select = (preset: RangePreset) => {
    if (preset === 'custom') {
      setDraftStart(range.startDate);
      setDraftEnd(range.endDate);
      setCustomOpen(true);
      return;
    }
    onChange(buildRange(preset, today, weekStartsOn));
  };

  return (
    <View className="gap-3">
      <View className="flex-row rounded-full bg-card p-1 dark:bg-card-dark">
        {presets.map((preset) => {
          const selected = range.preset === preset;
          return (
            <Pressable
              key={preset}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => select(preset)}
              className={`min-h-9 flex-1 items-center justify-center rounded-full ${selected ? 'bg-accent' : ''}`}>
              <Text className={`text-sm font-semibold ${selected ? 'text-white' : 'text-ink dark:text-white'}`}>{labels?.[preset] ?? LABELS[preset]}</Text>
            </Pressable>
          );
        })}
      </View>
      <View className="flex-row items-center justify-between rounded-3xl border border-line bg-card px-2 py-2 dark:border-line-dark dark:bg-card-dark">
        <Pressable accessibilityLabel="Previous period" disabled={!canGoPrevious} onPress={() => onChange(previous)} className={`min-h-11 min-w-11 items-center justify-center ${canGoPrevious ? '' : 'opacity-30'}`}>
          <ChevronLeft size={20} color={theme.muted} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Jump to current period" onPress={() => range.preset !== 'custom' && onChange(buildRange(range.preset, today, weekStartsOn))} className="flex-1 items-center">
          <Text className="text-base font-semibold text-ink dark:text-white" numberOfLines={1}>{range.label}</Text>
          {!isCurrentRange(range) && range.preset !== 'custom' ? <Text className="text-xs text-accent dark:text-accent-dark">Tap for current</Text> : null}
        </Pressable>
        <Pressable accessibilityLabel="Next period" disabled={!canGoNext} onPress={() => onChange(next)} className={`min-h-11 min-w-11 items-center justify-center ${canGoNext ? '' : 'opacity-30'}`}>
          <ChevronRight size={20} color={theme.muted} />
        </Pressable>
      </View>

      <Sheet visible={customOpen} title="Custom range" onClose={() => setCustomOpen(false)}>
        <Text className="text-sm text-ink-muted">Pick any start and end date (up to {MAX_CUSTOM_RANGE_DAYS} days).</Text>
        <DateButton label="From" value={draftStart} onPress={() => setPicking('start')} />
        <DateButton label="To" value={draftEnd} onPress={() => setPicking('end')} />
        <Button
          title="Apply range"
          onPress={() => {
            onChange(customRange(draftStart, draftEnd));
            setCustomOpen(false);
          }}
        />
        {picking ? (
          <DateTimePicker
            value={combineDateAndTime(picking === 'start' ? draftStart : draftEnd, '00:00')}
            mode="date"
            minimumDate={minDate ? combineDateAndTime(minDate, '00:00') : undefined}
            maximumDate={allowFuture ? undefined : new Date()}
            onChange={(_event, value) => {
              const target = picking;
              setPicking(null);
              if (!value) return;
              if (target === 'start') setDraftStart(toDateKey(value));
              else setDraftEnd(toDateKey(value));
            }}
          />
        ) : null}
      </Sheet>
    </View>
  );
}

function DateButton({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={onPress} className="rounded-2xl border border-line px-4 py-3 dark:border-line-dark">
      <Text className="text-xs text-ink-muted">{label}</Text>
      <Text className="mt-1 text-base font-medium text-ink dark:text-white">{formatLongDate(value)}</Text>
    </Pressable>
  );
}
