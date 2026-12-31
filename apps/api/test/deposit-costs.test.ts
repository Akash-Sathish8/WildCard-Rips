import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, getUserCashBalance, settleDeposit, type Alert, type CoreContext } from '@rip/core';
import { recordDepositCosts } from '../src/deposit-costs';
import { buildRegistry } from '../src/registry';
import { whopErrorAlerts, whopPayments } from '../src/whop';
import { whopUsd, withWhopContract } from './whop-contract';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const handle = createTestDb();
const userId = randomUUID();
const accountId = 'biz_test';
const alerts: Alert[] = [];
const reads: string[] = [];
const log = { error: vi.fn() };
const payments = new Map<string, Record<string, unknown>>();
let clock: Date;
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send: (alert) => void alerts.push(alert) },
  now: () => clock,
};

const contract = withWhopContract(async (url, init) => {
  const path = new URL(url).pathname;
  const id = /^\/api\/v1\/payments\/(pay_[a-zA-Z0-9]+)$/.exec(path)?.[1];
  if (init.method !== 'GET' || !id) throw new Error(`Unexpected request to fake Whop: ${init.method} ${path}`);
  reads.push(id);
  const payment = payments.get(id);
  return payment ? Response.json(payment) : Response.json({ error: { type: 'not_found', message: 'Payment not found' } }, { status: 404 });
}, { apiKey: 'test_key', primaryAccountId: accountId });

const provider = () => whopPayments({
  env: 'sandbox', accountId, apiKey: 'test_key', returnUrls: { app: 'x', web: 'x' },
  fetch: contract.fetch, onError: whopErrorAlerts(ctx.alerts, () => clock.getTime()),
});
const tick = () => recordDepositCosts(ctx, provider(), log);
const costs = () => handle.db.select().from(schema.depositCosts).orderBy(schema.depositCosts.paymentId);
const pass = (ms: number) => { clock = new Date(clock.getTime() + ms); };

function whopPaid(paymentId: string, overrides?: Record<string, unknown>) {
  payments.set(paymentId, {
    id: paymentId, account_id: accountId, status: 'paid', currency: 'usd',
    total: whopUsd('21.50'), amount_after_fees: whopUsd('19.10'), tax_amount: whopUsd('1.50'), refunded_amount: whopUsd('0.00'),
    tax_behavior: 'exclusive', payment_method_type: 'card', ...overrides,
  });
}

async function deposit(paymentId: string, opts: { age?: number; provider?: string; status?: 'pending' | 'failed' } = {}) {
  const at = new Date(clock.getTime() - (opts.age ?? 11 * MIN));
  const [row] = await handle.db.insert(schema.deposits).values({
    userId, provider: opts.provider ?? 'whop', providerRef: paymentId, amountCents: 2000n,
    idempotencyKey: paymentId, status: opts.status ?? 'pending', createdAt: at, updatedAt: at,
  }).returning();
  if (!opts.status) await settleDeposit({ ...ctx, now: () => at }, row!.id);
  return row!.id;
}

beforeEach(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.users).values({ id: userId, email: 'costs@example.test' });
  clock = new Date('2026-12-10T15:00:00Z');
  reads.length = alerts.length = 0;
  log.error.mockClear();
  payments.clear();
  contract.reset();
});
afterAll(() => handle.close());

