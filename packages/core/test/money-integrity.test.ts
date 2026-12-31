/**
 * Review 2026-11-21 #11 #15 #22 #26 #38 #39 #42: deposit reversals, payments holds and blocks,
 * returned withdrawals, deleted owners, and what account deletion forfeits.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, like, sql } from 'drizzle-orm';
import { rawAll, rawRun, schema } from '@rip/db';
import {
  blockUser,
  buyOutPull,
  cancelShipment,
  cheapestRip,
  checkLedgerInvariants,
  clearingQuery,
  collectReceivable,
  credit,
  debit,
  deletionPreview,
  forfeitHoldings,
  getUserCashBalance,
  getUserReceivable,
  holdUser,
  inTransaction,
  isDomainError,
  lockUserCash,
  markShipmentShipped,
  markWithdrawalPaid,
  openHold,
  pausePack,
  placeHold,
  postTransaction,
  postWithdrawalRequested,
  purchasePack,
  rejectWithdrawal,
  releaseHold,
  requestShipment,
  requestWithdrawal,
  restoreDeposit,
  reverseDeposit,
  reversePaidWithdrawal,
  setKycStatus,
  settleDeposit,
  depositShareOfCharge,
  disputedChargeCents,
  settleDepositNetOfRefunds,
  withdrawalLimits,
  type DomainErrorCode,
} from '../src/index';
import { GEO_NC, createActivePack, createItems, createUser, fund, idem, makeEnv, resetData } from './helpers';

const env = makeEnv();
afterAll(() => env.handle.close());
beforeEach(() => resetData(env));

async function expectInvariants() {
  const report = await checkLedgerInvariants(env.ctx.db);
  expect(report).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
}

async function expectCode(p: Promise<unknown>, code: DomainErrorCode) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(isDomainError(err) ? err.code : err).toBe(code);
}

async function depositOf(userId: string): Promise<string> {
  const [d] = await env.ctx.db.select({ id: schema.deposits.id }).from(schema.deposits).where(eq(schema.deposits.userId, userId));
  return d!.id;
}

async function unplayed(userId: string): Promise<bigint> {
  const [u] = await env.ctx.db.select({ v: schema.users.unplayedDepositCents }).from(schema.users).where(eq(schema.users.id, userId));
  return u!.v;
}

/** A verified user with `cash` to withdraw (deposited, then counted as played). */
async function verifiedUser(cash: bigint): Promise<string> {
  const user = await createUser(env, cash);
  await setKycStatus(env.ctx, user, 'verified', 'test');
  return user;
}

/** A user holding one pulled bottle, with an address on file. */
async function userWithBottle(deposit = 5_000n): Promise<{ user: string; pullId: string }> {
  const user = await createUser(env, deposit);
  await env.ctx.db.insert(schema.addresses).values({ userId: user, recipientName: 'Pat Doe', line1: '1 Main St', city: 'Durham', region: 'NC', postalCode: '27701' });
  const items = await createItems(env, [500n]);
  const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })));
  const { pullId } = await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
  return { user, pullId };
}

describe('deposit reversal (#11, #15)', () => {
  it('takes a refunded deposit back out of the balance, lowers unplayed money and holds the user', async () => {
    const user = await createUser(env, 2_500n);
    const depositId = await depositOf(user);

    const r = await reverseDeposit(env.ctx, env.admin, depositId, 'refund in the portal');
    expect(r).toMatchObject({ amountCents: 2_500n, fromCashCents: 2_500n, owedCents: 0n, replayed: false });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    expect(await getUserReceivable(env.ctx.db, user)).toBe(0n);
    const [u] = await env.ctx.db.select().from(schema.users).where(eq(schema.users.id, user));
    expect(u!.paymentsHoldAt).not.toBeNull();
    expect(u!.holdReason).toContain('refund in the portal');
    expect(env.alerts.map((a) => a.code)).toContain('DEPOSIT_REVERSED');

    // A webhook retry or a second event for the same deposit changes nothing.
    env.alerts.length = 0;
    expect((await reverseDeposit(env.ctx, env.admin, depositId, 'chargeback')).replayed).toBe(true);
    expect(env.alerts).toEqual([]);
    await expectInvariants();
  });

  it('puts what the balance cannot cover on the user receivable (cash never overdrawn)', async () => {
    const user = await createUser(env, 2_500n);
    const depositId = await depositOf(user);
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 2_500n }).where(eq(schema.users.id, user));
    // Spend most of it on a $20 pack.
    const items = await createItems(env, [500n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 2_000n });
    await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(500n);
    expect(await unplayed(user)).toBe(500n);

    const r = await reverseDeposit(env.ctx, env.admin, depositId, 'chargeback');
    expect(r).toMatchObject({ fromCashCents: 500n, owedCents: 2_000n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    expect(await getUserReceivable(env.ctx.db, user)).toBe(2_000n);
    expect(await unplayed(user)).toBe(0n);
    await expectInvariants();

    // Later cash (a new deposit) pays it down when ops collect.
    await fund(env, user, 3_000n);
    expect(await collectReceivable(env.ctx, env.admin, user)).toBe(2_000n);
    expect(await getUserReceivable(env.ctx.db, user)).toBe(0n);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(1_000n);
    expect(await collectReceivable(env.ctx, env.admin, user)).toBe(0n);
    await expectInvariants();
  });

  it('takes what is owed out of the next withdrawal first: only the rest can go', async () => {
    const user = await createUser(env, 2_500n);
    const depositId = await depositOf(user);
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, user));
    const items = await createItems(env, [500n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 2_000n });
    await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    await reverseDeposit(env.ctx, env.admin, depositId, 'chargeback');
    expect(await getUserReceivable(env.ctx.db, user)).toBe(2_000n);
    // Ops look and release the hold; the player has $30 of new, played money.
    await releaseHold(env.ctx, env.admin, user, await openHold(env.ctx.db, user));
    await setKycStatus(env.ctx, user, 'verified', 'test');
    await fund(env, user, 3_000n);
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, user));
    expect((await withdrawalLimits(env.ctx.db, user, env.ctx.now())).withdrawableCents).toBe(1_000n);

    // More than the rest: refused, nothing collected.
    const tooMuch = await requestWithdrawal(env.ctx, { userId: user, amountCents: 1_500n, idempotencyKey: idem(), geo: GEO_NC }).catch((e: unknown) => e);
    expect(tooMuch).toMatchObject({ code: 'INSUFFICIENT_FUNDS', details: { availableCents: '1000', owedCents: '2000' } });
    expect(await getUserReceivable(env.ctx.db, user)).toBe(2_000n);
    // The rest: the $20 owed is collected, $10 goes out.
    await requestWithdrawal(env.ctx, { userId: user, amountCents: 1_000n, idempotencyKey: idem(), geo: GEO_NC });
    expect(await getUserReceivable(env.ctx.db, user)).toBe(0n);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    await expectInvariants();
  });

  it('only reverses credited deposits, and at most their amount', async () => {
    const user = await createUser(env, 1_000n);
    const depositId = await depositOf(user);
    const [pending] = await env.ctx.db
      .insert(schema.deposits)
      .values({ userId: user, provider: 'test', amountCents: 1_000n, idempotencyKey: idem() })
      .returning();
    await expectCode(reverseDeposit(env.ctx, env.admin, pending!.id, 'x'), 'INVALID_STATE');
    const r = await reverseDeposit(env.ctx, env.admin, depositId, 'partial refund', { amountCents: 99_999n });
    expect(r.amountCents).toBe(1_000n);
    await expectInvariants();
  });
});

describe('restoring a reversed deposit (M9: a dispute won)', () => {
  it('gives back what was taken: the owed part cancelled first, the rest to the balance; once', async () => {
    const user = await createUser(env, 2_500n);
    const depositId = await depositOf(user);
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 2_500n }).where(eq(schema.users.id, user));
    const items = await createItems(env, [500n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 2_000n });
    await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    await reverseDeposit(env.ctx, env.admin, depositId, 'chargeback', { eventKey: 'dp_1' });
    expect(await getUserReceivable(env.ctx.db, user)).toBe(2_000n);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);

    env.alerts.length = 0;
    const r = await restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'dispute won');
    expect(r).toMatchObject({ amountCents: 2_500n, toCashCents: 500n, forgivenCents: 2_000n });
    expect(await getUserReceivable(env.ctx.db, user)).toBe(0n);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(500n);
    expect(await unplayed(user)).toBe(2_500n);
    expect(env.alerts.map((a) => a.code)).toEqual(['DEPOSIT_RESTORED']);
    // The hold stays for ops to lift.
    const [u] = await env.ctx.db.select().from(schema.users).where(eq(schema.users.id, user));
    expect(u!.paymentsHoldAt).not.toBeNull();
    // Again: nothing left to restore.
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'again'), 'INVALID_STATE');
    await expectInvariants();

    // The same dispute event again is still a replay; a new one (lost this time) reverses it again.
    expect((await reverseDeposit(env.ctx, env.admin, depositId, 'chargeback', { eventKey: 'dp_1' })).replayed).toBe(true);
    const again = await reverseDeposit(env.ctx, env.admin, depositId, 'second chargeback', { eventKey: 'dp_2' });
    expect(again).toMatchObject({ replayed: false, amountCents: 2_500n, fromCashCents: 500n, owedCents: 2_000n });
    await expectInvariants();
  });

  it('a deposit never reversed, or not credited, has nothing to restore', async () => {
    const user = await createUser(env, 1_000n);
    await expectCode(restoreDeposit(env.ctx, env.admin, await depositOf(user), 'dp_1', 'x'), 'NOT_FOUND');
    const [pending] = await env.ctx.db.insert(schema.deposits).values({ userId: user, provider: 'test', amountCents: 1_000n, idempotencyKey: idem() }).returning();
    await expectCode(restoreDeposit(env.ctx, env.admin, pending!.id, 'dp_1', 'x'), 'INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(1_000n);
  });
});

