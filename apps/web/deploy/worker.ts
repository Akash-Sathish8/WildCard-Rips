/**
 * In front of every request (run_worker_first): http goes to https; everything else is the asset
 * server's answer, with two fixes for /assets/* and Apple's two files. The single-page fallback
 * answers every unknown path with index.html, and /assets/* carries a year-long immutable cache
 * (public/_headers). So a hashed file that isn't there (a tab left open across a deploy asking
 * for an old chunk, or the seconds while a new version reaches every edge) would come back as
 * HTML and be cached under the script's name for a year: a blank app until the cache is cleared.
 * A miss here is a 404 that nobody caches; the page's next load gets the current files.
 */
import OG_IMAGES from './og-images.json';

type IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

const APPLE_FILES: Record<string, string> = {
  // Universal links: Apple reads it as JSON.
  '/.well-known/apple-app-site-association': 'application/json',
  // Apple Pay on this domain (Whop's checkout): the merchant ID domain association file Whop
  // publishes, byte for byte. Without it Apple can't verify ripwildcard.com and the Apple Pay
  // sheet fails (cards and Google Pay still work).
  '/.well-known/apple-developer-merchantid-domain-association': 'application/octet-stream',
};

/** Where the app's API is (apps/web/.env.production VITE_API_BASE_URL). */
const API = 'https://api.ripwildcard.com';

/*
 * No preloads of the API here (removed 2026-12-13). Safari answers the app's own later fetch of a
 * preloaded URL with the preloaded response, and it sends a Link-header preload without the
 * session cookie: /me came back "signed out" on every page load and again right after sign-in, so
 * nobody could stay signed in on an iPhone. A credentialed API response must never be preloaded.
 */

/** A pack as the API's shelf list gives it: what a link preview needs. */
export interface PreviewPack {
  slug: string;
  name: string;
  shelfLabel: string;
  priceCents: string;
  description: string;
}

/** Every page's share picture unless it's a pack with its own (public/og-home.jpg, scripts/og-home.mjs). */
// Not exported: the Workers runtime takes every named export of this module as an entrypoint and
// won't start on a string (2026-12-19; test/preview.test.ts pins it).
const DEFAULT_IMAGE = 'https://ripwildcard.com/og-home.jpg';
const DEFAULT_ALT = 'Wildcard: one random item per pack';

export interface Preview {
  title: string;
  description: string | null;
  url: string;
  /** The share picture: a pack's own (scripts/og-images.mjs, launch plan W6), else the brand card. */
  image: string;
  imageAlt: string;
}

/**
 * The page's own title, preview lines and picture, by path (12 Dec 2026 user test, desktop-07: every
 * link showed the home page's). A pack's picture comes from `images` (deploy/og-images.json, bundled:
 * no API call), so a pack link shows its picture even when the shelf list couldn't be had.
 */
export function previewFor(path: string, packs: PreviewPack[] | null, images: Record<string, string> = OG_IMAGES): Preview {
  const url = `https://ripwildcard.com${path === '/' ? '/' : path.replace(/\/$/, '')}`;
  const slug = /^\/packs\/([^/]+)\/?$/.exec(path)?.[1];
  const own = slug && Object.hasOwn(images, slug) ? images[slug] : undefined;
  const pack = slug ? packs?.find((p) => p.slug === slug) : undefined;
  const image = own ? `https://ripwildcard.com${own}` : DEFAULT_IMAGE;
  if (pack) {
    const dollars = Number(pack.priceCents) / 100;
    const price = Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
    return { title: `${pack.name} · ${pack.shelfLabel} · ${price} · Wildcard`, description: pack.description, url, image, imageAlt: own ? `${pack.name} pack on Wildcard` : DEFAULT_ALT };
  }
  const section = /^\/(packs|collection|wallet|profile)\b/.exec(path)?.[1];
  const title = section ? `${section[0]!.toUpperCase()}${section.slice(1)} · Wildcard` : 'Wildcard';
  return { title, description: null, url, image, imageAlt: own ? 'A Wildcard pack' : DEFAULT_ALT };
}

/** The app's own pages (src/app/App.tsx's routes; test/worker.test.ts holds the two together). Anything else is a 404. */
const APP_PAGE = /^\/(packs(\/[^/]+)?|collection|u\/[^/]+|wallet(\/return)?|profile(\/.*)?|joker|3d|auth\/google\/callback)?\/?$/i;

