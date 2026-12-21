import { useState, type ReactNode } from 'react';
import { Alert, Linking, Platform, Pressable, Switch, Text, TextInput, View } from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { router } from 'expo-router';

import { ChevronRight } from '@/components/icons';
import { Screen } from '@/components/ui/Screen';
import { REMINDER_OPTIONS } from '@/constants/planner';
import { useAuth } from '@/contexts/AuthContext';
import { usePlanner } from '@/contexts/PlannerContext';
import { useScreenTime } from '@/contexts/ScreenTimeContext';
import type { ThemePreference } from '@/types';
import { combineDateAndTime, formatTimeLabel, toTimeKey } from '@/utils/date';
import { BackButton, Button, Card, Chip, Divider, Feedback, Header, Section } from '@/components/ui/Controls';
import { sendTestNotification } from '@/services/NotificationManager';
import { palette, useTheme } from '@/theme/tokens';

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function SettingsScreen() {
  const theme = useTheme();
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
      <BackButton />
      <Header title="Settings" subtitle="Personalize your planner, reminders and privacy." />
      {error ? <Feedback error message={error} /> : null}

      <Section title="Account">
        <Card>
          <Text className="text-base font-semibold text-ink dark:text-white">{user?.email ?? 'Signed in'}</Text>
          <Text className="mt-1 text-sm leading-5 text-ink-muted">Goals, check-ins, categories, reviews and settings sync to your Dayflow AI account.</Text>
          <View className="mt-4">
            <Button title="Sign out" variant="secondary" onPress={() =>
              Alert.alert('Sign out', 'Sign out of Dayflow AI on this device?', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Sign out', style: 'destructive', onPress: () => void run(signOut) },
              ])} />
          </View>
        </Card>
      </Section>

      <Section title="Profile">
        <TextInput
          value={name}
          onChangeText={setName}
          accessibilityLabel="Your display name"
          onEndEditing={() => void run(() => saveSettings({ displayName: name.trim() }))}
          placeholder="Your name"
          placeholderTextColor={theme.muted}
          className="min-h-12 rounded-2xl border border-line bg-card px-4 py-3 text-base text-ink dark:border-line-dark dark:bg-card-dark dark:text-white"
        />
      </Section>

      <Section title="Cloud backup">
        <Card>
          <Text className="font-semibold text-ink dark:text-white">{syncStatus === 'syncing' ? 'Saving your cloud copy…' : syncStatus === 'pending' ? 'Changes waiting to sync' : syncStatus === 'error' ? 'Cloud sync needs attention' : 'Cloud copy saved'}</Text>
          <Text className="mt-1 text-sm leading-5 text-ink-muted">{syncError ?? 'Your planner saves on this device first. Cloud backup runs in the background.'}</Text>
          {cloudSyncedAt ? <Text className="mt-2 text-xs text-ink-faint">Last synced {new Date(cloudSyncedAt).toLocaleString()}</Text> : null}
          <View className="mt-4"><Button title="Sync now" loading={syncStatus === 'syncing'} variant="secondary" onPress={() => void run(retrySync)} /></View>
        </Card>
      </Section>

      <Section title="Appearance">
        <View className="flex-row gap-2">
          {THEMES.map((item) => <Chip key={item.value} small label={item.label} selected={settings.theme === item.value} onPress={() => void run(() => saveSettings({ theme: item.value }))} />)}
        </View>
      </Section>

      <Section title="Notifications">
        {reminderError ? <Feedback error message={reminderError} /> : null}
        <Card className="py-1">
          <ToggleRow label="Enable reminders" value={settings.notificationsEnabled} onValueChange={(value) => void run(() => saveSettings({ notificationsEnabled: value }))} />
          <Divider />
          <ToggleRow label="Notify before start" value={settings.notifyBefore} onValueChange={(value) => void run(() => saveSettings({ notifyBefore: value }))} />
          <Divider />
          <ToggleRow label="Notify at scheduled time" value={settings.notifyAtTime} onValueChange={(value) => void run(() => saveSettings({ notifyAtTime: value }))} />
        </Card>
        <Text className="mb-2 mt-4 text-sm text-ink-muted">Default reminder</Text>
        <View className="flex-row flex-wrap gap-2">
          {REMINDER_OPTIONS.map((item) => (
            <Chip key={String(item.value)} small label={item.label} selected={settings.defaultReminderMinutes === item.value}
              onPress={() => void run(() => saveSettings({ defaultReminderMinutes: item.value ?? 0 }))} />
          ))}
        </View>
        <View className="mt-4">
          {permission === 'granted' ? (
            <Button title="Send a test reminder" variant="secondary" onPress={() => void run(sendTestNotification)} />
          ) : (
            <Button title={permission === 'denied' ? 'Open notification settings' : 'Allow notifications'} onPress={() => void run(permission === 'denied' ? () => Linking.openSettings() : enableNotifications)} />
          )}
        </View>
      </Section>

      <Section title="Day preferences">
        <Card className="py-1">
          <LinkRow label="Start of day" value={formatTimeLabel(settings.startOfDay)} onPress={() => setPicker('start')} />
          <Divider />
          <LinkRow label="End of day" value={formatTimeLabel(settings.endOfDay)} onPress={() => setPicker('end')} />
          <Divider />
          <LinkRow label="Categories" onPress={() => router.push('/categories')} />
        </Card>
        <Text className="mb-2 mt-4 text-sm text-ink-muted">Week starts on</Text>
        <View className="flex-row gap-2">
          <Chip small label="Monday" selected={settings.weekStartsOn === 1} onPress={() => void run(() => saveSettings({ weekStartsOn: 1 }))} />
          <Chip small label="Sunday" selected={settings.weekStartsOn === 0} onPress={() => void run(() => saveSettings({ weekStartsOn: 0 }))} />
        </View>
      </Section>

      <Section title="Screen time">
        <Card>
          <Text className="text-base font-semibold text-ink dark:text-white">On-device usage only</Text>
          <Text className="mt-1 text-sm leading-5 text-ink-muted">
            Dayflow AI reads {Platform.OS === 'ios' ? 'Apple Screen Time' : 'Android usage access'} to show screen time. App names and durations stay on this phone. Passwords, messages and browsing content are never collected.
          </Text>
          <Text className="mt-2 text-sm text-ink-muted">{Platform.OS === 'ios' ? 'Screen Time access' : 'Usage access'}: {supported ? (granted ? 'enabled' : 'disabled') : 'unavailable on this platform'}</Text>
          {lastSyncedAt ? <Text className="mt-1 text-xs text-ink-faint">Last usage refresh: {new Date(lastSyncedAt).toLocaleString()}</Text> : null}
          <View className="mt-4 gap-2">
            {supported && !granted ? <Button title={Platform.OS === 'ios' ? 'Allow Screen Time access' : 'Open usage access settings'} onPress={() => void openSettings()} /> : null}
            <Button title="Delete usage history" variant="danger" onPress={() =>
              Alert.alert('Delete usage history', 'This removes stored screen-time records from this device.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => void run(clearHistory) },
              ])} />
          </View>
        </Card>
      </Section>

      <Section title="Data">
        <Card>
          <Text className="text-sm leading-5 text-ink-muted">
            Bank statement files are deleted right after they are read; only the transactions are kept in your account. Clearing data removes everything below.
          </Text>
          <View className="mt-4">
            <Button title="Clear application data" variant="danger" onPress={() =>
              Alert.alert('Clear application data', 'This removes goals, check-ins, reviews, usage history, money accounts and transactions, assistant chats and custom categories, and deletes your cloud copy. This cannot be undone.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Clear', style: 'destructive', onPress: () => void run(wipeData) },
              ])} />
          </View>
        </Card>
      </Section>

      <Text className="mt-8 text-center text-xs leading-5 text-ink-faint">Dayflow AI 1.0.0 · planner, goals, money and an assistant that knows them.</Text>

      {picker ? (
        <DateTimePicker value={combineDateAndTime('2026-01-01', picker === 'start' ? settings.startOfDay : settings.endOfDay)} mode="time" onChange={onPick} />
      ) : null}
    </Screen>
  );
}

function ToggleRow({ label, value, onValueChange }: { label: string; value: boolean; onValueChange: (value: boolean) => void }) {
  const theme = useTheme();
  return (
    <View className="min-h-14 flex-row items-center justify-between py-2">
      <Text className="mr-3 flex-1 text-base text-ink dark:text-white">{label}</Text>
      <Switch accessibilityLabel={label} value={value} onValueChange={onValueChange} trackColor={{ true: theme.accent }} thumbColor={palette.white} />
    </View>
  );
}

function LinkRow({ label, value, onPress }: { label: string; value?: ReactNode; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} className="min-h-14 flex-row items-center gap-2 py-2 active:opacity-70">
      <Text className="flex-1 text-base text-ink dark:text-white">{label}</Text>
      {value ? <Text className="text-base text-ink-muted">{value}</Text> : null}
      <ChevronRight size={18} color={theme.muted} />
    </Pressable>
  );
}
