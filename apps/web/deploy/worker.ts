/**
 * In front of the static assets for /assets/* only (run_worker_first). The single-page fallback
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
    const type = res.headers.get('content-type') ?? '';
    if (type.includes('text/html')) {
      return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store', 'content-type': 'text/plain' } });
    }
    return res;
  },
};
