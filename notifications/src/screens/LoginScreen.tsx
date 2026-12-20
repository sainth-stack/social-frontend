import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Screen } from '@/components/ui/Screen';
import { useAuth } from '@/contexts/AuthContext';
import { Button, Card, Feedback, Header, TextField } from '@/components/ui/Controls';

type Mode = 'signin' | 'signup' | 'forgot';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginScreen() {
  const { configured, signInGoogle, signInEmail, signUpEmail, resetPassword } = useAuth();
  const [mode, setMode] = useState<Mode>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const switchMode = (next: Mode) => {
    setMode(next);
    setMessage(null);
    setFailed(false);
  };

  const run = async (action: () => Promise<void>) => {
    try {
      setBusy(true);
      setMessage(null);
      setFailed(false);
      await action();
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    if (!EMAIL_PATTERN.test(email.trim())) {
      setFailed(true);
      setMessage('Enter a valid email address.');
      return;
    }
    if (mode === 'forgot') {
      void run(async () => {
        await resetPassword(email.trim());
        setMessage('If an account exists for this email, a reset link is on its way. Open it, choose a new password, then sign in here.');
      });
      return;
    }
    if (mode === 'signup' && password.length < 8) {
      setFailed(true);
      setMessage('Use at least 8 characters for your password.');
      return;
    }
    if (!password) {
      setFailed(true);
      setMessage('Enter your password.');
      return;
    }
    void run(() => (mode === 'signup' ? signUpEmail(email.trim(), password, fullName) : signInEmail(email.trim(), password)));
  };

  const title = mode === 'signup' ? 'Create your account' : mode === 'forgot' ? 'Reset your password' : 'Sign in';
  const submitLabel = mode === 'signup' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Sign in';

  return <Screen>
    <View className="mt-10"><Header eyebrow="Welcome to Dayflow" title="A calmer day starts here." subtitle="Plan with intention. Keep your promises to yourself. Your planner syncs securely; screen time stays on your device." /></View>
    {!configured ? <Feedback error message="Sign-in is not available yet. This build needs its server address configured." /> : null}
    <Card><View className="gap-4">
      <Text className="text-lg font-semibold text-ink dark:text-white">{title}</Text>
      {mode !== 'forgot' ? <>
        <Button title="Continue with Google" variant="secondary" disabled={busy || !configured} onPress={() => void run(signInGoogle)} />
        <Text className="text-center text-xs uppercase tracking-wider text-ink-muted dark:text-slate-400">or use email</Text>
      </> : null}
      {mode === 'signup' ? <TextField label="Your name" autoComplete="name" value={fullName} onChangeText={setFullName} placeholder="Optional" editable={!busy} /> : null}
      <TextField label="Email address" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail} placeholder="you@example.com" editable={!busy} />
      {mode !== 'forgot' ? <TextField label="Password" secureTextEntry autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChangeText={setPassword} placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'} editable={!busy} /> : null}
      {message ? <Feedback message={message} error={failed} /> : null}
      <Button title={submitLabel} loading={busy} disabled={!configured} onPress={submit} />
      <View className="flex-row flex-wrap justify-between gap-2">
        {mode === 'signin' ? <>
          <LinkButton label="Forgot password?" onPress={() => switchMode('forgot')} />
          <LinkButton label="Create an account" onPress={() => switchMode('signup')} />
        </> : <LinkButton label="Back to sign in" onPress={() => switchMode('signin')} />}
      </View>
    </View></Card>
  </Screen>;
}

function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8}>
    <Text className="text-sm font-semibold text-accent dark:text-accent-dark">{label}</Text>
  </Pressable>;
}
