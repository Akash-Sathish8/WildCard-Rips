/**
 * api.ripwildcard.com: a Worker in front of one Cloudflare Container running the API image
 * (the repo's Dockerfile). Every request goes through here, so the Worker is the only way in:
 *
 * - It sets the visitor's IP and location from Cloudflare (request.cf), dropping anything the
 *   client sent under those names, and adds the origin secret the API checks. The API's
 *   GEOIP_PROVIDER=cloudflare code reads these headers unchanged.
 * - One named instance ("api"): rate limits live in the API's memory, so there must be one.
 *   A new deploy replaces its container (the cron alone would keep the old one running forever).
 * - The database is managed Postgres (DATABASE_URL, a secret): the container connects to it
 *   directly, so a restart only has to start Node (no copy of the database to load).
 * - A cron pings /health/ready every 5 minutes, keeping the container warm and the database checked,
 *   then calls /internal/jobs/tick (with JOB_SECRET) for scheduled jobs: the daily reprice and
 *   putting EV-guard-paused packs back on sale. /internal/* is never reachable from the internet.
 */
import { type Mode, parseMode, refusedInMode } from './modes';
import { isSignedOutMe, signedOutMe } from './signed-out';
import { DurableObject } from 'cloudflare:workers';
import { EmailMessage } from 'cloudflare:email';
import { plainMime } from './mail';
import { EDGE_RESCUE_SECONDS, EDGE_RESCUE_WAIT_MS, RefreshGate, STORED_AT_HEADER, answerWithin, edgeCopyState } from './edge-cache';
import { tick } from './tick';
import { limitKindFor, routedPath } from './limits';
import { PLAYER_START_WAIT_MS, Readiness } from './readiness';
import { answersHealth, hungStep } from './hung';

/** Settings passed from the Worker's vars and secrets into the container's environment. */
const PASSTHROUGH = [
  'NODE_ENV',
  'DATABASE_URL',
  'DB_POOL_MAX',
  'OPS_SECRET',
  'SESSION_SECRET',
  'SEED_ENCRYPTION_KEY',
  'GEOIP_PROVIDER',
  'ORIGIN_SECRET',
  'WEB_ORIGINS',
  'INVITE_ONLY',
  'EMAIL_PROVIDER',
  'RESEND_API_KEY',
  'EMAIL_FROM',
  'ALERT_EMAIL',
  // A phone's email-to-text address (a wrangler secret, never in git): critical alerts as texts.
  'ALERT_SMS_EMAIL',
  'SUPPORT_EMAIL',
  'PAYMENTS_PROVIDER',
  'PAYOUTS_PROVIDER',
  'WITHDRAWALS_ENABLED',
  'PAYOUT_LINKING',
  'WHOP_ENV',
  'WHOP_API_KEY',
  'WHOP_ACCOUNT_ID',
  'WHOP_WEBHOOK_SECRET',
  'WHOP_RETURN_URL',
  'WHOP_RETURN_URL_WEB',
  'APPLE_BUNDLE_ID',
  'APPLE_TEAM_ID',
  'APPLE_KEY_ID',
  'APPLE_PRIVATE_KEY',
  'GOOGLE_IOS_CLIENT_ID',
  'GOOGLE_CLIENT_IDS',
  'REVIEW_ACCOUNT_EMAIL',
  'REVIEW_ACCOUNT_CODE',
  'JOB_SECRET',
  'PRICE_FEED',
  'REPRICE_HOUR_UTC',
  'SPOT_PRICES',
  'KYC_PROVIDER',
  'APPLE_WEB_CLIENT_ID',
  'LOG_LEVEL',
  'EMAIL_AUTH_PER_IP',
] as const;

type RateLimiter = { limit(opts: { key: string }): Promise<{ success: boolean }> };

/** The maintenance switch (modes.ts). Each Worker isolate re-reads it at most every 10 s. */
let modeCache: { value: Mode; until: number } | null = null;

async function currentMode(env: Env): Promise<Mode> {
  if (!env.MODE) return 'open';
  const now = Date.now();
  if (modeCache && modeCache.until > now) return modeCache.value;
  const raw = await env.MODE.get('mode').catch(() => null);
  const value = parseMode(raw);
  modeCache = { value, until: now + 10_000 };
  return value;
}

function maintenance(request: Request, env: Env): Response {
  const headers = errorHeaders(request, env, 60);
  return Response.json(
    { error: { code: 'MAINTENANCE', message: 'Wildcard is down for a few minutes of maintenance. Your balance and collection are safe.', details: {} } },
    { status: 503, headers },
  );
}

