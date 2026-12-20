import { useState } from 'react';
import { View } from 'react-native';

import { Screen } from '@/components/ui/Screen';
import { useAuth } from '@/contexts/AuthContext';
import { Button, Card, Feedback, Header, TextField } from '@/components/ui/Controls';

export function LoginScreen() {
  const { configured, signInGoogle, signInEmail, signUpEmail } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const run = async (action: () => Promise<void>) => {
    try {
      setBusy(true);
      setMessage(null);
      setFailed(false);
      await action();
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : 'Could not sign in. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const withEmail = (action: () => Promise<void>) => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || !password) {
      setFailed(true);
      setMessage('Enter a valid email address and your password.');
      return;
    }
    void run(action);
  };

  return <Screen>
    <View className="mt-10"><Header eyebrow="Welcome to Dayflow" title="A calmer day starts here." subtitle="Plan with intention. Keep your promises to yourself. Your planner syncs securely; screen time stays on your device." /></View>
    {!configured ? <Feedback error message="Sign-in is not available yet. This build needs its account service configured." /> : null}
    <Card><View className="gap-4">
      <Button title="Continue with Google" variant="secondary" disabled={busy || !configured} onPress={() => void run(signInGoogle)} />
      <TextField label="Email address" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail} placeholder="you@example.com" editable={!busy} />
      <TextField label="Password" secureTextEntry autoComplete="current-password" value={password} onChangeText={setPassword} placeholder="Your password" editable={!busy} />
      {message ? <Feedback message={message} error={failed} /> : null}
      <Button title="Sign in" loading={busy} disabled={!configured} onPress={() => withEmail(() => signInEmail(email.trim(), password))} />
      <Button title="Create an account" variant="secondary" disabled={busy || !configured} onPress={() => withEmail(async () => {
        const result = await signUpEmail(email.trim(), password);
        if (result.needsConfirmation) setMessage('Check your inbox to confirm your account, then sign in.');
      })} />
    </View></Card>
  </Screen>;
}
