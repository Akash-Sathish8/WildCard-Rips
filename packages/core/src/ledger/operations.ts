/**
 * Every money movement in the product, as a named, balanced posting.
 * Nothing else in the codebase should call postTransaction directly.
 */
import type { Tx } from '@rip/db';
import { demoTag } from '../accounts/demo';
import type { Cents } from '../money';
import {
  credit,
  debit,
  postTransaction,
  systemAccountCode as sys,
  userCashAccountCode,
  userReceivableAccountCode,
  type PostedTransaction,
  type PostingLine,
} from './ledger';

/** The ledger's idempotency key for one reversal of a deposit: by the processor's refund or dispute id, else once per deposit. */
export const depositReversalKey = (depositId: string, eventKey?: string): string => (eventKey ? `deposit:${depositId}:reversed:${eventKey}` : `deposit:${depositId}:reversed`);

/** Card deposit settled by the processor: the processor owes us; we owe the user. */
export function postDepositSettled(
  tx: Tx,
  p: { depositId: string; userId: string; amount: Cents; provider: string },
): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'deposit',
    idempotencyKey: `deposit:${p.depositId}`,
    description: 'Deposit',
    metadata: { depositId: p.depositId, provider: p.provider },
    lines: [debit(sys('processor_clearing'), p.amount), credit(userCashAccountCode(p.userId), p.amount)],
  });
}

/** Inventory acquired, funded by platform capital. Zero-cost items post nothing. */
export async function postInventoryIntake(
  tx: Tx,
  p: { itemId: string; cost: Cents; demo?: boolean },
): Promise<PostedTransaction | null> {
  if (p.cost === 0n) return null;
  return postTransaction(tx, {
    kind: 'inventory_intake',
    idempotencyKey: `intake:${p.itemId}`,
    description: 'Inventory intake',
    metadata: { itemId: p.itemId, ...demoTag(p.demo) },
    lines: [debit(sys('inventory'), p.cost), credit(sys('platform_capital'), p.cost)],
  });
}

/**
 * A pack purchase: the user's cash becomes revenue, and the pulled item's book
 * value moves out of inventory into cost of pulls. One atomic transaction.
 */
export function postPackSale(
  tx: Tx,
  p: { pullId: string; userId: string; packId: string; itemId: string; price: Cents; itemCost: Cents; demo?: boolean },
): Promise<PostedTransaction> {
  const lines = [debit(userCashAccountCode(p.userId), p.price), credit(sys('platform_revenue'), p.price)];
  if (p.itemCost > 0n) {
    lines.push(debit(sys('cost_of_pulls'), p.itemCost), credit(sys('inventory'), p.itemCost));
  }
  return postTransaction(tx, {
    kind: 'pack_purchase',
    idempotencyKey: `pull:${p.pullId}`,
    description: 'Pack purchase',
    metadata: { pullId: p.pullId, packId: p.packId, itemId: p.itemId, ...demoTag(p.demo) },
    lines,
  });
}

/**
 * The ledger key of the one time a pull's value is paid to its player: sold back, bought out, or
 * credited for a parcel that went wrong. Shared, so the database itself refuses a second one.
 */
export const pullPaidKey = (pullId: string): string => `buyback:${pullId}`;

/** Platform buys an item back: it re-enters inventory at the price paid. */
export function postBuyback(
  tx: Tx,
  p: { pullId: string; userId: string; itemId: string; amount: Cents; demo?: boolean },
): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'buyback',
    idempotencyKey: pullPaidKey(p.pullId),
    description: 'Sell-back',
    metadata: { pullId: p.pullId, itemId: p.itemId, ...demoTag(p.demo) },
    lines: [debit(sys('inventory'), p.amount), credit(userCashAccountCode(p.userId), p.amount)],
  });
}

/** Account deleted with money left in it: the user gives it up, so the liability becomes revenue. */
export function postBalanceForfeited(tx: Tx, p: { userId: string; amount: Cents }): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'balance_forfeited',
    idempotencyKey: `account_closed:${p.userId}`,
    description: 'Balance given up on account deletion',
    metadata: { userId: p.userId },
    lines: [debit(userCashAccountCode(p.userId), p.amount), credit(sys('platform_revenue'), p.amount)],
  });
}

/**
 * Play money for a demo account (apps/api/src/demo.ts): no cash moves anywhere. Demo accounts
 * can't withdraw, ship or deposit, so nothing funded this way ever leaves the platform.
 */
