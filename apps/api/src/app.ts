import { timingSafeEqual } from 'node:crypto';
import Fastify, { LogController, type FastifyInstance, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { hasZodFastifySchemaValidationErrors, serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { DomainError, dbErrorCode, isDomainError, type CoreContext, type PaymentsProvider } from '@rip/core';
import { bearerToken, sessionForToken, type SignupPolicy, type UserRow } from './auth';
import { assertSameOrigin, cookieToken, setSessionCookie, type WebSessionConfig } from './web-session';
import { SigninUnavailable, type AppleTokenClient, type IdentityVerifier } from './identity';
import type { PayoutsProvider } from './payouts';
import type { KycProvider } from './kyc';
import { ORIGIN_SECRET_HEADER, cameThroughCloudflare, type EmailSender, type GeoProvider } from './providers';
import { rateLimitIp } from '../deploy/src/network';
import { LIMIT_KEYS } from './signin-limits';
import { recordLaneCompletion } from './jobs';
import { registerRoutes, type RouteHooks } from './routes';
import { WhopError } from './whop';

export interface AppDeps {
  /** Image tag baked into a PR preview. Lets the readiness check distinguish an earlier container. */
  previewBuild?: string;
  releaseSha?: string;
  ctx: CoreContext;
  geo: GeoProvider;
  payments: PaymentsProvider;
  /**
   * Every configured processor (current and earlier). Each webhook uses its own, so payments for
   * deposits made before a PAYMENTS_PROVIDER switch are still credited or refunded.
   */
  paymentProviders?: PaymentsProvider[];
  email: EmailSender;
  /** Checks Sign in with Apple / Google ID tokens. */
  identity: IdentityVerifier;
  /** Apple token exchange and revocation. Null until the Sign in with Apple key is configured. */
  appleTokens?: AppleTokenClient | null;
  /** The web's Sign in with Apple Services ID (APPLE_WEB_CLIENT_ID), if Apple is offered on the web. */
  appleWebClientId?: string;
  sessionSecret: string;
  /**
   * Return login codes in the response (console email, non-production). `{ secret }`: only to a
   * request carrying it as X-Ops-Secret (a deployed test copy, which anyone can reach).
   */
  exposeDevCodes: boolean | { secret: string };
  /** Staging only (env.ts skipsEmailCode): an account's right password signs in without the emailed code. */
  skipEmailCode?: boolean;
  /** Whop's webhook signing secrets (`ws_…`). Empty: /webhooks/whop answers 404. */
  whopWebhookSecrets?: string[];
  /** Our Whop business (WHOP_ACCOUNT_ID). A payment, refund or dispute Whop reports on any other account (a player's sub-account) never moves a balance. */
  whopAccountId?: string;
  /** Cash withdrawals switched on (WITHDRAWALS_ENABLED). Default off. */
  withdrawalsEnabled?: boolean;
  /** Players can link a bank with Plaid (PAYOUT_LINKING). Default off. */
  payoutLinking?: boolean;
  /** Payout accounts and payouts for withdrawals. Defaults to the fake provider. */
  payouts?: PayoutsProvider;
  /** The ID check before the first withdrawal (KYC_PROVIDER). Defaults to the fake provider. */
  kyc?: KycProvider;
  /** Behind Cloudflare: refuse requests that didn't come through it (they lack this secret). */
  originSecret?: string;
  /** The visitor's IP, for rate limits and session records. Defaults to the socket address. */
  clientIp?: (req: FastifyRequest) => string;
  /** Replaces every per-network sign-in limit (signin-limits.ts). For tests and load tests. */
  emailAuthPerIp?: number;
  /** How long GET /wallet waits for Whop before answering from our database (default 1,000 ms). */
  walletProviderWaitMs?: number;
  /** App Review's account: signs in with this fixed code instead of an emailed one. */
  reviewAccount?: { email: string; code: string } | null;
  /** The web app: its origins (CORS + CSRF) and whether session cookies are Secure. Default: none allowed. */
  web?: WebSessionConfig;
  /** Who may create an account (invite-only launch). Default: anyone. */
  signup?: SignupPolicy;
  /** Development only: allow the X-Dev-Region header through CORS. */
  devRegionHeader?: boolean;
  logger?: boolean;
  /** pino level ('info' logs a line per request; production uses 'warn': errors and slow requests). */
  logLevel?: string;
  /** Per-request counters for the once-a-minute metrics line. */
  metrics?: { record(status: number, ms: number): void };
  /** Scheduled jobs (POST /internal/jobs/tick with X-Job-Secret). Absent: the route doesn't exist. */
  /**
   * `tick`: the jobs nothing may hold up (the money watches, the ledger check). `lanes`: jobs that
   * can be slow (payout retries), each run beside the tick and never in its way.
   * `after`: a lane that waits for the tick and the other lanes, while later ticks can start.
   */
  jobs?: { secret: string; tick: () => Promise<unknown>; lanes?: Record<string, () => Promise<unknown>>; after?: { name: string; run: () => Promise<unknown> } };
  /**
   * The ops commands over HTTP (OPS_SECRET): `run` returns what the command printed. `actor` is the
   * admin the secret acts as, the only one `run` audits its changes under.
   */
  ops?: { secret: string; actor: string; run: (command: string, args: string[], files: Record<string, string>) => Promise<{ ok: boolean; output: string; error?: string }> };
}

declare module 'fastify' {
  interface FastifyRequest {
    user: UserRow | null;
    /** When the current session was opened (sign-in time). Null when signed out. */
    signedInAt: Date | null;
    /** The browser's session token, when this request extended its session: the cookie is sent again. */
    renewedCookie: string | null;
    rawBody?: string;
  }
}

export function errorBody(code: string, message: string, details?: Record<string, unknown>) {
  return { error: { code, message, details: details ?? {} } };
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      deps.logger === false
        ? false
        : {
            level: deps.logLevel ?? 'info',
            redact: [
              'req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]',
              `req.headers["${ORIGIN_SECRET_HEADER}"]`, 'req.headers["x-ops-secret"]', 'req.headers["x-job-secret"]',
            ],
          },
    // One line per request is a lot under load; the hook below logs only failures and slow requests.
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 64 * 1024,
    // No automatic HEAD twin of every GET: a HEAD /packs/:id built and serialized the whole page,
    // past the edge cache, only to drop the body. Nothing of ours sends HEAD to the API.
    exposeHeadRoutes: false,
  }).withTypeProvider<ZodTypeProvider>();

  app.addHook('onResponse', async (req, reply) => {
    const ms = reply.elapsedTime;
    deps.metrics?.record(reply.statusCode, ms);
    if (reply.statusCode >= 500 || ms > 1000) {
      req.log.warn({ method: req.method, path: req.url.split('?')[0], status: reply.statusCode, ms: Math.round(ms) }, reply.statusCode >= 500 ? 'request failed' : 'slow request');
    } else {
      req.log.info({ method: req.method, path: req.url.split('?')[0], status: reply.statusCode, ms: Math.round(ms) }, 'request');
    }
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Accept an empty body on JSON POSTs (iOS sends Content-Type on bodiless requests),
  // and keep the raw text for webhook signature checks.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const text = typeof body === 'string' ? body : body.toString('utf8');
    (req as FastifyRequest).rawBody = text;
    if (text.trim() === '') return done(null, {});
    try {
      done(null, JSON.parse(text));
    } catch {
      done(new DomainError('VALIDATION', 'Request body is not valid JSON'), undefined);
    }
  });

  // Only JSON bodies. Fastify's default text/plain parser would let a plain cross-site form post through.
  app.removeContentTypeParser('text/plain');

  const web: WebSessionConfig = deps.web ?? { secure: true, origins: [] };
  // The web app on its own origin (ripwildcard.com) calls the API with the session cookie.
  // Registered before the auth hooks, so refusals carry CORS headers and the app can read them.
  await app.register(cors, {
    origin: (origin, cb) => cb(null, origin !== undefined && web.origins.includes(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['content-type', 'idempotency-key', 'x-rip-client', ...(deps.devRegionHeader ? ['x-dev-region'] : [])],
    maxAge: 600,
  });

  app.decorateRequest('user', null);
  app.decorateRequest('signedInAt', null);
  app.decorateRequest('renewedCookie', null);
  if (deps.originSecret) {
    const secret = deps.originSecret;
    app.addHook('onRequest', async (req) => {
      // The host's health checks call the container directly.
      const path = req.url.split('?')[0];
      if (path === '/health' || path === '/health/ready') return;
      if (!cameThroughCloudflare(req, secret)) throw new DomainError('FORBIDDEN', 'Not available at this address');
    });
  }
  app.addHook('onRequest', async (req) => {
    // iOS: Bearer token. Web: the httpOnly session cookie, which the browser attaches by itself,
    // so cookie-authenticated writes must also prove they come from our own origin.
    let token = bearerToken(req);
    const fromCookie = !token;
    if (!token) {
      token = cookieToken(req, web);
      if (token) assertSameOrigin(req, web);
    }
    const session = token ? await sessionForToken(deps.ctx.db, token, deps.ctx.now()) : null;
    req.user = session?.user ?? null;
    req.signedInAt = session?.signedInAt ?? null;
    req.renewedCookie = fromCookie && session?.renewed ? token : null;
  });
  app.addHook('onSend', async (req, reply) => {
    // An extended session's cookie lasts as long again, unless the route set or cleared it (sign-in, logout).
    if (req.renewedCookie && !reply.hasHeader('set-cookie')) setSessionCookie(reply, web, req.renewedCookie);
    reply.header('x-content-type-options', 'nosniff');
    // Every response is per user or changes often; nothing should sit in a shared cache.
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
  });

  // Sign-in codes that can't be sent lock new and signed-out players out: ops hear it, at most every 15 minutes.
  let emailDownToldAt = Number.NEGATIVE_INFINITY;
  const emailDown = (err: unknown, path: string | null) => {
    const t = deps.ctx.now().getTime();
    if (t - emailDownToldAt < 15 * 60_000) return;
    emailDownToldAt = t;
    void Promise.resolve(
      deps.ctx.alerts.send({
        severity: 'critical',
        code: 'EMAIL_UNAVAILABLE',
        message: `A sign-in email couldn't be sent: ${(err as Error).message.slice(0, 200)}. Players can't get codes until Resend takes them.`,
        data: { path },
      }),
    ).catch(() => undefined);
  };
  // Apple or Google sign-in broken on their side or by our key: ops hear each kind at most every `everyMs`.
  const signinToldAt = new Map<string, number>();
  const signinProblem: RouteHooks['signinProblem'] = ({ code, provider, reason, message, everyMs }) => {
    const t = deps.ctx.now().getTime();
    const kind = `${code} ${provider} ${reason ?? ''}`;
    if (t - (signinToldAt.get(kind) ?? Number.NEGATIVE_INFINITY) < everyMs) return;
    signinToldAt.set(kind, t);
    void (async () => deps.ctx.alerts.send({ severity: 'warning', code, message, data: { provider, reason } }))().catch(() => undefined);
  };
  app.setErrorHandler((err, req, reply) => {
    // A refusal that says how long says the same in the header.
    if (isDomainError(err, 'RATE_LIMITED') && err.details?.retryAfterSeconds) reply.header('retry-after', String(err.details.retryAfterSeconds));
    if (isDomainError(err)) return reply.status(err.httpStatus).send(errorBody(err.code, err.message, err.details));
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.status(400).send(
        errorBody('VALIDATION', invalidMessage(err.validation.map((v) => v.instancePath)), {
          issues: err.validation.map((v) => ({ path: v.instancePath, message: v.message })),
        }),
      );
    }
    // Too many transactions waiting, a row lock or statement that timed out, or the database
    // refusing connections: busy, not broken. Nothing was committed.
    const dbCode = dbErrorCode(err);
    const reason =
      dbCode === 'DB_BUSY' ? 'queue' : dbCode === '55P03' ? 'lock_timeout' : dbCode === '57014' ? 'statement_timeout' : dbCode === 'DB_UNAVAILABLE' || dbCode === '53300' || dbCode === '57P01' || dbCode === '57P02' || dbCode === '57P03' || dbCode === '08006' || dbCode === '08001' ? 'unavailable' : null;
    if (reason) {
      req.log.warn({ dbCode, message: (err as Error).message }, 'database busy');
      return reply.status(503).send(errorBody('BUSY', 'Busy right now. Try again in a moment.', { reason }));
    }
    // Whop asking us to slow down (600 calls a minute per operation, for the whole business):
    // busy for a moment, like the database, not "Something went wrong". whopClient told ops.
    if (err instanceof WhopError && err.status === 429) {
      req.log.warn({ message: err.message }, 'Whop rate limit');
      return reply.status(503).header('retry-after', '5').send(errorBody('BUSY', 'Busy right now. Try again in a moment.', { reason: 'provider' }));
    }
    if ((err as { code?: string }).code === 'EMAIL_UNAVAILABLE') {
      req.log.error({ message: (err as Error).message }, 'email provider unavailable');
      emailDown(err, req.routeOptions.url ?? null);
      return reply.status(503).send(errorBody('EMAIL_UNAVAILABLE', "We couldn't send the email just now. Try again in a minute."));
    }
    if (err instanceof SigninUnavailable) {
      req.log.error({ provider: err.provider, message: err.message }, 'sign-in provider unavailable');
      signinProblem({
        code: err.code,
        provider: err.provider,
        message: `${err.provider}'s signing keys couldn't be read: ${err.message}. Players can't sign in with ${err.provider} until they can.`,
        everyMs: 15 * 60_000,
      });
      return reply.status(503).send(errorBody(err.code, `${err.provider} sign-in isn't answering. Try again in a minute, or use your email.`));
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      const code = status === 401 ? 'UNAUTHENTICATED' : status === 404 ? 'NOT_FOUND' : status === 429 ? 'RATE_LIMITED' : 'VALIDATION';
      return reply.status(status).send(errorBody(code, (err as Error).message));
    }
    req.log.error(err);
    return reply.status(500).send(errorBody('INTERNAL', 'Something went wrong'));
  });

  app.setNotFoundHandler((req, reply) => reply.status(404).send(errorBody('NOT_FOUND', `No route for ${req.method} ${req.url}`)));

  // Per-route limits only (routes opt in with `config.rateLimit`), answered in the contract's envelope.
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => new DomainError('RATE_LIMITED', 'Too many tries. Try again later.'),
  });

  if (deps.jobs) {
    const jobs = deps.jobs;
    const expected = Buffer.from(jobs.secret);
    // The tick, and each lane beside it, run one at a time each and apart from each other: a lane
    // that is slow or stuck (payout retries against a struggling provider) never makes the cron's
    // next call skip the others. Before, one serial tick held every job behind its slowest part.
    const laneState = (name: string, run: () => Promise<unknown>) => ({ name, run, pending: null as Promise<unknown> | null, startedAt: null as number | null });
    const primary = Object.entries({ tick: jobs.tick, ...jobs.lanes }).map(([name, run]) => laneState(name, run));
    const after = jobs.after && laneState(jobs.after.name, jobs.after.run);
    const lanes = after ? [...primary, after] : primary;
    // The API Worker's cron calls this; the Worker refuses /internal/* from the internet, and the
    // secret proves the caller. It answers at once and runs the tick in the background.
    app.post('/internal/jobs/tick', async (req, reply) => {
      const given = Buffer.from(String(req.headers['x-job-secret'] ?? ''));
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        return reply.status(404).send(errorBody('NOT_FOUND', `No route for ${req.method} ${req.url}`));
      }
      const started: string[] = [];
      const stuck: string[] = [];
      for (const lane of lanes) {
        if (lane.pending) {
          // A lane that never ends would stop its jobs while each cron call got "already running".
          // Past 15 minutes, say so: the Worker emails ops. The other lanes are still started.
          if (lane.startedAt !== null) {
            const minutes = Math.floor((Date.now() - lane.startedAt) / 60_000);
            if (minutes >= 15) stuck.push(lane.name === 'tick' ? `The jobs tick has been running for ${minutes} minutes` : `The jobs tick's ${lane.name} has been running for ${minutes} minutes`);
          }
          continue;
        }
        const preceding = lane === after ? primary.map((job) => job.pending) : null;
        let startedAt = deps.ctx.now();
        started.push(lane.name);
        lane.pending = Promise.resolve()
          .then(async () => {
            if (preceding) {
              await Promise.allSettled(preceding);
              startedAt = deps.ctx.now();
            }
            lane.startedAt = Date.now();
            return lane.run();
          })
          .finally(() => {
            lane.pending = null;
            lane.startedAt = null;
          });
        void lane.pending
          .then(
            () => recordLaneCompletion(deps.ctx, lane.name, startedAt),
            (err: unknown) => req.log.error({ err, lane: lane.name }, 'job tick failed'),
          )
          .catch((err: unknown) => req.log.error({ err, lane: lane.name }, 'could not record job completion'));
      }
      if (stuck.length > 0) return reply.status(503).send(errorBody('BUSY', stuck.join('; ')));
      if (started.length === 0) return reply.status(202).send({ started: false, reason: 'a tick is already running' });
      return reply.status(202).send({ started: true, lanes: started });
    });
  }

  if (deps.ops) {
    const ops = deps.ops;
    const expected = Buffer.from(ops.secret);
    const opsActor = ops.actor.trim().toLowerCase();
    let busy = false;
    // `pnpm ops` from a laptop (see src/scripts/ops.ts): the commands run here, next to the database
    // and its settings. A wrong secret looks like no route. One command at a time per container.
    // Per caller (the visitor's address the Worker passes on), not per socket: every request reaches
    // the container from the Worker, so one shared bucket let anyone sending 30 bad requests a
    // minute lock ops out, kill switches included.
    const opsCaller = deps.clientIp ?? ((req: FastifyRequest) => req.ip);
    // Files come in the body: the store check's price feed passed the app's 64 KB on 2026-12-24 and was refused.
    app.post('/ops/run', { bodyLimit: 1024 * 1024, config: { rateLimit: { max: 30, timeWindow: '1 minute', cache: LIMIT_KEYS, keyGenerator: (req: FastifyRequest) => `ops|${rateLimitIp(opsCaller(req))}` } } }, async (req, reply) => {
      const given = Buffer.from(String(req.headers['x-ops-secret'] ?? ''));
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        return reply.status(404).send(errorBody('NOT_FOUND', `No route for ${req.method} ${req.url}`));
      }
      // The kill switches go ahead: both are one short transaction.
      const waits = !['pack:pause', 'flag:set'].includes(String((req.body as { command?: unknown } | undefined)?.command));
      if (busy && waits) return reply.status(409).send({ ok: false, output: '', error: 'another ops command is running' });
      const body = req.body as { command?: unknown; args?: unknown; files?: unknown; actor?: unknown };
      if (typeof body?.command !== 'string' || !Array.isArray(body.args) || !body.args.every((a) => typeof a === 'string')) {
        return reply.status(400).send(errorBody('VALIDATION', 'command and args are required'));
      }
      if (
        body.files !== undefined &&
        (typeof body.files !== 'object' ||
          body.files === null ||
          Array.isArray(body.files) ||
          !Object.values(body.files as Record<string, unknown>).every((v) => typeof v === 'string'))
      ) {
        return reply.status(400).send(errorBody('VALIDATION', 'files must be a map of filename to text'));
      }
      // The secret is shared, so it proves one identity: the admin this API was started with. A
      // request naming anyone else is refused, not run under a name the caller chose (the audit log
      // said whichever admin the body named). Older clients that send the same name still work.
      if (body.actor !== undefined && body.actor !== null && (typeof body.actor !== 'string' || body.actor.trim().toLowerCase() !== opsActor)) {
        req.log.warn({ command: body.command }, 'ops command refused: named another actor');
        return reply.status(403).send({ ok: false, output: '', error: `this ops secret acts as ${opsActor}: leave "actor" out (OPS_ACTOR_EMAIL is set on the API, not by the caller)` });
      }
      if (waits) busy = true;
      try {
        const r = await ops.run(body.command, body.args as string[], (body.files ?? {}) as Record<string, string>);
        req.log.info({ command: body.command, ok: r.ok, actor: opsActor }, 'ops command');
        return r;
      } finally {
        if (waits) busy = false;
      }
    });
  }

  await registerRoutes(app, deps, { emailDown, signinProblem });
  return app;
}

/** Plain names for the fields a person types, so a refusal says which one (12 Dec 2026 user test, chaos-12). */
const FIELD_NAMES: Record<string, string> = {
  line1: 'street address',
  line2: 'apartment or suite',
  city: 'city',
  region: 'state',
  postalCode: 'ZIP code',
  recipientName: 'name',
  legalFirstName: 'first name',
  legalLastName: 'last name',
  dateOfBirth: 'birthday',
  email: 'email',
  password: 'password',
  displayName: 'display name',
  username: 'username',
};

/** "Check the city." for the first field a person typed that was refused; else the old words. */
export function invalidMessage(paths: string[]): string {
  for (const p of paths) {
    const name = FIELD_NAMES[p.split('/').pop() ?? ''];
    if (name) return `Check the ${name}.`;
  }
  return 'Request is invalid';
}
