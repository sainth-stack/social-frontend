import { useRef, useState, type Ref } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { BrandLockup } from '@/components/Brand';
import { Eye, EyeOff, ShieldCheck } from '@/components/icons';
import { Button, Feedback, SegmentedControl, TextField } from '@/components/ui/Controls';
import { Screen } from '@/components/ui/Screen';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/theme/tokens';

type Mode = 'signin' | 'signup' | 'forgot';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const COPY: Record<Mode, { title: string; subtitle: string; submit: string }> = {
  signin: { title: 'Welcome back', subtitle: 'Sign in to pick up your plan, goals and money right where you left them.', submit: 'Sign in' },
  signup: { title: 'Create your account', subtitle: 'Plan your days, reach your goals and understand your spending, with an assistant that knows it all.', submit: 'Create account' },
  forgot: { title: 'Reset your password', subtitle: "Enter the email you signed up with and we'll send you a link to choose a new password.", submit: 'Send reset link' },
};

export function LoginScreen() {
  const { configured, signInGoogle, signInEmail, signUpEmail, resetPassword } = useAuth();
  const [mode, setMode] = useState<Mode>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'email' | 'google' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const copy = COPY[mode];

  const switchMode = (next: Mode) => {
    setMode(next);
    setMessage(null);
    setFailed(false);
  };

  const run = async (kind: 'email' | 'google', action: () => Promise<void>) => {
    try {
      setBusy(kind);
      setMessage(null);
      setFailed(false);
      await action();
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const fail = (text: string) => {
    setFailed(true);
    setMessage(text);
  };

  const submit = () => {
    if (busy) return;
    if (!EMAIL_PATTERN.test(email.trim())) return fail('Enter a valid email address.');
    if (mode === 'forgot') {
      void run('email', async () => {
        await resetPassword(email.trim());
        setMessage('If an account exists for this email, a reset link is on its way. Open it, choose a new password, then sign in here.');
      });
      return;
    }
    if (mode === 'signup' && password.length < 8) return fail('Use at least 8 characters for your password.');
    if (!password) return fail('Enter your password.');
    void run('email', () => (mode === 'signup' ? signUpEmail(email.trim(), password, fullName) : signInEmail(email.trim(), password)));
  };

  return (
    <Screen>
      <View className="mt-8">
        <BrandLockup size={40} />
      </View>

      <Text accessibilityRole="header" className="mt-10 text-[32px] font-bold leading-10 tracking-tight text-ink dark:text-white">{copy.title}</Text>
      <Text className="mt-2 text-[15px] leading-6 text-ink-muted">{copy.subtitle}</Text>

      {mode !== 'forgot' ? (
        <View className="mt-7">
          <SegmentedControl<Mode> value={mode} onChange={switchMode} options={[{ value: 'signin', label: 'Sign in' }, { value: 'signup', label: 'Create account' }]} />
        </View>
      ) : null}

      {!configured ? <Feedback error message="Sign-in is not available yet. This build needs its server address configured." /> : null}

      <View className="mt-6 gap-4">
        {mode !== 'forgot' ? (
          <>
            <GoogleButton loading={busy === 'google'} disabled={busy !== null || !configured} onPress={() => void run('google', signInGoogle)} />
            <View className="flex-row items-center gap-3">
              <View className="h-px flex-1 bg-line dark:bg-line-dark" />
              <Text className="text-xs font-medium text-ink-faint">or with email</Text>
              <View className="h-px flex-1 bg-line dark:bg-line-dark" />
            </View>
          </>
        ) : null}

        {mode === 'signup' ? (
          <TextField label="Your name" autoComplete="name" textContentType="name" value={fullName} onChangeText={setFullName} placeholder="Optional"
            editable={!busy} returnKeyType="next" onSubmitEditing={() => emailRef.current?.focus()} />
        ) : null}
        <TextField ref={emailRef} label="Email" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="emailAddress"
          value={email} onChangeText={setEmail} placeholder="you@example.com" editable={!busy}
          returnKeyType={mode === 'forgot' ? 'send' : 'next'} onSubmitEditing={() => (mode === 'forgot' ? submit() : passwordRef.current?.focus())} />
        {mode !== 'forgot' ? (
          <PasswordField
            ref={passwordRef}
            value={password}
            onChangeText={setPassword}
            editable={!busy}
            placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            textContentType={mode === 'signup' ? 'newPassword' : 'password'}
            returnKeyType="go"
            onSubmitEditing={submit}
            onForgot={mode === 'signin' ? () => switchMode('forgot') : undefined}
          />
        ) : null}

        {message ? <Feedback message={message} error={failed} /> : null}

        <Button title={copy.submit} loading={busy === 'email'} disabled={!configured || busy === 'google'} onPress={submit} />
        {mode === 'forgot' ? (
          <Pressable accessibilityRole="button" onPress={() => switchMode('signin')} hitSlop={8} className="min-h-11 items-center justify-center">
            <Text className="text-sm font-semibold text-accent dark:text-accent-dark">Back to sign in</Text>
          </Pressable>
        ) : null}
      </View>

      <TrustNote />
    </Screen>
  );
}

function GoogleButton({ onPress, loading, disabled }: { onPress: () => void; loading: boolean; disabled: boolean }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Continue with Google" accessibilityState={{ disabled, busy: loading }} disabled={disabled} onPress={onPress}
      className={`min-h-12 flex-row items-center justify-center gap-3 rounded-2xl border border-line bg-card px-5 py-3 dark:border-line-dark dark:bg-card-dark ${disabled && !loading ? 'opacity-50' : 'active:opacity-80'}`}>
      {loading ? <ActivityIndicator color={theme.accent} /> : (
        <Svg width={18} height={18} viewBox="0 0 48 48">
          <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </Svg>
      )}
      <Text className="text-base font-semibold text-ink dark:text-white">Continue with Google</Text>
    </Pressable>
  );
}

function PasswordField({ onForgot, ref, ...props }: TextInputProps & { onForgot?: () => void; ref?: Ref<TextInputInstance> }) {
  const theme = useTheme();
  const [visible, setVisible] = useState(false);
  return (
    <View>
      <View className="mb-2 flex-row items-center justify-between">
        <Text className="text-sm font-medium text-ink dark:text-white">Password</Text>
        {onForgot ? (
          <Pressable accessibilityRole="button" onPress={onForgot} hitSlop={10}>
            <Text className="text-sm font-semibold text-accent dark:text-accent-dark">Forgot password?</Text>
          </Pressable>
        ) : null}
      </View>
      <View className="min-h-12 flex-row items-center rounded-2xl border border-line bg-card dark:border-line-dark dark:bg-card-dark">
        <TextInput ref={ref} accessibilityLabel="Password" secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false} placeholderTextColor={theme.muted}
          className="flex-1 px-4 py-3 text-base text-ink dark:text-white" {...props} />
        <Pressable accessibilityRole="button" accessibilityLabel={visible ? 'Hide password' : 'Show password'} onPress={() => setVisible((value) => !value)}
          className="h-12 w-12 items-center justify-center active:opacity-60">
          {visible ? <EyeOff size={20} color={theme.muted} /> : <Eye size={20} color={theme.muted} />}
        </Pressable>
      </View>
    </View>
  );
}

function TrustNote() {
  const theme = useTheme();
  return (
    <View className="mt-10 flex-row items-start gap-3 rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
      <View className="h-9 w-9 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark">
        <ShieldCheck size={18} color={theme.accent} />
      </View>
      <Text className="flex-1 text-[13px] leading-5 text-ink-muted">
        Your planner and money data sync privately to your account. Screen time never leaves this phone, and statement files are deleted right after they are read.
      </Text>
    </View>
  );
}
