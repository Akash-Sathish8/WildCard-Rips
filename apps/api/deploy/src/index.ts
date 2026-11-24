/**
 * api.ripwildcard.com: a Worker in front of one Cloudflare Container running the API image
 * (the repo's Dockerfile). Every request goes through here, so the Worker is the only way in:
 *
 * - It sets the visitor's IP and location from Cloudflare (request.cf), dropping anything the
 *   client sent under those names, and adds the origin secret the API checks. The API's
 *   GEOIP_PROVIDER=cloudflare code reads these headers unchanged.
 * - One named instance ("api"): rate limits live in the API's memory, so there must be one.
 *   A new deploy replaces its container (the cron alone would keep the old one running forever).
 * - A cron pings /health/ready every 5 minutes, keeping the container warm and the database checked,
 *   then calls /internal/jobs/tick (with JOB_SECRET) for scheduled jobs: the daily reprice and
 *   putting EV-guard-paused packs back on sale. /internal/* is never reachable from the internet.
 */
import { DurableObject } from 'cloudflare:workers';

/** Settings passed from the Worker's vars and secrets into the container's environment. */
const PASSTHROUGH = [
  'NODE_ENV',
  'DATABASE_URL',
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
  'NMI_GATEWAY_URL',
  'NMI_SECURITY_KEY',
  'NMI_TOKENIZATION_KEY',
  'NMI_WEBHOOK_SIGNING_KEY',
  'COINFLOW_ENV',
  'COINFLOW_API_KEY',
  'COINFLOW_MERCHANT_ID',
  'COINFLOW_WEBHOOK_KEY',
  'COINFLOW_RETURN_URL',
  'COINFLOW_RETURN_URL_WEB',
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
  // USDC on Solana into the Altitude account (apps/api/src/usdc.ts). USDC_MINT is deliberately not
  // passed: production always uses Circle's USDC.
  'USDC_DEPOSITS',
  'USDC_PAYOUTS',
  'USDC_RECEIVE_ADDRESS',
  'USDC_DISPLAY',
  'USDC_IGNORE_SENDERS',
  'SOLANA_RPC_URL',
] as const;

type Env = { API: DurableObjectNamespace<ApiContainer>; ORIGIN_SECRET: string; INSTANCE_TYPE?: string; CF_VERSION_METADATA?: WorkerVersionMetadata } & Partial<
  Record<(typeof PASSTHROUGH)[number], string>
>;

const PORT = 4000;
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
    }
    this.versionChecked = true;
  }

  private async ensureRunning(): Promise<void> {
    const container = this.ctx.container!;
    await this.replaceIfStale(container);
    if (!container.running) {
      const env: Record<string, string> = { API_PORT: String(PORT), API_HOST: '0.0.0.0' };
      for (const key of PASSTHROUGH) {
        const value = this.env[key];
        if (value) env[key] = value;
      }
      container.start({
        image: container.images.base,
        instance: this.env.INSTANCE_TYPE ?? 'standard-1',
        // The API calls Neon, Resend, NMI or Coinflow, Apple and Google.
        enableInternet: true,
        env,
      });
      if (this.env.CF_VERSION_METADATA?.id) await this.ctx.storage.put('startedByVersion', this.env.CF_VERSION_METADATA.id);
    }
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    // Migrations run before the server listens, so allow up to a minute on a cold start.
    const port = container.getTcpPort(PORT);
    let lastError: unknown;
    for (let attempt = 0; attempt < 300; attempt++) {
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

const api = (env: Env) => env.API.getByName('api');

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Scheduled-job routes are for the cron below only.
    if (new URL(request.url).pathname.startsWith('/internal/')) {
      return Response.json({ error: { code: 'NOT_FOUND', message: 'Not found', details: {} } }, { status: 404 });
    }
    try {
      return await api(env).fetch(forApi(request, env));
    } catch (err) {
      console.error('api unavailable', err);
      return Response.json({ error: { code: 'BUSY', message: 'Busy right now. Try again in a moment.', details: {} } }, { status: 503 });
    }
  },

  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    const res = await api(env).fetch(new Request('https://api/health/ready', { headers: { 'x-origin-secret': env.ORIGIN_SECRET } }));
    if (!res.ok) throw new Error(`health/ready answered ${res.status}`);
    if (env.JOB_SECRET) {
      // Answers at once; the container runs the tick in the background.
      const tick = await api(env).fetch(
        new Request('https://api/internal/jobs/tick', { method: 'POST', headers: { 'x-origin-secret': env.ORIGIN_SECRET, 'x-job-secret': env.JOB_SECRET } }),
      );
      await tick.body?.cancel();
      if (tick.status !== 202) throw new Error(`jobs/tick answered ${tick.status}`);
    }
  },
} satisfies ExportedHandler<Env>;
