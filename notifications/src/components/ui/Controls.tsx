import type { ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { palette, useTheme } from '@/theme/tokens';

export function Button({ title, onPress, variant = 'primary', loading = false, disabled = false }: {
  title: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'danger'; loading?: boolean; disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading} onPress={onPress}
      className={`min-h-12 flex-row items-center justify-center gap-2 rounded-2xl px-5 py-3 ${variant === 'primary' ? 'bg-accent' : 'border border-line bg-card dark:border-line-dark dark:bg-card-dark'} ${disabled || loading ? 'opacity-50' : 'active:opacity-80'}`}>
      {loading ? <ActivityIndicator color={variant === 'primary' ? palette.white : theme.accent} /> : null}
      <Text className={`text-base font-semibold ${variant === 'primary' ? 'text-white' : variant === 'danger' ? 'text-danger' : 'text-ink dark:text-white'}`}>{title}</Text>
    </Pressable>
  );
}

export function Header({ title, subtitle, eyebrow, right }: { title: string; subtitle?: string; eyebrow?: string; right?: ReactNode }) {
  return (
    <View className="mb-6 mt-3 flex-row items-start justify-between gap-3">
      <View className="flex-1">
        {eyebrow ? <Text className="mb-2 text-xs font-semibold uppercase tracking-widest text-accent dark:text-accent-dark">{eyebrow}</Text> : null}
        <Text accessibilityRole="header" className="text-3xl font-bold tracking-tight text-ink dark:text-white">{title}</Text>
        {subtitle ? <Text className="mt-2 text-sm leading-6 text-ink-muted dark:text-slate-400">{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <View className={`rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark ${className}`}>{children}</View>;
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <View className="mt-6"><View className="mb-3 flex-row items-center justify-between gap-3">
    <Text accessibilityRole="header" className="flex-1 text-base font-semibold text-ink dark:text-white">{title}</Text>{action}
  </View>{children}</View>;
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={onPress}
    className={`min-h-11 items-center justify-center rounded-full border px-4 py-3 ${selected ? 'border-accent bg-accent' : 'border-line bg-card dark:border-line-dark dark:bg-card-dark'}`}>
    <Text className={`text-sm font-medium ${selected ? 'text-white' : 'text-ink dark:text-white'}`}>{label}</Text>
  </Pressable>;
}

export function TextField({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  const theme = useTheme();
  return <View><Text className="mb-2 text-sm font-medium text-ink dark:text-white">{label}</Text>
    <TextInput accessibilityLabel={label} placeholderTextColor={theme.muted}
      className={`min-h-12 rounded-2xl border bg-card px-4 py-3 text-base text-ink dark:bg-card-dark dark:text-white ${error ? 'border-danger' : 'border-line dark:border-line-dark'}`} {...props} />
    {error ? <Text accessibilityLiveRegion="polite" className="mt-2 text-sm text-danger">{error}</Text> : null}
  </View>;
}

export function Feedback({ message, error = false }: { message: string; error?: boolean }) {
  return <View className="my-3 rounded-2xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
    <Text accessibilityLiveRegion="polite" className={`text-sm leading-5 ${error ? 'text-danger' : 'text-ink dark:text-white'}`}>{message}</Text>
  </View>;
}

export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <View className="flex-1 justify-end bg-black/50">
      <Pressable accessibilityRole="button" accessibilityLabel="Close sheet" onPress={onClose} className="flex-1" />
      <SafeAreaView edges={['bottom']} className="max-h-[85%] rounded-t-3xl bg-card dark:bg-card-dark" accessibilityViewIsModal>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="p-6">
          <Text accessibilityRole="header" className="mb-5 text-xl font-semibold text-ink dark:text-white">{title}</Text>
          <View className="gap-3">{children}<Button title="Cancel" variant="secondary" onPress={onClose} /></View>
        </ScrollView>
      </SafeAreaView>
    </View>
  </Modal>;
}