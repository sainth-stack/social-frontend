import { type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { tokens, useTheme } from '@/theme/tokens';
import { Button } from './Controls';

// Android runs edge-to-edge, so the window no longer resizes for the keyboard; pad on both platforms.
export const keyboardBehavior = Platform.OS === 'web' ? undefined : 'padding';

interface ScreenProps {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
}

export function Screen({ children, scroll = true, padded = true, refreshing = false, onRefresh }: ScreenProps) {
  const theme = useTheme();
  const content = (
    <View style={{ width: '100%', maxWidth: tokens.contentWidth, alignSelf: 'center' }} className={`${scroll ? '' : 'flex-1'} ${padded ? 'px-5' : ''}`}>{children}</View>
  );

  return (
    <SafeAreaView className="flex-1 bg-canvas dark:bg-canvas-dark" edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={keyboardBehavior}>
      {scroll ? (
        <ScrollView
          className="flex-1"
          contentContainerClassName="pb-40"
          showsVerticalScrollIndicator={false}
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} colors={[theme.accent]} /> : undefined}
          keyboardShouldPersistTaps="handled">
          {content}
        </ScrollView>
      ) : (
        content
      )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function LoadingState({ label = 'Loading' }: { label?: string }) {
  return (
    <View className="flex-1 items-center justify-center bg-canvas dark:bg-canvas-dark">
      <ActivityIndicator color="#3D5AFE" />
      <Text className="mt-3 text-sm text-ink-muted">{label}</Text>
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View className="flex-1 items-center justify-center bg-canvas px-8 dark:bg-canvas-dark">
      <Text className="text-center text-base text-danger">{message}</Text>
      {onRetry ? <View className="mt-4"><Button title="Try again" onPress={onRetry} /></View> : null}
    </View>
  );
}
