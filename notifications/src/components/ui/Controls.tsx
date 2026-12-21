import type { ReactNode, Ref } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { ChevronLeft } from '@/components/icons';
import { palette, useTheme } from '@/theme/tokens';

// Radius scale: surfaces (cards, sheets, banners) rounded-3xl; controls and rows inside surfaces rounded-2xl; chips and pills rounded-full.

export function Button({ title, onPress, variant = 'primary', size = 'md', icon, loading = false, disabled = false }: {
  title: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; size?: 'md' | 'sm'; icon?: ReactNode; loading?: boolean; disabled?: boolean;
}) {
  const theme = useTheme();
  const surface = variant === 'primary' ? 'bg-accent' : variant === 'ghost' ? '' : 'border border-line bg-card dark:border-line-dark dark:bg-card-dark';
  const text = variant === 'primary' ? 'text-white' : variant === 'danger' ? 'text-danger' : variant === 'ghost' ? 'text-accent dark:text-accent-dark' : 'text-ink dark:text-white';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading} onPress={onPress}
      className={`flex-row items-center justify-center gap-2 rounded-2xl ${size === 'sm' ? 'min-h-10 px-4 py-2' : 'min-h-12 px-5 py-3'} ${surface} ${disabled || loading ? 'opacity-50' : 'active:opacity-80'}`}>
      {loading ? <ActivityIndicator color={variant === 'primary' ? palette.white : theme.accent} /> : icon}
      <Text className={`${size === 'sm' ? 'text-sm' : 'text-base'} font-semibold ${text}`}>{title}</Text>
    </Pressable>
  );
}

export function IconButton({ label, onPress, children, tone = 'card' }: { label: string; onPress: () => void; children: ReactNode; tone?: 'card' | 'accent' }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6}
      className={`h-11 w-11 items-center justify-center rounded-full active:opacity-70 ${tone === 'accent' ? 'bg-accent' : 'border border-line bg-card dark:border-line-dark dark:bg-card-dark'}`}>
      {children}
    </Pressable>
  );
}

export function BackButton({ label = 'Back' }: { label?: string }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} hitSlop={8}
      className="mt-3 h-11 flex-row items-center gap-1 self-start rounded-full pr-3 active:opacity-70">
      <ChevronLeft size={22} color={theme.accent} />
      <Text className="text-base font-medium text-accent dark:text-accent-dark">{label}</Text>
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

export function Card({ children, className = '', onPress, label }: { children: ReactNode; className?: string; onPress?: () => void; label?: string }) {
  const style = `rounded-3xl border border-line bg-card p-5 dark:border-line-dark dark:bg-card-dark ${className}`;
  if (onPress) {
    return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} className={`${style} active:opacity-80`}>{children}</Pressable>;
  }
  return <View className={style}>{children}</View>;
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <View className="mt-6"><View className="mb-3 min-h-6 flex-row items-center justify-between gap-3">
    <Text accessibilityRole="header" className="flex-1 text-base font-semibold text-ink dark:text-white">{title}</Text>{action}
  </View>{children}</View>;
}

export function Chip({ label, selected, onPress, small = false, dot }: { label: string; selected: boolean; onPress: () => void; small?: boolean; dot?: string }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={onPress}
    className={`flex-row items-center justify-center gap-1.5 rounded-full border ${small ? 'min-h-9 px-3.5 py-1.5' : 'min-h-11 px-4 py-3'} ${selected ? 'border-accent bg-accent' : 'border-line bg-card dark:border-line-dark dark:bg-card-dark'}`}>
    {dot ? <View className="h-2 w-2 rounded-full" style={{ backgroundColor: selected ? palette.white : dot }} /> : null}
    <Text className={`${small ? 'text-[13px]' : 'text-sm'} font-medium ${selected ? 'text-white' : 'text-ink dark:text-white'}`}>{label}</Text>
  </Pressable>;
}

export function SegmentedControl<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string; icon?: (selected: boolean) => ReactNode }[]; value: T; onChange: (value: T) => void;
}) {
  return <View accessibilityRole="tablist" className="flex-row rounded-full border border-line bg-card p-1 dark:border-line-dark dark:bg-card-dark">
    {options.map((option) => {
      const selected = option.value === value;
      return <Pressable key={option.value} accessibilityRole="tab" accessibilityLabel={option.label} accessibilityState={{ selected }} onPress={() => onChange(option.value)}
        className={`min-h-11 flex-1 flex-row items-center justify-center gap-2 rounded-full ${selected ? 'bg-accent' : 'active:opacity-70'}`}>
        {option.icon?.(selected)}
        <Text className={`text-sm font-semibold ${selected ? 'text-white' : 'text-ink dark:text-white'}`}>{option.label}</Text>
      </Pressable>;
    })}
  </View>;
}

export function TextField({ label, error, ref, ...props }: TextInputProps & { label: string; error?: string; ref?: Ref<TextInputInstance> }) {
  const theme = useTheme();
  return <View><Text className="mb-2 text-sm font-medium text-ink dark:text-white">{label}</Text>
    <TextInput ref={ref} accessibilityLabel={label} placeholderTextColor={theme.muted}
      className={`min-h-12 rounded-2xl border bg-card px-4 py-3 text-base text-ink dark:bg-card-dark dark:text-white ${error ? 'border-danger' : 'border-line dark:border-line-dark'}`} {...props} />
    {error ? <Text accessibilityLiveRegion="polite" className="mt-2 text-sm text-danger">{error}</Text> : null}
  </View>;
}

export function Feedback({ message, error = false }: { message: string; error?: boolean }) {
  return <View className={`my-3 rounded-3xl border p-4 ${error ? 'border-danger/30 bg-danger/5' : 'border-line bg-card dark:border-line-dark dark:bg-card-dark'}`}>
    <Text accessibilityLiveRegion="polite" className={`text-sm leading-5 ${error ? 'text-danger' : 'text-ink dark:text-white'}`}>{message}</Text>
  </View>;
}

export function Sheet({ visible, title, onClose, children, showCancel = true }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; showCancel?: boolean }) {
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <View className="flex-1 justify-end bg-black/50">
      <Pressable accessibilityRole="button" accessibilityLabel="Close sheet" onPress={onClose} className="flex-1" />
      <SafeAreaView edges={['bottom']} className="max-h-[85%] rounded-t-3xl bg-card dark:bg-card-dark" accessibilityViewIsModal>
        <View className="items-center pt-3"><View className="h-1 w-10 rounded-full bg-line dark:bg-line-dark" /></View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="px-6 pb-6 pt-4">
          <Text accessibilityRole="header" className="mb-5 text-xl font-semibold text-ink dark:text-white">{title}</Text>
          <View className="gap-3">{children}{showCancel ? <Button title="Cancel" variant="secondary" onPress={onClose} /> : null}</View>
        </ScrollView>
      </SafeAreaView>
    </View>
  </Modal>;
}

export function Divider() {
  return <View className="h-px bg-line dark:bg-line-dark" />;
}
