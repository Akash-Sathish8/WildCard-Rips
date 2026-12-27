/** Alert reminders kept in Postgres (src/reminders.ts): a restart or a second container never repeats one early. */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import type { Alert, CoreContext } from '@rip/core';
import { creditMissedDeposits } from '../src/deposit-watch';
import { firstSeenAt, forgetReminders, reminderDue, sendAlertSafely, sendReminderAlert } from '../src/reminders';
import type { DeliverableAlertSink, PaymentsProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';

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

  it('creditMissedDeposits forgets the duplicate-payment reminder when refundOrAlert delivery fails, then retries until delivered', async () => {
    const userId = randomUUID();
    const depositId = randomUUID();
    await handle.db.insert(schema.users).values({ id: userId, email: 'dup-alert@example.com' });
    await handle.db.insert(schema.deposits).values({
      id: depositId,
      userId,
      amountCents: 2500n,
      provider: 'whop',
      providerRef: 'pay_first',
      status: 'succeeded',
      idempotencyKey: randomUUID(),
      createdAt: at(0),
      settledAt: at(0),
    });

    let canDeliver = false;
    const delivered: Alert[] = [];
    const sink: DeliverableAlertSink = {
      send: async () => undefined,
      sendDelivered: async (a) => {
        if (!canDeliver) return false;
        delivered.push(a);
        return true;
      },
    };
    const payments: PaymentsProvider = {
      name: 'whop',
      createCheckout: async () => { throw new Error('unused'); },
      paidPayments: async () => [{
        paymentId: 'pay_dup_2',
        depositId,
        amountCents: 2500n,
        currency: 'USD',
        paidAt: at(0),
        refundedCents: 0n,
      }],
      refundPayment: async () => { throw new Error('whop refused refund'); },
    };
    const ctx: CoreContext = { db: handle.db, registry: buildRegistry({}), seedKey: randomBytes(32), alerts: sink, now: () => at(1) };
    const quiet = { info() {}, error() {}, warn() {} } as never;

    // Tick 1: refund fails inside refundOrAlert and Resend refuses -> reminder must be forgotten.
    await creditMissedDeposits(ctx, payments, quiet);
    expect(delivered).toHaveLength(0);

    // Tick 2: Resend recovers -> DEPOSIT_PAID_TWICE is delivered once; Tick 3 does not duplicate it.
    canDeliver = true;
    await creditMissedDeposits(ctx, payments, quiet);
    expect(delivered.filter((a) => a.code === 'DEPOSIT_PAID_TWICE')).toHaveLength(1);
    await creditMissedDeposits(ctx, payments, quiet);
    expect(delivered.filter((a) => a.code === 'DEPOSIT_PAID_TWICE')).toHaveLength(1);
  });
});