type Env = {
  API: DurableObjectNamespace<ApiContainer>;
  /** Per-IP caps (wrangler.jsonc "ratelimits"); absent in the soak environment. */
  CATALOG_LIMIT?: RateLimiter;
  EMAIL_LIMIT?: RateLimiter;
  GENERAL_LIMIT?: RateLimiter;
  /** The maintenance switch (key "mode"); optional, absent means open. */
  MODE?: KVNamespace;
  /** Cloudflare's own email to ALERT_EMAIL (mail.ts): the DOWN alarm when Resend refuses it. */
  ALERT_MAIL?: { send(message: EmailMessage): Promise<void> };
  ORIGIN_SECRET: string;
  INSTANCE_TYPE?: string;
  CF_VERSION_METADATA?: WorkerVersionMetadata;
} & Partial<
  Record<(typeof PASSTHROUGH)[number], string>
>;

const PORT = 4000;
/** Kept running this long after the last request; the 5-minute cron keeps it from ever idling out. */
const INACTIVITY_TIMEOUT_MS = 60 * 60 * 1000;

/** Headers a client must never be able to set for itself. */
const TRUSTED_HEADERS = ['cf-connecting-ip', 'cf-ipcountry', 'cf-region-code', 'x-origin-secret', 'x-job-secret', 'x-forwarded-for', 'x-real-ip', 'true-client-ip'];

export class ApiContainer extends DurableObject<Env> {
  private readonly readiness = new Readiness(() => this.ensureRunning());
  private keptAliveAt = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const container = ctx.container!;
    if (container.running) void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS));
  }

  override async fetch(request: Request): Promise<Response> {
    // One startup and readiness check, shared by the requests that arrive meanwhile; then none
    // until a forward fails or the container stops (readiness.ts).
    // A player waits at most PLAYER_START_WAIT_MS for a start (then "busy", and the app asks again);
    // the uptime check and the jobs tick keep their own, longer limits (deadline.ts).
    const internal = /^\/(health(\/|$)|internal\/)/.test(new URL(request.url).pathname);
    await this.readiness.ensure(this.ctx.container!.running, internal ? undefined : PLAYER_START_WAIT_MS);
    // Every request used to renew the inactivity timeout; now at most every 5 minutes, off the request's path.
    if (Date.now() - this.keptAliveAt > 5 * 60_000) {
      this.keptAliveAt = Date.now();
      this.ctx.waitUntil(this.ctx.container!.setInactivityTimeout(INACTIVITY_TIMEOUT_MS).catch((err: unknown) => console.error('setInactivityTimeout failed', err)));
    }
    const url = new URL(request.url);
    url.protocol = 'http:';
    url.host = 'container';
    const forwarded = new Request(url, request);
    forwarded.headers.delete('host');
    try {
      return await this.ctx.container!.getTcpPort(PORT).fetch(forwarded);
    } catch (err) {
      this.readiness.forget();
      throw err;
    }
  }

  /**
   * Called by the 5-minute check after it failed (hung.ts): restarts a container whose Node has
   * stopped answering /health two checks in a row. Says what it did, for the DOWN alarm, or null.
   */
  async restartIfHung(): Promise<string | null> {
    const container = this.ctx.container!;
    if (!container.running) {
      await this.ctx.storage.delete('hungSince');
      return null;
    }
    const port = container.getTcpPort(PORT);
    const alive = await answersHealth((signal) => port.fetch('http://container/health', { signal }), (ms) => scheduler.wait(ms));
    const step = hungStep(alive, await this.ctx.storage.get<number>('hungSince'), Date.now());
    if (step.action === 'clear') {
      await this.ctx.storage.delete('hungSince');
      return null;
    }
    if (step.action === 'watch') {
      await this.ctx.storage.put('hungSince', step.since);
      return 'the API process is not answering; it restarts itself if the next check finds the same';
    }
    await this.ctx.storage.delete('hungSince');
    this.readiness.forget();
    await container.destroy();
    for (let i = 0; i < 150 && container.running; i++) await scheduler.wait(200);
    return container.running ? 'the API process hung and did not stop when told to: redeploy main' : 'the API process hung twice in a row and was restarted';
  }

  /** Set once this object has made sure the running container belongs to the current deploy. */
  private versionChecked = false;

  /**
   * The cron keeps the container awake, so it would outlive every deploy (and secret change) and
   * keep running the old image with the old settings. The deploy that started it is stored; a
   * newer deploy stops it once, and the next lines start it again from the current image.
   */
  private async replaceIfStale(container: Container): Promise<void> {
    const version = this.env.CF_VERSION_METADATA?.id;
    if (this.versionChecked || !version) return;
    const started = await this.ctx.storage.get<string>('startedByVersion');
    if (container.running && started !== version) {
      await container.destroy();
      for (let i = 0; i < 150 && container.running; i++) await scheduler.wait(200);
      // Still up: don't serve the old image as if it were this deploy. The next request tries again.
      if (container.running) throw new Error('the previous container has not stopped yet');
    }
    this.versionChecked = true;
  }

  private async ensureRunning(): Promise<void> {
    const container = this.ctx.container!;
    await this.replaceIfStale(container);
    if (!container.running) {
      const env: Record<string, string> = {
        API_PORT: String(PORT),
        API_HOST: '0.0.0.0',
      };
      for (const key of PASSTHROUGH) {
        const value = this.env[key];
        if (value) env[key] = value;
      }
      container.start({
        image: container.images.base,
        instance: this.env.INSTANCE_TYPE ?? 'standard-1',
        // The API calls Postgres, Resend, Whop, Apple and Google.
        enableInternet: true,
        env,
      });
      if (this.env.CF_VERSION_METADATA?.id) await this.ctx.storage.put('startedByVersion', this.env.CF_VERSION_METADATA.id);
    }
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    this.keptAliveAt = Date.now();
    // The API migrates Postgres before it listens (seconds; a slow first connection is allowed for).
    const port = container.getTcpPort(PORT);
    let lastError: unknown;
    for (let attempt = 0; attempt < 900; attempt++) {
      try {
        const res = await port.fetch('http://container/health', { signal: AbortSignal.timeout(1000) });
        await res.body?.cancel();
        if (res.ok) return;
        lastError = new Error(`health ${res.status}`);
      } catch (err) {
        lastError = err;
      }
      await scheduler.wait(200);
    }
    throw new Error('API container did not become ready', { cause: lastError });
  }
}



