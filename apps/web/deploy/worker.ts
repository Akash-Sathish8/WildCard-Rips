/**
 * In front of the static assets for /assets/* and the universal-links file only (run_worker_first). The single-page fallback
 * answers every unknown path with index.html, and /assets/* carries a year-long immutable cache
 * (public/_headers). So a hashed file that isn't there (a tab left open across a deploy asking
 * for an old chunk, or the seconds while a new version reaches every edge) would come back as
 * HTML and be cached under the script's name for a year: a blank app until the cache is cleared.
 * A miss here is a 404 that nobody caches; the page's next load gets the current files.
 */
interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const res = await env.ASSETS.fetch(request);
    // Universal links: Apple reads this file as JSON. It has no extension, so the asset server
    // would call it text/html; say what it is (a missing file is still a 404 below).
    if (new URL(request.url).pathname === '/.well-known/apple-app-site-association' && res.ok) {
      const headers = new Headers(res.headers);
      headers.set('content-type', 'application/json');
      return new Response(res.body, { status: res.status, headers });
    }
    const type = res.headers.get('content-type') ?? '';
    if (type.includes('text/html')) {
      return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store', 'content-type': 'text/plain' } });
    }
    return res;
  },
};
