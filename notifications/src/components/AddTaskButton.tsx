import { Pressable } from 'react-native';
import { Plus } from '@/components/icons';
import { router } from 'expo-router';
import Animated, { FadeInUp } from 'react-native-reanimated';

export function AddTaskButton({ date }: { date?: string }) {
  return (
    <Animated.View entering={FadeInUp.duration(280)} className="absolute bottom-24 right-5">
      <Pressable
        accessibilityLabel="Add task"
        onPress={() => router.push({ pathname: '/task/new', params: date ? { date } : {} })}
        className="h-14 w-14 items-center justify-center rounded-full bg-accent"
        style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.94 : 1 }] })}>
        <Plus size={26} color="#FFFFFF" />
      </Pressable>
    </Animated.View>
  );
}
