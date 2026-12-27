/** Alert reminders kept in Postgres (src/reminders.ts): a restart or a second container never repeats one early. */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { firstSeenAt, forgetReminders, reminderDue, sendAlertSafely, sendReminderAlert } from '../src/reminders';
import type { DeliverableAlertSink } from '../src/providers';

const handle = createTestDb();
afterAll(() => handle.close());
beforeEach(() => truncateAll());

const HOUR = 60 * 60_000;
const t0 = new Date('2026-12-16T12:00:00.000Z');
const at = (hours: number) => new Date(t0.getTime() + hours * HOUR);
const errors: unknown[] = [];
const due = (hours: number, db = handle.db) => reminderDue(db, 'withdrawal_late:w1', at(hours), 24 * HOUR, (e) => errors.push(e));

describe('reminderDue', () => {
  it('is due once, then not again until the interval has passed', async () => {
    expect(await due(0)).toBe(true);
    expect(await due(1)).toBe(false);
    expect(await due(23.9)).toBe(false);
    expect(await due(24)).toBe(true);
    expect(await due(25)).toBe(false);
  });

  it('two containers asking at once: only one sends', async () => {
    const answers = await Promise.all([due(0), due(0), due(0)]);
    expect(answers.filter(Boolean)).toHaveLength(1);
  });

  it('forgotten (the payout arrived, or the email failed): due again at once; a newer claim is kept', async () => {
    expect(await due(0)).toBe(true);
    await forgetReminders(handle.db, ['withdrawal_late:w1']);
    expect(await due(1)).toBe(true);
    await forgetReminders(handle.db, ['withdrawal_late:w1'], at(0)); // not the claim made at 1h
    expect(await due(2)).toBe(false);
  });

  it('when the database can\'t answer, it is due (sent twice beats never sent) and the error is reported', async () => {
    errors.length = 0;
    const broken = { insert: () => { throw new Error('db down'); } } as unknown as typeof handle.db;
    expect(await due(0, broken)).toBe(true);
    expect(errors).toHaveLength(1);
  });
});

describe('firstSeenAt', () => {
  it('keeps when something was first seen across restarts, until forgotten', async () => {
    const since = (hours: number) => firstSeenAt(handle.db, 'withdrawal_payout_failing_since:w1', at(hours), (e) => errors.push(e));
    expect(await since(0)).toEqual(at(0));
    // Asked again later (another container, or after a restart): still when it started.
    expect(await since(2)).toEqual(at(0));
    await forgetReminders(handle.db, ['withdrawal_payout_failing_since:w1']);
    expect(await since(3)).toEqual(at(3));
  });
});

describe('sendReminderAlert & sendAlertSafely', () => {
  it('releases the reminder claim when sendDelivered returns false or throws, and keeps it once delivered', async () => {
    const key = 'ops_alert:test1';
    const alert = { severity: 'warning' as const, code: 'TEST', message: 'ops test' };
    let delivered = false;
    const sink: DeliverableAlertSink = {
      send: async () => undefined,
      sendDelivered: async () => delivered,
    };

    // Refused delivery: reminder is forgotten so the next tick sees it as due again.
    expect(await reminderDue(handle.db, key, at(0), 24 * HOUR, () => undefined)).toBe(true);
    expect(await sendReminderAlert(handle.db, sink, [key], at(0), alert)).toBe(false);
    expect(await reminderDue(handle.db, key, at(1), 24 * HOUR, () => undefined)).toBe(true);

    // Thrown error with onError: swallowed, returns false, reminder forgotten.
    const logged: unknown[] = [];
    const throwingSink = { send: async () => { throw new Error('boom'); } };
    expect(await sendReminderAlert(handle.db, throwingSink, [key], at(1), alert, (e) => logged.push(e))).toBe(false);
    expect(logged).toHaveLength(1);
    expect(await reminderDue(handle.db, key, at(2), 24 * HOUR, () => undefined)).toBe(true);

    // Delivered: reminder stays set, so subsequent ticks are not due.
    delivered = true;
    expect(await sendReminderAlert(handle.db, sink, [key], at(2), alert)).toBe(true);
    expect(await reminderDue(handle.db, key, at(3), 24 * HOUR, () => undefined)).toBe(false);
  });

  it('sendAlertSafely returns false without throwing on provider refusal or exception', async () => {
    const alert = { severity: 'warning' as const, code: 'TEST', message: 'ops test' };
    const refused: DeliverableAlertSink = { send: async () => undefined, sendDelivered: async () => false };
    expect(await sendAlertSafely(refused, alert, () => undefined)).toBe(false);

    const logged: unknown[] = [];
    const broken = { send: async () => { throw new Error('network down'); } };
    expect(await sendAlertSafely(broken, alert, (e) => logged.push(e))).toBe(false);
    expect(logged).toHaveLength(1);
  });
});
