/**
 * Launch plan M20: play money never becomes real. Core itself refuses a demo account's deposit,
 * withdrawal and shipment, so a caller that skips the routes' demo lock (a job, an ops command,
 * a new route) cannot move it.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import {
  DEMO_ACCOUNT_FLAG,
  checkLedgerInvariants,
  ensureUserCashAccount,
  forfeitHoldings,
  getUserCashBalance,
  inTransaction,
  lockUserCash,
  postDemoFunding,
  purchasePack,
  requestShipment,
  requestWithdrawal,
  setKycStatus,
  startDeposit,
  systemAccountCode,
  type PaymentsProvider,
} from '../src/index';
import { GEO_NC, createActivePack, createItems, createUser, idem, makeEnv, resetData } from './helpers';

const env = makeEnv();
afterAll(() => env.handle.close());
beforeEach(() => resetData(env));

const PLAY_MONEY = 1_000_000n;
const DEMO_REFUSAL = { code: 'FORBIDDEN', details: { demo: true } };
const PAYER = { email: null, firstName: null, lastName: null, address: null, ip: '203.0.113.7' };

/** A verified demo account holding only play money, with an address on file. */
async function demoUser(): Promise<string> {
  const user = await createUser(env);
  await env.ctx.db.insert(schema.featureFlagUsers).values({ flag: DEMO_ACCOUNT_FLAG, userId: user, enabled: true });
  await env.ctx.db
    .insert(schema.ledgerAccounts)
    .values(DEMO_FUNDING)
    .onConflictDoNothing();
  await inTransaction(env.ctx.db, async (tx) => {
    await ensureUserCashAccount(tx, user);
    await postDemoFunding(tx, { userId: user, amount: PLAY_MONEY, seq: idem() });
  });
  await setKycStatus(env.ctx, user, 'verified', 'test');
  await env.ctx.db.insert(schema.addresses).values({ userId: user, recipientName: 'Pat Doe', line1: '1 Main St', city: 'Durham', region: 'NC', postalCode: '27701' });
  return user;
}

/** Counts the charges it is asked for; a real one would take real money. */
function countingProvider(opts: { settled: boolean } = { settled: true }): PaymentsProvider & { calls: number } {
  const provider = {
    name: 'test',
    calls: 0,
    async createPayment() {
      provider.calls += 1;
      return opts.settled
        ? { providerRef: 'pay_test', checkoutUrl: null, settled: true }
        : { providerRef: null, checkoutUrl: 'https://pay.test/checkout', settled: false };
    },
  };
  return provider as unknown as PaymentsProvider & { calls: number };
}

const DEMO_FUNDING = { code: systemAccountCode('demo_funding'), kind: 'demo_funding', type: 'equity' } as const;

/**
 * What `ops demo:add` on an existing account does, landing while `request` is already past its
 * first demo check and waiting for the user's cash lock: the flag goes on and play money is
 * funded under that lock. Returns what `request` then did.
 */
