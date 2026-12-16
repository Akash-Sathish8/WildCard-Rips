/**
 * What the app reports to the API as a problem (app/problems.ts), and which blocked resources are
 * worth reporting. No imports: the rules are tested on their own.
 */
export type PayStep = 'wallet_art' | 'wallet_sheet' | 'wallet_setup' | 'whop_load';
export type Problem =
  | { kind: 'blocked'; directive: string; url: string; page: string; paying: boolean }
  | { kind: 'pay'; step: PayStep; message?: string; page: string }
  | { kind: 'crash'; message: string; page: string }
  | { kind: 'signin'; step: 'not_kept'; page: string };

/** What a `securitypolicyviolation` event carries that matters here. */
export interface Violation {
  blockedURI: string;
  effectiveDirective: string;
  disposition: string;
  sourceFile?: string | null;
}

/**
 * The report for a resource the site's security policy blocked, or null when it isn't the site's
 * to fix: a browser extension's own script, an inline or `data:` block (the policy means to refuse
 * those), or a report-only policy.
 */
export function blockedProblem(v: Violation, page: string, paying: boolean): Extract<Problem, { kind: 'blocked' }> | null {
  if (v.disposition !== 'enforce') return null;
  if (!v.blockedURI.startsWith('https://')) return null;
  if (/^[a-z-]+-extension:/i.test(v.sourceFile ?? '')) return null;
  // The origin and path only: a query can carry anything.
  return { kind: 'blocked', directive: v.effectiveDirective.slice(0, 40), url: v.blockedURI.split(/[?#]/)[0]!.slice(0, 400), page, paying };
}

/**
 * The report for a screen that threw while rendering ("Something went wrong"): the error's name and
 * message only (no stack, no query), or null offline, where the failure is the connection's.
 */
export function crashProblem(error: unknown, page: string, online: boolean): Extract<Problem, { kind: 'crash' }> | null {
  if (!online) return null;
  const words = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return { kind: 'crash', message: words.replace(/\?\S*/g, '').slice(0, 300) || 'unknown error', page: page.split(/[?#]/)[0]!.slice(0, 120) };
}