describe('Whop deposit costs', () => {
  it('records exclusive and inclusive tax from Whop without changing deposits, balances or ledger entries', async () => {
    const exclusive = await deposit('pay_Exclusive1');
    const inclusive = await deposit('pay_Inclusive1');
    whopPaid('pay_Exclusive1');
    whopPaid('pay_Inclusive1', {
      total: whopUsd('20.00'), amount_after_fees: whopUsd('17.55'), tax_amount: whopUsd('1.40'),
      tax_behavior: 'inclusive', payment_method_type: 'apple_pay',
    });
    const moneyState = async () => ({
      deposits: await handle.db.select().from(schema.deposits).orderBy(schema.deposits.id),
      ledger: await handle.db.select().from(schema.ledgerEntries).orderBy(schema.ledgerEntries.id),
      balance: await getUserCashBalance(ctx.db, userId),
    });
    const before = await moneyState();

    await tick();

    const rows = await costs();
    expect(rows).toEqual([
      { depositId: exclusive, paymentId: 'pay_Exclusive1', chargedCents: 2150n, afterFeesCents: 1910n, taxCents: 150n, method: 'card', readAt: clock },
      { depositId: inclusive, paymentId: 'pay_Inclusive1', chargedCents: 2000n, afterFeesCents: 1755n, taxCents: 140n, method: 'apple_pay', readAt: clock },
    ]);
    expect(rows.map(({ afterFeesCents }) => 2000n - afterFeesCents)).toEqual([90n, 245n]);
    expect(before.balance).toBe(4000n);
    expect(await moneyState()).toEqual(before);
  });

  it('leaves unreadable amounts and non-USD receipts unrecorded and warns once after 24 hours', async () => {
    await deposit('pay_Missing1');
    await deposit('pay_Invalid1');
    await deposit('pay_Foreign1');
    whopPaid('pay_Missing1', { amount_after_fees: undefined });
    whopPaid('pay_Invalid1', { amount_after_fees: whopUsd('unavailable') });
    whopPaid('pay_Foreign1', { amount_after_fees: { ...whopUsd('19.10'), currency: 'cad' } });

    await tick();
    expect(await costs()).toEqual([]);
    expect(log.error).toHaveBeenCalledTimes(3);
    pass(DAY - 12 * MIN);
    await tick();
    expect(alerts).toEqual([]);
    pass(MIN);
    await tick();
    expect(alerts).toEqual([expect.objectContaining({ severity: 'warning', code: 'DEPOSIT_COST_MISSING', data: {
      deposits: expect.arrayContaining(['pay_Missing1', 'pay_Invalid1', 'pay_Foreign1'].map((paymentId) => expect.objectContaining({ paymentId }))),
    } })]);
    pass(366 * DAY);
    await tick();
    expect(alerts).toHaveLength(1);
    expect(await costs()).toEqual([]);
    whopPaid('pay_Missing1');
    pass(60 * MIN);
    await tick();
    expect((await costs()).map(({ paymentId }) => paymentId)).toEqual(['pay_Missing1']);
  });

  it('records the other payments when one read is refused and Whop alerts on the refusal', async () => {
    await deposit('pay_First1', { age: 14 * MIN });
    await deposit('pay_Refused1', { age: 13 * MIN });
    await deposit('pay_Last1', { age: 12 * MIN });
    whopPaid('pay_First1', { tax_amount: null, tax_behavior: null, payment_method_type: null });
    whopPaid('pay_Last1');
    contract.fail('GET /payments/pay_Refused1', 'down');

    await tick();

    expect((await costs()).map(({ paymentId, taxCents, method }) => ({ paymentId, taxCents, method }))).toEqual([
      { paymentId: 'pay_First1', taxCents: null, method: null },
      { paymentId: 'pay_Last1', taxCents: 150n, method: 'card' },
    ]);
    expect(log.error).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(alerts).toContainEqual(expect.objectContaining({ code: 'WHOP_ERROR' })));
  });

  it('reads at most 20 deposits and fills the remaining first reads on the next tick', async () => {
    const ids = Array.from({ length: 23 }, (_, i) => `pay_Limit${i}`);
    for (const [index, id] of ids.entries()) {
      await deposit(id, { age: (40 - index) * MIN });
      whopPaid(id);
    }
    await tick();
    expect(reads).toEqual(ids.slice(0, 20));
    expect(await costs()).toHaveLength(20);
    await tick();
    expect(reads).toEqual(ids);
    expect(await costs()).toHaveLength(23);
  });

  it('refreshes at most daily, keeps the last valid reading after a failure and stops at 30 days', async () => {
    await deposit('pay_Refresh1');
    await deposit('pay_Old1', { age: 29 * DAY });
    whopPaid('pay_Refresh1');
    whopPaid('pay_Old1');
    await tick();
    const first = await costs();
    expect(first).toHaveLength(2);

    whopPaid('pay_Refresh1', { amount_after_fees: null });
    pass(DAY - MIN);
    await tick();
    expect(reads).toEqual(['pay_Old1', 'pay_Refresh1']);
    pass(MIN);
    await tick();
    expect(reads).toEqual(['pay_Old1', 'pay_Refresh1', 'pay_Refresh1']);
    expect(await costs()).toEqual(first);

    whopPaid('pay_Refresh1', { amount_after_fees: whopUsd('0.00'), refunded_amount: whopUsd('21.50') });
    pass(DAY - MIN);
    await tick();
    expect(reads).toHaveLength(3);
    pass(MIN);
    await tick();
    expect(reads).toEqual(['pay_Old1', 'pay_Refresh1', 'pay_Refresh1', 'pay_Refresh1']);
    expect(await costs()).toEqual([first[0], { ...first[1], afterFeesCents: 0n, readAt: clock }]);

    whopPaid('pay_Refresh1', { amount_after_fees: whopUsd('-0.20'), refunded_amount: whopUsd('21.50') });
    pass(DAY);
    await tick();
    expect(await costs()).toEqual([first[0], { ...first[1], afterFeesCents: -20n, readAt: clock }]);
  });

  it('ignores failed, pending, non-Whop and freshly credited deposits', async () => {
    await deposit('pay_Failed1', { status: 'failed', age: 2 * DAY });
    await deposit('pay_Pending1', { status: 'pending', age: 2 * DAY });
    await deposit('pay_Other1', { provider: 'fake', age: 2 * DAY });
    await deposit('pay_New1', { age: 10 * MIN });
    for (const id of ['pay_Failed1', 'pay_Pending1', 'pay_Other1', 'pay_New1']) whopPaid(id);

    await tick();
    expect(reads).toEqual([]);
    expect(await costs()).toEqual([]);
    expect(alerts).toEqual([]);

    pass(1);
    await tick();
    expect(reads).toEqual(['pay_New1']);
  });
});
