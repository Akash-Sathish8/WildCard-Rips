/**
 * Every money movement in the product, as a named, balanced posting.
 * Nothing else in the codebase should call postTransaction directly.
 */
import type { Tx } from '@rip/db';
import type { Cents } from '../money';
import { credit, debit, postTransaction, systemAccountCode as sys, userCashAccountCode, type PostedTransaction } from './ledger';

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
  p: { itemId: string; cost: Cents },
): Promise<PostedTransaction | null> {
  if (p.cost === 0n) return null;
  return postTransaction(tx, {
    kind: 'inventory_intake',
    idempotencyKey: `intake:${p.itemId}`,
    description: 'Inventory intake',
    metadata: { itemId: p.itemId },
    lines: [debit(sys('inventory'), p.cost), credit(sys('platform_capital'), p.cost)],
  });
}

/**
 * A pack purchase: the user's cash becomes revenue, and the pulled item's book
 * value moves out of inventory into cost of pulls. One atomic transaction.
 */
export function postPackSale(
  tx: Tx,
  p: { pullId: string; userId: string; packId: string; itemId: string; price: Cents; itemCost: Cents },
): Promise<PostedTransaction> {
  const lines = [debit(userCashAccountCode(p.userId), p.price), credit(sys('platform_revenue'), p.price)];
  if (p.itemCost > 0n) {
    lines.push(debit(sys('cost_of_pulls'), p.itemCost), credit(sys('inventory'), p.itemCost));
  }
  return postTransaction(tx, {
    kind: 'pack_purchase',
    idempotencyKey: `pull:${p.pullId}`,
    description: 'Pack purchase',
    metadata: { pullId: p.pullId, packId: p.packId, itemId: p.itemId },
    lines,
  });
}

/** Platform buys an item back: it re-enters inventory at the price paid. */
export function postBuyback(
  tx: Tx,
  p: { pullId: string; userId: string; itemId: string; amount: Cents },
): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'buyback',
    idempotencyKey: `buyback:${p.pullId}`,
    description: 'Sell-back',
    metadata: { pullId: p.pullId, itemId: p.itemId },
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

/** A shipment canceled before it left: the fee goes back to the user. */
export function postShippingFeeRefunded(
  tx: Tx,
  p: { shipmentId: string; userId: string; amount: Cents },
): Promise<PostedTransaction> {
  return postTransaction(tx, {
    kind: 'shipping_fee_refunded',
    idempotencyKey: `shipment:${p.shipmentId}:refund`,
    description: 'Shipping refunded',
    metadata: { shipmentId: p.shipmentId },
    lines: [debit(sys('platform_revenue'), p.amount), credit(userCashAccountCode(p.userId), p.amount)],
  });
}