describe('restoring one reversal of a deposit, not the whole deposit (review 2026-12-26 #1)', () => {
  const restores = async (depositId: string) =>
    rawAll<{ n: string; total: string }>(
      env.ctx.db,
      sql`SELECT COUNT(*)::text AS n, COALESCE(SUM((metadata->>'amountCents')::bigint), 0)::text AS total FROM ledger_transactions WHERE kind = 'deposit_restored' AND metadata->>'depositId' = ${depositId}`,
    ).then((r) => ({ n: Number(r[0]!.n), total: BigInt(r[0]!.total) }));
  const reversalTx = async (depositId: string, eventKey?: string) => {
    const key = eventKey ? `deposit:${depositId}:reversed:${eventKey}` : `deposit:${depositId}:reversed`;
    const [t] = await env.ctx.db.select({ id: schema.ledgerTransactions.id }).from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.idempotencyKey, key));
    return t!.id;
  };
  const heldAt = async (user: string) => (await env.ctx.db.select().from(schema.users).where(eq(schema.users.id, user)))[0]!.paymentsHoldAt;

  /** $100 deposited, $20 played, $30 refunded (rf_1), then the remaining $70 disputed (dp_1): $50 from cash, $20 owed. */
  async function refundedThenDisputed() {
    const user = await createUser(env, 10_000n);
    const depositId = await depositOf(user);
    const items = await createItems(env, [500n]);
    const packId = await createActivePack(env, items.map((itemId) => ({ itemId, weight: 1 })), { priceCents: 2_000n });
    await purchasePack(env.ctx, { userId: user, packId, idempotencyKey: idem(), geo: GEO_NC });
    const refund = await reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 3_000n, eventKey: 'rf_1' });
    expect(refund).toMatchObject({ amountCents: 3_000n, fromCashCents: 3_000n, owedCents: 0n });
    const dispute = await reverseDeposit(env.ctx, env.admin, depositId, 'Whop dispute (chargeback)', { eventKey: 'dp_1' });
    expect(dispute).toMatchObject({ amountCents: 7_000n, fromCashCents: 5_000n, owedCents: 2_000n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    expect(await getUserReceivable(env.ctx.db, user)).toBe(2_000n);
    return { user, depositId };
  }

  it('credit, partial refund, dispute, dispute won: only the dispute comes back; the refund and the hold stay', async () => {
    const { user, depositId } = await refundedThenDisputed();
    const unplayedBefore = await unplayed(user);
    env.alerts.length = 0;

    const r = await restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'dispute won');
    expect(r).toMatchObject({ amountCents: 7_000n, toCashCents: 5_000n, forgivenCents: 2_000n, reversalTransactionId: await reversalTx(depositId, 'dp_1') });
    // The $30 refund the cardholder really got is not handed back a second time.
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(5_000n);
    expect(await getUserReceivable(env.ctx.db, user)).toBe(0n);
    expect(await unplayed(user)).toBe(unplayedBefore + 7_000n);
    expect(await restores(depositId)).toEqual({ n: 1, total: 7_000n });
    expect(await heldAt(user)).not.toBeNull();
    expect(env.alerts.map((a) => a.code)).toEqual(['DEPOSIT_RESTORED']);
    await expectInvariants();

    // Again, by its id or by its ledger transaction: refused, nothing more moves.
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'again'), 'INVALID_STATE');
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, await reversalTx(depositId, 'dp_1'), 'again'), 'INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(5_000n);
    expect(await restores(depositId)).toEqual({ n: 1, total: 7_000n });
    expect(env.alerts.map((a) => a.code)).toEqual(['DEPOSIT_RESTORED']);

    // The refund is still taken back: a new chargeback can take at most the $70 that is credited.
    const next = await reverseDeposit(env.ctx, env.admin, depositId, 'second chargeback', { eventKey: 'dp_2' });
    expect(next).toMatchObject({ replayed: false, amountCents: 7_000n });
    await expectInvariants();
  });

  it('distinct reversals are restored one by one, each once (the refund too, if it never went through)', async () => {
    const { user, depositId } = await refundedThenDisputed();
    const refund = await restoreDeposit(env.ctx, env.admin, depositId, 'rf_1', 'refund never went through');
    // The dispute came without an amount, so it is for the whole $100: while it is open the
    // refund undone gives nothing back.
    expect(refund).toMatchObject({ amountCents: 0n, forgivenCents: 0n, toCashCents: 0n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    expect(await getUserReceivable(env.ctx.db, user)).toBe(2_000n);
    const dispute = await restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'dispute won');
    // $20 is owed from the dispute: what comes back pays that down first.
    expect(dispute).toMatchObject({ amountCents: 10_000n, forgivenCents: 2_000n, toCashCents: 8_000n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(8_000n);
    expect(await getUserReceivable(env.ctx.db, user)).toBe(0n);
    expect(await restores(depositId)).toEqual({ n: 1, total: 10_000n });
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'rf_1', 'again'), 'INVALID_STATE');
    await expectInvariants();
  });

  it('two restores of the same reversal at once: one wins; two different reversals at once: both land once', async () => {
    const { user, depositId } = await refundedThenDisputed();
    const same = await Promise.allSettled(Array.from({ length: 4 }, () => restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'dispute won')));
    expect(same.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of same) if (r.status === 'rejected') expect(isDomainError(r.reason) ? r.reason.code : r.reason).toBe('INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(5_000n);
    expect(await getUserReceivable(env.ctx.db, user)).toBe(0n);
    expect(await restores(depositId)).toEqual({ n: 1, total: 7_000n });
    await expectInvariants();

    const b = await refundedThenDisputed();
    const both = await Promise.allSettled([
      restoreDeposit(env.ctx, env.admin, b.depositId, 'dp_1', 'dispute won'),
      restoreDeposit(env.ctx, env.admin, b.depositId, 'rf_1', 'refund never went through'),
      restoreDeposit(env.ctx, env.admin, b.depositId, 'dp_1', 'dispute won'),
      restoreDeposit(env.ctx, env.admin, b.depositId, 'rf_1', 'refund never went through'),
    ]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    expect(await getUserCashBalance(env.ctx.db, b.user)).toBe(8_000n);
    expect(await getUserReceivable(env.ctx.db, b.user)).toBe(0n);
    // The dispute is for the whole deposit: when the refund's restore goes first it gives nothing
    // back and the dispute's gives all $100 in one posting; the other way round it is $70 then $30.
    const landed = await restores(b.depositId);
    expect(landed.total).toBe(10_000n);
    expect([1, 2]).toContain(landed.n);
    await expectInvariants();
  });

  it('a failure after the posting rolls all of it back, and the retry restores once', async () => {
    const { user, depositId } = await refundedThenDisputed();
    const unplayedBefore = await unplayed(user);
    env.alerts.length = 0;
    // The audit row is written after the ledger posting; an actor that is no user fails it.
    const ghost = { type: 'admin', userId: '00000000-0000-4000-8000-000000000000' } as const;
    await expect(restoreDeposit(env.ctx, ghost, depositId, 'dp_1', 'dispute won')).rejects.toThrow();
    expect(await restores(depositId)).toEqual({ n: 0, total: 0n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    expect(await getUserReceivable(env.ctx.db, user)).toBe(2_000n);
    expect(await unplayed(user)).toBe(unplayedBefore);
    expect(env.alerts).toEqual([]);
    await expectInvariants();

    const r = await restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'dispute won');
    expect(r).toMatchObject({ amountCents: 7_000n, toCashCents: 5_000n, forgivenCents: 2_000n });
    expect(await restores(depositId)).toEqual({ n: 1, total: 7_000n });
    await expectInvariants();
  });

  it('refuses a reversal it cannot name exactly: unknown, not a reversal, or another deposit\'s', async () => {
    const { user, depositId } = await refundedThenDisputed();
    const other = await createUser(env, 4_000n);
    const otherDeposit = await depositOf(other);
    await reverseDeposit(env.ctx, env.admin, otherDeposit, 'found by hand');

    const unknown = await restoreDeposit(env.ctx, env.admin, depositId, 'dp_nope', 'x').then(() => null, (e: unknown) => e);
    expect(isDomainError(unknown) && unknown.code).toBe('NOT_FOUND');
    // Ops are shown what can be named.
    expect((unknown as Error).message).toContain('rf_1 ($30.00');
    expect((unknown as Error).message).toContain('dp_1 ($70.00');
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, '', 'x'), 'VALIDATION');
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, '00000000-0000-4000-8000-000000000000', 'x'), 'NOT_FOUND');
    // The deposit's own credit is a ledger transaction, but not a reversal.
    const [credit] = await env.ctx.db.select({ id: schema.ledgerTransactions.id }).from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.idempotencyKey, `deposit:${depositId}`));
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, credit!.id, 'x'), 'VALIDATION');
    // Another deposit's reversal, named by its ledger transaction or by its event id.
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, await reversalTx(otherDeposit), 'x'), 'VALIDATION');
    await expectCode(restoreDeposit(env.ctx, env.admin, otherDeposit, 'dp_1', 'x'), 'NOT_FOUND');
    expect(await restores(depositId)).toEqual({ n: 0, total: 0n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);

    // A reversal made by hand has no event id: its ledger transaction names it.
    const byHand = await restoreDeposit(env.ctx, env.admin, otherDeposit, await reversalTx(otherDeposit), 'reversed by mistake');
    expect(byHand).toMatchObject({ amountCents: 4_000n, toCashCents: 4_000n, forgivenCents: 0n });
    expect(await getUserCashBalance(env.ctx.db, other)).toBe(4_000n);
    await expectInvariants();
  });

  it('a dispute of the whole deposit, then a late refund of part, dispute won: the refunded part stays taken back', async () => {
    const user = await createUser(env, 10_000n);
    const depositId = await depositOf(user);
    const dispute = await reverseDeposit(env.ctx, env.admin, depositId, 'Whop dispute (chargeback)', { amountCents: 10_000n, eventKey: 'dp_1' });
    expect(dispute).toMatchObject({ amountCents: 10_000n, fromCashCents: 10_000n });
    // The refund finds nothing left to take; it still stands. Delivered twice, it counts once.
    for (let i = 0; i < 2; i++) {
      const refund = await reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 3_000n, eventKey: 'rf_late' });
      expect(refund).toMatchObject({ amountCents: 0n, replayed: true });
    }
    await Promise.all(Array.from({ length: 3 }, () => reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 3_000n, eventKey: 'rf_late' })));

    const r = await restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'dispute won');
    expect(r).toMatchObject({ amountCents: 7_000n, toCashCents: 7_000n, forgivenCents: 0n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(7_000n);
    expect(await restores(depositId)).toEqual({ n: 1, total: 7_000n });
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'again'), 'INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(7_000n);
    // The refund delivered again after the restore: it is the $30 still taken back, not $30 more.
    const again = await Promise.all(Array.from({ length: 3 }, () => reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 3_000n, eventKey: 'rf_late' })));
    for (const r2 of again) expect(r2).toMatchObject({ amountCents: 0n, replayed: true });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(7_000n);
    // $30 is still taken back: a new chargeback can take the other $70 only.
    const next = await reverseDeposit(env.ctx, env.admin, depositId, 'second chargeback', { eventKey: 'dp_2' });
    expect(next).toMatchObject({ replayed: false, amountCents: 7_000n });
    await expectInvariants();
  });

  it('a refund of part, then a dispute of the whole deposit: the dispute covers the refund too while it stands', async () => {
    const user = await createUser(env, 10_000n);
    const depositId = await depositOf(user);
    await reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 3_000n, eventKey: 'rf_1' });
    const dispute = await reverseDeposit(env.ctx, env.admin, depositId, 'Whop dispute (chargeback)', { amountCents: 10_000n, eventKey: 'dp_1' });
    expect(dispute).toMatchObject({ amountCents: 7_000n });
    // The dispute is for all $100: undoing the refund while it stands gives nothing back yet, once.
    expect(await restoreDeposit(env.ctx, env.admin, depositId, 'rf_1', 'refund never went through')).toMatchObject({ amountCents: 0n, toCashCents: 0n });
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'rf_1', 'again'), 'INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    // The dispute won is now the only claim there was: it gives back all $100, once.
    expect(await restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'dispute won')).toMatchObject({ amountCents: 10_000n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(10_000n);
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'rf_1', 'again'), 'INVALID_STATE');
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'again'), 'INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(10_000n);
    expect(await restores(depositId)).toEqual({ n: 1, total: 10_000n });
    await expectInvariants();
  });

  it('two overlapping disputes of part: winning one leaves what the other is for taken back', async () => {
    const user = await createUser(env, 10_000n);
    const depositId = await depositOf(user);
    await reverseDeposit(env.ctx, env.admin, depositId, 'Whop dispute (chargeback)', { amountCents: 8_000n, eventKey: 'dp_1' });
    // $50 more is disputed, but only $20 of the deposit is left to take.
    expect(await reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 5_000n, eventKey: 'rf_1' })).toMatchObject({ amountCents: 2_000n });
    // dp_1 won: the refund is for $50, so $50 stays taken back and $50 comes back.
    expect(await restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'dispute won')).toMatchObject({ amountCents: 5_000n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(5_000n);
    // The refund undone too: all $50 it was for comes back, not only the $20 it took at the time.
    expect(await restoreDeposit(env.ctx, env.admin, depositId, 'rf_1', 'refund never went through')).toMatchObject({ amountCents: 5_000n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(10_000n);
    expect(await restores(depositId)).toEqual({ n: 2, total: 10_000n });
    await expectInvariants();
  });

  it('two overlapping reversals restored in the other order give back the same in all', async () => {
    const user = await createUser(env, 10_000n);
    const depositId = await depositOf(user);
    await reverseDeposit(env.ctx, env.admin, depositId, 'Whop dispute (chargeback)', { amountCents: 8_000n, eventKey: 'dp_1' });
    await reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 5_000n, eventKey: 'rf_1' });
    expect(await restoreDeposit(env.ctx, env.admin, depositId, 'rf_1', 'refund never went through')).toMatchObject({ amountCents: 2_000n });
    expect(await restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'dispute won')).toMatchObject({ amountCents: 8_000n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(10_000n);
    await expectInvariants();
  });

  it('a dispute that took nothing (all refunded first) and is won stops standing, so the refund can be undone later', async () => {
    const user = await createUser(env, 10_000n);
    const depositId = await depositOf(user);
    await reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 10_000n, eventKey: 'rf_1' });
    expect(await reverseDeposit(env.ctx, env.admin, depositId, 'Whop dispute (chargeback)', { amountCents: 10_000n, eventKey: 'dp_1' })).toMatchObject({ amountCents: 0n });
    // The dispute won: no money moves (the refund stands), once.
    expect(await restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'dispute won')).toMatchObject({ amountCents: 0n, toCashCents: 0n, reversalTransactionId: 'covered:dp_1' });
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'again'), 'INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    expect(await restores(depositId)).toEqual({ n: 0, total: 0n });
    expect(await restoreDeposit(env.ctx, env.admin, depositId, 'rf_1', 'refund never went through')).toMatchObject({ amountCents: 10_000n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(10_000n);
    // The won dispute delivered again takes nothing.
    expect(await reverseDeposit(env.ctx, env.admin, depositId, 'Whop dispute (chargeback)', { amountCents: 10_000n, eventKey: 'dp_1' })).toMatchObject({ amountCents: 0n, replayed: true });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(10_000n);
    await expectInvariants();
  });

  it('a late refund that took nothing can be undone after the dispute is won: its part comes back once, races included', async () => {
    const user = await createUser(env, 10_000n);
    const depositId = await depositOf(user);
    await reverseDeposit(env.ctx, env.admin, depositId, 'Whop dispute (chargeback)', { amountCents: 10_000n, eventKey: 'dp_1' });
    await reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 3_000n, eventKey: 'rf_late' });
    expect(await restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'dispute won')).toMatchObject({ amountCents: 7_000n });
    const tries = await Promise.allSettled(Array.from({ length: 4 }, () => restoreDeposit(env.ctx, env.admin, depositId, 'rf_late', 'refund never went through')));
    expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(1);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(10_000n);
    expect(await restores(depositId)).toEqual({ n: 2, total: 10_000n });
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'rf_late', 'again'), 'INVALID_STATE');
    // A wrong name lists the reversal that took nothing too.
    await expect(restoreDeposit(env.ctx, env.admin, depositId, 'nope', 'x')).rejects.toThrow(/rf_late \(took nothing/);
    await expectInvariants();
  });

  it('a whole-deposit restore from before this fix is not paid again; a reversal after it restores normally', async () => {
    const { user, depositId } = await refundedThenDisputed();
    // What restoreDeposit posted until 2026-12-27: everything reversed, naming no reversal.
    await inTransaction(env.ctx.db, (tx) =>
      postTransaction(tx, {
        kind: 'deposit_restored',
        idempotencyKey: `deposit:${depositId}:restored:11111111-1111-4111-8111-111111111111`,
        description: 'Deposit restored',
        metadata: { depositId, reason: 'dispute won', amountCents: '10000', toCashCents: '8000', forgivenCents: '2000' },
        lines: [
          debit('system:processor_clearing', 10_000n),
          credit(`user:${user}:cash`, 8_000n),
          credit(`user:${user}:receivable`, 2_000n),
        ],
      }),
    );
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(8_000n);
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'x'), 'INVALID_STATE');
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'rf_1', 'x'), 'INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(8_000n);

    const again = await reverseDeposit(env.ctx, env.admin, depositId, 'second chargeback', { amountCents: 6_000n, eventKey: 'dp_2' });
    expect(again).toMatchObject({ replayed: false, amountCents: 6_000n, fromCashCents: 6_000n });
    const r = await restoreDeposit(env.ctx, env.admin, depositId, 'dp_2', 'dispute won');
    expect(r).toMatchObject({ amountCents: 6_000n, toCashCents: 6_000n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(8_000n);
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'dp_2', 'again'), 'INVALID_STATE');
    await expectInvariants();
  });
});

