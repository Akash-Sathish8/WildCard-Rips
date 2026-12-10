/**
 * In front of the static assets for /assets/* and Apple's two files only (run_worker_first). The single-page fallback
 * answers every unknown path with index.html, and /assets/* carries a year-long immutable cache
 * (public/_headers). So a hashed file that isn't there (a tab left open across a deploy asking
 * for an old chunk, or the seconds while a new version reaches every edge) would come back as
 * HTML and be cached under the script's name for a year: a blank app until the cache is cleared.
 * A miss here is a 404 that nobody caches; the page's next load gets the current files.
 */
interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const APPLE_FILES: Record<string, string> = {
  // Universal links: Apple reads it as JSON.
  '/.well-known/apple-app-site-association': 'application/json',
  // Apple Pay on this domain (Whop's checkout): the merchant ID domain association file Whop
  // publishes, byte for byte. Without it Apple can't verify app.ripwildcard.com and the Apple Pay
  // sheet fails (cards and Google Pay still work).
  '/.well-known/apple-developer-merchantid-domain-association': 'application/octet-stream',
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const res = await env.ASSETS.fetch(request);
    // Apple's files have no extension, so the asset server would call them text/html (and the
    // check below would 404 them); say what they are. A missing file is still a 404 below.
    const appleType = APPLE_FILES[new URL(request.url).pathname];
    if (appleType && res.ok) {
      const headers = new Headers(res.headers);
      headers.set('content-type', appleType);
      return new Response(res.body, { status: res.status, headers });
    }
    const type = res.headers.get('content-type') ?? '';
    if (type.includes('text/html')) {
      return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store', 'content-type': 'text/plain' } });
    }
    return res;
  },
};
