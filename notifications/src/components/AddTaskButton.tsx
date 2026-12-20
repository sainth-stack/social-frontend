import { Pressable } from 'react-native';
import { Plus } from '@/components/icons';
import { router } from 'expo-router';
import Animated, { FadeInUp } from 'react-native-reanimated';

/** Sits directly above the assistant button (bottom 20 + 56 + 12 gap). */
export function AddTaskButton({ date }: { date?: string }) {
  return (
    <Animated.View entering={FadeInUp.duration(280)} className="absolute right-5" style={{ bottom: 88 }}>
      <Pressable
        accessibilityLabel="Add task"
        onPress={() => router.push({ pathname: '/task/new', params: date ? { date } : {} })}
        className="h-14 w-14 items-center justify-center rounded-full bg-accent"
        style={({ pressed }) => ({
          transform: [{ scale: pressed ? 0.94 : 1 }],
          shadowColor: '#3D5AFE',
          shadowOpacity: 0.3,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
          elevation: 6,
        })}>
        <Plus size={26} color="#FFFFFF" />
      </Pressable>
    </Animated.View>
  );
}
