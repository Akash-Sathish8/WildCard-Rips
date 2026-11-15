/**
 * The deposit waiting on Whop's checkout, kept for this tab across the full-page
 * load that ends on /wallet/return (after paying, or a 3-D Secure step). Ids only: nothing secret.
 */
export interface PendingDeposit {
  depositId: string;
  /** Where to land once it's credited, e.g. the pack page to resume "Pay and open". */
  resumeTo: string;
}

const KEY = 'wallet.pendingDeposit';

export function savePendingDeposit(p: PendingDeposit): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Private mode without storage: /wallet/return falls back to the wallet.
  }
}

export function readPendingDeposit(): PendingDeposit | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<PendingDeposit>;
    if (typeof p.depositId !== 'string' || !p.depositId) return null;
    // Only same-app paths: never an absolute URL someone could plant.
    const resumeTo = typeof p.resumeTo === 'string' && p.resumeTo.startsWith('/') && !p.resumeTo.startsWith('//') ? p.resumeTo : '/wallet';
    return { depositId: p.depositId, resumeTo };
  } catch {
    return null;
  }
}

export function clearPendingDeposit(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