describe('buying out a prize nobody can buy (E2)', () => {
  it('pays 100% of its value at the reveal, after any shipment is canceled; once', async () => {
    const { user, pullId } = await userWithBottle();
    const [pull] = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
    const original = await getUserCashBalance(env.ctx.db, user);
    const { shipment } = await requestShipment(env.ctx, { userId: user, pullId, idempotencyKey: idem(), geo: GEO_NC });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(original - 999n);
    await expectCode(buyOutPull(env.ctx, env.admin, pullId, 'sold out everywhere'), 'INVALID_STATE');
    await cancelShipment(env.ctx, env.admin, shipment.id, 'sold out everywhere');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(original);
    const r = await buyOutPull(env.ctx, env.admin, pullId, 'sold out everywhere');
    expect(r.paidCents).toBe(pull!.fmvAtRevealCents);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(original + pull!.fmvAtRevealCents);
    await expectCode(buyOutPull(env.ctx, env.admin, pullId, 'again'), 'INVALID_STATE');
    await expectInvariants();
  });
});

describe('payments holds and blocks (#22)', () => {
  it('a held user cannot withdraw or ship, and ops cannot pay or dispatch for them', async () => {
    const user = await verifiedUser(5_000n);
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, user));
    const { withdrawal } = await requestWithdrawal(env.ctx, { userId: user, amountCents: 1_000n, idempotencyKey: idem(), geo: GEO_NC });
    const { user: shipper, pullId } = await userWithBottle();
    const { shipment } = await requestShipment(env.ctx, { userId: shipper, pullId, idempotencyKey: idem(), geo: GEO_NC });

    await holdUser(env.ctx, env.admin, user, 'looks odd');
    await holdUser(env.ctx, env.admin, shipper, 'looks odd');
    await expectCode(requestWithdrawal(env.ctx, { userId: user, amountCents: 1_000n, idempotencyKey: idem(), geo: GEO_NC }), 'PAYMENTS_HOLD');
    await expectCode(markWithdrawalPaid(env.ctx, env.admin, withdrawal.id, 'ref'), 'PAYMENTS_HOLD');
    await expectCode(markShipmentShipped(env.ctx, env.admin, shipment.id, 'UPS', '1Z'), 'PAYMENTS_HOLD');

    const second = await userWithBottle();
    await holdUser(env.ctx, env.admin, second.user, 'x');
    await expectCode(requestShipment(env.ctx, { userId: second.user, pullId: second.pullId, idempotencyKey: idem(), geo: GEO_NC }), 'PAYMENTS_HOLD');

    expect(await releaseHold(env.ctx, env.admin, user, await openHold(env.ctx.db, user))).toBe(true);
    expect(await releaseHold(env.ctx, env.admin, user, await openHold(env.ctx.db, user))).toBe(false);
    expect((await markWithdrawalPaid(env.ctx, env.admin, withdrawal.id, 'ref')).status).toBe('paid');
    await expectInvariants();
  });

  it('a refund on a held account adds its reason, and the code checked before it no longer releases', async () => {
    const user = await verifiedUser(5_000n);
    const [dep] = await env.ctx.db.insert(schema.deposits).values({ userId: user, provider: 'fake', amountCents: 2_000n, idempotencyKey: idem() }).returning();
    await settleDeposit(env.ctx, dep!.id);
    await holdUser(env.ctx, env.admin, user, 'looks odd');
    const { code } = await openHold(env.ctx.db, user);
    await reverseDeposit(env.ctx, env.admin, dep!.id, 'refund');
    const now = await openHold(env.ctx.db, user);
    expect(now.reasons.map((r) => r.reason)).toEqual(['looks odd', 'deposit reversed: refund']);
    await expectCode(releaseHold(env.ctx, env.admin, user, { code }), 'INVALID_STATE');
    await expectCode(releaseHold(env.ctx, env.admin, user, { code: null }), 'INVALID_STATE');
    await expectCode(requestWithdrawal(env.ctx, { userId: user, amountCents: 1_000n, idempotencyKey: idem(), geo: GEO_NC }), 'PAYMENTS_HOLD');
    expect(await releaseHold(env.ctx, env.admin, user, { code: now.code })).toBe(true);
    expect(await openHold(env.ctx.db, user)).toEqual({ reasons: [], code: null });
  });

  it('a release waiting on a reason being added right now sees it, and is refused', async () => {
    const user = await verifiedUser(1_000n);
    await holdUser(env.ctx, env.admin, user, 'first');
    const { code } = await openHold(env.ctx.db, user);
    // Set up out here, so it is its own transaction, and started once the other one has added its reason.
    let added!: () => void;
    const release: Promise<unknown> = new Promise<void>((r) => (added = r)).then(() => releaseHold(env.ctx, env.admin, user, { code })).catch((e: unknown) => e);
    await inTransaction(env.ctx.db, async (tx) => {
      await placeHold(tx, env.admin, user, 'second', new Date());
      added();
      // It must still be waiting for this transaction, not done.
      expect(await Promise.race([release, new Promise((r) => setTimeout(() => r('waiting'), 200))])).toBe('waiting');
    });
    expect(isDomainError(await release)).toBe(true);
    expect((await openHold(env.ctx.db, user)).reasons.map((r) => r.reason)).toEqual(['first', 'second']);
  });

  it('a hold with no audit entry keeps its stored reason when another is added', async () => {
    const user = await verifiedUser(1_000n);
    await env.ctx.db.update(schema.users).set({ paymentsHoldAt: new Date(), holdReason: 'from before' }).where(eq(schema.users.id, user));
    const alone = await openHold(env.ctx.db, user);
    expect(alone.reasons.map((r) => r.reason)).toEqual(['from before']);
    await holdUser(env.ctx, env.admin, user, 'second');
    const both = await openHold(env.ctx.db, user);
    expect(both.reasons.map((r) => r.reason)).toEqual(['from before', 'second']);
    expect(both.code).not.toBe(alone.code);
  });

  it('blocking holds the user and leaves their queue entries held in place', async () => {
    const user = await verifiedUser(5_000n);
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, user));
    const { withdrawal } = await requestWithdrawal(env.ctx, { userId: user, amountCents: 2_000n, idempotencyKey: idem(), geo: GEO_NC });

    expect(await blockUser(env.ctx, env.admin, user, 'chargeback fraud')).toEqual({ heldWithdrawals: 1, heldShipments: 0 });
    const [u] = await env.ctx.db.select().from(schema.users).where(eq(schema.users.id, user));
    expect(u!.blockedAt).not.toBeNull();
    expect(u!.paymentsHoldAt).not.toBeNull();
    await expectCode(markWithdrawalPaid(env.ctx, env.admin, withdrawal.id, 'ref'), 'ACCOUNT_BLOCKED');
    // Ops can still give the money back to the balance.
    expect((await rejectWithdrawal(env.ctx, env.admin, withdrawal.id, 'blocked')).status).toBe('rejected');
    await expectInvariants();
  });
});

