/**
 * OWNER: app. Tells the API (POST /client/problems) what only this browser can see: something the
 * site's own security policy (public/_headers) blocked, a pay button that failed, a screen that
 * crashed, or a sign-in the browser didn't keep.
 *
 * Why: on 2026-12-11 the policy blocked Google Pay's logo and its frame. Players saw a blank white
 * bar that did nothing; the page, the API and every test were fine. Now the first browser to hit a
 * block like that says so, and ops get an email (apps/api/src/client-problems.ts).
 *
 * Quiet by design: each problem once per page load, a few per load at most, never an error shown.
 */
import { API_BASE } from '../api/client';
import { blockedProblem, crashProblem, type PayStep, type Problem } from '../lib/blocked';

export type { PayStep, Problem, Violation } from '../lib/blocked';

const MAX_PER_LOAD = 8;
const said = new Set<string>();
let paySheets = 0;

/** A pay sheet (Add funds, Deposit and Rip) is open: a block while one is open is about paying. Call the result when it closes. */
export function payingNow(): () => void {
  paySheets++;
  let open = true;
  return () => {
    if (open) paySheets--;
    open = false;
  };
}

function post(key: string, problem: Problem): void {
  if (said.has(key) || said.size >= MAX_PER_LOAD) return;
  said.add(key);
  try {
    void fetch(`${API_BASE}/client/problems`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-rip-client': 'web' },
      body: JSON.stringify(problem),
      credentials: 'include',
      // Still sent if the player leaves the page right after.
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Reporting never gets in the player's way.
  }
}

/** A pay button failed in a way the player can't fix (not a decline, not closing the sheet). */
export function reportPayProblem(step: PayStep, message?: string): void {
  post(`pay ${step}`, { kind: 'pay', step, ...(message ? { message: message.slice(0, 300) } : {}), page: window.location.pathname.slice(0, 120) });
}

/** A screen threw while rendering and the player sees "Something went wrong" (ErrorBoundary). */
export function reportCrash(error: unknown): void {
  const problem = crashProblem(error, window.location.pathname, navigator.onLine !== false);
  if (problem) post(`crash ${problem.message}`, problem);
}

/** Signed in, and the next request came back signed out: this browser didn't keep the session cookie. */
export function reportSignInNotKept(): void {
  post('signin not_kept', { kind: 'signin', step: 'not_kept', page: window.location.pathname.split(/[?#]/)[0]!.slice(0, 120) });
}

/** Once, at startup: report what this page's security policy blocks. */
export function installProblemReports(): void {
  document.addEventListener('securitypolicyviolation', (e) => {
    const problem = blockedProblem(e, window.location.pathname.slice(0, 120), paySheets > 0);
    if (!problem) return;
    let origin: string;
    try {
      origin = new URL(problem.url).origin;
    } catch {
      return;
    }
    post(`blocked ${problem.directive} ${origin}`, problem);
  });
}
