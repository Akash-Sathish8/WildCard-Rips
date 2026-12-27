/**
 * Review 2026-11-21 #11 #15 #22 #26 #38 #39 #42: deposit reversals, payments holds and blocks,
 * returned withdrawals, deleted owners, and what account deletion forfeits.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, like, sql } from 'drizzle-orm';
import { rawAll, schema } from '@rip/db';
import {
  blockUser,
  buyOutPull,
  cancelShipment,
  cheapestRip,
  checkLedgerInvariants,
  collectReceivable,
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
  pausePack,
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
    await releaseHold(env.ctx, env.admin, user);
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
    const r = await restoreDeposit(env.ctx, env.admin, depositId, 'dispute won');
    expect(r).toMatchObject({ amountCents: 2_500n, toCashCents: 500n, forgivenCents: 2_000n });
    expect(await getUserReceivable(env.ctx.db, user)).toBe(0n);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(500n);
    expect(await unplayed(user)).toBe(2_500n);
    expect(env.alerts.map((a) => a.code)).toEqual(['DEPOSIT_RESTORED']);
    // The hold stays for ops to lift.
    const [u] = await env.ctx.db.select().from(schema.users).where(eq(schema.users.id, user));
    expect(u!.paymentsHoldAt).not.toBeNull();
    // Again: nothing left to restore.
    await expectCode(restoreDeposit(env.ctx, env.admin, depositId, 'again'), 'INVALID_STATE');
    await expectInvariants();

    // The same dispute event again is still a replay; a new one (lost this time) reverses it again.
    expect((await reverseDeposit(env.ctx, env.admin, depositId, 'chargeback', { eventKey: 'dp_1' })).replayed).toBe(true);
    const again = await reverseDeposit(env.ctx, env.admin, depositId, 'second chargeback', { eventKey: 'dp_2' });
    expect(again).toMatchObject({ replayed: false, amountCents: 2_500n, fromCashCents: 500n, owedCents: 2_000n });
    await expectInvariants();
  });

  it('a deposit never reversed, or not credited, has nothing to restore', async () => {
    const user = await createUser(env, 1_000n);
    await expectCode(restoreDeposit(env.ctx, env.admin, await depositOf(user), 'x'), 'INVALID_STATE');
    const [pending] = await env.ctx.db.insert(schema.deposits).values({ userId: user, provider: 'test', amountCents: 1_000n, idempotencyKey: idem() }).returning();
    await expectCode(restoreDeposit(env.ctx, env.admin, pending!.id, 'x'), 'INVALID_STATE');
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(1_000n);
  });
});

describe('buying out a prize nobody can buy (E2)', () => {
  it('pays 100% of its value at the reveal, after any shipment is canceled; once', async () => {
    const { user, pullId } = await userWithBottle();
    const [pull] = await env.ctx.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
    const { shipment } = await requestShipment(env.ctx, { userId: user, pullId, idempotencyKey: idem(), geo: GEO_NC });
    await expectCode(buyOutPull(env.ctx, env.admin, pullId, 'sold out everywhere'), 'INVALID_STATE');
    await cancelShipment(env.ctx, env.admin, shipment.id, 'sold out everywhere');
    const before = await getUserCashBalance(env.ctx.db, user);
    const r = await buyOutPull(env.ctx, env.admin, pullId, 'sold out everywhere');
    expect(r.paidCents).toBe(pull!.fmvAtRevealCents);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(before + pull!.fmvAtRevealCents);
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

    expect(await releaseHold(env.ctx, env.admin, user)).toBe(true);
    expect(await releaseHold(env.ctx, env.admin, user)).toBe(false);
    expect((await markWithdrawalPaid(env.ctx, env.admin, withdrawal.id, 'ref')).status).toBe('paid');
    await expectInvariants();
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
    expect(done).toEqual({ cents: preview.balanceCents, items: 1, shipmentsCanceled: 1, canceledShipments: [{ shipmentId: s!.id, itemId: s!.itemId, itemTitle: title!.t }] });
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
    expect(err).toMatchObject({ code: 'RIP_FIRST', message: 'Your $50.00 in added funds is for rips. Use it, then delete your account.', details: { ripFirstCents: '5000' } });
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
    expect(await del(5_001n)).toEqual({ cents: 5_000n, items: 0, shipmentsCanceled: 0, canceledShipments: [] });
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
