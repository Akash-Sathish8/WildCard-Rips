/**
 * OWNER: wallet. One load of Whop's hosted SDK per page, shared by the embedded checkout and the
 * wallet button. Imported only from lazily loaded modules, so Whop's script loads only on paying.
 */
import { loadWhop } from '@whop/elements';

/** `sandbox` in development (test cards), `production` on app.ripwildcard.com (VITE_WHOP_ENV). */
export const WHOP_ENVIRONMENT: 'production' | 'sandbox' = import.meta.env.VITE_WHOP_ENV === 'production' ? 'production' : 'sandbox';

let load: ReturnType<typeof loadWhop> | null = null;
/** `retry()` from WhopElements' onLoadError starts a fresh one after a failure. */
export function whop() {
  load ??= loadWhop();
  return load;
}
