import { Text, View } from 'react-native';
import { Inbox } from '@/components/icons';

interface EmptyStateProps {
  title: string;
  message: string;
}

export function EmptyState({ title, message }: EmptyStateProps) {
  return (
    <View className="items-center rounded-3xl border border-line bg-card px-6 py-10 dark:border-line-dark dark:bg-card-dark">
      <View className="mb-3 h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft dark:bg-[#23283A]">
        <Inbox size={22} color="#3D5AFE" />
      </View>
      <Text className="text-base font-semibold text-ink dark:text-white">{title}</Text>
      <Text className="mt-1 text-center text-sm leading-5 text-ink-muted">{message}</Text>
    </View>
  );
}
