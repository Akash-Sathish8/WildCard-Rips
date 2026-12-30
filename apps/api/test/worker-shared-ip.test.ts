/**
 * A campus, an event or a phone carrier: many people signing in from one IP. The whole Worker
 * (deploy/src/index.ts) in front of the real API, with the email limit wrangler.jsonc sets.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts } from '@rip/core';
import { buildApp } from '../src/app';
import { cloudflareClientIp, cloudflareGeoProvider, fakePayments } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { EMAILS_PER_NETWORK_MINUTE } from '../src/signin-limits';
import { testIdentity } from './identity-keys';

vi.mock('cloudflare:workers', () => ({ DurableObject: class {} }));
vi.mock('cloudflare:email', () => ({ EmailMessage: class {} }));

const WEB = 'https://ripwildcard.com';
const ORIGIN_SECRET = 's'.repeat(40);
const PASSWORD = 'correct horse battery';
const wrangler = readFileSync(new URL('../deploy/wrangler.jsonc', import.meta.url), 'utf8');
const EDGE_EMAILS_A_MINUTE = Number(/"EMAIL_LIMIT",[^\n]*"limit": (\d+), "period": 60/.exec(wrangler)![1]);

/** The fewest people on one IP who must get in within a minute (a dorm, a campus). */
const CROWD = 30;

const handle = createTestDb();
let app: FastifyInstance;
let worker: { fetch(request: Request, env: unknown, ctx: unknown): Promise<Response> };

/** Cloudflare's rate limiter: so many a minute per key. `minute` moves by hand. */
let minute = 0;
const limiter = (limit: number) => {
  const seen = new Map<string, number>();
  return {
    async limit({ key }: { key: string }) {
      const k = `${minute}|${key}`;
      seen.set(k, (seen.get(k) ?? 0) + 1);
      return { success: seen.get(k)! <= limit };
    },
  };
};
const env = {
  ORIGIN_SECRET,
  WEB_ORIGINS: WEB,
  EMAIL_LIMIT: limiter(EDGE_EMAILS_A_MINUTE),
  CATALOG_LIMIT: limiter(1500),
  GENERAL_LIMIT: limiter(5000),
  API: {
    idFromName: (name: string) => name,
    get: () => ({
      async fetch(req: Request) {
        const res = await app.inject({ method: req.method as 'POST', url: new URL(req.url).pathname, headers: Object.fromEntries(req.headers), payload: await req.text() });
        return new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json', ...(res.headers['retry-after'] ? { 'retry-after': String(res.headers['retry-after']) } : {}) } });
      },
    }),
  },
};

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  app = await buildApp({
    ctx: { db: handle.db, registry: buildRegistry({}), seedKey: randomBytes(32), alerts: { send() {} }, now: () => new Date() },
    geo: cloudflareGeoProvider(ORIGIN_SECRET),
    originSecret: ORIGIN_SECRET,
    clientIp: cloudflareClientIp,
    payments: fakePayments,
    email: { name: 'test', async sendLoginCode() {} },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    logger: false,
  });
  // A variable, so this project's type check doesn't need the Workers runtime's types.
  const entry = '../deploy/src/index.ts';
  worker = ((await import(entry)) as { default: typeof worker }).default;
});
afterAll(async () => {
  vi.useRealTimers();
  await app.close();
  await handle.close();
});

function post(ip: string, path: string, body: object): Promise<Response> {
  const request = new Request(`https://api.ripwildcard.com${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: WEB, 'cf-connecting-ip': ip }, body: JSON.stringify(body) });
  return worker.fetch(Object.assign(request, { cf: { country: 'US', regionCode: 'NC' } }), env, { waitUntil() {} });
}
const start = (ip: string, email: string) => post(ip, '/auth/email/start', { email, password: PASSWORD });
/** Email and password, then the code: signed in, or the status that stopped it. */
async function signIn(ip: string): Promise<number> {
  const email = `${randomUUID()}@test.local`;
  const started = await start(ip, email);
  if (started.status !== 200) return started.status;
  const { devCode } = (await started.json()) as { devCode: string };
  return (await post(ip, '/auth/email/verify', { email, code: devCode })).status;
}

it('everyone up to the limit gets in within a minute; the next is asked to wait, alone, and gets in after it', async () => {
  // The API's own limit answers first, in words a player can use; the Worker's sits above it.
  expect(EDGE_EMAILS_A_MINUTE).toBeGreaterThan(EMAILS_PER_NETWORK_MINUTE);
  expect(EMAILS_PER_NETWORK_MINUTE).toBeGreaterThanOrEqual(CROWD);
  const campus = '198.51.100.7';
  const crowd = await Promise.all(Array.from({ length: EMAILS_PER_NETWORK_MINUTE }, () => signIn(campus)));
  expect(crowd).toEqual(crowd.map(() => 200));
  // Entering a code isn't counted with the emails, or half the crowd would have been stopped.
  expect(await handle.db.select().from(schema.sessions)).toHaveLength(EMAILS_PER_NETWORK_MINUTE);

  const next = await start(campus, `${randomUUID()}@test.local`);
  expect(next.status).toBe(429);
  const { error } = (await next.json()) as { error: { code: string; message: string; details: { retryAfterSeconds: number } } };
  expect(error).toMatchObject({ code: 'RATE_LIMITED', message: expect.stringMatching(/Try again in a minute, or try Apple or Google\.$/) });
  expect(error.details.retryAfterSeconds).toBeLessThanOrEqual(60);
  expect(next.headers.get('retry-after')).toBe(String(error.details.retryAfterSeconds));
  // No code went out.
  expect(await handle.db.select().from(schema.emailLoginCodes)).toHaveLength(EMAILS_PER_NETWORK_MINUTE);

  expect(await signIn('203.0.113.20')).toBe(200);
  minute++;
  // The API counts on the real clock.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 61_000 });
  expect(await signIn(campus)).toBe(200);
});