async function turnedDemoWhileWaiting(user: string, request: () => Promise<unknown>): Promise<unknown> {
  await env.ctx.db.insert(schema.ledgerAccounts).values(DEMO_FUNDING).onConflictDoNothing();
  let locked!: () => void;
  let release!: (err?: Error) => void;
  const hasLock = new Promise<void>((r) => (locked = r));
  const goAhead = new Promise<void>((ok, fail) => (release = (err) => (err ? fail(err) : ok())));
  const becomesDemo = inTransaction(env.ctx.db, async (tx) => {
    await lockUserCash(tx, user);
    locked();
    await goAhead;
    await tx.insert(schema.featureFlagUsers).values({ flag: DEMO_ACCOUNT_FLAG, userId: user, enabled: true });
    await postDemoFunding(tx, { userId: user, amount: PLAY_MONEY, seq: idem() });
  });
  await hasLock;
  const pending = rejection(request());
  for (let i = 0; ; i++) {
    const waiting = await env.ctx.db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (waiting[0]!.n > 0) break;
    if (i > 200) {
      release(new Error('the request never reached the cash lock'));
      break;
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  release();
  await becomesDemo;
  return pending;
}

async function rejection(p: Promise<unknown>): Promise<unknown> {
  return p.then(
    () => null,
    (e: unknown) => e,
  );
}

async function expectInvariants() {
  const report = await checkLedgerInvariants(env.ctx.db);
  expect(report).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
}

describe('demo money stays in core (M20)', () => {
  it('refuses a withdrawal of play money: no row, no ledger movement, on every retry', async () => {
    const user = await demoUser();
    const key = idem();
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await rejection(requestWithdrawal(env.ctx, { userId: user, amountCents: 5_000n, idempotencyKey: key, geo: GEO_NC }))).toMatchObject(DEMO_REFUSAL);
    }
    const together = await Promise.all(
      [1, 2, 3].map(() => rejection(requestWithdrawal(env.ctx, { userId: user, amountCents: 5_000n, idempotencyKey: idem(), geo: GEO_NC }))),
    );
    for (const err of together) expect(err).toMatchObject(DEMO_REFUSAL);
    expect(await env.ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.userId, user))).toEqual([]);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(PLAY_MONEY);
    await expectInvariants();
  });

  it('refuses a real deposit into a demo account before the processor is asked for anything', async () => {
    const user = await demoUser();
    const provider = countingProvider();
    const key = idem();
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(
        await rejection(startDeposit(env.ctx, provider, { userId: user, amountCents: 2_500n, idempotencyKey: key, geo: GEO_NC, payer: PAYER })),
      ).toMatchObject(DEMO_REFUSAL);
    }
    expect(provider.calls).toBe(0);
    expect(await env.ctx.db.select().from(schema.deposits).where(eq(schema.deposits.userId, user))).toEqual([]);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(PLAY_MONEY);
    await expectInvariants();
  });

  it('refuses to ship a bottle won with play money: it stays in the collection and no fee is charged', async () => {
    const user = await demoUser();
    const items = await createItems(env, [500n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })));
    const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    const [before] = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
    const balance = await getUserCashBalance(env.ctx.db, user);

    expect(await rejection(requestShipment(env.ctx, { userId: user, pullId, idempotencyKey: idem(), geo: GEO_NC }))).toMatchObject(DEMO_REFUSAL);
    expect(await env.ctx.db.select().from(schema.shipments).where(eq(schema.shipments.userId, user))).toEqual([]);
    const [after] = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
    expect(after!.status).toBe(before!.status);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(balance);
    await expectInvariants();
  });

  it('leaves a real account alone: the same calls go through once the flag is off', async () => {
    const user = await createUser(env, 5_000n);
    await env.ctx.db.insert(schema.featureFlagUsers).values({ flag: DEMO_ACCOUNT_FLAG, userId: user, enabled: false });
    await setKycStatus(env.ctx, user, 'verified', 'test');
    const provider = countingProvider();
    const { deposit } = await startDeposit(env.ctx, provider, { userId: user, amountCents: 2_500n, idempotencyKey: idem(), geo: GEO_NC, payer: PAYER });
    expect(deposit.status).toBe('succeeded');
    expect(provider.calls).toBe(1);
    const { withdrawal } = await requestWithdrawal(env.ctx, { userId: user, amountCents: 1_000n, idempotencyKey: idem(), geo: GEO_NC });
    expect(withdrawal.status).toBe('requested');
    await expectInvariants();
  });

  it('refuses a withdrawal that was waiting on the cash lock while the account became a funded demo account', async () => {
    const user = await createUser(env);
    await setKycStatus(env.ctx, user, 'verified', 'test');
    await inTransaction(env.ctx.db, (tx) => ensureUserCashAccount(tx, user));

    const outcome = await turnedDemoWhileWaiting(user, () => requestWithdrawal(env.ctx, { userId: user, amountCents: 5_000n, idempotencyKey: idem(), geo: GEO_NC }));
    expect(outcome).toMatchObject(DEMO_REFUSAL);
    expect(await env.ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.userId, user))).toEqual([]);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(PLAY_MONEY);
    await expectInvariants();
  });

  it('refuses a shipment that was waiting on the cash lock while the account became a demo account', async () => {
    const user = await createUser(env, 5_000n);
    await env.ctx.db.insert(schema.addresses).values({ userId: user, recipientName: 'Pat Doe', line1: '1 Main St', city: 'Durham', region: 'NC', postalCode: '27701' });
    const items = await createItems(env, [500n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })));
    const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    const [before] = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
    const balance = await getUserCashBalance(env.ctx.db, user);

    const outcome = await turnedDemoWhileWaiting(user, () => requestShipment(env.ctx, { userId: user, pullId, idempotencyKey: idem(), geo: GEO_NC }));
    expect(outcome).toMatchObject(DEMO_REFUSAL);
    expect(await env.ctx.db.select().from(schema.shipments).where(eq(schema.shipments.userId, user))).toEqual([]);
    const [after] = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
    expect(after!.status).toBe(before!.status);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(balance + PLAY_MONEY);
    await expectInvariants();
  });

  it('never books play money as forfeited revenue, also for a deletion that was waiting on the cash lock', async () => {
    const forfeit = (user: string) => inTransaction(env.ctx.db, (tx) => forfeitHoldings(tx, user, env.ctx.now()));
    const demo = await demoUser();
    expect(await rejection(forfeit(demo))).toMatchObject(DEMO_REFUSAL);
    expect(await getUserCashBalance(env.ctx.db, demo)).toBe(PLAY_MONEY);

    const user = await createUser(env);
    await inTransaction(env.ctx.db, (tx) => ensureUserCashAccount(tx, user));
    expect(await turnedDemoWhileWaiting(user, () => forfeit(user))).toMatchObject(DEMO_REFUSAL);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(PLAY_MONEY);
    await expectInvariants();
  });

  it('refuses the retry of a deposit begun before the account became a demo account: the processor is not asked again', async () => {
    const user = await createUser(env);
    const provider = countingProvider({ settled: false });
    const key = idem();
    const input = { userId: user, amountCents: 2_500n, idempotencyKey: key, geo: GEO_NC, payer: PAYER };
    expect((await startDeposit(env.ctx, provider, input)).deposit.status).toBe('pending');
    expect(provider.calls).toBe(1);

    await env.ctx.db.insert(schema.featureFlagUsers).values({ flag: DEMO_ACCOUNT_FLAG, userId: user, enabled: true });
    expect(await rejection(startDeposit(env.ctx, provider, input))).toMatchObject(DEMO_REFUSAL);
    expect(provider.calls).toBe(1);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    await expectInvariants();
  });
});
