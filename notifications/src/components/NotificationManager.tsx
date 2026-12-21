import { useEffect, useState } from 'react';
import { AppState, Linking, Platform, Text, View } from 'react-native';
import { Bell } from '@/components/icons';

import { usePlanner } from '@/contexts/PlannerContext';
import { canDeliverOnTime, requestOnTimeDelivery } from '@/services/NotificationManager';
import { Button } from '@/components/ui/Controls';
import { useTheme } from '@/theme/tokens';

export function NotificationManager() {
  const { permission, enableNotifications, settings } = usePlanner();
  const theme = useTheme();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (Platform.OS === 'web' || !settings.notificationsEnabled) return null;
  if (permission === 'granted') return <OnTimePrompt />;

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

let onTimePromptDismissed = false;

/** Shown once notifications are on but Android may hold reminders back; hidden for the session with "Not now". */
function OnTimePrompt() {
  const theme = useTheme();
  const [onTime, setOnTime] = useState(true);
  const [hidden, setHidden] = useState(onTimePromptDismissed);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const check = () => void canDeliverOnTime().then((value) => { if (active) setOnTime(value); });
    check();
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') check(); });
    return () => { active = false; subscription.remove(); };
  }, []);

  if (onTime || hidden) return null;
  return (
    <View className="mb-4 rounded-3xl border border-line bg-card px-4 py-3 dark:border-line-dark dark:bg-card-dark">
      <View className="flex-row items-center gap-3">
        <View className="h-9 w-9 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark"><Bell size={16} color={theme.accent} /></View>
        <View className="flex-1">
          <Text className="text-sm font-semibold text-ink dark:text-white">Get reminders right on time</Text>
          <Text className="text-xs text-ink-muted">Allow “Alarms & reminders” so Android doesn’t delay them.</Text>
        </View>
      </View>
      <View className="mt-3 flex-row justify-end gap-2">
        <Button size="sm" variant="secondary" title="Not now" onPress={() => { onTimePromptDismissed = true; setHidden(true); }} />
        <Button size="sm" title="Allow" loading={busy} onPress={() => {
          setBusy(true);
          void requestOnTimeDelivery().then(setOnTime).catch(() => undefined).finally(() => setBusy(false));
        }} />
      </View>
    </View>
  );
}