describe('a withdrawal whose payout may be out', () => {
  it('is neither refunded nor marked paid by hand while a send is unclear, a payout is on record, or its money is in a sub-account', async () => {
    const user = await verifiedUser(5_000n);
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, user));
    const { withdrawal } = await requestWithdrawal(env.ctx, { userId: user, amountCents: 3_000n, idempotencyKey: idem(), geo: GEO_NC });
    const set = (v: Partial<typeof schema.withdrawals.$inferInsert>) => env.ctx.db.update(schema.withdrawals).set(v).where(eq(schema.withdrawals.id, withdrawal.id));
    const refused = async () => {
      await expectCode(rejectWithdrawal(env.ctx, env.admin, withdrawal.id, 'x'), 'INVALID_STATE');
      await expectCode(markWithdrawalPaid(env.ctx, env.admin, withdrawal.id, 'ACH-1'), 'INVALID_STATE');
      expect(await getUserCashBalance(env.ctx.db, user)).toBe(2_000n);
    };

    const at = new Date().toISOString();
    const open = { key: 'k', body: {}, first: true, quotedAt: null, firstSentAt: at, sentAt: at, resolvedAt: null };
    await set({ payoutSend: open });
    await refused();
    // Tried by a version that saved nothing: not known either.
    await set({ payoutSend: null, payoutClaimedUntil: new Date(0) });
    await refused();
    await set({ payoutSend: { ...open, body: null, resolvedAt: at }, payoutTransferSend: open });
    await refused();
    await set({ payoutTransferSend: null, payoutMethod: 'whop_own', payoutTransferId: 'ctt_out' });
    await refused();
    await set({ payoutReturnTransferId: 'ctt_back', reference: 'wdrl_1' });
    await refused();
    // Another payout having come back says nothing about this one.
    await expectCode(rejectWithdrawal(env.ctx, env.admin, withdrawal.id, 'x', { bounced: 'wdrl_2' }), 'INVALID_STATE');
    expect(await rejectWithdrawal(env.ctx, env.admin, withdrawal.id, 'x', { bounced: 'wdrl_1' })).toMatchObject({ status: 'rejected', reference: 'wdrl_1' });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(5_000n);
    await expectInvariants();
  });
});

describe('returned withdrawals (#39) and deleted owners (#42)', () => {
  it('a paid withdrawal that bounced goes back to the balance once', async () => {
    const user = await verifiedUser(5_000n);
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, user));
    const { withdrawal } = await requestWithdrawal(env.ctx, { userId: user, amountCents: 3_000n, idempotencyKey: idem(), geo: GEO_NC });
    await expectCode(reversePaidWithdrawal(env.ctx, env.admin, withdrawal.id, 'bounced'), 'INVALID_STATE');
    await markWithdrawalPaid(env.ctx, env.admin, withdrawal.id, 'ref');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(2_000n);

    expect((await reversePaidWithdrawal(env.ctx, env.admin, withdrawal.id, 'bounced')).status).toBe('returned');
    expect((await reversePaidWithdrawal(env.ctx, env.admin, withdrawal.id, 'bounced')).status).toBe('returned');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(5_000n);
    await expectInvariants();
  });

  it('cancel and reject for a deleted owner forfeit to revenue and put the bottle back in inventory', async () => {
    const { user, pullId } = await userWithBottle();
    const { shipment } = await requestShipment(env.ctx, { userId: user, pullId, idempotencyKey: idem(), geo: GEO_NC });
    const [w] = await inTransaction(env.ctx.db, async (tx) => {
      // A withdrawal left over from before deletion refused withdrawals with one pending.
      const rows = await tx.insert(schema.withdrawals).values({ userId: user, amountCents: 1_000n, idempotencyKey: idem() }).returning();
      await postWithdrawalRequested(tx, { withdrawalId: rows[0]!.id, userId: user, amount: 1_000n });
      return rows;
    });
    await env.ctx.db.update(schema.users).set({ deletedAt: env.ctx.now() }).where(eq(schema.users.id, user));
    const balanceBefore = await getUserCashBalance(env.ctx.db, user);

    await cancelShipment(env.ctx, env.admin, shipment.id, 'account deleted');
    await rejectWithdrawal(env.ctx, env.admin, w!.id, 'account deleted');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(balanceBefore);
    const [item] = await env.ctx.db.select().from(schema.items).where(eq(schema.items.id, shipment.itemId));
    expect(item).toMatchObject({ status: 'available', ownerUserId: null, costBasisCents: 0n });
    const [pull] = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
    expect(pull).toMatchObject({ status: 'sold', soldForCents: 0n });
    const [forfeit] = await env.ctx.db
      .select()
      .from(schema.ledgerTransactions)
      .where(eq(schema.ledgerTransactions.idempotencyKey, `account_closed:${user}:${w!.id}`));
    expect(forfeit?.kind).toBe('balance_forfeited');
    await expectInvariants();
  });
});

