import { useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import { Bell } from '@/components/icons';

import { usePlanner } from '@/contexts/PlannerContext';
import { Button, Feedback } from '@/components/ui/Controls';
import { useTheme } from '@/theme/tokens';

export function NotificationManager() {
  const { permission, enableNotifications, settings } = usePlanner();
  const theme = useTheme();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (Platform.OS === 'web' || !settings.notificationsEnabled || permission === 'granted') {
    return null;
  }

  return (
    <View className="mb-4 rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
      <View className="flex-row items-center">
        <Bell size={18} color={theme.accent} />
        <Text className="ml-2 flex-1 text-sm text-ink dark:text-white">
          Notifications are {permission === 'denied' ? 'blocked' : 'off'}. Enable them to receive task reminders.
        </Text>
      </View>
      {error ? <Feedback message={error} error /> : null}
      <View className="mt-3"><Button title={permission === 'denied' ? 'Open settings' : 'Enable reminders'} loading={busy} onPress={() => {
        setBusy(true); setError(null);
        const action = permission === 'denied' ? Linking.openSettings() : enableNotifications();
        void action.catch(() => setError('Could not open notification settings. Please try again.')).finally(() => setBusy(false));
      }} /></View>
    </View>
  );
}
