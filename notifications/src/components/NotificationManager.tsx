import { useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import { Bell } from '@/components/icons';

import { usePlanner } from '@/contexts/PlannerContext';
import { Button } from '@/components/ui/Controls';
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
    <View className="mb-4 rounded-3xl border border-line bg-card px-4 py-3 dark:border-line-dark dark:bg-card-dark">
      <View className="flex-row items-center gap-3">
        <View className="h-9 w-9 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark"><Bell size={16} color={theme.accent} /></View>
        <View className="flex-1">
          <Text className="text-sm font-semibold text-ink dark:text-white">Reminders are {permission === 'denied' ? 'blocked' : 'off'}</Text>
          <Text className="text-xs text-ink-muted">Allow notifications to get goal reminders.</Text>
        </View>
        <Button size="sm" variant="secondary" title={permission === 'denied' ? 'Open settings' : 'Turn on'} loading={busy} onPress={() => {
          setBusy(true); setError(null);
          const action = permission === 'denied' ? Linking.openSettings() : enableNotifications();
          void action.catch(() => setError('Could not open notification settings. Please try again.')).finally(() => setBusy(false));
        }} />
      </View>
      {error ? <Text accessibilityLiveRegion="polite" className="mt-2 text-sm text-danger">{error}</Text> : null}
    </View>
  );
}