describe('account deletion forfeits exactly what was shown (#26, #38)', () => {
  it('refuses on a changed balance or count, while a withdrawal is pending, and while money is withdrawable', async () => {
    const { user, pullId } = await userWithBottle(5_000n);
    await requestShipment(env.ctx, { userId: user, pullId, idempotencyKey: idem(), geo: GEO_NC });
    const preview = await deletionPreview(env.ctx.db, user, env.ctx.now());
    expect(preview).toMatchObject({ items: 1, shippingItems: 1, pendingWithdrawals: [] });

    const del = (expect: Parameters<typeof forfeitHoldings>[3]) => inTransaction(env.ctx.db, (tx) => forfeitHoldings(tx, user, env.ctx.now(), expect));
    await expectCode(del({ expectedBalanceCents: preview.balanceCents + 1n, expectedItems: 1 }), 'BALANCE_CHANGED');
    await expectCode(del({ expectedBalanceCents: preview.balanceCents, expectedItems: 0 }), 'BALANCE_CHANGED');

    // With withdrawals on and played money in the balance: withdraw first.
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, user));
    await expectCode(del({ expectedBalanceCents: preview.balanceCents, expectedItems: 1, withdrawalsEnabled: true }), 'WITHDRAW_FIRST');

    await setKycStatus(env.ctx, user, 'verified', 'test');
    const { withdrawal } = await requestWithdrawal(env.ctx, { userId: user, amountCents: 1_000n, idempotencyKey: idem(), geo: GEO_NC });
    await expectCode(del({}), 'WITHDRAW_FIRST');
    await rejectWithdrawal(env.ctx, env.admin, withdrawal.id, 'test');

    // Unplayed money only (nothing withdrawable): the confirmed amounts are forfeited, the shipment canceled.
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 1_000_000n }).where(eq(schema.users.id, user));
    const done = await del({ expectedBalanceCents: preview.balanceCents, expectedItems: 1, withdrawalsEnabled: true });
    const [s] = await env.ctx.db.select().from(schema.shipments).where(eq(schema.shipments.pullId, pullId));
    const [title] = await env.ctx.db.select({ t: schema.items.title }).from(schema.items).where(eq(schema.items.id, s!.itemId));
    // Each canceled shipment, named, so the caller can tell ops (the team may have bought the bottle).
    expect(done).toEqual({ cents: preview.balanceCents, items: 1, shipmentsCanceled: 1, canceledShipments: [{ shipmentId: s!.id, itemId: s!.itemId, itemTitle: title!.t }], code: expect.any(String) });
    expect(s!.status).toBe('canceled');
    const [count] = await rawAll<{ n: number }>(env.ctx.db, sql`SELECT count(*)::int AS n FROM items WHERE owner_user_id = ${user}`);
    expect(count!.n).toBe(0);
    await expectInvariants();
  });

  it('waits for a Whop payout still on its way to the bank (a bounce would be booked to revenue), not one that arrived', async () => {
    const user = await createUser(env, 5_000n);
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, user));
    await setKycStatus(env.ctx, user, 'verified', 'test');
    const { withdrawal } = await requestWithdrawal(env.ctx, { userId: user, amountCents: 1_000n, idempotencyKey: idem(), geo: GEO_NC });
    await markWithdrawalPaid(env.ctx, env.admin, withdrawal.id, 'wdrl_onitsway', { afterSend: true });
    const sent = (set: Partial<typeof schema.withdrawals.$inferInsert>) => env.ctx.db.update(schema.withdrawals).set(set).where(eq(schema.withdrawals.id, withdrawal.id));
    await sent({ payoutMethod: 'whop_bank', payoutStatus: 'processing (in_transit)' });
    const del = () => inTransaction(env.ctx.db, (tx) => forfeitHoldings(tx, user, env.ctx.now(), { expectedBalanceCents: 4_000n, expectedItems: 0 }));

    expect((await deletionPreview(env.ctx.db, user, env.ctx.now())).pendingWithdrawals).toEqual([{ id: withdrawal.id, amountCents: 1_000n }]);
    expect(await del().catch((e: unknown) => e)).toMatchObject({ code: 'WITHDRAW_FIRST', message: 'Your withdrawal is still on its way. Delete your account once it arrives.' });
    // Through the player's own sub-account: the same.
    await sent({ payoutMethod: 'whop_own' });
    await expectCode(del(), 'WITHDRAW_FIRST');
    // A transfer recorded by hand (Whop doesn't know it, so nobody follows it) never holds deletion up.
    await sent({ payoutStatus: 'untracked' });
    expect((await deletionPreview(env.ctx.db, user, env.ctx.now())).pendingWithdrawals).toEqual([]);
    // Arrived: deleting goes ahead.
    await sent({ payoutStatus: 'completed', payoutArrivedAt: env.ctx.now() });
    expect((await deletionPreview(env.ctx.db, user, env.ctx.now())).pendingWithdrawals).toEqual([]);
    expect(await del()).toMatchObject({ cents: 4_000n, items: 0 });
    await expectInvariants();
  });

  it('under the $10 withdrawal minimum, deleting gives the money up instead of asking to withdraw first', async () => {
    const { user } = await userWithBottle(5_000n);
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, user));
    const balance = await getUserCashBalance(env.ctx.db, user);
    const del = (expect: Parameters<typeof forfeitHoldings>[3]) => inTransaction(env.ctx.db, (tx) => forfeitHoldings(tx, user, env.ctx.now(), expect));
    // Played money of $10 or more: withdraw first.
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: balance - 1_000n }).where(eq(schema.users.id, user));
    await expectCode(del({ expectedBalanceCents: balance, expectedItems: 1, withdrawalsEnabled: true }), 'WITHDRAW_FIRST');
    // $9.99 withdrawable: Whop can't send it, so it goes with the account.
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: balance - 999n }).where(eq(schema.users.id, user));
    const done = await del({ expectedBalanceCents: balance, expectedItems: 1, withdrawalsEnabled: true });
    expect(done).toMatchObject({ cents: balance, items: 1 });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    await expectInvariants();
  });
});

describe('added funds go on rips before an account can be deleted (Akash, 2026-12-16)', () => {
  it('refuses while unplayed money still buys a pack the player can open, and lets less than that go', async () => {
    const user = await createUser(env, 5_000n);
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 5_000n }).where(eq(schema.users.id, user));
    const items = await createItems(env, [500n, 500n]);
    const cheap = await createActivePack(env, [{ itemId: items[0]!, weight: 1 }], { priceCents: 1_500n });
    await createActivePack(env, [{ itemId: items[1]!, weight: 1 }], { priceCents: 2_500n });
    expect(await cheapestRip(env.ctx, GEO_NC, user)).toBe(1_500n);

    const del = (cheapestRipCents: bigint | null) =>
      inTransaction(env.ctx.db, (tx) => forfeitHoldings(tx, user, env.ctx.now(), { expectedBalanceCents: 5_000n, expectedItems: 0, withdrawalsEnabled: true, cheapestRipCents }));
    // $50 of added funds, a $15 pack open to them: rip first, and the preview says the same.
    const err = await del(1_500n).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'RIP_FIRST', message: 'Your $50.00 in added funds is unused. Email support@ripwildcard.com to close without buying a pack.', details: { ripFirstCents: '5000' } });
    expect((await deletionPreview(env.ctx.db, user, env.ctx.now(), 1_500n)).ripFirstCents).toBe(5_000n);
    expect((await deletionPreview(env.ctx.db, user, env.ctx.now(), null)).ripFirstCents).toBe(0n);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(5_000n);

    // No pack open to them (packs off in their state, abroad, all paused): nothing to spend it on, so no dead end.
    await env.ctx.db.insert(schema.featureFlags).values({ flag: 'packs', region: 'US-TX', enabled: false });
    expect(await cheapestRip(env.ctx, { ipRegion: 'US-TX', addressRegion: null }, user)).toBeNull();
    expect(await cheapestRip(env.ctx, { ipRegion: null, addressRegion: null }, user)).toBeNull();
    await pausePack(env.ctx, env.admin, cheap, 'test');
    expect(await cheapestRip(env.ctx, GEO_NC, user)).toBe(2_500n);

    // Under the cheapest pack it can't buy anything: deleting gives it up, as the dialog says.
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 2_499n }).where(eq(schema.users.id, user));
    await expectCode(del(2_500n), 'WITHDRAW_FIRST'); // the played $25.01 is withdrawable: that rule still applies
    // Unplayed counts only up to the balance.
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 9_000n }).where(eq(schema.users.id, user));
    expect(await del(5_000n).catch((e: unknown) => e)).toMatchObject({ code: 'RIP_FIRST', details: { ripFirstCents: '5000' } });
    expect(await del(5_001n)).toEqual({ cents: 5_000n, items: 0, shipmentsCanceled: 0, canceledShipments: [], code: expect.any(String) });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    await expectInvariants();
  });
});


describe('a user\'s first money movements arriving together', () => {
  it('each finds or makes the one cash account: none fails on the other unique index', async () => {
    for (let round = 0; round < 60; round++) {
      const user = await createUser(env);
      await env.ctx.db.delete(schema.ledgerAccounts).where(eq(schema.ledgerAccounts.userId, user));
      const results = await Promise.allSettled(Array.from({ length: 16 }, () => inTransaction(env.ctx.db, (tx) => lockUserCash(tx, user))));
      expect(results.filter((r) => r.status === 'rejected').map((r) => String((r as PromiseRejectedResult).reason))).toEqual([]);
      expect(await env.ctx.db.select({ kind: schema.ledgerAccounts.kind }).from(schema.ledgerAccounts).where(eq(schema.ledgerAccounts.userId, user))).toEqual([{ kind: 'user_cash' }]);
    }
  });
});

