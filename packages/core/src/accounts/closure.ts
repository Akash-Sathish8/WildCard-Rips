import { and, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { schema } from '@rip/db';
import { assertRegionAllows, type GeoContext } from '../compliance/regions';
import { assertNotDemoAccount } from './demo';
import { assertConfirmed, confirmationCode } from '../confirmation';
import type { CoreContext, DbOrTx, Tx } from '../context';
import { DomainError, isDomainError } from '../errors';
import { getUserCashBalance, getUserReceivable, lockUserCash } from '../ledger/ledger';
import { postBalanceForfeited } from '../ledger/operations';
import { formatUsd, type Cents } from '../money';
import { MIN_WITHDRAWAL_CENTS, withdrawableNowAndLater } from '../payments/withdrawals';

export interface ForfeitedHoldings {
  cents: Cents;
  /** Bottles given up: in the collection plus waiting to ship. */
  items: number;
  /** Of those, bottles that were waiting to ship (their shipments are canceled, fees kept). */
  shipmentsCanceled: number;
  /** The shipments canceled: the team may already have bought or packed the bottle, so ops hear of each. */
  canceledShipments: Array<{ shipmentId: string; itemId: string; itemTitle: string }>;
  /** Names this account and exactly these holdings (`confirmationCode`). */
  code: string;
}

/**
 * Withdrawals whose money hasn't reached the player yet: not paid, or paid out through Whop (whose
 * payouts payout-watch.ts follows to the bank) and not arrived. Deleting the account then would book
 * a payout that bounces to revenue instead of back to the player. A payout Whop doesn't know as its
 * own (`untracked`, recorded by hand) is never followed, so it doesn't wait.
 */
function onTheirWay(userId: string) {
  const w = schema.withdrawals;
  return and(
    eq(w.userId, userId),
    or(
      eq(w.status, 'requested'),
      and(
        eq(w.status, 'paid'),
        inArray(w.payoutMethod, ['whop_bank', 'whop_own']),
        isNotNull(w.reference),
        isNull(w.payoutArrivedAt),
        or(isNull(w.payoutStatus), ne(w.payoutStatus, 'untracked')),
      ),
    ),
  );
}

/** What the user confirmed in the deletion dialog. The server refuses (409) if either changed. */
export interface DeletionExpectation {
  expectedBalanceCents?: Cents;
  expectedItems?: number;
  /** An operator's confirmation instead: the code their dry run showed. */
  code?: string;
  /** WITHDRAWALS_ENABLED: then money the user could withdraw must be withdrawn first. */
  withdrawalsEnabled?: boolean;
  /** The cheapest pack this player can open right now (`cheapestRip`), or null when they can't open any. 0: any unused added funds wait, packs or not (ops). */
  cheapestRipCents?: Cents | null;
}

/**
 * Added funds that must go on rips before the account can be deleted: the unplayed part of the
 * balance, when it still buys a pack this player can open. Less than that (or no pack open to
 * them) can't be spent, so deleting gives it up rather than leave them stuck (Akash, 2026-12-16).
 */
export function ripFirstCents(balance: Cents, unplayed: Cents, cheapestRip: Cents | null | undefined): Cents {
  const unspent = unplayed < balance ? unplayed : balance;
  return cheapestRip != null && unspent > 0n && unspent >= cheapestRip ? unspent : 0n;
}

/**
 * The price of the cheapest pack on sale that this player may open from where they are, or null
 * when they can't open any (packs off in their state, abroad, location unknown).
 */
export async function cheapestRip(ctx: CoreContext, geo: GeoContext, userId: string): Promise<Cents | null> {
  const packs = await ctx.db
    .select({ categoryId: schema.packs.categoryId, priceCents: schema.packs.priceCents })
    .from(schema.packs)
    .where(eq(schema.packs.status, 'active'));
  let cheapest: Cents | null = null;
  const allowed = new Map<string, boolean>();
  for (const p of packs) {
    if (cheapest !== null && p.priceCents >= cheapest) continue;
    if (!allowed.has(p.categoryId)) {
      const rippable = !ctx.registry.has(p.categoryId) || ctx.registry.get(p.categoryId).rippable !== false;
      allowed.set(p.categoryId, rippable && (await regionAllowsPacks(ctx, geo, p.categoryId, userId)));
    }
    if (allowed.get(p.categoryId)) cheapest = p.priceCents;
  }
  return cheapest;
}

/** The purchase's own region check, as a yes or no. Our own refusal, not a provider's: nothing to report. */
async function regionAllowsPacks(ctx: CoreContext, geo: GeoContext, categoryId: string, userId: string): Promise<boolean> {
  try {
    await assertRegionAllows(ctx, geo, { feature: 'packs', categoryId, userId });
    return true;
  } catch (err) {
    if (isDomainError(err)) return false;
    throw err;
  }
}

/** What deleting would give up, for the dialog. Send `balanceCents` and `items` back as the expectation. */
export interface DeletionPreview {
  paymentsHold: boolean;
  balanceCents: Cents;
  withdrawableCents: Cents;
  /** Bottles in the collection plus bottles waiting to ship. */
  items: number;
  /** Of those, bottles waiting to ship (the shipment is canceled on deletion). */
  shippingItems: number;
  /** Withdrawals not paid yet, or sent and not arrived: deletion waits for them. */
  pendingWithdrawals: Array<{ id: string; amountCents: Cents }>;
  /** Withdrawable once card money still clearing has cleared (at `clearsAt`): deletion waits for that too. */
  withdrawableLaterCents: Cents;
  clearsAt: Date | null;
  /** Added funds to use on rips first (`ripFirstCents`): deletion waits for that. 0 when nothing does. */
  ripFirstCents: Cents;
}

const FORFEITABLE = ['revealed', 'vaulted', 'ship_requested'] as const;

export async function deletionPreview(db: DbOrTx, userId: string, now: Date, cheapestRipCents: Cents | null = null): Promise<DeletionPreview> {
  const [u] = await db.select({ unplayed: schema.users.unplayedDepositCents, hold: schema.users.paymentsHoldAt }).from(schema.users).where(eq(schema.users.id, userId));
  if (!u) throw new DomainError('NOT_FOUND', 'Account not found');
  const balance = await getUserCashBalance(db, userId);
  const pulls = await db
    .select({ status: schema.pulls.status })
    .from(schema.pulls)
    .where(and(eq(schema.pulls.userId, userId), inArray(schema.pulls.status, [...FORFEITABLE])));
  const pending = await db
    .select({ id: schema.withdrawals.id, amountCents: schema.withdrawals.amountCents })
    .from(schema.withdrawals)
    .where(onTheirWay(userId));
  const w = await withdrawableNowAndLater(db, userId, balance, u.unplayed, now);
  return {
    paymentsHold: u.hold !== null || w.owed > 0n,
    balanceCents: balance,
    withdrawableCents: w.now,
    items: pulls.length,
    shippingItems: pulls.filter((p) => p.status === 'ship_requested').length,
    pendingWithdrawals: pending,
    withdrawableLaterCents: w.later,
    clearsAt: w.clearsAt,
    ripFirstCents: ripFirstCents(balance, u.unplayed, cheapestRipCents),
  };
}

/**
 * Account deletion: the user gives up what they hold with us. Their cash balance
 * becomes platform revenue, and their bottles go back to inventory: the ones in the vault and the
 * ones waiting to ship (that shipment is canceled; its fee stays revenue). Bottles already shipped
 * are theirs. Lock order matches sell-back: user cash row -> pull rows -> item rows -> system rows.
 *
 * Refused while the account is blocked, on hold or owes money, while a withdrawal is still to be paid or on its way to the bank, while added funds can still buy a pack the user
 * can open (`ripFirstCents`: they're for rips, never refunded), and (with withdrawals on) while the user could
 * withdraw $10 or more (they withdraw first; less than that is given up with the rest). With an expectation, refused with BALANCE_CHANGED when the
 * balance or bottle count differs from what the user confirmed. Checked under the locks, so what
 * is forfeited is exactly what was shown.
 *
 * A forfeited bottle is a buyback at zero: the pull is closed as `sold` for 0 and the
 * item re-enters inventory with a zero cost basis, which posts nothing to the ledger.
 */
export async function forfeitHoldings(tx: Tx, userId: string, now: Date, expect: DeletionExpectation = {}): Promise<ForfeitedHoldings> {
  const { available } = await lockUserCash(tx, userId);
  // Play money is never booked as forfeited revenue. Under the lock, as demo funding takes it.
  await assertNotDemoAccount(tx, userId);

  const pulls = await tx
    .select({ id: schema.pulls.id, itemId: schema.pulls.itemId, decidedAt: schema.pulls.decidedAt, status: schema.pulls.status })
    .from(schema.pulls)
    .where(and(eq(schema.pulls.userId, userId), inArray(schema.pulls.status, [...FORFEITABLE])))
    .orderBy(schema.pulls.id)
    .for('update');
  // The user's row too: a hold or a block being placed now comes first and is seen below, or waits for this.
  const [u] = await tx.select().from(schema.users).where(eq(schema.users.id, userId)).for('update');
  if (!u) throw new DomainError('NOT_FOUND', 'Account not found');
  const code = confirmationCode('close', u.id, u.email, available, pulls.map((p) => [p.id, p.status]));
  // Closed already: there is nothing left to give up.
  if (u.deletedAt) return { cents: 0n, items: 0, shipmentsCanceled: 0, canceledShipments: [], code };

  // A blocked player can't sign in to delete it, and closing would free the email to sign up again.
  if (u.blockedAt) throw new DomainError('ACCOUNT_BLOCKED', 'This account has been blocked. Contact support@ripwildcard.com.');

  // A payment taken back (a refund or chargeback) puts the account on hold and may leave money
  // owed. Deleting then would book the balance as revenue instead of against what is owed, and
  // wipe the details a dispute needs: ops settle it first.
  const owed = await getUserReceivable(tx, userId);
  if (u.paymentsHoldAt || owed > 0n) {
    throw new DomainError('PAYMENTS_HOLD', 'A payment on your account is under review. Email support@ripwildcard.com for help closing your account.', {
      owedCents: owed.toString(),
    });
  }
  const pending = await tx.select({ id: schema.withdrawals.id }).from(schema.withdrawals).where(onTheirWay(userId));
  if (pending.length > 0) {
    throw new DomainError('WITHDRAW_FIRST', 'Your withdrawal is still on its way. Delete your account once it arrives.', {
      pendingWithdrawals: pending.length,
    });
  }
  const ripFirst = ripFirstCents(available, u.unplayedDepositCents, expect.cheapestRipCents);
  if (ripFirst > 0n) {
    throw new DomainError('RIP_FIRST', `Your ${formatUsd(ripFirst)} in added funds is unused. Email support@ripwildcard.com to close without buying a pack.`, {
      ripFirstCents: ripFirst.toString(),
    });
  }
  if (expect.withdrawalsEnabled) {
    // By a withdrawal's own rules: money owed comes off, card money still clearing waits.
    const w = await withdrawableNowAndLater(tx, userId, available, u.unplayedDepositCents, now);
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

  if (expect.code !== undefined) assertConfirmed(expect.code, code, 'account');

  if (available > 0n) await postBalanceForfeited(tx, { userId, amount: available });

  const shipping = pulls.filter((p) => p.status === 'ship_requested');
  let canceledShipments: ForfeitedHoldings['canceledShipments'] = [];
  if (pulls.length > 0) {
    const itemIds = pulls.map((p) => p.itemId);
    await tx.select({ id: schema.items.id }).from(schema.items).where(inArray(schema.items.id, itemIds)).orderBy(schema.items.id).for('update');
    if (shipping.length > 0) {
      const canceled = await tx
        .update(schema.shipments)
        .set({ status: 'canceled', canceledAt: now })
        .where(and(inArray(schema.shipments.pullId, shipping.map((p) => p.id)), eq(schema.shipments.status, 'requested')))
        .returning({ shipmentId: schema.shipments.id, itemId: schema.shipments.itemId });
      const titles = canceled.length
        ? new Map(
            (await tx.select({ id: schema.items.id, title: schema.items.title }).from(schema.items).where(inArray(schema.items.id, canceled.map((c) => c.itemId)))).map((i) => [i.id, i.title]),
          )
        : new Map<string, string>();
      canceledShipments = canceled.map((c) => ({ ...c, itemTitle: titles.get(c.itemId) ?? c.itemId }));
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
  return { cents: available, items: pulls.length, shipmentsCanceled: shipping.length, canceledShipments, code };
}
