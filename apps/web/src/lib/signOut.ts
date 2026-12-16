/**
 * Sign out only counts once the server says so: the session cookie is HttpOnly, so only the
 * server can end it. Before 2026-12-16 a failed request (a weak signal, maintenance) was ignored
 * and the screen showed "signed out" while the cookie still worked: on a shared phone, the next
 * person to open the site was signed in as the last one. No imports: tested on its own.
 */
export async function confirmSignOut(logout: () => Promise<unknown>, sleep: (ms: number) => Promise<void>, tries = 3): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (i > 0) await sleep(1000 * i);
    try {
      await logout();
      return true;
    } catch {
      // Try again: a dropped request is the usual cause.
    }
  }
  return false;
}

export const SIGN_OUT_FAILED = "Couldn't sign out. Check your connection and try again.";
