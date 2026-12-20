import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Inbox } from '@/components/icons';
import { Button } from '@/components/ui/Controls';
import { useTheme } from '@/theme/tokens';

interface EmptyStateProps {
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: ReactNode;
  footer?: ReactNode;
}

export function EmptyState({ title, message, actionLabel, onAction, icon, footer }: EmptyStateProps) {
  const theme = useTheme();
  return (
    <View className="items-center rounded-3xl border border-line bg-card px-6 py-10 dark:border-line-dark dark:bg-card-dark">
      <View className="mb-3 h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft dark:bg-canvas-dark">
        {icon ?? <Inbox size={22} color={theme.accent} />}
      </View>
      <Text className="text-center text-base font-semibold text-ink dark:text-white">{title}</Text>
      <Text className="mt-1 text-center text-sm leading-5 text-ink-muted">{message}</Text>
      {actionLabel && onAction ? <View className="mt-5"><Button title={actionLabel} onPress={onAction} /></View> : null}
      {footer ? <View className="mt-4">{footer}</View> : null}
    </View>
  );
}