export function postDemoFunding(tx: Tx, p: { userId: string; amount: Cents; seq: string }): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'demo_funding',
    idempotencyKey: `demo_funding:${p.userId}:${p.seq}`,
    description: 'Demo funds',
    metadata: { userId: p.userId, demo: true },
    lines: [debit(sys('demo_funding'), p.amount), credit(userCashAccountCode(p.userId), p.amount)],
  });
}

/** User asks to withdraw: cash moves to pending until the payout settles. */
export function postWithdrawalRequested(
  tx: Tx,
  p: { withdrawalId: string; userId: string; amount: Cents },
): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'withdrawal_requested',
    idempotencyKey: `withdrawal:${p.withdrawalId}:requested`,
    description: 'Withdrawal requested',
    metadata: { withdrawalId: p.withdrawalId },
    lines: [debit(userCashAccountCode(p.userId), p.amount), credit(sys('pending_withdrawals'), p.amount)],
  });
}

/** Payout sent: the pending liability is settled from processor funds. */
export function postWithdrawalPaid(
  tx: Tx,
  p: { withdrawalId: string; amount: Cents },
): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'withdrawal_paid',
    idempotencyKey: `withdrawal:${p.withdrawalId}:paid`,
    description: 'Withdrawal paid',
    metadata: { withdrawalId: p.withdrawalId },
    lines: [debit(sys('pending_withdrawals'), p.amount), credit(sys('processor_clearing'), p.amount)],
  });
}

/** Payout failed or was cancelled: return the money to the user. */
export function postWithdrawalReversed(
  tx: Tx,
  p: { withdrawalId: string; userId: string; amount: Cents },
): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'withdrawal_reversed',
    idempotencyKey: `withdrawal:${p.withdrawalId}:reversed`,
    description: 'Withdrawal returned',
    metadata: { withdrawalId: p.withdrawalId },
    lines: [debit(sys('pending_withdrawals'), p.amount), credit(userCashAccountCode(p.userId), p.amount)],
  });
}

/**
 * A parcel lost, damaged or wrong after it left, which a person decided to credit: the item's value
 * goes to the player's cash. The item doesn't come back to inventory, so it is a cost of the pull.
 */
export function postParcelCredit(
  tx: Tx,
  p: { shipmentId: string; pullId: string; itemId: string; userId: string; amount: Cents },
): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'parcel_credit',
    idempotencyKey: pullPaidKey(p.pullId),
    description: 'Parcel credit',
    metadata: { shipmentId: p.shipmentId, pullId: p.pullId, itemId: p.itemId },
    lines: [debit(sys('cost_of_pulls'), p.amount), credit(userCashAccountCode(p.userId), p.amount)],
  });
}

/** Shipping fee for a bottle under the free-shipping threshold: the user's cash becomes revenue. */
export function postShippingFee(
  tx: Tx,
  p: { shipmentId: string; userId: string; amount: Cents },
): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'shipping_fee',
    idempotencyKey: `shipment:${p.shipmentId}:fee`,
    description: 'Shipping',
    metadata: { shipmentId: p.shipmentId },
    lines: [debit(userCashAccountCode(p.userId), p.amount), credit(sys('platform_revenue'), p.amount)],
  });
}

export const shippingFeeRefundKey = (shipmentId: string): string => `shipment:${shipmentId}:refund`;

/** A shipment canceled before it left, or credited after (postParcelCredit): the fee goes back to the user, once. */
export function postShippingFeeRefunded(
  tx: Tx,
  p: { shipmentId: string; userId: string; amount: Cents },
): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'shipping_fee_refunded',
    idempotencyKey: shippingFeeRefundKey(p.shipmentId),
    description: 'Shipping refunded',
    metadata: { shipmentId: p.shipmentId },
    lines: [debit(sys('platform_revenue'), p.amount), credit(userCashAccountCode(p.userId), p.amount)],
  });
}

/**
 * A credited deposit came back from the processor (refund, void, chargeback): the processor no
 * longer owes us that money. It comes out of the user's cash up to what they hold; the rest is
 * what they owe us (their receivable), so cash is never overdrawn.
 */