describe('a payment refunded in part before its deposit was credited (fix plan #2)', () => {
  /** A deposit the player paid for that nothing has credited yet. */
  async function pendingDeposit(cents: bigint): Promise<{ user: string; depositId: string }> {
    const user = await createUser(env);
    env.alerts.length = 0;
    const [d] = await env.ctx.db
      .insert(schema.deposits)
      .values({ userId: user, provider: 'whop', amountCents: cents, idempotencyKey: idem(), createdAt: env.ctx.now(), updatedAt: env.ctx.now() })
      .returning({ id: schema.deposits.id });
    return { user, depositId: d!.id };
  }
  const postings = async (depositId: string) =>
    (await env.ctx.db.select({ kind: schema.ledgerTransactions.kind, key: schema.ledgerTransactions.idempotencyKey }).from(schema.ledgerTransactions).where(like(schema.ledgerTransactions.idempotencyKey, `deposit:${depositId}%`)))
      .map((t) => `${t.kind} ${t.key.replace(depositId, 'D')}`)
      .sort();
  const statusOf = async (depositId: string) => (await env.ctx.db.select({ status: schema.deposits.status }).from(schema.deposits).where(eq(schema.deposits.id, depositId)))[0]!.status;
  const net = (depositId: string, refunds: Array<{ id: string; amountCents: bigint }>) => settleDepositNetOfRefunds(env.ctx, env.admin, depositId, { reason: 'refund before the credit', refunds });
  const reversalIdOf = async (depositId: string, eventKey: string) =>
    (await env.ctx.db.select({ id: schema.ledgerTransactions.id }).from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.idempotencyKey, `deposit:${depositId}:reversed:${eventKey}`)))[0]!.id;

  it('credits the deposit and takes each refund back in one go: the player holds exactly what is left', async () => {
    const { user, depositId } = await pendingDeposit(10_000n);
    const out = await net(depositId, [
      { id: 'rf_a', amountCents: 3_000n },
      { id: 'rf_b', amountCents: 1_500n },
    ]);
    expect(out.deposit.status).toBe('succeeded');
    expect(out.reversals.map((r) => [r.amountCents, r.fromCashCents, r.owedCents, r.replayed])).toEqual([
      [3_000n, 3_000n, 0n, false],
      [1_500n, 1_500n, 0n, false],
    ]);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(5_500n);
    expect(await getUserReceivable(env.ctx.db, user)).toBe(0n);
    expect(await unplayed(user)).toBe(5_500n);
    expect(await postings(depositId)).toEqual(['deposit deposit:D', 'deposit_reversed deposit:D:reversed:rf_a', 'deposit_reversed deposit:D:reversed:rf_b']);
    const [u] = await env.ctx.db.select().from(schema.users).where(eq(schema.users.id, user));
    expect(u!.paymentsHoldAt).not.toBeNull();
    expect(env.alerts.filter((a) => a.code === 'DEPOSIT_REVERSED')).toHaveLength(2);
    await expectInvariants();
  });

  it('credited net of a partial refund, then disputed, the dispute won: the restore does not hand back the earlier refund', async () => {
    const { user, depositId } = await pendingDeposit(10_000n);
    await net(depositId, [{ id: 'rf_a', amountCents: 3_000n }]);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(7_000n);
    // The dispute is for the whole charge; $70 of the deposit is left to take.
    const dispute = await reverseDeposit(env.ctx, env.admin, depositId, 'Whop dispute (chargeback)', { amountCents: 10_000n, eventKey: 'dp_1' });
    expect(dispute).toMatchObject({ amountCents: 7_000n, replayed: false });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);

    const tries = await Promise.allSettled(Array.from({ length: 4 }, () => restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'dispute won')));
    expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(1);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(7_000n);
    expect(await getUserReceivable(env.ctx.db, user)).toBe(0n);
    expect(await unplayed(user)).toBe(7_000n);
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'again'), 'INVALID_STATE');
    // The credit run again and the refund's own webhook after the restore take nothing more.
    expect((await net(depositId, [{ id: 'rf_a', amountCents: 3_000n }])).reversals).toEqual([expect.objectContaining({ amountCents: 3_000n, replayed: true })]);
    expect(await reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 3_000n, eventKey: 'rf_a' })).toMatchObject({ replayed: true });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(7_000n);
    expect(await postings(depositId)).toEqual(['deposit deposit:D', 'deposit_restored deposit:D:restored:' + (await reversalIdOf(depositId, 'dp_1')), 'deposit_reversed deposit:D:reversed:dp_1', 'deposit_reversed deposit:D:reversed:rf_a']);
    await expectInvariants();
  });

  it('credited net of a refund that covers what a later dispute is for: the dispute won gives back only its own part', async () => {
    const { user, depositId } = await pendingDeposit(10_000n);
    // Two refunds before the credit take the whole deposit back.
    await net(depositId, [{ id: 'rf_a', amountCents: 3_000n }, { id: 'rf_b', amountCents: 7_000n }]);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    // The whole deposit is taken back already: the dispute takes nothing and is on record.
    expect(await reverseDeposit(env.ctx, env.admin, depositId, 'Whop dispute (chargeback)', { amountCents: 10_000n, eventKey: 'dp_1' })).toMatchObject({ amountCents: 0n, replayed: true });
    expect(await restoreDeposit(env.ctx, env.admin, depositId, 'dp_1', 'dispute won')).toMatchObject({ amountCents: 0n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    await expectInvariants();
  });

  it('run again, or followed by the same refunds from their own webhook, it takes nothing twice; a later dispute takes only the rest', async () => {
    const { user, depositId } = await pendingDeposit(10_000n);
    const refunds = [{ id: 'rf_a', amountCents: 3_000n }];
    await net(depositId, refunds);
    env.alerts.length = 0;
    const again = await net(depositId, refunds);
    expect(again.reversals).toEqual([expect.objectContaining({ amountCents: 3_000n, replayed: true })]);
    expect((await reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 3_000n, eventKey: 'rf_a' })).replayed).toBe(true);
    expect(await settleDeposit(env.ctx, depositId)).toMatchObject({ status: 'succeeded' });
    expect(env.alerts).toEqual([]);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(7_000n);
    // A second refund that came after the credit, then a chargeback of the whole payment.
    expect(await reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 2_000n, eventKey: 'rf_b' })).toMatchObject({ amountCents: 2_000n, replayed: false });
    expect(await reverseDeposit(env.ctx, env.admin, depositId, 'Whop dispute', { amountCents: 10_000n, eventKey: 'dp_1' })).toMatchObject({ amountCents: 5_000n, fromCashCents: 5_000n, owedCents: 0n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    expect(await getUserReceivable(env.ctx.db, user)).toBe(0n);
    expect(await unplayed(user)).toBe(0n);
    await expectInvariants();
  });

  it('racing itself, a plain credit and the refund webhook: credited once, each refund taken back once', async () => {
    const { user, depositId } = await pendingDeposit(10_000n);
    const refunds = [
      { id: 'rf_a', amountCents: 2_500n },
      { id: 'rf_b', amountCents: 500n },
    ];
    const results = await Promise.allSettled([
      net(depositId, refunds),
      settleDeposit(env.ctx, depositId),
      net(depositId, refunds),
      // The refund's own webhook: refused while the deposit is not credited yet, a replay or the first after.
      reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 2_500n, eventKey: 'rf_a' }),
      net(depositId, [...refunds].reverse()),
      settleDeposit(env.ctx, depositId),
      reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 500n, eventKey: 'rf_b' }),
      net(depositId, refunds),
    ]);
    for (const r of results) if (r.status === 'rejected') expect(isDomainError(r.reason) ? r.reason.code : r.reason).toBe('INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(7_000n);
    expect(await unplayed(user)).toBe(7_000n);
    expect(await getUserReceivable(env.ctx.db, user)).toBe(0n);
    expect(await postings(depositId)).toEqual(['deposit deposit:D', 'deposit_reversed deposit:D:reversed:rf_a', 'deposit_reversed deposit:D:reversed:rf_b']);
    expect(env.alerts.filter((a) => a.code === 'DEPOSIT_REVERSED')).toHaveLength(2);
    await expectInvariants();
  });

  it('a failure after the credit and before the last refund is taken back leaves nothing credited; the retry then does it all', async () => {
    const { user, depositId } = await pendingDeposit(10_000n);
    // The second refund cannot be applied (no amount): the credit and the first refund roll back with it.
    await expectCode(net(depositId, [{ id: 'rf_a', amountCents: 3_000n }, { id: 'rf_bad', amountCents: 0n }]), 'VALIDATION');
    expect(await statusOf(depositId)).toBe('pending');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    expect(await unplayed(user)).toBe(0n);
    expect(await postings(depositId)).toEqual([]);
    expect(env.alerts).toEqual([]);
    const [u] = await env.ctx.db.select().from(schema.users).where(eq(schema.users.id, user));
    expect(u!.paymentsHoldAt).toBeNull();
    await net(depositId, [{ id: 'rf_a', amountCents: 3_000n }, { id: 'rf_b', amountCents: 1_000n }]);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(6_000n);
    await expectInvariants();
  });

  it('never takes back more than the deposit, credits nobody for a deleted account, and refuses a closed deposit', async () => {
    const over = await pendingDeposit(4_000n);
    const out = await net(over.depositId, [{ id: 'rf_a', amountCents: 3_000n }, { id: 'rf_b', amountCents: 3_000n }]);
    expect(out.reversals.map((r) => r.amountCents)).toEqual([3_000n, 1_000n]);
    expect(await getUserCashBalance(env.ctx.db, over.user)).toBe(0n);
    expect(await getUserReceivable(env.ctx.db, over.user)).toBe(0n);

    const gone = await pendingDeposit(4_000n);
    await env.ctx.db.update(schema.users).set({ deletedAt: env.ctx.now() }).where(eq(schema.users.id, gone.user));
    const closed = await net(gone.depositId, [{ id: 'rf_c', amountCents: 1_000n }]);
    expect(closed.deposit.status).toBe('failed');
    expect(closed.reversals).toEqual([]);
    expect(await postings(gone.depositId)).toEqual([]);
    await expectCode(net(gone.depositId, [{ id: 'rf_c', amountCents: 1_000n }]), 'INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, gone.user)).toBe(0n);
    await expectInvariants();
  });
});

