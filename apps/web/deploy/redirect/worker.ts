/**
 * app.ripwildcard.com and www.ripwildcard.com: permanent redirects to ripwildcard.com, where the
 * web app lives (2026-12-10; there is no separate marketing site any more). Path and query are
 * kept, so old shared links, bookmarks and a checkout coming back to /wallet/return still land.
 *
 * Apple's two files are served, not redirected (Apple's fetchers don't follow redirects): older
 * iOS builds still claim app.ripwildcard.com for universal links.
 */
const APEX = 'https://ripwildcard.com';

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/.well-known/apple-')) {
      return fetch(APEX + url.pathname, { method: 'GET' });
    }
    return Response.redirect(APEX + url.pathname + url.search, 301);
  },
} satisfies ExportedHandler<Env>;