function forApi(request: Request, env: Env): Request {
  const headers = new Headers(request.headers);
  for (const h of TRUSTED_HEADERS) headers.delete(h);
  const cf = request.cf as { country?: string; regionCode?: string } | undefined;
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('cf-connecting-ip', ip);
  if (cf?.country) headers.set('cf-ipcountry', cf.country);
  if (cf?.regionCode) headers.set('cf-region-code', cf.regionCode);
  headers.set('x-origin-secret', env.ORIGIN_SECRET);
  return new Request(request, { headers });
}

// Placed in eastern North America on first use, next to the database (Neon us-east-1).
const api = (env: Env) => env.API.get(env.API.idFromName('api'), { locationHint: 'enam' });

/**
 * Which per-IP cap a request counts against: the public catalog, the routes that send email to any
 * address, or everything else. Whop's webhooks come from Whop's shared IPs and are never capped.
 */
function limiterFor(path: string, method: string, env: Env): RateLimiter | undefined {
  const kind = limitKindFor(path, method);
  return kind === 'email' ? env.EMAIL_LIMIT : kind === 'catalog' ? env.CATALOG_LIMIT : kind === 'general' ? env.GENERAL_LIMIT : undefined;
}

/** Headers for an answer the Worker gives itself: CORS for our web origins (a bare error without them looks like a network failure). */
function errorHeaders(request: Request, env: Env, retryAfterSeconds: number): Headers {
  const headers = new Headers({ 'retry-after': String(retryAfterSeconds), 'cache-control': 'no-store' });
  const origin = request.headers.get('origin');
  if (origin && (env.WEB_ORIGINS ?? '').split(',').map((o) => o.trim()).includes(origin)) {
    headers.set('access-control-allow-origin', origin);
    headers.set('access-control-allow-credentials', 'true');
    headers.set('vary', 'origin');
  }
  return headers;
}

function tooMany(request: Request, env: Env): Response {
  return Response.json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again in a moment.', details: {} } }, { status: 429, headers: errorHeaders(request, env, 30) });
}

// Signed-out catalog answers are the same for every visitor from one region: shared (edge-cache.ts).
const SESSION_COOKIE = /(?:^|;\s*)(?:__Host-)?rip_session=/;

