/**
 * How a withdrawal reads to the player. Pure (unit tested).
 *
 * Sent is not "in your bank": a bank transfer takes days. Until the processor says it arrived, it is
 * "On its way", with how many days it should take once the processor says (minutes after sending).
 */
import type { Withdrawal, WithdrawalState } from '../api/types';
import { MIN_WITHDRAWAL, formatMoney, type Cents } from './money';

const LABEL: Record<WithdrawalState, string> = {
  processing: 'Processing',
  waiting: 'Waiting to send',
  held: 'On hold',
  sent: 'On its way',
  arrived: 'Arrived',
  returned: 'Returned',
  declined: 'Declined',
  unknown: 'Being checked',
};

/** Where it is: the API's word, or worked out from the status for an API that doesn't send one. */
export function withdrawalState(w: Withdrawal): WithdrawalState {
  // A word this app doesn't know yet is never shown as good news.
  if (w.state) return Object.hasOwn(LABEL, w.state) ? w.state : 'unknown';
  if (w.status === 'returned') return 'returned';
  if (w.status === 'rejected') return 'declined';
  if (w.status === 'requested') return w.waitingFor === 'funds' ? 'waiting' : 'processing';
  // Paid by hand, an older API gives the moment it was recorded as its arrival: nobody said it arrived.
  return w.arrivedAt && w.arrivedAt !== w.decidedAt ? 'arrived' : 'sent';
}

/** Sent, and the processor will say when it arrives. (Not one paid by hand: nobody tells us.) */
const onItsWay = (w: Withdrawal) => withdrawalState(w) === 'sent' && w.arrivedAt === null;

export function withdrawalStatus(w: Withdrawal): string {
  const state = withdrawalState(w);
  return state === 'sent' && !onItsWay(w) ? 'Sent' : LABEL[state];
}

/**
 * The first and last day the bank should have it, as given. A last day before the first is one of
 * them left over from an older estimate: only the later counts, as the last.
 */
function arrivalWindow(w: Withdrawal): { first: string | null; last: string | null } {
  const time = (d: string | null | undefined) => (d && !Number.isNaN(Date.parse(d)) ? Date.parse(d) : null);
  const [from, by] = [time(w.expectedAt), time(w.expectedBy)];
  if (from !== null && by !== null && by < from) return { first: null, last: w.expectedAt! };
  return { first: from === null ? null : w.expectedAt!, last: by === null ? null : w.expectedBy! };
}

/** Past the last day the bank should have it; never given a day, a week after sending. */
function isLate(w: Withdrawal, now: number): boolean {
  if (!onItsWay(w)) return false;
  const { first, last } = arrivalWindow(w);
  const left = daysUntil(last ?? first, now);
  return left === null ? (daysUntil(w.decidedAt, now) ?? 0) < -7 : left < 0;
}

/** What the player can do now. `support`: offer the email. `again`: offer another withdrawal. */
export interface NextStep {
  text: string;
  support?: boolean;
  again?: boolean;
}

export function withdrawalNext(w: Withdrawal, now = Date.now()): NextStep {
  switch (withdrawalState(w)) {
    case 'processing':
      return { text: 'Nothing to do. We’re getting it ready to send.' };
    case 'waiting':
      return { text: 'Nothing to do. It’s in line and sends by itself.' };
    case 'held':
      return { text: 'Your account is on hold. Contact us to release it.', support: true };
    case 'sent':
      if (isLate(w, now)) return { text: 'This is taking longer than it should.', support: true };
      return onItsWay(w) ? { text: 'Nothing to do. We’ll show it here when it arrives.' } : { text: 'Banks take 1 to 5 business days. Not there?', support: true };
    case 'arrived':
      return { text: 'Check your bank account. Not there?', support: true };
    case 'returned':
      return { text: 'The transfer came back. The money is in your balance. Check your bank details, then withdraw again.', support: true, again: true };
    case 'declined':
      return { text: 'It wasn’t sent. The money is in your balance. Check your bank details, then withdraw again.', support: true, again: true };
    case 'unknown':
      return { text: 'We’re checking this transfer. Ask us for an update.', support: true };
  }
}

/** What support finds it by: the start of our own id, nothing about the bank. */
export const withdrawalRef = (w: Withdrawal): string => w.id.slice(0, 8).toUpperCase();

/** The days the bank should have it: "Dec 15 – 19"; before there are any, how long it takes. Null when it isn't coming. */
export function withdrawalDates(w: Withdrawal, locale = 'en-US'): string | null {
  const state = withdrawalState(w);
  if (state === 'processing' || state === 'waiting') return '1–5 business days after sending';
  if (!onItsWay(w)) return null;
  const { first, last } = arrivalWindow(w);
  const [from, by] = [first ?? last, last ?? first];
  if (!from || !by) return '1–5 business days';
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).formatRange(new Date(from), new Date(by));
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
  const window = arrivalWindow(w);
  const first = daysUntil(window.first, now);
  const last = daysUntil(window.last, now) ?? first;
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
 * A destination that replaced another waits 48 hours (the API's readyAt): "New bank: ready Thu,
 * Dec 17, 9:14 PM", or null when it can be used now.
 */
export function destinationWait(account: { readyAt?: string } | null | undefined, now = Date.now(), locale = 'en-US'): string | null {
  if (!account?.readyAt) return null;
  const at = new Date(account.readyAt);
  if (Number.isNaN(at.getTime()) || at.getTime() <= now) return null;
  const when = at.toLocaleString(locale, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return `New bank: ready ${when}`;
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
