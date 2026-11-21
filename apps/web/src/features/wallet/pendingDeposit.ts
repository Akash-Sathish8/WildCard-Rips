/**
 * The deposit waiting on Coinflow's hosted checkout, kept for this tab across the full-page
 * redirect to Coinflow and back to /wallet/return. Ids only: nothing secret.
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

/**
 * "Pay and open" across Coinflow's redirect: the pack page opens the box by itself only when this
 * tab started that payment and /wallet/return saw it credited. A bare `?resume=open` link (someone
 * else's, or a stale one) never buys anything without a tap.
 */
interface ResumeToken {
  depositId: string;
  /** The pack page's path, e.g. /packs/ace-reserve. */
  path: string;
  credited: boolean;
}

const RESUME_KEY = 'wallet.resumeOpen';

const pathOf = (to: string) => to.split(/[?#]/)[0]!;

function readResumeToken(): ResumeToken | null {
  try {
    const raw = sessionStorage.getItem(RESUME_KEY);
    if (!raw) return null;
    const t = JSON.parse(raw) as Partial<ResumeToken>;
    if (typeof t.depositId !== 'string' || typeof t.path !== 'string') return null;
    return { depositId: t.depositId, path: t.path, credited: t.credited === true };
  } catch {
    return null;
  }
}

function writeResumeToken(t: ResumeToken): void {
  try {
    sessionStorage.setItem(RESUME_KEY, JSON.stringify(t));
  } catch {
    // No storage: the player taps Open pack once they're back.
  }
}

/** DepositSheet, just before it hands the tab to the hosted checkout for "Pay and open". */
export function saveResumeToken(depositId: string, resumeTo: string): void {
  writeResumeToken({ depositId, path: pathOf(resumeTo), credited: false });
}

/** /wallet/return, once that deposit has succeeded. */
export function markResumeCredited(depositId: string): void {
  const t = readResumeToken();
  if (t?.depositId === depositId) writeResumeToken({ ...t, credited: true });
}

/** The pack page: may `?resume=open` open the box at this path without a tap? Doesn't consume it. */
export function resumeAllowed(path: string): boolean {
  const t = readResumeToken();
  return t !== null && t.credited && t.path === pathOf(path);
}

export function clearResumeToken(): void {
  try {
    sessionStorage.removeItem(RESUME_KEY);
  } catch {
    // Nothing to clear.
  }
}