/**
 * The edge cache key for a signed-out catalog read (GET /packs, /packs/:id, /categories), or null.
 * What a signed-out visitor sees depends only on the URL and their region (category flags), and
 * CORS echoes their origin, so all three are in the key. Signed-in requests always reach the API.
 */
function edgeCatalogKey(request: Request, url: URL): Request | null {
  if (request.method !== 'GET') return null;
  const p = url.pathname;
  if (!(p === '/packs' || p === '/categories' || /^\/packs\/[0-9a-f-]{36}$/i.test(p))) return null;
  if (request.headers.get('authorization') || SESSION_COOKIE.test(request.headers.get('cookie') ?? '')) return null;
  const cf = request.cf as { country?: string; regionCode?: string } | undefined;
  const key = new URL(`https://edge-catalog.internal${p}`);
  key.search = url.search;
  key.searchParams.set('__geo', `${cf?.country ?? ''}-${cf?.regionCode ?? ''}`);
  key.searchParams.set('__origin', request.headers.get('origin') ?? '');
  return new Request(key.toString());
}

const refreshGate = new RefreshGate();

async function cachedCatalog(request: Request, env: Env, key: Request, ctx: ExecutionContext): Promise<Response> {
  const cache = caches.default;
  /** Ask the API, and keep the answer for the next visitors. */
  const refresh = async (): Promise<Response> => {
    const res = await api(env).fetch(forApi(request, env));
    if (res.status !== 200) return res;
    const stored = new Response(res.clone().body, res);
    stored.headers.set('cache-control', `public, max-age=${EDGE_RESCUE_SECONDS}`);
    stored.headers.set(STORED_AT_HEADER, String(Date.now()));
    stored.headers.delete('set-cookie');
    ctx.waitUntil(cache.put(key, stored).catch(() => undefined));
    return res;
  };
  const serve = (copy: Response, label: string): Response => {
    const res = new Response(copy.body, copy);
    res.headers.set('cache-control', 'no-store');
    res.headers.delete(STORED_AT_HEADER);
    res.headers.set('x-edge-cache', label);
    return res;
  };
  const hit = await cache.match(key).catch(() => undefined);
  const state = hit ? edgeCopyState(hit.headers.get(STORED_AT_HEADER), Date.now()) : null;
  if (hit && state !== 'rescue') {
    // Past fresh: this visitor still gets the copy now; one refresh (not one per visitor) runs behind it.
    if (state === 'stale' && refreshGate.claim(key.url, Date.now())) {
      ctx.waitUntil(
        refresh()
          .then((r) => r.body?.cancel())
          .catch(() => undefined)
          .finally(() => refreshGate.done(key.url)),
      );
    }
    return serve(hit, state === 'fresh' ? 'HIT' : 'STALE');
  }
  let res: Response | null;
  const asked = refresh();
  try {
    res = hit ? await answerWithin(asked, EDGE_RESCUE_WAIT_MS) : await asked;
  } catch (err) {
    // The API can't be reached at all: an old copy beats an error page.
    if (hit) return serve(hit, 'RESCUE');
    throw err;
  }
  if (res === null && hit) {
    // The API is slow (starting after a deploy, or busy): the old copy now, the new one when it comes.
    ctx.waitUntil(asked.then((r) => r.body?.cancel()).catch(() => undefined));
    return serve(hit, 'RESCUE');
  }
  if (!res) throw new Error('no answer from the API');
  if (res.status !== 200) {
    if (hit && res.status >= 500) {
      await res.body?.cancel();
      return serve(hit, 'RESCUE');
    }
    return res;
  }
  const out = new Response(res.body, res);
  out.headers.set('x-edge-cache', 'MISS');
  return out;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    // Plain http never reaches the API (cookies, tokens and card flows are https only).
    if (url.protocol === 'http:') {
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 308);
    }
    // Scheduled-job routes are for the cron below only. (Decoded, so %2F tricks don't slip past.)
    const path = routedPath(url.pathname);
    if (/^\/+internal(\/|$)/i.test(path)) {
      return Response.json({ error: { code: 'NOT_FOUND', message: 'Not found', details: {} } }, { status: 404 });
    }
    if (refusedInMode(await currentMode(env), request.method, path)) return maintenance(request, env);
    // The decoded path, as the API routes it (/auth/email/%73tart is /auth/email/start).
    const limiter = limiterFor(path, request.method, env);
    const ip = request.headers.get('cf-connecting-ip');
    if (limiter && ip) {
      // A failing limiter never blocks players.
      const { success } = await limiter.limit({ key: ip }).catch(() => ({ success: true }));
      if (!success) return tooMany(request, env);
    }
    // A visitor with no session: the 401 from here, so the shop opens without the API (signed-out.ts).
    if (isSignedOutMe(request, path)) return signedOutMe(request, env.WEB_ORIGINS);
    try {
      const edgeKey = edgeCatalogKey(request, url);
      if (edgeKey) return await cachedCatalog(request, env, edgeKey, ctx);
      return await api(env).fetch(forApi(request, env));
    } catch (err) {
      console.error('api unavailable', err);
      return Response.json({ error: { code: 'BUSY', message: 'Busy right now. Try again in a moment.', details: { reason: 'edge' } } }, { status: 503, headers: errorHeaders(request, env, 2) });
    }
  },

  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    // Frozen: the database is being moved; no job may write to the old one.
    if ((await currentMode(env)) === 'frozen') return;
    try {
      await tick({
        api: (req) => api(env).fetch(req),
        site: (signal) => fetch('https://ripwildcard.com/', { method: 'HEAD', signal }),
        originSecret: env.ORIGIN_SECRET,
        jobSecret: env.JOB_SECRET,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      // A hung API restarts itself (hung.ts); the alarm says so.
      const restart = await api(env)
        .restartIfHung()
        .catch((e: unknown) => `the hung check failed: ${e instanceof Error ? e.message : String(e)}`);
      // The uptime alarm: the API itself can't email when it is the thing that's down.
      await notifyDown(env, restart ? `${reason}; ${restart}` : reason);
      throw err;
    }
  },
} satisfies ExportedHandler<Env>;

