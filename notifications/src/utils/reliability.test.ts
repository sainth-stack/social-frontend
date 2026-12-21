import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import type { Task } from '@/types';
import { SYNC_MIGRATION } from '@/database/syncMigration';
import { createAsyncQueue } from './asyncQueue';
import { notificationTaskId, reminderMessage, reminderMoments } from './reminders';

async function run() {
  const task = { title: 'Read 20 pages', scheduledDate: '2026-12-21', startTime: '09:00', endTime: null, reminderMinutes: 15, anytime: false } as Task;
  const prefs = (notifyBefore: boolean, notifyAtTime: boolean) => ({ notifyBefore, notifyAtTime, startOfDay: '06:00', endOfDay: '22:00' });
  for (const before of [false, true]) {
    for (const atTime of [false, true]) {
      const moments = reminderMoments(task, prefs(before, atTime));
      assert.equal(moments.length, Number(before) + Number(atTime));
      assert.equal(moments.some((moment) => moment.kind === 'at_time'), atTime);
      assert.equal(moments.some((moment) => moment.kind === 'before'), before);
    }
  }
  assert.equal(reminderMoments({ ...task, reminderMinutes: 0 }, prefs(true, false)).length, 0);
  assert.equal(reminderMoments({ ...task, reminderMinutes: null }, prefs(true, false)).length, 0);
  assert.equal(reminderMoments(task, prefs(true, false))[0].date.getHours(), 8);
  assert.equal(reminderMoments(task, prefs(true, false))[0].date.getMinutes(), 45);
  assert.equal(reminderMessage(task, 'before').body, 'Starts in 15 min, at 9:00 AM.');
  assert.equal(reminderMessage({ ...task, reminderMinutes: 60 }, 'before').body, 'Starts in 1 hour, at 9:00 AM.');
  assert.equal(reminderMessage(task, 'at_time').title, 'Read 20 pages');

  // Anytime check-ins: every 4 hours across the user's day, whatever the before/at-time switches say.
  const anytime = { ...task, anytime: true, startTime: '00:00' };
  const nudges = reminderMoments(anytime, prefs(false, false));
  assert.deepEqual(nudges.map((moment) => moment.date.getHours()), [6, 10, 14, 18, 22]);
  assert.deepEqual(nudges.map((moment) => moment.kind), ['anytime_first', 'anytime_again', 'anytime_again', 'anytime_again', 'anytime_last']);
  assert.deepEqual(reminderMoments(anytime, { ...prefs(true, true), startOfDay: '07:30', endOfDay: '21:00' }).map((moment) => `${moment.date.getHours()}:${moment.date.getMinutes()}`), ['7:30', '11:30', '15:30', '19:30']);
  assert.match(reminderMessage(anytime, 'anytime_first').body, /whenever suits you/);
  assert.match(reminderMessage(anytime, 'anytime_last').body, /Last reminder/);
  for (const value of [null, undefined, '', 0, -1, 'bad', {}, true, 1.5, Infinity]) assert.equal(notificationTaskId(value), null);
  assert.equal(notificationTaskId('42'), 42);
  assert.equal(notificationTaskId(42), 42);

  const enqueue = createAsyncQueue();
  const events: string[] = [];
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const first = enqueue(async () => { events.push('first start'); await gate; events.push('first end'); });
  const second = enqueue(async () => { events.push('second'); });
  await Promise.resolve();
  assert.deepEqual(events, ['first start']);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(events, ['first start', 'first end', 'second']);
  await assert.rejects(enqueue(async () => { throw new Error('offline'); }), /offline/);
  assert.equal(await enqueue(async () => 42), 42);

  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE tasks (id INTEGER, status TEXT, scheduled_date TEXT, remote_id TEXT);
      CREATE TABLE categories (remote_id TEXT); CREATE TABLE task_series (remote_id TEXT);
      CREATE TABLE daily_reviews (remote_id TEXT);`);
    db.exec(SYNC_MIGRATION);
    db.exec(SYNC_MIGRATION);
    db.exec(`INSERT INTO tasks VALUES (1, 'pending', '2026-12-21', 'remote-task');
      INSERT INTO tasks VALUES (2, 'pending', '2026-12-21', NULL);
      INSERT INTO categories VALUES ('remote-category');
      INSERT INTO task_series VALUES ('remote-series');
      INSERT INTO daily_reviews VALUES ('remote-review');
      DELETE FROM tasks; DELETE FROM categories; DELETE FROM task_series; DELETE FROM daily_reviews;`);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM cloud_deletions').get()?.count, 4);
    assert.equal(db.prepare("SELECT remote_id FROM cloud_deletions WHERE table_name = 'dayflow_tasks'").get()?.remote_id, 'remote-task');
  } finally { db.close(); }
  console.log('reminder matrix, task links, serialized queues, and deletion migration tests passed');
}

void run().catch((error) => { console.error(error); process.exitCode = 1; });