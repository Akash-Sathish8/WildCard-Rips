/**
 * Reminders that survive a restart. An alert about something that lasts (a payout past its window)
 * is repeated at most every `everyMs`, and which ones were sent is kept in Postgres
 * (alert_reminders), not in memory: before 2026-12-16 every deploy or restart emailed it again.
 */
import { and, eq, inArray, lte } from 'drizzle-orm';
import { schema, type DbOrTx } from '@rip/db';
import type { Alert, AlertSink } from '@rip/core';
import type { DeliverableAlertSink } from './providers';

/**
 * True when `key` is due (never told, or told at least `everyMs` ago): it is then marked told now,
 * in one statement, so two containers never both send it. If the database can't say, it is due:
 * an alert sent twice beats one never sent.
 */
export async function reminderDue(db: DbOrTx, key: string, now: Date, everyMs: number, onError: (err: unknown) => void): Promise<boolean> {
  return (await remindersDue(db, [key], now, everyMs, onError)).length > 0;
}

/**
 * Atomic multi-key version of `reminderDue`: claims every due key in `keys` in one statement so
 * concurrent ticks cannot split a batch of keys and double-send the summary alert.
 */
export async function remindersDue(db: DbOrTx, keys: string[], now: Date, everyMs: number, onError: (err: unknown) => void): Promise<string[]> {
  if (!keys.length) return [];
  try {
    const rows = await db
      .insert(schema.alertReminders)
      .values(keys.map((key) => ({ key, toldAt: now })))
      .onConflictDoUpdate({ target: schema.alertReminders.key, set: { toldAt: now }, setWhere: lte(schema.alertReminders.toldAt, new Date(now.getTime() - everyMs)) })
      .returning({ key: schema.alertReminders.key });
    return rows.map((r) => r.key);
  } catch (err) {
    onError(err);
    return [...keys];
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

/** Longer than any one alert takes to send: a "still to tell" record claimed longer ago than this has no live sender (it died, or couldn't clear the record). */
export const SENDING_MS = 10 * 60_000;

/**
 * Send an alert and report whether delivery succeeded or was intentionally skipped/throttled.
 * Uses `sendDelivered` when the sink implements `DeliverableAlertSink` (e.g. `emailAlerts`, which
 * logs and returns false on provider error instead of throwing). `recorded`: the sink's `record` was
 * called for it already.
 */
export async function sendAlertDelivered(alerts: AlertSink, alert: Alert, recorded = false): Promise<boolean> {
  if ('sendDelivered' in alerts && typeof (alerts as DeliverableAlertSink).sendDelivered === 'function') {
    return (alerts as DeliverableAlertSink).sendDelivered(alert, recorded);
  }
  await alerts.send(alert);
  return true;
}

/**
 * Send an alert without ever throwing (for money/ledger settlement and background loops where an
 * alert outage must never roll back or abort the work). Returns false on delivery failure or throw.
 */
export async function sendAlertSafely(alerts: AlertSink, alert: Alert, onError: (err: unknown) => void, recorded = false): Promise<boolean> {
  try {
    return await sendAlertDelivered(alerts, alert, recorded);
  } catch (err) {
    onError(err);
    return false;
  }
}

/**
 * Send a reminder-gated alert and forget `keys` (claimed at `at`) if delivery fails, so the next
 * tick retries it instead of treating a failed send as sent. When `onError` is provided, thrown
 * errors are logged and swallowed (returning false); otherwise thrown errors are rethrown after
 * forgetting the reminders.
 */
export async function sendReminderAlert(
  db: DbOrTx,
  alerts: AlertSink,
  keys: string[],
  at: Date,
  alert: Alert,
  onError?: (err: unknown) => void,
): Promise<boolean> {
  try {
    const delivered = await sendAlertDelivered(alerts, alert);
    if (!delivered) await forgetReminders(db, keys, at).catch(() => undefined);
    return delivered;
  } catch (err) {
    await forgetReminders(db, keys, at).catch(() => undefined);
    if (onError) {
      onError(err);
      return false;
    }
    throw err;
  }
}
