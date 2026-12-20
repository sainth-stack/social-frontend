import { useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';

import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';
import { Button, Feedback, Header } from '@/components/ui/Controls';

const COLORS = ['#3D5AFE', '#7C5CFC', '#1F8A4C', '#C47B17', '#0F8B8D', '#C2413B', '#6B7280'];

export function CategoriesScreen() {
  const { categories, addCategory, editCategory, removeCategory } = usePlanner();
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[0]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await action(); } catch (error) { setError(error instanceof Error ? error.message : 'Could not update this category.'); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Header title="Organize your priorities" subtitle="Create a little structure for work, wellbeing, and everything in between." right={<Button title="Back" variant="secondary" onPress={() => router.back()} />} />
      {error ? <Feedback message={error} error /> : null}
      <View className="mt-5 rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="New category"
          placeholderTextColor="#9A9EA6"
          className="rounded-2xl border border-line px-4 py-3 text-ink dark:border-line-dark dark:text-white"
        />
        <View className="mt-3 flex-row flex-wrap gap-2">
          {COLORS.map((item) => (
            <Pressable
              key={item}
              accessibilityRole="button"
              accessibilityLabel={`Category color ${item}`}
              accessibilityState={{ selected: color === item }}
              onPress={() => setColor(item)}
              className={`h-11 w-11 rounded-full ${color === item ? 'border-2 border-ink dark:border-white' : ''}`}
              style={{ backgroundColor: item }}
            />
          ))}
        </View>
        <Pressable
          onPress={() => {
            if (!name.trim()) return;
            void run(async () => { await addCategory(name.trim(), color); setName(''); });
          }}
          className="mt-4 items-center rounded-2xl bg-accent py-3">
          <Text className="font-semibold text-white">Add category</Text>
        </Pressable>
      </View>

      <View className="mt-5">
        {categories.map((category) => (
          <View
            key={category.id}
            className="mb-3 rounded-2xl border border-line bg-card px-4 py-3 dark:border-line-dark dark:bg-card-dark">
            <View className="flex-row items-center">
              <View className="mr-3 h-3 w-3 rounded-full" style={{ backgroundColor: category.color }} />
              {editingId === category.id ? (
                <TextInput
                  value={editingName}
                  onChangeText={setEditingName}
                  className="flex-1 text-base text-ink dark:text-white"
                />
              ) : (
                <Text className="flex-1 text-base text-ink dark:text-white">{category.name}</Text>
              )}
              {editingId === category.id ? (
                <Pressable
                  onPress={() => {
                    if (!editingName.trim()) { setError('Enter a category name.'); return; }
                    void run(async () => { await editCategory(category.id, editingName.trim()); setEditingId(null); });
                  }}>
                  <Text className="text-sm text-accent">Save</Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => {
                    setEditingId(category.id);
                    setEditingName(category.name);
                  }}>
                  <Text className="mr-4 text-sm text-accent">Rename</Text>
                </Pressable>
              )}
              {!category.isDefault ? (
                <Pressable accessibilityRole="button" className="min-h-11 justify-center" onPress={() => Alert.alert('Delete category?', 'Your tasks will be kept without this category.', [
                  { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void run(() => removeCategory(category.id)) },
                ])}>
                  <Text className="text-sm text-danger">Delete</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ))}
      </View>
    </Screen>
  );
}
