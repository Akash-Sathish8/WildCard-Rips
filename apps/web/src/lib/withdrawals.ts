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
