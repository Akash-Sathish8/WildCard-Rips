/**
 * api.ripwildcard.com: a Worker in front of one Cloudflare Container running the API image
 * (the repo's Dockerfile). Every request goes through here, so the Worker is the only way in:
 *
 * - It sets the visitor's IP and location from Cloudflare (request.cf), dropping anything the
 *   client sent under those names, and adds the origin secret the API checks. The API's
 *   GEOIP_PROVIDER=cloudflare code reads these headers unchanged.
 * - One named instance ("api"): rate limits live in the API's memory, so there must be one.
 *   A new deploy replaces its container (the cron alone would keep the old one running forever).
 * - The database is Cloudflare D1 (binding DB). The API keeps a working copy in the container and
 *   ships every commit to D1 through D1Gateway below, reached at http://d1.internal: the
 *   container's outbound request is intercepted to this Worker, so the gateway is never public.
 * - A cron pings /health/ready every 5 minutes, keeping the container warm and the database checked,
 *   then calls /internal/jobs/tick (with JOB_SECRET) for scheduled jobs: the daily reprice and
 *   putting EV-guard-paused packs back on sale. /internal/* is never reachable from the internet.
 */
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';

/** Settings passed from the Worker's vars and secrets into the container's environment. */
const PASSTHROUGH = [
  'NODE_ENV',
  'D1_GATEWAY_SECRET',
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
  'SUPPORT_EMAIL',
  'PAYMENTS_PROVIDER',
  'PAYOUTS_PROVIDER',
  'WITHDRAWALS_ENABLED',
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

/**
 * The maintenance switch, flipped without a deploy (KV key "mode" in the MODE namespace):
 *   open      normal (also when the key or the binding is missing)
 *   readonly  reads work; every write answers 503 MAINTENANCE (Whop webhooks still land)
 *   closed    everything answers 503 MAINTENANCE except Whop webhooks and health checks
 *   npx wrangler kv key put mode readonly --binding MODE --remote   (from apps/api/deploy)
 * Each Worker isolate re-reads it at most every 10 s.
 */
type Mode = 'open' | 'readonly' | 'closed';
let modeCache: { value: Mode; until: number } | null = null;

async function currentMode(env: Env): Promise<Mode> {
  if (!env.MODE) return 'open';
  const now = Date.now();
  if (modeCache && modeCache.until > now) return modeCache.value;
  const raw = await env.MODE.get('mode').catch(() => null);
  const value: Mode = raw === 'readonly' || raw === 'closed' ? raw : 'open';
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
  DB: D1Database;
  /** Nightly copies of the database (BackupGateway). */
  BACKUPS?: R2Bucket;
  /** The maintenance switch (key "mode"); optional, absent means open. */
  MODE?: KVNamespace;
  ORIGIN_SECRET: string;
  INSTANCE_TYPE?: string;
  CF_VERSION_METADATA?: WorkerVersionMetadata;
} & Partial<
  Record<(typeof PASSTHROUGH)[number], string>
>;

const PORT = 4000;
/** The container's file: rebuilt from D1 at every start. */
const DB_FILE = '/tmp/wildcard.sqlite';
/** The host the container calls for D1; intercepted to D1Gateway (never resolved on the internet). */
const D1_HOST = 'd1.internal';
/** The host the container sends its nightly database copy to; intercepted to BackupGateway. */
const BACKUP_HOST = 'backup.internal';
/** Kept running this long after the last request; the 5-minute cron keeps it from ever idling out. */
const INACTIVITY_TIMEOUT_MS = 60 * 60 * 1000;

/** Headers a client must never be able to set for itself. */
const TRUSTED_HEADERS = ['cf-connecting-ip', 'cf-ipcountry', 'cf-region-code', 'x-origin-secret', 'x-job-secret', 'x-forwarded-for', 'x-real-ip', 'true-client-ip'];

export class ApiContainer extends DurableObject<Env> {
  private starting: Promise<void> | undefined;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const container = ctx.container!;
    if (container.running) void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS));
  }

  override async fetch(request: Request): Promise<Response> {
    // Concurrent requests share one startup and readiness check.
    this.starting ??= this.ensureRunning().finally(() => {
      this.starting = undefined;
    });
    await this.starting;
    const url = new URL(request.url);
    url.protocol = 'http:';
    url.host = 'container';
    const forwarded = new Request(url, request);
    forwarded.headers.delete('host');
    return this.ctx.container!.getTcpPort(PORT).fetch(forwarded);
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
      // (Even if both ran, D1 takes writes only from the newest claimer: see @rip/db.)
      if (container.running) throw new Error('the previous container has not stopped yet');
    }
    this.versionChecked = true;
  }

  /** Whether this object has routed the running container's D1 calls to the gateway. */
  private intercepting = false;

  private async interceptD1(container: Container): Promise<void> {
    const exports = (this.ctx as unknown as { exports: Record<string, unknown> }).exports;
    const c = container as unknown as { interceptOutboundHttp(host: string, target: unknown): Promise<void> };
    await c.interceptOutboundHttp(D1_HOST, exports.D1Gateway);
    await c.interceptOutboundHttp(BACKUP_HOST, exports.BackupGateway);
    this.intercepting = true;
  }

  private async ensureRunning(): Promise<void> {
    const container = this.ctx.container!;
    await this.replaceIfStale(container);
    if (!container.running) {
      // Before start: the API calls D1 as soon as it boots. (An intercept ends with its container.)
      await this.interceptD1(container);
      const env: Record<string, string> = {
        API_PORT: String(PORT),
        API_HOST: '0.0.0.0',
        DB_MODE: 'd1',
        DB_FILE,
        D1_GATEWAY_URL: `http://${D1_HOST}`,
        BACKUP_URL: `http://${BACKUP_HOST}`,
        // A newer deploy's container can take D1 from an older one, never the reverse.
        DEPLOY_VERSION_TS: String(Date.parse(this.env.CF_VERSION_METADATA?.timestamp ?? '') || Date.now()),
      };
      for (const key of PASSTHROUGH) {
        const value = this.env[key];
        if (value) env[key] = value;
      }
      container.start({
        image: container.images.base,
        instance: this.env.INSTANCE_TYPE ?? 'standard-1',
        // The API calls Resend, Whop, Apple and Google (D1 goes through the intercept).
        enableInternet: true,
        env,
      });
      if (this.env.CF_VERSION_METADATA?.id) await this.ctx.storage.put('startedByVersion', this.env.CF_VERSION_METADATA.id);
    } else if (!this.intercepting) {
      // This object restarted while its container kept running: route D1 again.
      await this.interceptD1(container);
    }
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    // The API loads its copy of D1 (and migrates D1) before it listens: allow three minutes.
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

/**
 * D1 for the API container only (reached through the intercept above, plus a shared secret).
 *   POST /batch {statements: [{sql, params}]}: atomic. 200 applied; 409 refused by D1 (a
 *     constraint or guard: nothing applied); anything else: outcome unknown (the API settles it).
 *   POST /query {sql, params}: rows.
 * Reads go to the primary (no read replicas): the API's copy must never be loaded stale.
 */
export class D1Gateway extends WorkerEntrypoint<Env> {
  override async fetch(request: Request): Promise<Response> {
    const secret = this.env.D1_GATEWAY_SECRET;
    if (!secret || request.headers.get('x-d1-secret') !== secret || request.method !== 'POST') return new Response('not found', { status: 404 });
    const path = new URL(request.url).pathname;
    const body = (await request.json()) as { statements?: Array<{ sql: string; params?: unknown[] }>; sql?: string; params?: unknown[] };
    const prepare = (sql: string, params: unknown[] = []) => this.env.DB.prepare(sql).bind(...params);
    try {
      if (path === '/batch' && Array.isArray(body.statements)) {
        const results = await this.env.DB.batch(body.statements.map((st) => prepare(st.sql, st.params)));
        // D1's own time per statement (ms), so the API can see where a batch's time goes.
        return Response.json({ ok: true, ms: results.map((r) => r.meta?.duration ?? 0) });
      }
      if (path === '/query' && typeof body.sql === 'string') {
        const { results } = await prepare(body.sql, body.params).all();
        return Response.json({ rows: results });
      }
      return new Response('not found', { status: 404 });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // SQL-level failures (a CHECK, a RAISE, a syntax error) mean D1 ran the batch and rolled it
      // back. Everything else (network, overload, a reset) leaves the outcome unknown.
      const definite = /SQLITE_(?!BUSY|IOERR|FULL|NOMEM|INTERRUPT)/.test(message) || /constraint failed/i.test(message);
      return new Response(message, { status: definite ? 409 : 503 });
    }
  }
}

/**
 * The nightly database copy from the API container (reached through the intercept, plus the D1
 * gateway's secret): PUT /<name> with the gzipped SQLite file stores it in the private R2 bucket
 * wildcard-backups (deleted after 90 days by a lifecycle rule).
 */
export class BackupGateway extends WorkerEntrypoint<Env> {
  override async fetch(request: Request): Promise<Response> {
    const secret = this.env.D1_GATEWAY_SECRET;
    if (!secret || request.headers.get('x-d1-secret') !== secret || request.method !== 'PUT' || !this.env.BACKUPS) return new Response('not found', { status: 404 });
    const name = new URL(request.url).pathname.slice(1);
    if (!/^[0-9A-Za-z._-]{1,200}$/.test(name) || !request.body) return new Response('bad name', { status: 400 });
    const obj = await this.env.BACKUPS.put(`d1/${name}`, request.body, { httpMetadata: { contentType: 'application/gzip' } });
    return Response.json({ key: obj?.key, size: obj?.size });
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

const api = (env: Env) => env.API.getByName('api');

/**
 * Which per-IP cap a request counts against: the public catalog, the routes that send email to any
 * address, or everything else. Whop's webhooks come from Whop's shared IPs and are never capped.
 */
function limiterFor(path: string, method: string, env: Env): RateLimiter | undefined {
  if (path.startsWith('/webhooks/')) return undefined;
  if (method === 'POST' && (path === '/auth/email/start' || path === '/auth/password/reset/start')) return env.EMAIL_LIMIT;
  if (method === 'GET' && (path === '/packs' || path.startsWith('/packs/') || path === '/categories')) return env.CATALOG_LIMIT;
  if (method === 'OPTIONS') return undefined;
  return env.GENERAL_LIMIT;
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

/** Signed-out catalog answers are the same for every visitor from one region: shared for this long. */
const EDGE_CATALOG_SECONDS = 10;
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

async function cachedCatalog(request: Request, env: Env, key: Request, ctx: ExecutionContext): Promise<Response> {
  const cache = caches.default;
  const hit = await cache.match(key).catch(() => undefined);
  if (hit) {
    const res = new Response(hit.body, hit);
    res.headers.set('cache-control', 'no-store');
    res.headers.set('x-edge-cache', 'HIT');
    return res;
  }
  const res = await api(env).fetch(forApi(request, env));
  if (res.status !== 200) return res;
  const stored = new Response(res.clone().body, res);
  stored.headers.set('cache-control', `public, max-age=${EDGE_CATALOG_SECONDS}`);
  stored.headers.delete('set-cookie');
  ctx.waitUntil(cache.put(key, stored).catch(() => undefined));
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
    let path = url.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      // Malformed escapes: keep the raw path.
    }
    if (/^\/+internal(\/|$)/i.test(path)) {
      return Response.json({ error: { code: 'NOT_FOUND', message: 'Not found', details: {} } }, { status: 404 });
    }
    const mode = await currentMode(env);
    if (mode !== 'open' && !path.startsWith('/webhooks/') && path !== '/health' && path !== '/health/ready') {
      const write = request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS';
      if (mode === 'closed' ? request.method !== 'OPTIONS' : write) return maintenance(request, env);
    }
    const limiter = limiterFor(url.pathname, request.method, env);
    const ip = request.headers.get('cf-connecting-ip');
    if (limiter && ip) {
      // A failing limiter never blocks players.
      const { success } = await limiter.limit({ key: ip }).catch(() => ({ success: true }));
      if (!success) return tooMany(request, env);
    }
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
    try {
      await tick(env);
    } catch (err) {
      // The uptime alarm: the API itself can't email when it is the thing that's down.
      await notifyDown(env, err instanceof Error ? err.message : String(err));
      throw err;
    }
  },
} satisfies ExportedHandler<Env>;

/** Email ops that the API (or the site) is down, at most once every 30 minutes per Cloudflare location. */
async function notifyDown(env: Env, reason: string): Promise<void> {
  if (!env.RESEND_API_KEY || !env.ALERT_EMAIL || !env.EMAIL_FROM) return;
  const marker = new Request('https://api.ripwildcard.com/__alerts/down-notified');
  const cache = caches.default;
  if (await cache.match(marker)) return;
  await cache.put(marker, new Response('1', { headers: { 'cache-control': 'max-age=1800' } }));
  await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [env.ALERT_EMAIL],
      subject: `[Wildcard critical] DOWN: ${reason}`.slice(0, 200),
      text: `The 5-minute check failed: ${reason}\n\nCheck https://api.ripwildcard.com/health/ready and https://ripwildcard.com, then Workers Logs for wildcard-api. Never wrangler rollback the API; roll forward (TODO.md "Deploying").`,
    }),
  }).catch(() => undefined);
}

async function tick(env: Env): Promise<void> {
  const res = await api(env).fetch(new Request('https://api/health/ready', { headers: { 'x-origin-secret': env.ORIGIN_SECRET } }));
  if (!res.ok) throw new Error(`api health/ready answered ${res.status}`);
  await res.body?.cancel();
  const site = await fetch('https://ripwildcard.com/', { method: 'HEAD' }).catch((err: unknown) => err);
  if (!(site instanceof Response) || !site.ok) throw new Error(`ripwildcard.com answered ${site instanceof Response ? site.status : String(site)}`);
  if (env.JOB_SECRET) {
    // Answers at once; the container runs the tick in the background.
    const jobs = await api(env).fetch(
      new Request('https://api/internal/jobs/tick', { method: 'POST', headers: { 'x-origin-secret': env.ORIGIN_SECRET, 'x-job-secret': env.JOB_SECRET } }),
    );
    await jobs.body?.cancel();
    if (jobs.status !== 202) throw new Error(`jobs/tick answered ${jobs.status}`);
  }
}
