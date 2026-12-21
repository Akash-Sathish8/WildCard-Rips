/**
 * Reminders that survive a restart. An alert about something that lasts (a payout past its window)
 * is repeated at most every `everyMs`, and which ones were sent is kept in Postgres
 * (alert_reminders), not in memory: before 2026-12-16 every deploy or restart emailed it again.
 */
import { and, eq, inArray, lte } from 'drizzle-orm';
import { schema, type DbOrTx } from '@rip/db';

/**
 * True when `key` is due (never told, or told at least `everyMs` ago): it is then marked told now,
 * in one statement, so two containers never both send it. If the database can't say, it is due:
 * an alert sent twice beats one never sent.
 */
export async function reminderDue(db: DbOrTx, key: string, now: Date, everyMs: number, onError: (err: unknown) => void): Promise<boolean> {
  try {
    const rows = await db
      .insert(schema.alertReminders)
      .values({ key, toldAt: now })
      .onConflictDoUpdate({ target: schema.alertReminders.key, set: { toldAt: now }, setWhere: lte(schema.alertReminders.toldAt, new Date(now.getTime() - everyMs)) })
      .returning({ key: schema.alertReminders.key });
    return rows.length > 0;
  } catch (err) {
    onError(err);
    return true;
  }
}

/** Forget reminders (the thing is over, or the alert never went out): the next one is due at once. */
export async function forgetReminders(db: DbOrTx, keys: string[], at?: Date): Promise<void> {
  if (!keys.length) return;
  await db
    .delete(schema.alertReminders)
    .where(at ? and(inArray(schema.alertReminders.key, keys), eq(schema.alertReminders.toldAt, at)) : inArray(schema.alertReminders.key, keys));
}

/**
 * When `key` was first marked (now, the first time it's asked): "failing since", "waiting since".
 * Kept in Postgres like the reminders, so a restart doesn't start the clock again. Forget it with
 * forgetReminders when the thing is over. If the database can't say, it is now (and reported).
 */
export async function firstSeenAt(db: DbOrTx, key: string, now: Date, onError: (err: unknown) => void): Promise<Date> {
  try {
    await db.insert(schema.alertReminders).values({ key, toldAt: now }).onConflictDoNothing({ target: schema.alertReminders.key });
    const [row] = await db.select({ toldAt: schema.alertReminders.toldAt }).from(schema.alertReminders).where(eq(schema.alertReminders.key, key));
    return row?.toldAt ?? now;
  } catch (err) {
    onError(err);
    return now;
  }
}

/** Told once, never again (until forgotten): long enough to outlive anything it is about. */
export const ONCE_MS = 365 * 24 * 60 * 60_000;
