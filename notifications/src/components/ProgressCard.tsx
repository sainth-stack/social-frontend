import { Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

interface ProgressCardProps {
  percent: number;
  completed: number;
  pending: number;
  missed: number;
}

export function ProgressCard({ percent, completed, pending, missed }: ProgressCardProps) {
  return (
    <Animated.View
      entering={FadeInDown.duration(280)}
      className="rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark">
      <View className="flex-row items-end justify-between">
        <View>
          <Text className="text-sm text-ink-muted">Today&apos;s Progress</Text>
          <Text className="mt-1 text-4xl font-semibold tracking-tight text-ink dark:text-white">{percent}%</Text>
        </View>
        <Text className="text-xs text-ink-faint">Completed / eligible</Text>
      </View>
      <View className="mt-4 h-2 overflow-hidden rounded-full bg-line dark:bg-line-dark">
        <View className="h-2 rounded-full bg-accent" style={{ width: `${Math.min(percent, 100)}%` }} />
      </View>
      <View className="mt-4 flex-row justify-between">
        <Stat label="Completed" value={completed} color="text-success" />
        <Stat label="Pending" value={pending} color="text-accent dark:text-accent-dark" />
        <Stat label="Missed" value={missed} color="text-danger" />
      </View>
    </Animated.View>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View>
      <Text className={`text-lg font-semibold ${color}`}>{value}</Text>
      <Text className="text-xs text-ink-muted">{label}</Text>
    </View>
  );
}
