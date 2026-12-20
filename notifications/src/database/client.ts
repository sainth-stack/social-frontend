import * as SQLite from 'expo-sqlite';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { DATABASE_NAME } from '@/constants/planner';
import { migrateDb } from '@/database/migrations';
import { supabase } from '@/lib/supabase';
import { createAsyncQueue } from '@/utils/asyncQueue';

const databases = new Map<string, Promise<SQLite.SQLiteDatabase>>();
const selectDatabase = createAsyncQueue();
let legacyOwner: string | null = null;

async function getDatabaseName(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const userId = data.session?.user.id;
  if (!userId) throw new Error('Sign in to open your planner.');
  return selectDatabase(async () => {
    const key = 'dayflow:legacy-database-owner';
    if (!legacyOwner) legacyOwner = await AsyncStorage.getItem(key);
    if (!legacyOwner) { await AsyncStorage.setItem(key, userId); legacyOwner = userId; }
    return legacyOwner === userId ? DATABASE_NAME : `dayflow-${userId.replace(/[^a-zA-Z0-9-]/g, '')}.db`;
  });
}

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  const name = await getDatabaseName();
  let databasePromise = databases.get(name);
  if (!databasePromise) {
    databasePromise = (async () => {
      const db = await SQLite.openDatabaseAsync(name);
      await migrateDb(db);
      return db;
    })().catch((error) => {
      databases.delete(name);
      throw error;
    });
    databases.set(name, databasePromise);
  }

  return databasePromise;
}

export async function resetDatabaseConnection(): Promise<void> {
  const pending = [...databases.values()];
  databases.clear();
  for (const promise of pending) { const db = await promise; await db.closeAsync(); }
}