describe('overlapping claims, claims without an amount, and what is still clearing (review of #42 and #43, 2026-12-27)', () => {
  const DEPOSIT = 10_000n;
  const reverse = (depositId: string, eventKey: string, amountCents?: bigint) => reverseDeposit(env.ctx, env.admin, depositId, eventKey.startsWith('dp') ? 'Whop dispute (chargeback)' : 'Whop refund', { amountCents, eventKey });
  const restore = (depositId: string, name: string) => restoreDeposit(env.ctx, env.admin, depositId, name, 'cleared');
  const askedOf = async (depositId: string, eventKey: string) =>
    (await env.ctx.db.select({ m: schema.ledgerTransactions.metadata }).from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.idempotencyKey, `deposit:${depositId}:reversed:${eventKey}`)))
      .map((t) => (t.m as { askedCents?: string }).askedCents)[0];

  it('a claim with no id on a fully refunded deposit is on record (by_hand), once: undoing the refund while it stands pays nothing, in either order all comes back', async () => {
    for (const order of [['rf_1', 'by_hand'], ['by_hand', 'rf_1']] as const) {
      const user = await createUser(env, 10_000n);
      const depositId = await depositOf(user);
      await reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 10_000n, eventKey: 'rf_1' });
      const claims = await Promise.all(Array.from({ length: 3 }, () => reverseDeposit(env.ctx, env.admin, depositId, 'chargeback seen in Whop')));
      for (const c of claims) expect(c).toMatchObject({ amountCents: 0n, replayed: true });
      const first = await restoreDeposit(env.ctx, env.admin, depositId, order[0], 'undone');
      expect(first.amountCents).toBe(0n);
      expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
      // While it still stands it is not taken again, and not recorded again, after the first restore.
      // (Once it is the one restored it is over, and another would be a new claim: the next test.)
      if (order[0] === 'rf_1') expect(await reverseDeposit(env.ctx, env.admin, depositId, 'chargeback seen in Whop')).toMatchObject({ amountCents: 0n, replayed: true, coveredAs: 'by_hand' });
      await expectCode(restoreDeposit(env.ctx, env.admin, depositId, order[0], 'again'), 'INVALID_STATE');
      const second = await restoreDeposit(env.ctx, env.admin, depositId, order[1], 'undone');
      expect(second.amountCents).toBe(10_000n);
      expect(await getUserCashBalance(env.ctx.db, user)).toBe(10_000n);
      await expectCode(restoreDeposit(env.ctx, env.admin, depositId, order[1], 'again'), 'INVALID_STATE');
      await expectInvariants();
    }
  });

  it('after a by_hand claim is restored, a new claim with no id is a new claim: it takes the money, or goes on record under the next name (review of #48)', async () => {
    const user = await createUser(env, 10_000n);
    const depositId = await depositOf(user);
    await reverseDeposit(env.ctx, env.admin, depositId, 'Whop refund', { amountCents: 10_000n, eventKey: 'rf_1' });
    expect(await reverseDeposit(env.ctx, env.admin, depositId, 'chargeback seen in Whop')).toMatchObject({ amountCents: 0n, coveredAs: 'by_hand' });
    await restoreDeposit(env.ctx, env.admin, depositId, 'rf_1', 'undone');
    await restoreDeposit(env.ctx, env.admin, depositId, 'by_hand', 'won');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(10_000n);

    // A new one, twice at once and again: taken once, in full.
    const again = await Promise.all(Array.from({ length: 3 }, () => reverseDeposit(env.ctx, env.admin, depositId, 'a second chargeback', { byHand: true })));
    expect(again.filter((r) => !r.replayed)).toHaveLength(1);
    expect(again.find((r) => !r.replayed)).toMatchObject({ amountCents: 10_000n, fromCashCents: 10_000n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    await expectInvariants();
    // That one won too, by its name: all of it back. And the one after it is a new claim again.
    expect((await restoreDeposit(env.ctx, env.admin, depositId, 'by_hand:2', 'won')).amountCents).toBe(10_000n);
    expect(await reverseDeposit(env.ctx, env.admin, depositId, 'a third chargeback', { byHand: true })).toMatchObject({ amountCents: 10_000n, replayed: false });
    expect(await reverseDeposit(env.ctx, env.admin, depositId, 'a third chargeback', { byHand: true })).toMatchObject({ amountCents: 10_000n, replayed: true });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    await expectInvariants();

    // The same when all of the deposit is taken back again first: on record under the next name, once.
    const b = await createUser(env, 10_000n);
    const dep = await depositOf(b);
    await reverseDeposit(env.ctx, env.admin, dep, 'Whop refund', { amountCents: 10_000n, eventKey: 'rf_1' });
    await reverseDeposit(env.ctx, env.admin, dep, 'chargeback seen in Whop');
    await restoreDeposit(env.ctx, env.admin, dep, 'by_hand', 'won');
    for (let i = 0; i < 2; i++) expect(await reverseDeposit(env.ctx, env.admin, dep, 'a second chargeback', { byHand: true })).toMatchObject({ amountCents: 0n, replayed: true, coveredAs: 'by_hand:2' });
    expect((await restoreDeposit(env.ctx, env.admin, dep, 'rf_1', 'undone')).amountCents).toBe(0n);
    expect(await getUserCashBalance(env.ctx.db, b)).toBe(0n);
    expect((await restoreDeposit(env.ctx, env.admin, dep, 'by_hand:2', 'won')).amountCents).toBe(10_000n);
    await expectCode(restoreDeposit(env.ctx, env.admin, dep, 'by_hand:2', 'again'), 'INVALID_STATE');
    await expectCode(restoreDeposit(env.ctx, env.admin, dep, 'by_hand', 'again'), 'INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, b)).toBe(10_000n);
    await expectInvariants();
  });

  it('a reversal with no id that is not made by hand (a webhook) stays the first one for good: after it is restored, the same again moves nothing (review of #48)', async () => {
    // One that took the money.
    const user = await createUser(env, 10_000n);
    const depositId = await depositOf(user);
    const took = await reverseDeposit(env.ctx, env.admin, depositId, 'Whop dispute (chargeback)');
    expect(took).toMatchObject({ amountCents: 10_000n, replayed: false });
    const [rev] = await env.ctx.db.select({ id: schema.ledgerTransactions.id }).from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.idempotencyKey, `deposit:${depositId}:reversed`));
    await restoreDeposit(env.ctx, env.admin, depositId, rev!.id, 'won');
    const again = await Promise.all(Array.from({ length: 3 }, () => reverseDeposit(env.ctx, env.admin, depositId, 'Whop dispute (chargeback)')));
    for (const r of again) expect(r.replayed).toBe(true);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(10_000n);

    // One that took nothing (on record as by_hand).
    const b = await createUser(env, 10_000n);
    const dep = await depositOf(b);
    await reverseDeposit(env.ctx, env.admin, dep, 'Whop refund', { amountCents: 10_000n, eventKey: 'rf_1' });
    await reverseDeposit(env.ctx, env.admin, dep, 'Whop dispute (chargeback)');
    await restoreDeposit(env.ctx, env.admin, dep, 'rf_1', 'undone');
    await restoreDeposit(env.ctx, env.admin, dep, 'by_hand', 'won');
    expect(await reverseDeposit(env.ctx, env.admin, dep, 'Whop dispute (chargeback)')).toMatchObject({ amountCents: 0n, replayed: true });
    expect(await getUserCashBalance(env.ctx.db, b)).toBe(10_000n);
    await expectInvariants();
  });

  it('what is still clearing is found through the index on the deposit id, not by reading the whole ledger (review of #48)', async () => {
    const user = await createUser(env, 10_000n);
    const plan = await inTransaction(env.ctx.db, async (tx) => {
      // The test ledger is small enough that reading all of it is cheapest: rule that out, so the plan shows whether the index can serve the lookup.
      await rawRun(tx, sql`SET LOCAL enable_seqscan = off`);
      return rawAll<Record<string, string>>(tx, sql`EXPLAIN ${clearingQuery(tx, user, env.ctx.now()).getSQL()}`);
    });
    const text = plan.map((r) => Object.values(r)[0]).join('\n');
    expect(text).toContain('ledger_transactions_deposit_reversal_idx');
    expect(text).not.toMatch(/Seq Scan on ledger_transactions/);
  });

  it('a dispute without an amount after a partial refund is a claim on the whole deposit: undoing the refund while it is open pays nothing', async () => {
    const user = await createUser(env, DEPOSIT);
    const depositId = await depositOf(user);
    await reverse(depositId, 'rf_1', 3_000n);
    expect(await reverse(depositId, 'dp_1')).toMatchObject({ amountCents: 7_000n });
    expect(await askedOf(depositId, 'dp_1')).toBe('10000');
    // The dispute is open on all $100: the refund undone gives nothing, however often and at once.
    const tries = await Promise.allSettled(Array.from({ length: 4 }, () => restore(depositId, 'rf_1')));
    expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(1);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    expect(await unplayed(user)).toBe(0n);
    // Both delivered again take nothing and give nothing.
    expect(await reverse(depositId, 'rf_1', 3_000n)).toMatchObject({ replayed: true });
    expect(await reverse(depositId, 'dp_1')).toMatchObject({ replayed: true });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    // The dispute won: everything comes back, once.
    expect(await restore(depositId, 'dp_1')).toMatchObject({ amountCents: DEPOSIT });
    await expectCode(restore(depositId, 'dp_1'), 'INVALID_STATE');
    await expectCode(restore(depositId, 'rf_1'), 'INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(DEPOSIT);
    await expectInvariants();
  });

  it('a dispute without an amount before a partial refund: the dispute won keeps the refund back', async () => {
    const user = await createUser(env, DEPOSIT);
    const depositId = await depositOf(user);
    expect(await reverse(depositId, 'dp_1')).toMatchObject({ amountCents: DEPOSIT });
    expect(await askedOf(depositId, 'dp_1')).toBe('10000');
    expect(await reverse(depositId, 'rf_late', 3_000n)).toMatchObject({ amountCents: 0n });
    expect(await restore(depositId, 'dp_1')).toMatchObject({ amountCents: 7_000n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(7_000n);
    expect(await restore(depositId, 'rf_late')).toMatchObject({ amountCents: 3_000n });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(DEPOSIT);
    await expectInvariants();
  });

  it.each([
    ['the refund first', ['rf_1', 'dp_1']],
    ['the dispute first', ['dp_1', 'rf_1']],
  ])('a full refund and a full dispute of one deposit, cleared %s: the player has it all back', async (_name, order) => {
    const user = await createUser(env, DEPOSIT);
    const depositId = await depositOf(user);
    await reverse(depositId, 'rf_1', DEPOSIT);
    expect(await reverse(depositId, 'dp_1', DEPOSIT)).toMatchObject({ amountCents: 0n });
    env.alerts.length = 0;
    // The first cleared moves nothing (the other still stands), and is on record: not twice.
    expect(await restore(depositId, order[0]!)).toMatchObject({ amountCents: 0n, toCashCents: 0n, forgivenCents: 0n });
    await expectCode(restore(depositId, order[0]!), 'INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(0n);
    // The second gives it all back, with nobody running the first again; four at once land once.
    const tries = await Promise.allSettled(Array.from({ length: 4 }, () => restore(depositId, order[1]!)));
    expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(1);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(DEPOSIT);
    expect(await unplayed(user)).toBe(DEPOSIT);
    for (const name of order) await expectCode(restore(depositId, name), 'INVALID_STATE');
    // Either one delivered again takes nothing.
    expect(await reverse(depositId, 'rf_1', DEPOSIT)).toMatchObject({ replayed: true });
    expect(await reverse(depositId, 'dp_1', DEPOSIT)).toMatchObject({ amountCents: 0n, replayed: true });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(DEPOSIT);
    expect(env.alerts.filter((a) => a.code === 'DEPOSIT_RESTORED')).toHaveLength(2);
    await expectInvariants();
  });

  it('a failure after a claim is cleared for $0 leaves it standing; the retry clears it once', async () => {
    const user = await createUser(env, DEPOSIT);
    const depositId = await depositOf(user);
    await reverse(depositId, 'rf_1', DEPOSIT);
    await reverse(depositId, 'dp_1', DEPOSIT);
    const failing = { ...env.ctx, alerts: { send: () => { throw new Error('alert down'); } } };
    // The alert goes out after the commit: its failure does not undo the clearing.
    await expect(restoreDeposit(failing, env.admin, depositId, 'rf_1', 'cleared')).rejects.toThrow('alert down');
    await expectCode(restore(depositId, 'rf_1'), 'INVALID_STATE');
    expect(await restore(depositId, 'dp_1')).toMatchObject({ amountCents: DEPOSIT });
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(DEPOSIT);
    await expectInvariants();
  });

  it('clearing counts what is still credited of a deposit, not what was deposited', async () => {
    const user = await verifiedUser(DEPOSIT);
    const depositId = await depositOf(user);
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, user));
    const clearsAt = new Date(env.ctx.now().getTime() + 3 * 24 * 60 * 60_000);
    await env.ctx.db.update(schema.deposits).set({ clearsAt }).where(eq(schema.deposits.id, depositId));
    await fund(env, user, 5_000n); // older money, cleared
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, user));
    const limits = () => withdrawalLimits(env.ctx.db, user, env.ctx.now());
    expect(await limits()).toMatchObject({ balanceCents: 15_000n, clearingCents: DEPOSIT, withdrawableCents: 5_000n, clearsAt });

    // $30 of the clearing deposit refunded: $70 of it is still credited, and only that is held back.
    await reverse(depositId, 'rf_1', 3_000n);
    expect(await limits()).toMatchObject({ balanceCents: 12_000n, clearingCents: 7_000n, withdrawableCents: 5_000n, clearsAt });
    // The rest disputed: none of it is credited, so nothing is clearing and the older $50 is not held for it.
    await reverse(depositId, 'dp_1');
    expect(await limits()).toMatchObject({ balanceCents: 5_000n, clearingCents: 0n, withdrawableCents: 5_000n, clearsAt: null });
    // The dispute won and restored: what came back is clearing again.
    await restore(depositId, 'rf_1');
    expect(await restore(depositId, 'dp_1')).toMatchObject({ amountCents: DEPOSIT });
    expect(await limits()).toMatchObject({ balanceCents: 15_000n, clearingCents: DEPOSIT, withdrawableCents: 5_000n, clearsAt });
    env.clock.advance(3 * 24 * 60 * 60_000 + 1);
    // Cleared. What a restore gives back must be played before it is withdrawn, like any deposit.
    expect(await limits()).toMatchObject({ clearingCents: 0n, withdrawableCents: 5_000n, clearsAt: null });
    await env.ctx.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, user));
    expect(await limits()).toMatchObject({ clearingCents: 0n, withdrawableCents: 15_000n, clearsAt: null });
    await expectInvariants();
  });

  it('random refunds and disputes, with and without amounts, repeated and cleared in any order: what is taken back is always the smaller of the deposit and the claims still standing', async () => {
    // mulberry32: the same runs every time.
    const prng = (seed: number) => () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let run = 0; run < 40; run++) {
      const rnd = prng(run + 1);
      const pick = (n: number) => Math.floor(rnd() * n);
      const user = await createUser(env, DEPOSIT);
      const depositId = await depositOf(user);
      await env.ctx.db.update(schema.users).set({ unplayedDepositCents: DEPOSIT }).where(eq(schema.users.id, user));
      /** Every refund and dispute delivered so far: what it is for, and whether it still stands. */
      const claims = new Map<string, { asked: bigint; standing: boolean }>();
      const names = ['rf_a', 'rf_b', 'dp_a', 'dp_b', 'rf_c'];
      const check = async (step: string) => {
        let standing = 0n;
        for (const c of claims.values()) if (c.standing) standing += c.asked;
        const taken = standing > DEPOSIT ? DEPOSIT : standing;
        expect(await getUserCashBalance(env.ctx.db, user), `run ${run}: ${step}`).toBe(DEPOSIT - taken);
        expect(await unplayed(user), `run ${run}: ${step}`).toBe(DEPOSIT - taken);
      };
      for (let step = 0; step < 14; step++) {
        const name = names[pick(names.length)]!;
        if (rnd() < 0.55) {
          // Delivered (again, sometimes twice at once). A third come without an amount.
          const amount = claims.has(name) ? undefined : rnd() < 0.35 ? undefined : BigInt(1 + pick(10)) * 1_000n;
          const known = claims.get(name);
          const amountCents = known ? (known.asked === DEPOSIT && rnd() < 0.5 ? undefined : known.asked) : amount;
          await Promise.all(Array.from({ length: 1 + pick(2) }, () => reverse(depositId, name, amountCents)));
          if (!known) claims.set(name, { asked: amountCents ?? DEPOSIT, standing: true });
          await check(`${name} delivered for ${amountCents ?? 'no amount'}`);
        } else {
          const known = claims.get(name);
          const tries = await Promise.allSettled(Array.from({ length: 1 + pick(2) }, () => restore(depositId, name)));
          const landed = tries.filter((t) => t.status === 'fulfilled').length;
          // A claim still standing is always cleared, exactly once; anything else is refused.
          expect(landed, `run ${run}: restore ${name}`).toBe(known?.standing ? 1 : 0);
          for (const t of tries) if (t.status === 'rejected') expect(isDomainError(t.reason) ? t.reason.code : t.reason).toBe(known ? 'INVALID_STATE' : 'NOT_FOUND');
          if (known) known.standing = false;
          await check(`${name} cleared`);
        }
      }
      // Everything cleared, in a random order, and every event delivered once more: all the money is back.
      const left = [...claims.entries()].filter(([, c]) => c.standing).map(([n]) => n).sort(() => rnd() - 0.5);
      for (const name of left) await restore(depositId, name);
      for (const [name, c] of claims) expect(await reverse(depositId, name, c.asked)).toMatchObject({ replayed: true });
      expect(await getUserCashBalance(env.ctx.db, user), `run ${run}: all cleared`).toBe(DEPOSIT);
      expect(await getUserReceivable(env.ctx.db, user)).toBe(0n);
    }
    await expectInvariants();
  }, 120_000);
});

