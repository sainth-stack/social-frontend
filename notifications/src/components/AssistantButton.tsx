import { Pressable } from 'react-native';
import { router } from 'expo-router';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Sparkles } from '@/components/icons';
import { useTheme } from '@/theme/tokens';

/** Floating entry to the assistant, shown on every tab just above the tab bar. */
export function AssistantButton({ bottom }: { bottom: number }) {
  const theme = useTheme();
  return (
    <Animated.View entering={FadeIn.duration(240)} pointerEvents="box-none" style={{ position: 'absolute', right: 20, bottom }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Ask the assistant"
        onPress={() => router.push('/assistant')}
        className="h-14 w-14 items-center justify-center rounded-full border border-line bg-card dark:border-line-dark dark:bg-card-dark"
        style={({ pressed }) => ({
          transform: [{ scale: pressed ? 0.94 : 1 }],
          shadowColor: '#000',
          shadowOpacity: 0.12,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
          elevation: 6,
        })}>
        <Sparkles size={24} color={theme.accent} />
      </Pressable>
    </Animated.View>
  );
}
