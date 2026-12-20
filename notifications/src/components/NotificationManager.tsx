import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Bell } from '@/components/icons';

import { usePlanner } from '@/contexts/PlannerContext';

export function NotificationManager() {
  const { permission, enableNotifications, settings } = usePlanner();

  useEffect(() => {
    if (settings.notificationsEnabled && permission === 'undetermined') {
      void enableNotifications();
    }
  }, [enableNotifications, permission, settings.notificationsEnabled]);

  if (!settings.notificationsEnabled || permission === 'granted') {
    return null;
  }

  return (
    <View className="mb-4 rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
      <View className="flex-row items-center">
        <Bell size={18} color="#3D5AFE" />
        <Text className="ml-2 flex-1 text-sm text-ink dark:text-white">
          Notifications are {permission === 'denied' ? 'blocked' : 'off'}. Enable them to receive task reminders.
        </Text>
      </View>
      <Pressable onPress={() => void enableNotifications()} className="mt-3 self-start rounded-full bg-accent px-4 py-2">
        <Text className="text-sm font-semibold text-white">Enable reminders</Text>
      </Pressable>
    </View>
  );
}
