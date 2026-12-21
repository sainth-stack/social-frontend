import * as SQLite from 'expo-sqlite';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { DATABASE_NAME } from '@/constants/planner';
import { migrateDb } from '@/database/migrations';
import { getSession, loadSession } from '@/lib/session';
import { createAsyncQueue } from '@/utils/asyncQueue';

const databases = new Map<string, Promise<SQLite.SQLiteDatabase>>();
const selectDatabase = createAsyncQueue();
let legacyOwner: string | null = null;

export async function currentUserId(): Promise<string | null> {
  return (getSession() ?? (await loadSession()))?.user.id ?? null;
}

async function getDatabaseName(): Promise<string> {
  const userId = await currentUserId();
  if (!userId) throw new Error('Sign in to open your planner.');
  return selectDatabase(async () => {
    // The first account to sign in on this device keeps the planner that already exists here.
    const key = 'dayflow:database-owner';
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

const transactions = createAsyncQueue();

/**
 * Runs `task` inside a transaction. All callers share one SQLite connection, so two overlapping transactions
 * would end each other ("cannot commit - no transaction is active"); they run one after another instead.
 * Never call this from inside another transaction's task: it would wait on itself.
 */
export function withTransaction(db: SQLite.SQLiteDatabase, task: () => Promise<void>): Promise<void> {
  return transactions(() => db.withTransactionAsync(task));
}

export async function resetDatabaseConnection(): Promise<void> {
  const pending = [...databases.values()];
  databases.clear();
  for (const promise of pending) { const db = await promise; await db.closeAsync(); }
}
