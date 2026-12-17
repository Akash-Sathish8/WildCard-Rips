/**
 * How a withdrawal reads to the player. Pure (unit tested); iOS's Core/WithdrawalStatus.swift says
 * the same.
 *
 * `paid` is sent, which is not "in your bank": a bank transfer takes days. Until the processor says
 * it arrived, a sent withdrawal is "On its way", with how many days it should take once the processor
 * says (minutes after sending). Until 2026-12-13 the app said "Paid" the moment it was sent,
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

/** Whole calendar days from `now` to a date, on the player's clock; null without a good date. */
function daysUntil(date: string | null | undefined, now: number): number | null {
  const at = new Date(date ?? Number.NaN);
  if (Number.isNaN(at.getTime())) return null;
  const midnight = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((midnight(at) - midnight(new Date(now))) / 86_400_000);
}

/**
 * "in 2–4 days" while a sent withdrawal is on its way: the processor's window, counted from today.
 * Its first day alone made on-time transfers look late. Inside the window: "within 2 days", then
 * "today". Null before there is a window, and once it has passed (ops are told it's late).
 */
export function withdrawalExpected(w: Withdrawal, now = Date.now()): string | null {
  if (!onItsWay(w)) return null;
  const first = daysUntil(w.expectedAt, now);
  const last = daysUntil(w.expectedBy, now) ?? first;
  if (last === null || last < 0) return null;
  if (last === 0) return 'today';
  const days = `${last} ${last === 1 ? 'day' : 'days'}`;
  if (first === null || first <= 0) return `within ${days}`;
  return first < last ? `in ${first}–${days}` : `in ${days}`;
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

/**
 * A destination that replaced another waits 48 hours (the API's readyAt): "New Venmo: ready Thu,
 * Dec 17, 9:14 PM", or null when it can be used now.
 */
export function destinationWait(account: { kind?: 'bank' | 'venmo'; readyAt?: string } | null | undefined, now = Date.now(), locale = 'en-US'): string | null {
  if (!account?.readyAt) return null;
  const at = new Date(account.readyAt);
  if (Number.isNaN(at.getTime()) || at.getTime() <= now) return null;
  const when = at.toLocaleString(locale, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return `New ${account.kind === 'venmo' ? 'Venmo' : 'bank'}: ready ${when}`;
}

/** A demo account's balance: what it is, and what Withdraw answers. */
export const DEMO_NOTE = 'Demo account: play money, which can’t be withdrawn.';

/** What the wallet needs to say under Add funds and Withdraw. */
export interface WithdrawState {
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  withdrawable: Cents;
  unplayed: Cents;
  /** Card money not settled yet: playable, not withdrawable until `clearsAt`. */
  clearing?: Cents;
  clearsAt?: string | null;
  /** A demo account: its balance is play money. */
  demo?: boolean;
}

/** "Wed, Dec 16": the day card money clears, or null without a good date. */
export function clearsOn(clearsAt: string | null | undefined, locale = 'en-US'): string | null {
  if (!clearsAt) return null;
  const at = new Date(clearsAt);
  return Number.isNaN(at.getTime()) ? null : at.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' });
}

/** "$25.00 clears Wed, Dec 16" while card money is clearing; else null. */
const clearingLine = (clearing: Cents, clearsAt: string | null | undefined): string | null => {
  const day = clearsOn(clearsAt);
  return clearing > 0n && day ? `${formatMoney(clearing)} clears ${day}` : null;
};

/**
 * The line under the balance's buttons: why Withdraw is off, or what can go. Every state where
 * Withdraw does nothing useful says why, so the button is never a dead end.
 */
export function withdrawNote({ depositsEnabled, withdrawalsEnabled, withdrawable, unplayed, clearing = 0n, clearsAt = null, demo = false }: WithdrawState): string {
  if (demo) return DEMO_NOTE;
  if (!depositsEnabled) return 'Adding funds opens soon.';
  if (!withdrawalsEnabled) return 'Withdrawals open soon.';
  const clears = clearingLine(clearing, clearsAt);
  if (withdrawable >= MIN_WITHDRAWAL) return `${formatMoney(withdrawable)} available to withdraw.${clears ? ` ${clears}.` : ''}`;
  // Whichever holds more back is the one to say: a fresh deposit is both unplayed and clearing.
  if (unplayed > 0n && unplayed >= clearing) return `Rip ${formatMoney(unplayed)} more to unlock withdrawals.`;
  if (clears) return `Card money clears before it can be withdrawn: ${clears}.`;
  if (withdrawable > 0n) return `Withdrawals start at ${formatMoney(MIN_WITHDRAWAL)}.`;
  return '';
}

/** Why there's nothing to withdraw yet (null: there is). Asked before the ID check or the bank. */
export function nothingToWithdraw(withdrawable: Cents, unplayed: Cents, clearing: Cents = 0n, clearsAt: string | null = null): string | null {
  if (withdrawable >= MIN_WITHDRAWAL) return null;
  // "Sell-backs right away" only when nothing is clearing: card money clears first, sold back or not.
  if (unplayed > 0n && unplayed >= clearing)
    return clearing > 0n
      ? 'Deposits have to be used on rips before they can be withdrawn. Card payments clear first, in a few days.'
      : 'Deposits have to be used on rips before they can be withdrawn. Sell-backs can be withdrawn right away.';
  const clears = clearingLine(clearing, clearsAt);
  if (clears) return `Card money clears before it can be withdrawn: ${clears}.`;
  return `The minimum withdrawal is ${formatMoney(MIN_WITHDRAWAL)}.`;
}

/** Venmo: what's wrong with what was typed, when it's clearly not a handle Whop can pay (null: nothing to say yet). */
export function venmoHint(v: string): string | null {
  const t = v.trim();
  // "@name" with no domain: a Venmo username, which Whop can't pay to.
  if (/^@[^\s@.]+$/.test(t)) return 'Use the phone number or email on your Venmo, not your @username.';
  return null;
}
