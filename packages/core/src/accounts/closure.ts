import { and, eq, inArray } from 'drizzle-orm';
import { schema } from '@rip/db';
import type { DbOrTx, Tx } from '../context';
import { DomainError } from '../errors';
import { getUserCashBalance, getUserReceivable, lockUserCash } from '../ledger/ledger';
import { postBalanceForfeited } from '../ledger/operations';
import type { Cents } from '../money';
import { MIN_WITHDRAWAL_CENTS, withdrawableNowAndLater } from '../payments/withdrawals';

export interface ForfeitedHoldings {
  cents: Cents;
  /** Bottles given up: in the collection plus waiting to ship. */
  items: number;
  /** Of those, bottles that were waiting to ship (their shipments are canceled, fees kept). */
  shipmentsCanceled: number;
}

/** What the user confirmed in the deletion dialog. The server refuses (409) if either changed. */
export interface DeletionExpectation {
  expectedBalanceCents?: Cents;
  expectedItems?: number;
  /** WITHDRAWALS_ENABLED: then money the user could withdraw must be withdrawn first. */
  withdrawalsEnabled?: boolean;
}

/** What deleting would give up, for the dialog. Send `balanceCents` and `items` back as the expectation. */
export interface DeletionPreview {
  balanceCents: Cents;
  withdrawableCents: Cents;
  /** Bottles in the collection plus bottles waiting to ship. */
  items: number;
  /** Of those, bottles waiting to ship (the shipment is canceled on deletion). */
  shippingItems: number;
  /** Withdrawals not paid yet: deletion waits for them. */
  pendingWithdrawals: Array<{ id: string; amountCents: Cents }>;
  /** Withdrawable once card money still clearing has cleared (at `clearsAt`): deletion waits for that too. */
  withdrawableLaterCents: Cents;
  clearsAt: Date | null;
}

const FORFEITABLE = ['revealed', 'vaulted', 'ship_requested'] as const;

export async function deletionPreview(db: DbOrTx, userId: string, now: Date): Promise<DeletionPreview> {
  const [u] = await db.select({ unplayed: schema.users.unplayedDepositCents }).from(schema.users).where(eq(schema.users.id, userId));
  if (!u) throw new DomainError('NOT_FOUND', 'Account not found');
  const balance = await getUserCashBalance(db, userId);
  const pulls = await db
    .select({ status: schema.pulls.status })
    .from(schema.pulls)
    .where(and(eq(schema.pulls.userId, userId), inArray(schema.pulls.status, [...FORFEITABLE])));
  const pending = await db
    .select({ id: schema.withdrawals.id, amountCents: schema.withdrawals.amountCents })
    .from(schema.withdrawals)
    .where(and(eq(schema.withdrawals.userId, userId), eq(schema.withdrawals.status, 'requested')));
  const w = await withdrawableNowAndLater(db, userId, balance, u.unplayed, now);
  return {
    balanceCents: balance,
    withdrawableCents: w.now,
    items: pulls.length,
    shippingItems: pulls.filter((p) => p.status === 'ship_requested').length,
    pendingWithdrawals: pending,
    withdrawableLaterCents: w.later,
    clearsAt: w.clearsAt,
  };
}

/**
 * Account deletion: the user gives up what they hold with us. Their cash balance
 * becomes platform revenue, and their bottles go back to inventory: the ones in the vault and the
 * ones waiting to ship (that shipment is canceled; its fee stays revenue). Bottles already shipped
 * are theirs. Lock order matches sell-back: user cash row -> pull rows -> item rows -> system rows.
 *
 * Refused while a withdrawal is still to be paid, and (with withdrawals on) while the user could
 * withdraw $10 or more (they withdraw first; less than that is given up with the rest). With an expectation, refused with BALANCE_CHANGED when the
 * balance or bottle count differs from what the user confirmed. Checked under the locks, so what
 * is forfeited is exactly what was shown.
 *
 * A forfeited bottle is a buyback at zero: the pull is closed as `sold` for 0 and the
 * item re-enters inventory with a zero cost basis, which posts nothing to the ledger.
 */
