/**
 * GET /me from a browser with no session: the answer is always the same 401, so the edge gives it
 * without waking the API. Every visitor from a shared link asks /me before the app draws anything;
 * answered here, the signed-out shop shows even while the API restarts (a deploy) or is overloaded,
 * and the one container isn't spent on visitors who aren't signed in.
 *
 * Same answer as the API's own (app.ts: UNAUTHENTICATED, "Sign in to continue", no-store, CORS for
 * our web origins). A request with any session cookie or an Authorization header (iOS) still goes
 * to the API, which decides.
 */
const SESSION_COOKIE = /(?:^|;\s*)(?:__Host-)?rip_session=/;

export function isSignedOutMe(request: Request, path: string): boolean {
  if (request.method !== 'GET' || path !== '/me') return false;
  if (request.headers.has('authorization')) return false;
  return !SESSION_COOKIE.test(request.headers.get('cookie') ?? '');
}

export function signedOutMe(request: Request, webOrigins: string | undefined): Response {
  const headers = new Headers({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  const origin = request.headers.get('origin');
  if (origin && (webOrigins ?? '').split(',').map((o) => o.trim()).includes(origin)) {
    headers.set('access-control-allow-origin', origin);
    headers.set('access-control-allow-credentials', 'true');
    headers.set('vary', 'origin');
  }
  return Response.json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue', details: {} } }, { status: 401, headers });
}
