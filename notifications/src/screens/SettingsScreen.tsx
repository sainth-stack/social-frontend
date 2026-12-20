import { useState } from 'react';
import { Alert, Linking, Pressable, Switch, Text, TextInput, View } from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { router } from 'expo-router';

import { Screen } from '@/components/ui/Screen';
import { REMINDER_OPTIONS } from '@/constants/planner';
import { useAuth } from '@/contexts/AuthContext';
import { usePlanner } from '@/contexts/PlannerContext';
import { useScreenTime } from '@/contexts/ScreenTimeContext';
import type { ThemePreference } from '@/types';
import { combineDateAndTime, toTimeKey } from '@/utils/date';
import { Button, Feedback, Header, Section } from '@/components/ui/Controls';
import { sendTestNotification } from '@/services/NotificationManager';

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function SettingsScreen() {
  const { user, signOut } = useAuth();
  const { settings, saveSettings, permission, enableNotifications, wipeData, syncStatus, syncError, retrySync, reminderError, lastSyncedAt: cloudSyncedAt } = usePlanner();
  const { granted, supported, openSettings, clearHistory, lastSyncedAt } = useScreenTime();
  const [name, setName] = useState(settings.displayName);
  const [picker, setPicker] = useState<'start' | 'end' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try { await action(); } catch (error) { setError(error instanceof Error ? error.message : 'Could not save this change. Please try again.'); }
  };

  const onPick = (_event: DateTimePickerEvent, date?: Date) => {
    if (date && picker === 'start') void run(() => saveSettings({ startOfDay: toTimeKey(date) }));
    if (date && picker === 'end') void run(() => saveSettings({ endOfDay: toTimeKey(date) }));
    setPicker(null);
  };

  return (
    <Screen>
      <Header eyebrow="Your day, your way" title="Settings" subtitle="Personalize your planner, reminders, and privacy preferences." />
      {error ? <Feedback error message={error} /> : null}

      <Section title="Account">
        <View className="rounded-2xl bg-card px-4 py-4 dark:bg-card-dark">
          <Text className="text-base font-semibold text-ink dark:text-white">{user?.email ?? 'Signed in'}</Text>
          <Text className="mt-1 text-sm leading-5 text-ink-muted">
            Planner tasks, categories, reviews, and settings sync to your Supabase account.
          </Text>
        </View>
        <Pressable
          onPress={() =>
            Alert.alert('Sign out', 'Sign out of Dayflow on this device?', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Sign out', style: 'destructive', onPress: () => void run(signOut) },
            ])
          }
          className="mt-3 rounded-2xl border border-line px-4 py-4 dark:border-line-dark">
          <Text className="text-base font-medium text-ink dark:text-white">Sign out</Text>
        </Pressable>
      </Section>

      <Section title="Profile">
        <TextInput
          value={name}
          onChangeText={setName}
          accessibilityLabel="Your display name"
          onEndEditing={() => void run(() => saveSettings({ displayName: name.trim() }))}
          placeholder="Your name"
          placeholderTextColor="#9A9EA6"
          className="rounded-2xl border border-line bg-card px-4 py-3 text-ink dark:border-line-dark dark:bg-card-dark dark:text-white"
        />
      </Section>
      <Section title="Cloud backup">
        <View className="rounded-2xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
          <Text className="font-semibold text-ink dark:text-white">{syncStatus === 'syncing' ? 'Saving your cloud copy…' : syncStatus === 'pending' ? 'Changes waiting to sync' : syncStatus === 'error' ? 'Cloud sync needs attention' : 'Cloud copy saved'}</Text>
          <Text className="mb-3 mt-2 text-sm leading-5 text-ink-muted">{syncError ?? 'Your planner saves on this device first. Cloud backup runs in the background.'}</Text>
          {cloudSyncedAt ? <Text className="mb-3 text-xs text-ink-faint">Last synced {new Date(cloudSyncedAt).toLocaleString()}</Text> : null}
          <Button title="Sync now" loading={syncStatus === 'syncing'} variant="secondary" onPress={() => void run(retrySync)} />
        </View>
      </Section>

      <Section title="Appearance">
        <View className="flex-row gap-2">
          {THEMES.map((item) => (
            <Pressable
              key={item.value}
              accessibilityRole="button"
              accessibilityState={{ selected: settings.theme === item.value }}
              onPress={() => void run(() => saveSettings({ theme: item.value }))}
              className={`rounded-full px-4 py-2 ${settings.theme === item.value ? 'bg-accent' : 'bg-card dark:bg-card-dark'}`}>
              <Text className={settings.theme === item.value ? 'text-white' : 'text-ink dark:text-white'}>{item.label}</Text>
            </Pressable>
          ))}
        </View>
      </Section>

      <Section title="Notifications">
        {reminderError ? <Feedback error message={reminderError} /> : null}
        <Row
          label="Enable reminders"
          value={settings.notificationsEnabled}
          onValueChange={(value) => void run(() => saveSettings({ notificationsEnabled: value }))}
        />
        <Row
          label="Notify before start"
          value={settings.notifyBefore}
          onValueChange={(value) => void run(() => saveSettings({ notifyBefore: value }))}
        />
        <Row
          label="Notify at scheduled time"
          value={settings.notifyAtTime}
          onValueChange={(value) => void run(() => saveSettings({ notifyAtTime: value }))}
        />
        <Text className="mt-3 text-sm text-ink-muted">Permission: {permission}</Text>
        {permission === 'granted' ? <View className="mt-3"><Button title="Send a test reminder" variant="secondary" onPress={() => void run(sendTestNotification)} /></View> : null}
        {permission !== 'granted' ? (
          <View className="mt-3"><Button title={permission === 'denied' ? 'Open notification settings' : 'Enable notifications'} onPress={() => void run(permission === 'denied' ? () => Linking.openSettings() : enableNotifications)} /></View>
        ) : null}
        <Text className="mb-2 mt-4 text-sm text-ink-muted">Default reminder</Text>
        <View className="flex-row flex-wrap gap-2">
          {REMINDER_OPTIONS.map((item) => (
            <Pressable
              key={String(item.value)}
              onPress={() => void run(() => saveSettings({ defaultReminderMinutes: item.value ?? 0 }))}
              className={`rounded-full px-3 py-2 ${
                settings.defaultReminderMinutes === item.value ? 'bg-accent' : 'bg-card dark:bg-card-dark'
              }`}>
              <Text
                className={
                  settings.defaultReminderMinutes === item.value ? 'text-white' : 'text-ink dark:text-white'
                }>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </Section>

      <Section title="Day preferences">
        <Pressable
          onPress={() => setPicker('start')}
          className="mb-3 rounded-2xl border border-line bg-card px-4 py-3 dark:border-line-dark dark:bg-card-dark">
          <Text className="text-sm text-ink-muted">Start of day</Text>
          <Text className="mt-1 text-ink dark:text-white">{settings.startOfDay}</Text>
        </Pressable>
        <Pressable
          onPress={() => setPicker('end')}
          className="rounded-2xl border border-line bg-card px-4 py-3 dark:border-line-dark dark:bg-card-dark">
          <Text className="text-sm text-ink-muted">End of day</Text>
          <Text className="mt-1 text-ink dark:text-white">{settings.endOfDay}</Text>
        </Pressable>
        <Text className="mb-2 mt-4 text-sm text-ink-muted">Week starts on</Text>
        <View className="flex-row gap-2">
          <Pressable
            onPress={() => void run(() => saveSettings({ weekStartsOn: 1 }))}
            className={`rounded-full px-4 py-2 ${settings.weekStartsOn === 1 ? 'bg-accent' : 'bg-card dark:bg-card-dark'}`}>
            <Text className={settings.weekStartsOn === 1 ? 'text-white' : 'text-ink dark:text-white'}>Monday</Text>
          </Pressable>
          <Pressable
            onPress={() => void run(() => saveSettings({ weekStartsOn: 0 }))}
            className={`rounded-full px-4 py-2 ${settings.weekStartsOn === 0 ? 'bg-accent' : 'bg-card dark:bg-card-dark'}`}>
            <Text className={settings.weekStartsOn === 0 ? 'text-white' : 'text-ink dark:text-white'}>Sunday</Text>
          </Pressable>
        </View>
      </Section>

      <Section title="Screen time">
        <View className="rounded-2xl bg-card px-4 py-4 dark:bg-card-dark">
          <Text className="text-base font-semibold text-ink dark:text-white">On-device usage only</Text>
          <Text className="mt-1 text-sm leading-5 text-ink-muted">
            Dayflow reads Android usage access to show screen time. App names and durations stay on this phone. Passwords,
            messages, and browsing content are never collected.
          </Text>
          <Text className="mt-2 text-sm text-ink-muted">
            Usage access: {supported ? (granted ? 'enabled' : 'disabled') : 'unavailable on this platform'}
          </Text>
          {lastSyncedAt ? (
            <Text className="mt-1 text-sm text-ink-muted">Last usage refresh: {new Date(lastSyncedAt).toLocaleString()}</Text>
          ) : null}
        </View>
        {supported && !granted ? (
          <Pressable onPress={() => void openSettings()} className="mt-3 self-start rounded-full bg-accent px-4 py-2">
            <Text className="text-sm font-semibold text-white">Open usage access settings</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() =>
            Alert.alert('Delete usage history', 'This removes stored screen-time records from this device.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete', style: 'destructive', onPress: () => void run(clearHistory) },
            ])
          }
          className="mt-3 rounded-2xl border border-danger px-4 py-4">
          <Text className="text-base font-medium text-danger">Delete usage history</Text>
        </Pressable>
      </Section>

      <Section title="Categories">
        <Pressable onPress={() => router.push('/categories')} className="rounded-2xl bg-card px-4 py-4 dark:bg-card-dark">
          <Text className="text-base text-ink dark:text-white">Manage categories</Text>
        </Pressable>
      </Section>

      <Section title="Data">
        <Pressable
          onPress={() =>
            Alert.alert('Clear application data', 'This removes tasks, reviews, usage history, and custom categories from this device and deletes your cloud planner copy. This cannot be undone.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Clear', style: 'destructive', onPress: () => void run(wipeData) },
            ])
          }
          className="rounded-2xl border border-danger px-4 py-4">
          <Text className="text-base font-medium text-danger">Clear application data</Text>
        </Pressable>
      </Section>

      <Section title="About">
        <View className="rounded-2xl bg-card px-4 py-4 dark:bg-card-dark">
          <Text className="text-base font-semibold text-ink dark:text-white">Dayflow</Text>
          <Text className="mt-1 text-sm leading-5 text-ink-muted">
            Offline daily planner with local reminders, missed-task tracking, and productivity analytics. Version 1.0.0.
          </Text>
        </View>
      </Section>

      {picker ? (
        <DateTimePicker
          value={combineDateAndTime('2026-01-01', picker === 'start' ? settings.startOfDay : settings.endOfDay)}
          mode="time"
          onChange={onPick}
        />
      ) : null}
    </Screen>
  );
}

function Row({
  label,
  value,
  onValueChange,
}: {
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}) {
  return (
    <View className="mb-2 flex-row items-center justify-between rounded-2xl bg-card px-4 py-3 dark:bg-card-dark">
      <Text className="mr-3 flex-1 text-base text-ink dark:text-white">{label}</Text>
      <Switch accessibilityLabel={label} value={value} onValueChange={onValueChange} />
    </View>
  );
}
