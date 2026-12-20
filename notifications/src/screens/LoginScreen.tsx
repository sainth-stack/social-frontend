import { useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';

import { Screen } from '@/components/ui/Screen';
import { useAuth } from '@/contexts/AuthContext';

export function LoginScreen() {
  const { configured, signInGoogle, signInEmail, signUpEmail } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    try {
      setBusy(true);
      await action();
    } catch (error) {
      Alert.alert('Sign-in failed', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Text className="mt-10 text-3xl font-semibold tracking-tight text-ink dark:text-white">Dayflow</Text>
      <Text className="mt-2 text-base leading-6 text-ink-muted">
        Sign in to sync your planner with Supabase. Screen-time data stays on this device.
      </Text>

      {!configured ? (
        <Text className="mt-6 text-sm text-danger">Supabase environment variables are missing.</Text>
      ) : null}

      <Pressable
        disabled={busy || !configured}
        onPress={() => void run(signInGoogle)}
        className="mt-8 items-center rounded-full bg-accent py-4">
        <Text className="text-base font-semibold text-white">{busy ? 'Please wait…' : 'Continue with Google'}</Text>
      </Pressable>

      <Text className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wide text-ink-muted">Email</Text>
      <TextInput
        autoCapitalize="none"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
        placeholder="Email"
        placeholderTextColor="#9A9EA6"
        className="mb-3 rounded-2xl border border-line bg-card px-4 py-3 text-ink dark:border-line-dark dark:bg-card-dark dark:text-white"
      />
      <TextInput
        secureTextEntry
        value={password}
        onChangeText={setPassword}
        placeholder="Password"
        placeholderTextColor="#9A9EA6"
        className="rounded-2xl border border-line bg-card px-4 py-3 text-ink dark:border-line-dark dark:bg-card-dark dark:text-white"
      />

      <View className="mt-4 flex-row gap-3">
        <Pressable
          disabled={busy || !configured}
          onPress={() => void run(() => signInEmail(email, password))}
          className="flex-1 items-center rounded-full bg-card py-3 dark:bg-card-dark">
          <Text className="font-semibold text-ink dark:text-white">Sign in</Text>
        </Pressable>
        <Pressable
          disabled={busy || !configured}
          onPress={() =>
            void run(async () => {
              const result = await signUpEmail(email, password);
              if (result.needsConfirmation) {
                Alert.alert('Check your email', 'Confirm the account, then sign in.');
              }
            })
          }
          className="flex-1 items-center rounded-full border border-line py-3 dark:border-line-dark">
          <Text className="font-semibold text-ink dark:text-white">Create account</Text>
        </Pressable>
      </View>
    </Screen>
  );
}
