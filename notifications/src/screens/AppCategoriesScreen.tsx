import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';

import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/ui/Screen';
import { useScreenTime } from '@/contexts/ScreenTimeContext';
import type { AppUsageCategory } from '@/types';
import { APP_USAGE_CATEGORIES } from '@/utils/screenTime';

export function AppCategoriesScreen() {
  const { listAppsForCategorization, updateCategory } = useScreenTime();
  const [apps, setApps] = useState<{ packageName: string; appName: string; category: AppUsageCategory }[]>([]);

  useEffect(() => {
    void listAppsForCategorization().then(setApps);
  }, [listAppsForCategorization]);

  return (
    <Screen>
      <Pressable onPress={() => router.back()} className="mt-2 self-start">
        <Text className="text-sm font-semibold text-accent">Back</Text>
      </Pressable>
      <Text className="mt-3 text-3xl font-semibold tracking-tight text-ink dark:text-white">App categories</Text>
      <Text className="mt-2 text-sm leading-5 text-ink-muted">
        Categories stay on this device and are used for social, entertainment, and distraction insights.
      </Text>

      <View className="mt-6">
        {apps.length === 0 ? (
          <EmptyState title="No apps yet" message="Refresh screen time after granting usage access to categorize apps." />
        ) : (
          apps.map((app) => (
            <View
              key={app.packageName}
              className="mb-4 rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
              <Text className="text-base font-semibold text-ink dark:text-white">{app.appName}</Text>
              <Text className="mt-1 text-xs text-ink-muted">{app.packageName}</Text>
              <View className="mt-3 flex-row flex-wrap gap-2">
                {APP_USAGE_CATEGORIES.map((item) => (
                  <Pressable
                    key={item.value}
                    onPress={() => {
                      void updateCategory(app.packageName, app.appName, item.value).then(() =>
                        listAppsForCategorization().then(setApps),
                      );
                    }}
                    className={`rounded-full px-3 py-2 ${
                      app.category === item.value ? 'bg-accent' : 'bg-canvas dark:bg-canvas-dark'
                    }`}>
                    <Text className={app.category === item.value ? 'text-white' : 'text-ink dark:text-white'}>
                      {item.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ))
        )}
      </View>
    </Screen>
  );
}
