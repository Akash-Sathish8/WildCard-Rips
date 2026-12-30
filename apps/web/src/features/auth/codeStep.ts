/**
 * "Check your email" survives the tab being reloaded. On a phone the player goes to Mail for the
 * code, and Safari may throw the tab away meanwhile: back in Wildcard they were at the start again,
 * and the code they had was for a sign-in that no longer existed on screen (2026-12-13 audit). The
 * step is kept for this tab (session storage) for as long as a code lasts, never the password.
 */
const CODE_STEP = 'rip.codeStep';
/** The email typed before "Continue with Google" took the whole tab away: back without a sign-in, it is still there. */
const TYPED_EMAIL = 'rip.typedEmail';
/** As long as an emailed code is good for (apps/api/src/auth.ts CODE_TTL_MS). */
const TTL_MS = 10 * 60 * 1000;

/** One email kept for this tab under `key`. */
const kept = (key: string) => ({
  save(store: Storage, email: string, now = Date.now()): void {
    try {
      store.setItem(key, JSON.stringify({ email, at: now }));
    } catch {
      // Storage full or off: it just won't survive a reload.
    }
  },
  /** The email, if it's still fresh. */
  read(store: Storage, now = Date.now()): string | null {
    try {
      const v = JSON.parse(store.getItem(key) ?? 'null') as { email?: unknown; at?: unknown } | null;
      if (!v || typeof v.email !== 'string' || typeof v.at !== 'number' || now - v.at > TTL_MS || now < v.at) return null;
      return v.email;
    } catch {
      return null;
    }
  },
  clear(store: Storage): void {
    try {
      store.removeItem(key);
    } catch {
      // Nothing to do.
    }
  },
});

export const { save: saveCodeStep, read: readCodeStep, clear: clearCodeStep } = kept(CODE_STEP);
export const { save: saveTypedEmail, read: readTypedEmail, clear: clearTypedEmail } = kept(TYPED_EMAIL);