export function postDepositReversed(
  tx: Tx,
  p: { depositId: string; userId: string; amount: Cents; fromCash: Cents; reason: string; eventKey?: string; asked?: Cents; rounded?: Cents },
): Promise<PostedTransaction> {
  const owed = p.amount - p.fromCash;
  const lines: PostingLine[] = [credit(sys('processor_clearing'), p.amount)];
  if (p.fromCash > 0n) lines.push(debit(userCashAccountCode(p.userId), p.fromCash));
  if (owed > 0n) lines.push(debit(userReceivableAccountCode(p.userId), owed));
  return postTransaction(tx, {
    kind: 'deposit_reversed',
    // One per refund or dispute (`eventKey`, the processor's id for it); without one, once per deposit.
    idempotencyKey: depositReversalKey(p.depositId, p.eventKey),
    description: 'Deposit reversed',
    // `askedCents`: what the refund or dispute was for, which is more than it took when part of it was
    // taken back already. A restore of another reversal must leave that much taken back.
    // `roundedCents`: how much of that came from reading a whole-dollar dispute as the whole charge.
    metadata: { depositId: p.depositId, reason: p.reason, fromCashCents: p.fromCash.toString(), owedCents: owed.toString(), askedCents: (p.asked ?? p.amount).toString(), ...(p.rounded ? { roundedCents: p.rounded.toString() } : {}) },
    lines,
  });
}

/** The ledger's idempotency key for the one restore of one reversal (by the reversal's ledger transaction id). */
export const depositRestoreKey = (depositId: string, reversalTransactionId: string): string => `deposit:${depositId}:restored:${reversalTransactionId}`;

/**
 * One reversal of a deposit was wrong (a dispute we won, a refund that never went through): the
 * processor has that money again. What the user still owes is cancelled (`forgiven`), the rest goes
 * back to their cash. Keyed by the reversal it undoes, so each reversal is restored at most once.
 */
export function postDepositRestored(
  tx: Tx,
  p: { depositId: string; userId: string; amount: Cents; forgiven: Cents; reason: string; reversalTransactionId: string; reversalKey: string; roundingOf?: { reversalId: string; rounded: Cents } },
): Promise<PostedTransaction> {
  const toCash = p.amount - p.forgiven;
  const lines: PostingLine[] = [debit(sys('processor_clearing'), p.amount)];
  if (toCash > 0n) lines.push(credit(userCashAccountCode(p.userId), toCash));
  if (p.forgiven > 0n) lines.push(credit(userReceivableAccountCode(p.userId), p.forgiven));
  return postTransaction(tx, {
    kind: 'deposit_restored',
    idempotencyKey: depositRestoreKey(p.depositId, p.reversalTransactionId),
    description: 'Deposit restored',
    metadata: {
      depositId: p.depositId,
      reason: p.reason,
      reversalTransactionId: p.reversalTransactionId,
      reversalKey: p.reversalKey,
      amountCents: p.amount.toString(),
      toCashCents: toCash.toString(),
      forgivenCents: p.forgiven.toString(),
      // Only the cents a whole-dollar dispute was rounded up by (giveBackRounding): the dispute still stands.
      ...(p.roundingOf ? { roundingOf: p.roundingOf.reversalId, roundedCents: p.roundingOf.rounded.toString() } : {}),
    },
    lines,
  });
}

/** Cash a user holds pays down what they owe us. `seq` makes each collection its own posting. */
export function postReceivableCollected(tx: Tx, p: { userId: string; amount: Cents; seq: string }): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'receivable_collected',
    idempotencyKey: `receivable:${p.userId}:${p.seq}`,
    description: 'Reversed deposit repaid',
    metadata: { userId: p.userId },
    lines: [debit(userCashAccountCode(p.userId), p.amount), credit(userReceivableAccountCode(p.userId), p.amount)],
  });
}

/** A paid withdrawal bounced or failed: the processor has the money back, and so does the user. */
export function postWithdrawalReturned(
  tx: Tx,
  p: { withdrawalId: string; userId: string; amount: Cents },
): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'withdrawal_returned',
    idempotencyKey: `withdrawal:${p.withdrawalId}:returned`,
    description: 'Withdrawal returned',
    metadata: { withdrawalId: p.withdrawalId },
    lines: [debit(sys('processor_clearing'), p.amount), credit(userCashAccountCode(p.userId), p.amount)],
  });
}

export const closedAccountForfeitKey = (userId: string, eventId: string): string => `account_closed:${userId}:${eventId}`;

/**
 * Money that would go back to a deleted account (a withdrawal rejected or returned after the
 * account was deleted) is forfeited like the rest of its balance. One posting per event, since
 * `account_closed:<userId>` was used at deletion. `from` is where the money sits now.
 */
export function postClosedAccountForfeit(
  tx: Tx,
  p: { userId: string; eventId: string; amount: Cents; from: 'pending_withdrawals' | 'processor_clearing' },
): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'balance_forfeited',
    idempotencyKey: closedAccountForfeitKey(p.userId, p.eventId),
    description: 'Balance given up on account deletion',
    metadata: { userId: p.userId, eventId: p.eventId },
    lines: [debit(sys(p.from), p.amount), credit(sys('platform_revenue'), p.amount)],
  });
}
