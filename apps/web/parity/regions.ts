/** Screen regions (points) that differ between iOS and the web by decision; see ParityState.ignore. */

/** No Apple sign-in on the web (decision 2026-11-12: email + Google), so iOS's Apple button has no counterpart. */
export const APPLE_BUTTON = { x: 16, y: 603, w: 370, h: 60, why: 'No Sign in with Apple on the web (decision)' };
