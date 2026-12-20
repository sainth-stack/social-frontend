import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { Screen } from '@/components/ui/Screen';
import { usePlanner } from '@/contexts/PlannerContext';

const COLORS = ['#3D5AFE', '#7C5CFC', '#1F8A4C', '#C47B17', '#0F8B8D', '#C2413B', '#6B7280'];

export function CategoriesScreen() {
  const { categories, addCategory, editCategory, removeCategory } = usePlanner();
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[0]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState('');

  return (
    <Screen>
      <Text className="mt-2 text-3xl font-semibold tracking-tight text-ink dark:text-white">Categories</Text>
      <View className="mt-5 rounded-3xl border border-line bg-card p-4 dark:border-line-dark dark:bg-card-dark">
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="New category"
          placeholderTextColor="#9A9EA6"
          className="rounded-2xl border border-line px-4 py-3 text-ink dark:border-line-dark dark:text-white"
        />
        <View className="mt-3 flex-row gap-2">
          {COLORS.map((item) => (
            <Pressable
              key={item}
              onPress={() => setColor(item)}
              className={`h-8 w-8 rounded-full ${color === item ? 'border-2 border-ink dark:border-white' : ''}`}
              style={{ backgroundColor: item }}
            />
          ))}
        </View>
        <Pressable
          onPress={() => {
            if (!name.trim()) return;
            void addCategory(name, color).then(() => setName(''));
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
                    void editCategory(category.id, editingName).then(() => setEditingId(null));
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
                <Pressable onPress={() => void removeCategory(category.id)}>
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