export async function forfeitHoldings(tx: Tx, userId: string, now: Date, expect: DeletionExpectation = {}): Promise<ForfeitedHoldings> {
  const { available } = await lockUserCash(tx, userId);

  const pulls = await tx
    .select({ id: schema.pulls.id, itemId: schema.pulls.itemId, decidedAt: schema.pulls.decidedAt, status: schema.pulls.status })
    .from(schema.pulls)
    .where(and(eq(schema.pulls.userId, userId), inArray(schema.pulls.status, [...FORFEITABLE])))
    .orderBy(schema.pulls.id)
    .for('update');

  // A payment taken back (a refund or chargeback) puts the account on hold and may leave money
  // owed. Deleting then would book the balance as revenue instead of against what is owed, and
  // wipe the details a dispute needs: ops settle it first.
  const [held] = await tx.select({ holdAt: schema.users.paymentsHoldAt }).from(schema.users).where(eq(schema.users.id, userId));
  const owed = await getUserReceivable(tx, userId);
  if (held?.holdAt || owed > 0n) {
    throw new DomainError('PAYMENTS_HOLD', 'A payment on your account is under review. Write to support@ripwildcard.com to delete it.', {
      owedCents: owed.toString(),
    });
  }
  const pending = await tx
    .select({ id: schema.withdrawals.id })
    .from(schema.withdrawals)
    .where(and(eq(schema.withdrawals.userId, userId), eq(schema.withdrawals.status, 'requested')));
  if (pending.length > 0) {
    throw new DomainError('WITHDRAW_FIRST', 'Your withdrawal is still on its way. Delete your account once it arrives.', {
      pendingWithdrawals: pending.length,
    });
  }
  if (expect.withdrawalsEnabled) {
    const [u] = await tx.select({ unplayed: schema.users.unplayedDepositCents }).from(schema.users).where(eq(schema.users.id, userId));
    // By a withdrawal's own rules: money owed comes off, card money still clearing waits.
    const w = await withdrawableNowAndLater(tx, userId, available, u?.unplayed ?? 0n, now);
    // Under the $10 minimum (Whop's own floor for a bank payout) it can't be withdrawn: the
    // confirmation warns, and deleting gives it up (Akash, 2026-12-13).
    if (w.now >= MIN_WITHDRAWAL_CENTS) {
      throw new DomainError('WITHDRAW_FIRST', 'Withdraw your balance first, then delete your account.', { withdrawableCents: w.now.toString() });
    }
    // Withdrawable once it clears: say so, rather than send them to a withdrawal that refuses it.
    if (w.later >= MIN_WITHDRAWAL_CENTS && w.clearsAt) {
      throw new DomainError('WITHDRAW_FIRST', 'Part of your balance is still clearing. Withdraw it once it clears, then delete your account.', {
        withdrawableLaterCents: w.later.toString(),
        clearsAt: w.clearsAt.toISOString(),
      });
    }
  }
  if (
    (expect.expectedBalanceCents !== undefined && expect.expectedBalanceCents !== available) ||
    (expect.expectedItems !== undefined && expect.expectedItems !== pulls.length)
  ) {
    throw new DomainError('BALANCE_CHANGED', 'Your balance or collection just changed. Check it and try again.', {
      balanceCents: available.toString(),
      items: pulls.length,
    });
  }

  if (available > 0n) await postBalanceForfeited(tx, { userId, amount: available });

  const shipping = pulls.filter((p) => p.status === 'ship_requested');
  if (pulls.length > 0) {
    const itemIds = pulls.map((p) => p.itemId);
    await tx.select({ id: schema.items.id }).from(schema.items).where(inArray(schema.items.id, itemIds)).orderBy(schema.items.id).for('update');
    if (shipping.length > 0) {
      await tx
        .update(schema.shipments)
        .set({ status: 'canceled', canceledAt: now })
        .where(and(inArray(schema.shipments.pullId, shipping.map((p) => p.id)), eq(schema.shipments.status, 'requested')));
    }
    await tx
      .update(schema.items)
      .set({ status: 'available', ownerUserId: null, costBasisCents: 0n, updatedAt: now })
      .where(and(inArray(schema.items.id, itemIds), eq(schema.items.ownerUserId, userId), inArray(schema.items.status, ['owned', 'ship_requested'])));
    for (const pull of pulls) {
      await tx
        .update(schema.pulls)
        .set({ status: 'sold', soldForCents: 0n, soldAt: now, decidedAt: pull.decidedAt ?? now })
        .where(eq(schema.pulls.id, pull.id));
    }
  }
  return { cents: available, items: pulls.length, shipmentsCanceled: shipping.length };
}
