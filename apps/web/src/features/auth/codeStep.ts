/**
 * "Check your email" survives the tab being reloaded. On a phone the player goes to Mail for the
 * code, and Safari may throw the tab away meanwhile: back in Wildcard they were at the start again,
 * and the code they had was for a sign-in that no longer existed on screen (2026-12-13 audit). The
 * step is kept for this tab (session storage) for as long as a code lasts, never the password.
 */
const KEY = 'rip.codeStep';
/** As long as an emailed code is good for (apps/api/src/auth.ts CODE_TTL_MS). */
const TTL_MS = 10 * 60 * 1000;

export function saveCodeStep(store: Storage, email: string, now = Date.now()): void {
  try {
    store.setItem(KEY, JSON.stringify({ email, at: now }));
  } catch {
    // Storage full or off: the step just won't survive a reload.
  }
}

/** The email waiting for its code in this tab, if it's still fresh. */
export function readCodeStep(store: Storage, now = Date.now()): string | null {
  try {
    const v = JSON.parse(store.getItem(KEY) ?? 'null') as { email?: unknown; at?: unknown } | null;
    if (!v || typeof v.email !== 'string' || typeof v.at !== 'number' || now - v.at > TTL_MS || now < v.at) return null;
    return v.email;
  } catch {
    return null;
  }
}

export function clearCodeStep(store: Storage): void {
  try {
    store.removeItem(KEY);
  } catch {
    // Nothing to do.
  }
}