/** Email ops that the API (or the site) is down, at most once every 30 minutes per Cloudflare location. */
async function notifyDown(env: Env, reason: string): Promise<void> {
  if (!env.ALERT_EMAIL) return;
  const marker = new Request('https://api.ripwildcard.com/__alerts/down-notified');
  const cache = caches.default;
  if (await cache.match(marker)) return;
  const resend = (to: string, subject: string, text: string) =>
    fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
      signal: AbortSignal.timeout(10_000),
    }).catch((err: unknown) => err);
  // A text too: the email may sit unread, and the API (which texts the rest) is what's down.
  if (env.ALERT_SMS_EMAIL && env.RESEND_API_KEY && env.EMAIL_FROM) {
    const texted = await resend(env.ALERT_SMS_EMAIL, 'Wildcard DOWN', `DOWN: ${reason}`.slice(0, 140));
    if (!(texted instanceof Response && texted.ok)) console.error(`DOWN TEXT NOT SENT: ${texted instanceof Response ? `Resend ${texted.status}` : String(texted)}`);
  }
  const subject = `[Wildcard critical] DOWN: ${reason}`.slice(0, 200);
  const text = `The 5-minute check failed: ${reason}\n\nCheck https://api.ripwildcard.com/health/ready and https://ripwildcard.com, then Workers Logs for wildcard-api. Never wrangler rollback the API; roll forward (TODO.md "Deploying").`;
  const sent = env.RESEND_API_KEY && env.EMAIL_FROM ? await resend(env.ALERT_EMAIL, subject, text) : new Error('Resend is not configured');
  const quiet = () => cache.put(marker, new Response('1', { headers: { 'cache-control': 'max-age=1800' } }));
  // Only a sent email quiets the next 30 minutes: a failed one is tried again at the next check.
  if (sent instanceof Response && sent.ok) return quiet();
  console.error(`DOWN EMAIL NOT SENT: ${sent instanceof Response ? `Resend ${sent.status}: ${(await sent.text().catch(() => '')).slice(0, 300)}` : String(sent)}`);
  // Resend refused it (its daily quota, an outage, a bad key): Cloudflare's own email instead (mail.ts).
  if (!env.ALERT_MAIL) return;
  const from = 'alerts@ripwildcard.com';
  try {
    await env.ALERT_MAIL.send(
      new EmailMessage(from, env.ALERT_EMAIL, plainMime({ from, to: env.ALERT_EMAIL, subject, text: `${text}\n\n(Sent by Cloudflare: Resend refused this alarm, so sign-in codes and the API's own alerts may not be going out either.)`, date: new Date(), id: crypto.randomUUID() })),
    );
    await quiet();
  } catch (err) {
    console.error(`DOWN EMAIL NOT SENT BY CLOUDFLARE EITHER: ${err instanceof Error ? err.message : String(err)}`);
  }
}