describe('what a refund of part of a taxed charge takes off its deposit (M16)', () => {
  it('takes the same part of the price before tax, rounded up to the cent', () => {
    expect(depositShareOfCharge(5_350n, 10_000n, 10_700n)).toBe(5_000n);
    expect(depositShareOfCharge(10_700n, 10_000n, 10_700n)).toBe(10_000n);
    expect(depositShareOfCharge(1n, 10_000n, 10_700n)).toBe(1n);
    expect(depositShareOfCharge(3_566n, 10_000n, 10_700n)).toBe(3_333n);
    expect(depositShareOfCharge(3_567n, 10_000n, 10_700n)).toBe(3_334n);
  });

  it('a charge with no tax on top takes the amount as it is', () => {
    expect(depositShareOfCharge(1_234n, 10_000n, 10_000n)).toBe(1_234n);
    expect(depositShareOfCharge(1_234n, 10_000n, 9_000n)).toBe(1_234n);
  });

  it('refunds adding up to the whole charge never leave any of the deposit, and no refund takes more than it gave back', () => {
    for (const [deposit, charged] of [[10_000n, 10_725n], [2_500n, 2_681n], [999n, 1_087n], [500_000n, 551_250n]] as const) {
      for (const parts of [2n, 3n, 7n, 13n]) {
        const each = charged / parts;
        const refunds = [...Array(Number(parts - 1n)).fill(each), charged - each * (parts - 1n)] as bigint[];
        const shares = refunds.map((r) => depositShareOfCharge(r, deposit, charged));
        shares.forEach((s, i) => expect(s <= refunds[i]!).toBe(true));
        const sum = shares.reduce((a, b) => a + b, 0n);
        expect(sum >= deposit).toBe(true);
        expect(sum - deposit < parts).toBe(true);
      }
    }
  });
  it('refunds of one charge never ask for more than is left by a cent for each one before', () => {
    // 5.47 + 5.62 + 6.21 + 6.36 + 6.95 + 7.10 + 69.54 = 107.25: the seventh asks six cents over.
    const refunds = [547n, 562n, 621n, 636n, 695n, 710n, 6_954n];
    const shares = refunds.map((r) => depositShareOfCharge(r, 10_000n, 10_725n));
    expect(shares.reduce((a, b) => a + b, 0n) - 10_000n).toBe(6n);
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) % n;
    for (let t = 0; t < 2_000; t++) {
      const deposit = BigInt(500 + rnd(200_000));
      const charged = deposit + BigInt(1 + rnd(Math.floor(Number(deposit) / 8)));
      let left = charged;
      let taken = 0n;
      for (let n = 0; left > 0n; n++) {
        const r = n === 15 ? left : BigInt(1 + rnd(Number(left)));
        left -= r;
        const share = depositShareOfCharge(r, deposit, charged);
        const over = taken + share - deposit;
        expect(over <= BigInt(n)).toBe(true);
        taken += share;
      }
      expect(taken >= deposit).toBe(true);
    }
  });

  it('a dispute in whole dollars less than a dollar under the charge is for the whole charge; any other is what it says', () => {
    expect(disputedChargeCents(10_700n, 10_725n)).toBe(10_725n);
    expect(disputedChargeCents(10_700n, 10_799n)).toBe(10_799n);
    expect(depositShareOfCharge(disputedChargeCents(10_700n, 10_725n), 10_000n, 10_725n)).toBe(10_000n);
    expect(disputedChargeCents(10_700n, 10_800n)).toBe(10_700n);
    expect(disputedChargeCents(10_700n, 10_700n)).toBe(10_700n);
    expect(disputedChargeCents(10_710n, 10_725n)).toBe(10_710n);
    expect(disputedChargeCents(5_000n, 10_725n)).toBe(5_000n);
    expect(disputedChargeCents(10_800n, 10_725n)).toBe(10_800n);
    expect(disputedChargeCents(0n, 50n)).toBe(0n);
  });
});
