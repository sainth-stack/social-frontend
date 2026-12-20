import { Image, Text, View } from 'react-native';

import type { AppUsageSummary } from '@/types';
import { formatDuration } from '@/utils/screenTime';

interface AppUsageRowProps {
  app: AppUsageSummary;
  iconBase64?: string | null;
}

export function AppUsageRow({ app, iconBase64 }: AppUsageRowProps) {
  const icon = iconBase64 ?? app.iconBase64;

  return (
    <View className="mb-3 rounded-2xl bg-card px-4 py-3 dark:bg-card-dark">
      <View className="flex-row items-center">
        {icon ? (
          <Image source={{ uri: `data:image/png;base64,${icon}` }} className="mr-3 h-10 w-10 rounded-xl" />
        ) : (
          <View className="mr-3 h-10 w-10 items-center justify-center rounded-xl bg-accent-soft dark:bg-[#23283A]">
            <Text className="text-sm font-semibold text-accent">{app.appName.slice(0, 1).toUpperCase()}</Text>
          </View>
        )}
        <View className="flex-1">
          <Text className="text-base font-semibold text-ink dark:text-white">{app.appName}</Text>
          <Text className="text-xs text-ink-muted">
            {app.launchCount} {app.launchCount === 1 ? 'launch' : 'launches'} · {app.percentage}%
          </Text>
        </View>
        <Text className="text-sm font-semibold text-ink dark:text-white">{formatDuration(app.totalForegroundDuration)}</Text>
      </View>
      <View className="mt-3 h-1.5 overflow-hidden rounded-full bg-line dark:bg-line-dark">
        <View className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.min(app.percentage, 100)}%` }} />
      </View>
    </View>
  );
}
