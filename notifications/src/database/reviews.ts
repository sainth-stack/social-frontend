import { getDatabase } from '@/database/client';
import type { DailyReview, DailyReviewInput, DayStats } from '@/types';
import { nowIso } from '@/utils/date';
import { mapReview, type ReviewRow } from '@/utils/mappers';

export async function getReviewByDate(dateKey: string): Promise<DailyReview | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<ReviewRow>('SELECT * FROM daily_reviews WHERE review_date = ?', dateKey);
  return row ? mapReview(row) : null;
}

export async function upsertReview(input: DailyReviewInput, stats: DayStats): Promise<DailyReview> {
  const db = await getDatabase();
  const timestamp = nowIso();
  await db.runAsync(
    `INSERT INTO daily_reviews (
      review_date, went_well, could_improve, tomorrow_priority, productivity_percent,
      completed_count, missed_count, skipped_count, created_at, updated_at, remote_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(review_date) DO UPDATE SET
      went_well = excluded.went_well,
      could_improve = excluded.could_improve,
      tomorrow_priority = excluded.tomorrow_priority,
      productivity_percent = excluded.productivity_percent,
      completed_count = excluded.completed_count,
      missed_count = excluded.missed_count,
      skipped_count = excluded.skipped_count,
      updated_at = excluded.updated_at`,
    input.reviewDate,
    input.wentWell.trim() || null,
    input.couldImprove.trim() || null,
    input.tomorrowPriority.trim() || null,
    stats.completionPercent,
    stats.completed,
    stats.missed,
    stats.skipped,
    timestamp,
    timestamp,
    `review-${input.reviewDate}`,
  );

  const saved = await getReviewByDate(input.reviewDate);
  if (!saved) throw new Error('Failed to save daily review.');
  return saved;
}
