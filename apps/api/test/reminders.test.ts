/** Alert reminders kept in Postgres (src/reminders.ts): a restart or a second container never repeats one early. */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, like, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { checkLedgerInvariants, ensureSystemAccounts, rejectWithdrawal, reversePaidWithdrawal, type Alert, type CoreContext, type PaymentsProvider } from '@rip/core';
import { creditMissedDeposits } from '../src/deposit-watch';
import { applyPayoutState, watchSentPayouts } from '../src/payout-watch';
import type { PayoutsProvider, PayoutState } from '../src/payouts';
import { firstSeenAt, forgetReminders, reminderDue, sendAlertSafely, sendReminderAlert } from '../src/reminders';
import type { DeliverableAlertSink } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { handleWhopEvent } from '../src/whop-webhook';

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
      createPayment: async () => { throw new Error('unused'); },
      paidPayments: async () => [{
        paymentId: 'pay_dup_2',
        depositId,
        amountCents: 2500n,
        currency: 'USD',
        paidAt: at(0),
        refunded: false,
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

describe('alerts still to tell once the money has moved', () => {
  const quiet = { info() {}, error() {}, warn() {} } as never;
  /** Ops email that can be down, or held in the middle of a send. */
  const mailbox = () => {
    const box: { up: boolean; delivered: Alert[]; whileSending: () => Promise<void>; sink: DeliverableAlertSink } = {
      up: false,
      delivered: [],
      whileSending: async () => undefined,
      sink: {
        // As emailAlerts: a refusal is not thrown, so a caller of send never hears of it.
        send: async (a: Alert) => void (await box.sink.sendDelivered(a)),
        sendDelivered: async (a: Alert) => {
          const up = box.up;
          await box.whileSending();
          if (up) box.delivered.push(a);
          return up;
        },
      },
    };
    return box;
  };
  const contextAt = (sink: DeliverableAlertSink, hours: number, db = handle.db): CoreContext => ({ db, registry: buildRegistry({}), seedKey: randomBytes(32), alerts: sink, now: () => at(hours) });
  const gate = () => {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => (open = resolve));
    return { open, opened };
  };

  /** A credited $25 deposit whose second payment Whop refunds, and then lists as refunded in full. */
  const paidTwice = async (outcome: 'refunded now' | 'already refunded' = 'refunded now') => {
    const userId = randomUUID();
    const depositId = randomUUID();
    await handle.db.insert(schema.users).values({ id: userId, email: `${userId}@example.com` });
    await handle.db.insert(schema.deposits).values({ id: depositId, userId, amountCents: 2500n, provider: 'whop', providerRef: 'pay_first', status: 'succeeded', idempotencyKey: randomUUID(), createdAt: at(0) });
    const whop = { refunds: 0, givenBack: false, listsRefund: true, down: false };
    const payments: PaymentsProvider = {
      name: 'whop',
      createPayment: async () => { throw new Error('unused'); },
      paidPayments: async () => {
        if (whop.down) throw new Error('whop is down');
        const refunded = whop.givenBack && whop.listsRefund;
        return [{ paymentId: 'pay_second', depositId, amountCents: 2500n, currency: 'USD', paidAt: at(0), refunded, refundedCents: refunded ? 2500n : 0n }];
      },
      refundPayment: async () => {
        // As src/whop.ts: a payment already given back in full is not refunded again.
        const nothingLeft = whop.givenBack || outcome === 'already refunded';
        whop.givenBack = true;
        if (nothingLeft) return null;
        whop.refunds++;
        return { refundId: 'rfnd_1', kind: 'refund', amountCents: 2500n };
      },
    };
    return { depositId, payments, whop };
  };
  const told = (depositId: string) => [{ severity: 'critical', code: 'DEPOSIT_PAID_TWICE', message: 'A second payment arrived for one deposit; refunded', data: { depositId, paymentId: 'pay_second', refunded: true } }];

  it.each([
    ['Whop lists the payment as refunded', true],
    ['Whop still lists the payment as standing', false],
  ])('a second payment refunded while alert email is down: refunded once, and ops told once when email is back (%s)', async (_, listsRefund) => {
    const { depositId, payments, whop } = await paidTwice();
    whop.listsRefund = listsRefund;
    const box = mailbox();
    for (const h of [1, 1.1, 1.2]) await creditMissedDeposits(contextAt(box.sink, h), payments, quiet);
    expect(box.delivered).toEqual([]);

    box.up = true;
    await creditMissedDeposits(contextAt(box.sink, 1.3), payments, quiet);
    expect(box.delivered).toEqual(told(depositId));
    for (const h of [1.4, 8, 15, 40]) await creditMissedDeposits(contextAt(box.sink, h), payments, quiet);
    expect(box.delivered).toHaveLength(1);
    expect(whop.refunds).toBe(1);
    expect(await handle.db.select().from(schema.depositRefunds)).toHaveLength(1);
  });

  it('is told of a second payment someone had already refunded, though no refund of ours is recorded', async () => {
    const { depositId, payments } = await paidTwice('already refunded');
    const box = mailbox();
    await creditMissedDeposits(contextAt(box.sink, 1), payments, quiet);
    box.up = true;
    for (const h of [1.1, 1.2, 8]) await creditMissedDeposits(contextAt(box.sink, h), payments, quiet);
    expect(box.delivered).toEqual(told(depositId));
  });

  it('is told while Whop is down, never by a dry run, and once by overlapping ticks', async () => {
    const { depositId, payments, whop } = await paidTwice();
    const box = mailbox();
    await creditMissedDeposits(contextAt(box.sink, 1), payments, quiet);
    box.up = true;
    await creditMissedDeposits(contextAt(box.sink, 1.1), payments, quiet, { dryRun: true });
    expect(box.delivered).toEqual([]);
    whop.down = true;
    const ticks = await Promise.allSettled([1, 2, 3].map(() => creditMissedDeposits(contextAt(box.sink, 1.1), payments, quiet)));
    expect(ticks.map((t) => t.status)).toEqual(['rejected', 'rejected', 'rejected']);
    expect(box.delivered).toEqual(told(depositId));
  });

  it('a tick that dies while telling ops leaves the alert to a later tick', async () => {
    const { depositId, payments } = await paidTwice();
    const box = mailbox();
    const sending = gate();
    box.whileSending = () => {
      sending.open();
      return new Promise<void>(() => undefined);
    };
    void creditMissedDeposits(contextAt(box.sink, 1), payments, quiet);
    await sending.opened;
    box.whileSending = async () => undefined;
    box.up = true;
    await creditMissedDeposits(contextAt(box.sink, 1.1), payments, quiet); // 6 minutes: it may still be sending
    expect(box.delivered).toEqual([]);
    await creditMissedDeposits(contextAt(box.sink, 1.2), payments, quiet);
    expect(box.delivered).toEqual(told(depositId));
  });

  /** Whop's "paid" webhook for the second payment. */
  const paidWebhook = (ctx: CoreContext, payments: PaymentsProvider, depositId: string) =>
    handleWhopEvent(ctx, payments, { type: 'payment.succeeded', data: { id: 'pay_second', currency: 'usd', metadata: { deposit_id: depositId }, subtotal: { amount: '25.00', currency: 'usd' } } }, quiet);

  it('a second payment the webhook refunds while alert email is down: refunded once, and a later tick tells ops once', async () => {
    const { depositId, payments, whop } = await paidTwice();
    const box = mailbox();
    // Whop delivers at least once: the repeat is quiet, and must not lose the alert either.
    for (const h of [1, 1.05]) await paidWebhook(contextAt(box.sink, h), payments, depositId);
    await creditMissedDeposits(contextAt(box.sink, 1.1), payments, quiet);
    expect(box.delivered).toEqual([]);

    box.up = true;
    await creditMissedDeposits(contextAt(box.sink, 1.2), payments, quiet);
    expect(box.delivered).toEqual(told(depositId));
    await paidWebhook(contextAt(box.sink, 1.25), payments, depositId);
    for (const h of [1.3, 8, 40]) await creditMissedDeposits(contextAt(box.sink, h), payments, quiet);
    expect(box.delivered).toHaveLength(1);
    expect(whop.refunds).toBe(1);
    expect(await handle.db.select().from(schema.depositRefunds)).toHaveLength(1);
  });

  it('a tick that overlaps the webhook telling ops leaves the alert owed when that send fails', async () => {
    const { depositId, payments, whop } = await paidTwice();
    const box = mailbox();
    const sending = gate();
    const fail = gate();
    box.whileSending = () => {
      sending.open();
      return fail.opened;
    };
    const webhook = paidWebhook(contextAt(box.sink, 1), payments, depositId);
    await sending.opened;
    await creditMissedDeposits(contextAt(box.sink, 1), payments, quiet);
    fail.open();
    await webhook;
    box.whileSending = async () => undefined;
    box.up = true;
    for (const h of [1.1, 1.2, 8]) await creditMissedDeposits(contextAt(box.sink, h), payments, quiet);
    expect(box.delivered).toEqual(told(depositId));
    expect(whop.refunds).toBe(1);
  });

  it('a webhook that dies as it records the refund leaves the alert to a later tick', async () => {
    const { depositId, payments, whop } = await paidTwice();
    const box = mailbox();
    box.up = true;
    const died = gate();
    const dyingDb = new Proxy(handle.db, {
      get(db, prop) {
        if (prop === 'insert') return (table: typeof schema.depositRefunds) => (table === schema.depositRefunds ? { values: () => ({ onConflictDoNothing: () => { died.open(); return new Promise(() => undefined); } }) } : db.insert(table));
        const value = Reflect.get(db, prop) as unknown;
        return typeof value === 'function' ? value.bind(db) : value;
      },
    });
    void paidWebhook(contextAt(box.sink, 1, dyingDb), payments, depositId);
    await died.opened;
    for (const h of [1.2, 1.3, 8]) await creditMissedDeposits(contextAt(box.sink, h), payments, quiet);
    expect(box.delivered).toEqual(told(depositId));
    expect(whop.refunds).toBe(1);
  });

  const payouts: PayoutsProvider = { name: 'whop', auto: true, payoutAccount: async () => null, sendPayout: async () => { throw new Error('unused'); }, payoutState: async () => { throw new Error('unused'); } };
  /** A returned withdrawal whose alert is still to tell. */
  const returned = async () => {
    const userId = randomUUID();
    const id = randomUUID();
    await handle.db.insert(schema.users).values({ id: userId, email: `${userId}@example.com` });
    await handle.db.insert(schema.withdrawals).values({ id, userId, amountCents: 5000n, status: 'returned', idempotencyKey: randomUUID(), reference: 'po_1', payoutStatus: 'reversed', createdAt: at(0) });
    await handle.db.insert(schema.alertReminders).values({ key: `withdrawal_returned_retry:${id}`, toldAt: at(0) });
    return id;
  };

  it('a tick that finds a returned withdrawal being told by another leaves its retry marker, so a failed send is retried', async () => {
    const id = await returned();
    const box = mailbox();
    const sending = gate();
    const fail = gate();
    box.whileSending = () => {
      sending.open();
      return fail.opened;
    };
    const first = watchSentPayouts(contextAt(box.sink, 1), payouts, quiet);
    await sending.opened;

    // The second tick asks for the claim, finds it taken, and anything it deletes after that lands once the first has failed.
    const wantsDelete = gate();
    const firstDone = gate();
    let asked = false;
    const slowDb = new Proxy(handle.db, {
      get(db, prop) {
        if (prop === 'insert') return (table: typeof schema.alertReminders) => { asked = true; return db.insert(table); };
        if (prop === 'delete' && asked) return (table: typeof schema.alertReminders) => ({ where: async (cond: ReturnType<typeof eq>) => { wantsDelete.open(); await firstDone.opened; await db.delete(table).where(cond); } });
        const value = Reflect.get(db, prop) as unknown;
        return typeof value === 'function' ? value.bind(db) : value;
      },
    });
    const second = watchSentPayouts(contextAt(box.sink, 1, slowDb), payouts, quiet);
    await Promise.race([second, wantsDelete.opened]);
    expect(asked).toBe(true);
    fail.open();
    await first;
    firstDone.open();
    await second;
    expect(box.delivered).toEqual([]);

    box.whileSending = async () => undefined;
    box.up = true;
    for (const h of [1.1, 1.2, 30]) await watchSentPayouts(contextAt(box.sink, h), payouts, quiet);
    expect(box.delivered.map((a) => [a.code, a.data?.withdrawalId])).toEqual([['WITHDRAWAL_RETURNED', id]]);
    expect(await handle.db.select().from(schema.alertReminders).where(like(schema.alertReminders.key, `withdrawal_returned_retry:${id}%`))).toEqual([]);
  });

  it('a returned withdrawal whose sender died while telling ops is told by a later tick', async () => {
    const id = await returned();
    await handle.db.insert(schema.alertReminders).values({ key: `withdrawal_returned_told:${id}`, toldAt: at(1) });
    const box = mailbox();
    box.up = true;
    await watchSentPayouts(contextAt(box.sink, 1.1), payouts, quiet); // 6 minutes: it may still be sending
    expect(box.delivered).toEqual([]);
    for (const h of [1.2, 1.3, 30]) await watchSentPayouts(contextAt(box.sink, h), payouts, quiet);
    expect(box.delivered.map((a) => a.data?.withdrawalId)).toEqual([id]);
  });

  it('a return alert that is refused every time does not keep the others from being told', async () => {
    const refused = await returned();
    const other = await returned();
    await handle.db.update(schema.alertReminders).set({ toldAt: at(0.5) }).where(eq(schema.alertReminders.key, `withdrawal_returned_retry:${other}`));
    const told: unknown[] = [];
    const sink = { send: async () => undefined, sendDelivered: async (a: { data?: Record<string, unknown> }) => a.data?.withdrawalId !== refused && !!told.push(a.data?.withdrawalId) };
    for (const h of [1, 1.1, 1.2]) await watchSentPayouts(contextAt(sink as never, h), payouts, quiet);
    expect(told).toEqual([other]);
    expect(await handle.db.select().from(schema.alertReminders).where(eq(schema.alertReminders.key, `withdrawal_returned_retry:${refused}`))).toHaveLength(1);
  });

  it('payouts Whop is slow to fail on are left out from when they failed, so the ones behind them are asked', async () => {
    await ensureSystemAccounts(handle.db);
    const refs: string[] = [];
    for (let i = 0; i < 55; i++) {
      const userId = randomUUID();
      await handle.db.insert(schema.users).values({ id: userId, email: `${userId}@example.com` });
      const reference = `po_slow_${i}`;
      refs.push(reference);
      await handle.db.insert(schema.withdrawals).values({ id: randomUUID(), userId, amountCents: 5000n, status: 'paid', payoutMethod: 'whop_bank', idempotencyKey: randomUUID(), reference, createdAt: at(0), decidedAt: at(0), payoutCheckedAt: new Date(at(0).getTime() + i) });
    }
    let clock = at(3).getTime();
    const asked = new Set<string>();
    const slow: PayoutsProvider = { ...payouts, payoutState: async (reference) => { asked.add(reference); clock += 20_000; throw new Error('timeout'); } };
    const box = mailbox();
    box.up = true;
    const moving = { ...contextAt(box.sink, 3), now: () => new Date(clock) };
    for (let tick = 0; tick < 2; tick++) await watchSentPayouts(moving, slow, quiet);
    expect(refs.filter((r) => !asked.has(r))).toEqual([]);
  });

  /** A $50 withdrawal the bank is about to send back, and Whop's word that it did. */
  const bouncing = async (status: 'paid' | 'requested' = 'paid') => {
    await ensureSystemAccounts(handle.db);
    const userId = randomUUID();
    const id = randomUUID();
    await handle.db.insert(schema.users).values({ id: userId, email: `${userId}@example.com` });
    const [w] = await handle.db.insert(schema.withdrawals).values({ id, userId, amountCents: 5000n, status, payoutMethod: 'whop_bank', idempotencyKey: randomUUID(), reference: 'po_1', createdAt: at(0), decidedAt: at(0) }).returning();
    const state: PayoutState = { reference: 'po_1', withdrawalId: id, phase: 'bounced', status: 'reversed', failure: null, expectedAt: null, expectedBy: null, receiveCents: null, delayed: false, traceCode: null, amountCents: 5000n };
    const back = async () => {
      expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [] });
      const [row] = await handle.db.select({ cents: sql<string>`(-balance)::text` }).from(schema.ledgerAccounts).where(eq(schema.ledgerAccounts.userId, userId));
      return Number(row?.cents ?? 0);
    };
    const statusNow = async () => (await handle.db.select({ status: schema.withdrawals.status }).from(schema.withdrawals).where(eq(schema.withdrawals.id, id)))[0]!.status;
    const marker = () => handle.db.select().from(schema.alertReminders).where(like(schema.alertReminders.key, `withdrawal_returned_retry:${id}%`));
    const deleteAccount = () => handle.db.update(schema.users).set({ deletedAt: at(0) }).where(eq(schema.users.id, userId));
    return { id, w: w!, state, back, statusNow, marker, deleteAccount, asked: { ...payouts, payoutState: async () => state } satisfies PayoutsProvider };
  };

  for (const [when, claimed] of [['before it claims the alert', false], ['right after it claims the alert', true]] as const) {
    for (const from of ['paid', 'requested'] as const) {
      it(`a ${from} withdrawal that bounces, in a process that dies ${when}: money back once, and a later tick tells ops once`, async () => {
        const { id, w, state, back, marker } = await bouncing(from);
        const box = mailbox();
        box.up = true;
        const died = gate();
        // Every database call of a dead process: never answered, however it is chained.
        const never: unknown = new Proxy(() => undefined, { get: (_, p) => (p === 'then' ? () => died.open() : never), apply: () => never });
        const real = { insert: handle.db.insert.bind(handle.db), select: handle.db.select.bind(handle.db) };
        let dead = false;
        const spies = [
          vi.spyOn(handle.db, 'select').mockImplementation(((...a: []) => (dead ? never : real.select(...a))) as never),
          vi.spyOn(handle.db, 'insert').mockImplementation(((table: typeof schema.alertReminders) => {
            if (dead) return never;
            const q = real.insert(table);
            const values = q.values.bind(q);
            q.values = ((rows: { key?: string }[]) => {
              if (Array.isArray(rows) && rows[0]?.key === `withdrawal_returned_told:${id}`) {
                dead = true;
                if (!claimed) return never;
              }
              return values(rows as never);
            }) as never;
            return q;
          }) as never),
        ];
        await Promise.race([died.opened, applyPayoutState(contextAt(box.sink, 1), 'whop', w, state, quiet)]).finally(() => spies.forEach((s) => s.mockRestore()));
        expect(dead).toBe(true);

        expect(await back()).toBe(5000);
        expect(box.delivered).toEqual([]);
        for (const h of [1.2, 1.3, 30]) await watchSentPayouts(contextAt(box.sink, h), payouts, quiet);
        expect(box.delivered.map((a) => [a.code, a.data?.withdrawalId])).toEqual([['WITHDRAWAL_RETURNED', id]]);
        expect(await marker()).toEqual([]);
        expect(await back()).toBe(5000);
      });
    }
  }

  it('a bounce whose retry marker cannot be written, with alert email down: money back once and ops told once, when both are back', async () => {
    const { id, asked, back, statusNow, marker } = await bouncing();
    const box = mailbox();
    await handle.db.execute(sql`ALTER TABLE alert_reminders ADD CONSTRAINT no_returned_retry CHECK (key NOT LIKE 'withdrawal_returned_retry:%')`);
    try {
      await watchSentPayouts(contextAt(box.sink, 1), asked, quiet);
      // Never money back with nothing left to say so.
      expect([await statusNow(), await back()]).toEqual(['paid', 0]);
    } finally {
      await handle.db.execute(sql`ALTER TABLE alert_reminders DROP CONSTRAINT no_returned_retry`);
    }
    await watchSentPayouts(contextAt(box.sink, 1.5), asked, quiet);
    expect([await statusNow(), await back()]).toEqual(['returned', 5000]);
    expect(box.delivered).toEqual([]);

    box.up = true;
    for (const h of [1.6, 2, 30]) await watchSentPayouts(contextAt(box.sink, h), asked, quiet);
    expect(box.delivered.map((a) => [a.code, a.data?.withdrawalId])).toEqual([['WITHDRAWAL_RETURNED', id]]);
    expect(await marker()).toEqual([]);
    expect(await back()).toBe(5000);
  });

  it('a webhook and ticks at once on one bounce, and one that read it before it closed: money back once, ops told once, no marker left', async () => {
    const { id, w, state, asked, back, marker } = await bouncing();
    const box = mailbox();
    box.up = true;
    await Promise.all([applyPayoutState(contextAt(box.sink, 1), 'whop', w, state, quiet), watchSentPayouts(contextAt(box.sink, 1), asked, quiet), watchSentPayouts(contextAt(box.sink, 1), asked, quiet)]);
    await applyPayoutState(contextAt(box.sink, 1.1), 'whop', w, state, quiet); // `w` still says paid
    expect(await marker()).toEqual([]);
    for (const h of [1.5, 30]) await watchSentPayouts(contextAt(box.sink, h), asked, quiet);
    expect(box.delivered.map((a) => [a.code, a.data?.withdrawalId])).toEqual([['WITHDRAWAL_RETURNED', id]]);
    expect(await back()).toBe(5000);
  });

  for (const from of ['paid', 'requested'] as const) {
    const revenue = async () => (await handle.db.execute<{ cents: string }>(sql`SELECT (-balance)::text AS cents FROM ledger_balances WHERE code = 'system:platform_revenue'`))[0]?.cents;

    it(`a ${from} withdrawal put back in the balance, its alert undelivered, then the account deleted: every retry says balance, never "pay it back by hand"`, async () => {
      const { id, w, state, back, marker, deleteAccount } = await bouncing(from);
      const box = mailbox();
      await applyPayoutState(contextAt(box.sink, 1), 'whop', w, state, quiet);
      expect(await back()).toBe(5000);
      await deleteAccount();
      await watchSentPayouts(contextAt(box.sink, 1.2), payouts, quiet); // still down
      expect(await marker()).toHaveLength(1);

      box.up = true;
      await Promise.all([1.4, 1.4, 1.4].map((h) => watchSentPayouts(contextAt(box.sink, h), payouts, quiet)));
      for (const h of [1.6, 30]) await watchSentPayouts(contextAt(box.sink, h), payouts, quiet);
      expect(box.delivered.map((a) => [a.severity, a.code, a.data?.withdrawalId])).toEqual([['warning', 'WITHDRAWAL_RETURNED', id]]);
      expect(await marker()).toEqual([]);
      expect([await back(), await revenue()]).toEqual([5000, '0']);
    });

    it(`a ${from} withdrawal that bounces after the account is deleted, its alert undelivered: the retry says revenue, once`, async () => {
      const { id, w, state, back, marker, deleteAccount } = await bouncing(from);
      await deleteAccount();
      const box = mailbox();
      await applyPayoutState(contextAt(box.sink, 1), 'whop', w, state, quiet);
      expect(await marker()).toHaveLength(1);

      box.up = true;
      for (const h of [1.2, 1.4, 30]) await watchSentPayouts(contextAt(box.sink, h), payouts, quiet);
      expect(box.delivered.map((a) => [a.severity, a.code, a.data?.withdrawalId])).toEqual([['critical', 'WITHDRAWAL_RETURNED_TO_REVENUE', id]]);
      expect(await marker()).toEqual([]);
      expect([await back(), await revenue()]).toEqual([0, '5000']);
    });

    it(`a ${from} withdrawal's marker that doesn't say where the money went: the ledger does, and it is told once`, async () => {
      const { id, w, state, marker, deleteAccount } = await bouncing(from);
      const box = mailbox();
      await applyPayoutState(contextAt(box.sink, 1), 'whop', w, state, quiet);
      await handle.db.update(schema.alertReminders).set({ key: `withdrawal_returned_retry:${id}` }).where(like(schema.alertReminders.key, `withdrawal_returned_retry:${id}%`));
      await deleteAccount();
      box.up = true;
      for (const h of [1.2, 1.4, 30]) await watchSentPayouts(contextAt(box.sink, h), payouts, quiet);
      expect(box.delivered.map((a) => a.code)).toEqual(['WITHDRAWAL_RETURNED']);
      expect(await marker()).toEqual([]);
    });

    it.each([
      ['before', 'WITHDRAWAL_RETURNED_TO_REVENUE'],
      ['after', 'WITHDRAWAL_RETURNED'],
    ])(`ops close a ${from} withdrawal while the bounce is being handled, the account deleted %s that: the alert says %s`, async (deleted, code) => {
      const { w, state, deleteAccount } = await bouncing(from);
      const box = mailbox();
      box.up = true;
      if (deleted === 'before') await deleteAccount();
      await (from === 'paid' ? reversePaidWithdrawal : rejectWithdrawal)(contextAt(box.sink, 1), { type: 'system', name: 'test' }, w.id, 'by hand', { bounced: 'po_1' });
      if (deleted === 'after') await deleteAccount();
      await applyPayoutState(contextAt(box.sink, 1), 'whop', w, state, quiet); // `w` was read before ops closed it
      expect(box.delivered.map((a) => a.code)).toEqual([code]);
    });
  }
});
