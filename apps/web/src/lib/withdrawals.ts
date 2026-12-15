/**
 * How a withdrawal reads to the player. Pure (unit tested); iOS's Core/WithdrawalStatus.swift says
 * the same.
 *
 * `paid` is sent, which is not "in your bank": a bank transfer takes days. Until the processor says
 * it arrived, a sent withdrawal is "On its way", with the day it is expected once the processor
 * gives one (minutes after sending). Until 2026-12-13 the app said "Paid" the moment it was sent,
 * and a player waiting on a Friday-night transfer couldn't tell that from "never sent".
 */
import type { Withdrawal } from '../api/types';
import { MIN_WITHDRAWAL, formatMoney, type Cents } from './money';

const STATUS: Record<Withdrawal['status'], string> = {
  requested: 'Payout in progress',
  paid: 'Paid',
  rejected: 'Returned to your balance',
  returned: 'Came back to your balance',
};

/** An API that doesn't say whether it arrived (older than 2026-12-13) reads as before: "Paid". */
const onItsWay = (w: Withdrawal) => w.status === 'paid' && w.arrivedAt === null;

export function withdrawalStatus(w: Withdrawal): string {
  return onItsWay(w) ? 'On its way' : STATUS[w.status];
}

/** "Tue, Dec 15" while a sent withdrawal is on its way and the processor has given a day; else null. */
export function withdrawalExpected(w: Withdrawal, locale = 'en-US'): string | null {
  if (!onItsWay(w) || !w.expectedAt) return null;
  const at = new Date(w.expectedAt);
  return Number.isNaN(at.getTime()) ? null : at.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' });
}

/**
 * A US routing number's ABA checksum, as the API checks it (apps/api/src/payouts.ts): a typo is
 * caught as it's typed, not after the player sends the form.
 */
export function validRoutingNumber(routing: string): boolean {
  if (!/^\d{9}$/.test(routing) || routing === '000000000') return false;
  const d = [...routing].map(Number);
  return (3 * (d[0]! + d[3]! + d[6]!) + 7 * (d[1]! + d[4]! + d[7]!) + (d[2]! + d[5]! + d[8]!)) % 10 === 0;
}

/** A demo account's balance: what it is, and what Withdraw answers. */
export const DEMO_NOTE = 'Demo account: play money, which can’t be withdrawn.';

/** What the wallet needs to say under Add funds and Withdraw. */
export interface WithdrawState {
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  withdrawable: Cents;
  unplayed: Cents;
  /** A demo account: its balance is play money. */
  demo?: boolean;
}

/**
 * The line under the balance's buttons: why Withdraw is off, or what can go. Every state where
 * Withdraw does nothing useful says why, so the button is never a dead end.
 */
export function withdrawNote({ depositsEnabled, withdrawalsEnabled, withdrawable, unplayed, demo = false }: WithdrawState): string {
  if (demo) return DEMO_NOTE;
  if (!depositsEnabled) return 'Adding funds opens soon.';
  if (!withdrawalsEnabled) return 'Withdrawals open soon.';
  if (withdrawable >= MIN_WITHDRAWAL) return `${formatMoney(withdrawable)} available to withdraw.`;
  if (unplayed > 0n) return `Rip ${formatMoney(unplayed)} more to unlock withdrawals.`;
  if (withdrawable > 0n) return `Withdrawals start at ${formatMoney(MIN_WITHDRAWAL)}.`;
  return '';
}

/** Why there's nothing to withdraw yet (null: there is). Asked before the ID check or the bank. */
export function nothingToWithdraw(withdrawable: Cents, unplayed: Cents): string | null {
  if (withdrawable >= MIN_WITHDRAWAL) return null;
  return unplayed > 0n
    ? 'Deposits have to be used on rips before they can be withdrawn. Sell-backs can be withdrawn right away.'
    : `The minimum withdrawal is ${formatMoney(MIN_WITHDRAWAL)}.`;
}