/** Link-preview fetchers (iMessage and WhatsApp send one of these too): the only visitors who read the tags without running the app. */
export const PREVIEW_BOT = /facebookexternalhit|Facebot|Twitterbot|Slackbot|Discordbot|WhatsApp|TelegramBot|LinkedInBot|Applebot|redditbot|SkypeUriPreview|Pinterest|Embedly|vkShare|Google-InspectionTool|Googlebot|bingbot/i;

/** The shelf list, from the API through the edge cache (five minutes): a preview may lag a rename by that much. */
async function previewPacks(): Promise<PreviewPack[] | null> {
  try {
    const res = await fetch(`${API}/packs`, { cf: { cacheTtl: 300, cacheEverything: true } });
    if (!res.ok) return null;
    return ((await res.json()) as { packs: PreviewPack[] }).packs;
  } catch {
    return null;
  }
}

/**
 * The tag a browser gives back to ask whether its copy of a page still stands. Cloudflare drops the file's
 * own when the page is rewritten, and every return visit then took the whole page again. This one stands
 * for the file and for all that is written into it. REWRITE: one more whenever withPreview writes
 * something new from the same facts.
 */
const REWRITE = 1;
async function pageTag(file: string | null, facts: unknown): Promise<string | null> {
  if (!file) return null;
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([REWRITE, file.replace(/^W\//, ''), facts])));
  return `W/"${[...new Uint8Array(sum)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')}"`;
}

/** Whether an If-None-Match names this tag (weakly: a W/ in front says nothing). */
const names = (asked: string | null, tag: string): boolean => !!asked && asked.split(',').some((t) => t.trim().replace(/^W\//, '') === tag.replace(/^W\//, ''));

/** The page's title, canonical address and preview lines, written into index.html's head. Any failure: the page as it was. */
async function withPreview(res: Response, path: string, bot: boolean, state: string | null, away: boolean, asked: string | null): Promise<Response> {
  try {
    const packs = bot && /^\/packs\/[^/]+\/?$/.test(path) ? await previewPacks() : null;
    const p = previewFor(path, packs);
    const shelf = /^\/(packs\/?)?$/.test(path);
    const tag = await pageTag(res.headers.get('etag'), [p, state, away, shelf]);
    if (tag && names(asked, tag)) {
      await res.body?.cancel();
      const headers = new Headers(res.headers);
      for (const h of ['content-length', 'content-encoding', 'content-type']) headers.delete(h);
      headers.set('etag', tag);
      return new Response(null, { status: 304, headers });
    }
    const set = (attr: string, value: string): HTMLRewriterElementContentHandlers => ({ element(el) { el.setAttribute(attr, value); } });
    let rw = new HTMLRewriter()
      .on('title', { element(el) { el.setInnerContent(p.title); } })
      .on('meta[property="og:title"]', set('content', p.title))
      .on('meta[property="og:url"]', set('content', p.url))
      .on('link[rel="canonical"]', set('href', p.url))
      .on('meta[property="og:image"]', set('content', p.image))
      .on('meta[property="og:image:alt"]', set('content', p.imageAlt))
      .on('meta[name="twitter:image"]', set('content', p.image));
    // The shelf's first packs, drawn into the page (scripts/early-boxes.mjs), are for the shelf only.
    if (!shelf) rw = rw.on('.early-boxes', { element(el) { el.remove(); } });
    // Where the visitor is, so "Before you rip" starts on their state (src/lib/rules.ts likelyState).
    if (state) rw = rw.on('html', set('data-state', state));
    // Or that they're outside the US, so the sign-up sheet says it's US only (src/lib/rules.ts isAbroad).
    if (away) rw = rw.on('html', set('data-abroad', 'true'));
    if (p.description) {
      rw = rw.on('meta[property="og:description"]', set('content', p.description)).on('meta[name="description"]', set('content', p.description));
    }
    const page = rw.transform(res);
    if (!tag) return page;
    const headers = new Headers(page.headers);
    headers.set('etag', tag);
    return new Response(page.body, { status: page.status, headers });
  } catch {
    return res;
  }
}

/** The visitor's US state as Cloudflare resolved it (the same source as the API's), or null. */
export function stateOf(request: IncomingRequest): string | null {
  const cf = request.cf;
  return cf?.country === 'US' && /^[A-Z]{2}$/.test(cf.regionCode ?? '') ? cf.regionCode! : null;
}

/** Cloudflare puts the visit in another country. Not when it doesn't know (XX, or none) or can't (T1, Tor). */
export function abroad(request: IncomingRequest): boolean {
  const country: string = request.cf?.country ?? '';
  return /^[A-Z]{2}$/.test(country) && country !== 'US' && country !== 'XX';
}

/** A script or stylesheet of the build: each also there as <name>.br (vite.config.ts compressed). */
const COMPRESSED = /^\/assets\/[^/]+\.(js|css)$/;
const TYPES: Record<string, string> = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };

/** The well-compressed copy, for a browser that reads Brotli (all of today's do); null: send the file as usual. */
async function smallest(request: IncomingRequest, url: URL, env: Env): Promise<Response | null> {
  const kind = COMPRESSED.exec(url.pathname)?.[1];
  if (!kind || request.method !== 'GET' || request.headers.has('range')) return null;
  // Cloudflare rewrites Accept-Encoding on its way here; this is what the browser itself said.
  const accepts = request.cf?.clientAcceptEncoding ?? request.headers.get('accept-encoding') ?? '';
  if (!/\bbr\b(?!\s*;\s*q=0(?:\.0*)?\s*(?:,|$))/i.test(accepts)) return null;
  const res = await env.ASSETS.fetch(new Request(new URL(`${url.pathname}.br`, url)));
  // Not in this build: the asset server answers with index.html.
  if (res.status !== 200 || (res.headers.get('content-type') ?? '').includes('text/html')) {
    await res.body?.cancel();
    return null;
  }
  const headers = new Headers(res.headers);
  headers.set('content-type', TYPES[kind]!);
  headers.set('content-encoding', 'br');
  headers.append('vary', 'accept-encoding');
  // `manual`: the body is compressed already.
  return new Response(res.body, { status: 200, headers, encodeBody: 'manual' });
}

const isHtml = (res: Response): boolean => res.status === 200 && (res.headers.get('content-type') ?? '').includes('text/html');

/** The same page as a 404, with nothing to ask "changed since?" about and not kept: the file may come back. */
function missing(page: Response): Response {
  const headers = new Headers(page.headers);
  headers.delete('etag');
  headers.delete('last-modified');
  headers.set('cache-control', 'no-store');
  return new Response(page.body, { status: 404, headers });
}

export default {
  async fetch(request: IncomingRequest, env: Env): Promise<Response> {
    const url = new URL(request.url);
    // Plain http renders a blank page (the CSP upgrades the bundle to https, which is then
    // cross-origin and blocked): send every http visit to https first.
    if (url.protocol === 'http:') {
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }
    // A pack link typed with capitals: packs are named in small letters. Not one with escapes
    // (%C3): the asset server writes those in capitals and would send it straight back.
    if (/^\/packs\/[\w-]+\/?$/i.test(url.pathname) && /[A-Z]/.test(url.pathname)) {
      url.pathname = url.pathname.toLowerCase();
      return Response.redirect(url.toString(), 301);
    }
    const small = await smallest(request, url, env);
    if (small) return small;
    let res = await env.ASSETS.fetch(request);
    // Pages and everything else: as the asset server answers (index.html for app routes), the
    // app's pages with their link preview.
    if (!url.pathname.startsWith('/assets/') && !(url.pathname in APPLE_FILES)) {
      const known = APP_PAGE.test(url.pathname) || /^\/(privacy|support|terms)(\.html)?\/?$/.test(url.pathname);
      // "Not modified" doesn't say of what: a file, or index.html standing in for an address that isn't there.
      if (!known && res.status === 304) {
        const whole = await env.ASSETS.fetch(new Request(url, { method: request.method }));
        if (isHtml(whole)) res = whole;
        else await whole.body?.cancel();
      }
      if (!isHtml(res) || !['GET', 'HEAD'].includes(request.method)) return res;
      // The app says "Page not found"; so does the status, or search engines keep the address.
      if (request.method === 'HEAD') return known ? res : missing(res);
      if (known && !APP_PAGE.test(url.pathname)) return res;
      const bot = PREVIEW_BOT.test(request.headers.get('user-agent') ?? '');
      const page = await withPreview(res, url.pathname, bot, stateOf(request), abroad(request), known ? request.headers.get('if-none-match') : null);
      return known ? page : missing(page);
    }
    const type = res.headers.get('content-type') ?? '';
    if (res.status === 404 || type.includes('text/html')) {
      await res.body?.cancel();
      return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store', 'content-type': 'text/plain' } });
    }
    // Set the type of an extensionless Apple file only after ruling out the SPA fallback.
    const appleType = APPLE_FILES[url.pathname];
    if (appleType && res.ok) {
      const headers = new Headers(res.headers);
      headers.set('content-type', appleType);
      return new Response(res.body, { status: res.status, headers });
    }
    return res;
  },
} satisfies ExportedHandler<Env>;
