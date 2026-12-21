import * as Crypto from 'expo-crypto';

import { getDatabase, withTransaction } from '@/database/client';
import type { Category } from '@/types';
import { nowIso } from '@/utils/date';
import { mapCategory, type CategoryRow } from '@/utils/mappers';

export async function listCategories(): Promise<Category[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<CategoryRow>('SELECT * FROM categories ORDER BY is_default DESC, name ASC');
  return rows.map(mapCategory);
}

export async function createCategory(name: string, color: string): Promise<Category> {
  const db = await getDatabase();
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Category name is required.');
  }

  const timestamp = nowIso();
  const result = await db.runAsync(
    'INSERT INTO categories (name, color, is_default, created_at, updated_at, remote_id) VALUES (?, ?, 0, ?, ?, ?)',
    trimmed,
    color,
    timestamp,
    timestamp,
    Crypto.randomUUID(),
  );

  const row = await db.getFirstAsync<CategoryRow>('SELECT * FROM categories WHERE id = ?', result.lastInsertRowId);
  if (!row) throw new Error('Failed to create category.');
  return mapCategory(row);
}

export async function renameCategory(id: number, name: string): Promise<void> {
  const db = await getDatabase();
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Category name is required.');
  await db.runAsync('UPDATE categories SET name = ?, updated_at = ? WHERE id = ?', trimmed, nowIso(), id);
}

export async function deleteCategory(id: number): Promise<void> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<CategoryRow>('SELECT * FROM categories WHERE id = ?', id);
  if (!row) return;
  if (row.is_default === 1) {
    throw new Error('Default categories cannot be deleted.');
  }

  const fallback = await db.getFirstAsync<CategoryRow>(`SELECT * FROM categories WHERE name = 'Other' LIMIT 1`);
  await withTransaction(db, async () => {
    if (fallback) {
      const timestamp = nowIso();
      await db.runAsync('UPDATE tasks SET category_id = ?, updated_at = ? WHERE category_id = ?', fallback.id, timestamp, id);
      await db.runAsync('UPDATE task_series SET category_id = ?, updated_at = ? WHERE category_id = ?', fallback.id, timestamp, id);
      await db.runAsync('UPDATE goals SET category_id = ?, updated_at = ? WHERE category_id = ?', fallback.id, timestamp, id);
    }
    await db.runAsync('DELETE FROM categories WHERE id = ?', id);
  });
}
