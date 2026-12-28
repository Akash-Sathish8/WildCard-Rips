/**
 * What a sign-in was for, kept for this tab while it is under way. Google can take the whole page away
 * (a blocked popup, the Home Screen app) and Safari can drop the tab while the code is read in Mail:
 * the page came back without the pack they had tapped Rip on, and a new account without its next step.
 *
 * Only the words: which page, and what kind of thing. The page itself then opens what the tap meant
 * (AccountGate's useGateReturn), and that is never a charge or a rip.
 */
import type { GateReason } from './AccountGate';

const KEY = 'rip.gate';
/** As long as a started Google sign-in or an emailed code is good for. */
const TTL_MS = 10 * 60 * 1000;
const REASONS: readonly GateReason[] = ['rip', 'funds', 'verify', 'account'];

export interface GateReturn {
  reason: GateReason;
  /** The page it was on. Another page has nothing to go on with. */
  path: string;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
interface Saved extends GateReturn {
  at: number;
  /** Signed in on Google's page and on the way back. */
  back?: boolean;
}

function read(store: Store, now: number): Saved | null {
  try {
    const v = JSON.parse(store.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    if (!v || !REASONS.includes(v.reason!) || typeof v.path !== 'string' || typeof v.at !== 'number' || now - v.at > TTL_MS || now < v.at) return null;
    return v as Saved;
  } catch {
    return null;
  }
}

function write(store: Store, v: Saved): void {
  try {
    store.setItem(KEY, JSON.stringify(v));
  } catch {
    // Storage full or off: they tap again, as before.
  }
}

/** The sheet opened: what for. */
export function saveGate(store: Store, g: GateReturn, now = Date.now()): void {
  write(store, { reason: g.reason, path: g.path, at: now });
}

/** Google's page signed them in: the next page goes on with it. */
export function markReturning(store: Store, now = Date.now()): void {
  const v = read(store, now);
  if (v) write(store, { ...v, back: true });
}

/**
 * What to go on with, as the page opens. A plain reload is not a return: only after Google signed them
 * in, or with the sheet about to reopen (`reopening`: an emailed code still to enter, a sign-in that failed).
 */
export function readReturn(store: Store, path: string, reopening: boolean, now = Date.now()): GateReturn | null {
  const v = read(store, now);
  return v && v.path === path && (v.back || reopening) ? { reason: v.reason, path: v.path } : null;
}

/** Closed, or done. */
export function clearGate(store: Store): void {
  try {
    store.removeItem(KEY);
  } catch {
    // Nothing to do.
  }
}
