/**
 * OWNER: wallet. Plaid Link, for linking the bank withdrawals go to by signing in to it.
 *
 * The token comes from Whop (through our API): the bank is linked to the player's own Whop account,
 * and Plaid's sheet says "Whop uses Plaid". Plaid's script loads only when the player taps "Bank
 * account", never on page load. Banks that sign in on their own site (OAuth: Chase, Wells Fargo…)
 * open in a pop-up or new tab, which Plaid's web Link handles itself.
 *
 * CSP (public/_headers): script-src and frame-src https://cdn.plaid.com, connect-src
 * https://production.plaid.com. `pnpm --filter @rip/web paycheck` loads the real script under them.
 */

export const PLAID_SCRIPT = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';

interface PlaidHandler {
  open(): void;
  exit(opts?: { force?: boolean }): void;
  destroy(): void;
}
interface PlaidError {
  error_code?: string;
  error_message?: string;
  display_message?: string | null;
}
interface PlaidGlobal {
  create(config: {
    token: string;
    onSuccess: (publicToken: string, metadata: unknown) => void;
    onExit: (error: PlaidError | null, metadata: unknown) => void;
    onLoad?: () => void;
  }): PlaidHandler;
}

declare global {
  interface Window {
    Plaid?: PlaidGlobal;
  }
}

let loading: Promise<PlaidGlobal> | null = null;

/** Plaid's script, once per page; a failed load is tried afresh next time. */
export function loadPlaid(): Promise<PlaidGlobal> {
  if (window.Plaid) return Promise.resolve(window.Plaid);
  loading ??= new Promise<PlaidGlobal>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PLAID_SCRIPT;
    s.async = true;
    s.onload = () => (window.Plaid ? resolve(window.Plaid) : reject(new Error('Plaid did not load')));
    s.onerror = () => reject(new Error('Plaid did not load'));
    document.head.appendChild(s);
  }).catch((e: unknown) => {
    loading = null;
    document.querySelector(`script[src="${PLAID_SCRIPT}"]`)?.remove();
    throw e;
  });
  return loading;
}

/** How Plaid Link ended: a bank linked (its one-time public token), or closed (with Plaid's error, if any). */
export type PlaidResult = { kind: 'linked'; publicToken: string } | { kind: 'closed'; error: string | null };

/** Open Plaid Link with a link token; settles when the player finishes or closes it. */
export async function linkWithPlaid(token: string): Promise<PlaidResult> {
  const Plaid = await loadPlaid();
  return new Promise<PlaidResult>((resolve) => {
    let handler: PlaidHandler | null = null;
    const done = (r: PlaidResult) => {
      resolve(r);
      // After Plaid's own close animation; it removes its frame.
      setTimeout(() => handler?.destroy(), 0);
    };
    handler = Plaid.create({
      token,
      onSuccess: (publicToken) => done({ kind: 'linked', publicToken }),
      onExit: (error) => done({ kind: 'closed', error: error ? (error.display_message ?? error.error_message ?? error.error_code ?? 'error') : null }),
    });
    handler.open();
  });
}
