/**
 * Staging (STAGING.md): what it may run on, and that what it relaxes can't be switched on in
 * production. The sign-in tests go through the real route with the setting as server.ts reads it.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { hash as hashPassword } from '@node-rs/argon2';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, getUserCashBalance, type CoreContext } from '@rip/core';
import { buildApp } from '../src/app';
import { loadEnv, skipsEmailCode } from '../src/env';
import { fakePayments, headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { seedStagingAccounts, stagingLogins } from '../src/staging-accounts';
import { PASSTHROUGH } from '../deploy/src/passthrough';
import { testIdentity } from './identity-keys';

type Vars = Record<string, string>;
interface Deployment { name: string; vars: Vars; routes: Array<{ pattern: string }>; ratelimits: Array<{ namespace_id: string }> }
const config = JSON.parse(readFileSync(new URL('../deploy/wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '')) as Deployment & {
  env: { staging: Deployment & Record<string, unknown> };
};
const HOST = 'ep-staging-pooler.us-east-1.aws.neon.tech';
const secrets = { SESSION_SECRET: 's'.repeat(48), SEED_ENCRYPTION_KEY: randomBytes(32).toString('base64'), ORIGIN_SECRET: 'o'.repeat(40), WHOP_API_KEY: 'sandbox-key', WHOP_WEBHOOK_SECRET: 'ws_sandbox_secret' };
/** What the container gets: the committed vars, the two a person fills in, and secrets. */
const staging: Vars = { ...config.env.staging.vars, STAGING_DATABASE_HOST: HOST, WHOP_ACCOUNT_ID: 'biz_sandbox1', ...secrets, DATABASE_URL: `postgres://u:p@${HOST}/wildcard_staging?sslmode=require` };
const production: Vars = {
  ...config.vars,
  ...secrets,
  DATABASE_URL: 'postgres://u:p@ep-live-pooler.us-east-1.aws.neon.tech/rip?sslmode=require',
  RESEND_API_KEY: 're_live',
  APPLE_PRIVATE_KEY: 'key',
  JOB_SECRET: 'j'.repeat(40),
};

describe('the skipped sign-in code', () => {
  it('is on for the staging this repo deploys', () => {
    expect(skipsEmailCode(loadEnv(staging))).toBe(true);
    expect(skipsEmailCode(loadEnv({ ...staging, DISABLE_NEW_DEVICE_EMAIL_CODE: '' }))).toBe(false);
  });

  it.each(['true', '1', 'yes', 'TRUE'])('production starts and ignores DISABLE_NEW_DEVICE_EMAIL_CODE=%s', (flag) => {
    expect(skipsEmailCode(loadEnv({ ...production, DISABLE_NEW_DEVICE_EMAIL_CODE: flag }))).toBe(false);
  });

  it('needs every condition: one wrong setting in production is not enough', () => {
    const on = { DISABLE_NEW_DEVICE_EMAIL_CODE: 'true', ENVIRONMENT: 'staging', NODE_ENV: 'development', EMAIL_PROVIDER: 'console' } as const;
    expect(skipsEmailCode(on)).toBe(true);
    expect(skipsEmailCode({ ...on, ENVIRONMENT: 'production' })).toBe(false);
    expect(skipsEmailCode({ ...on, ENVIRONMENT: undefined })).toBe(false);
    expect(skipsEmailCode({ ...on, NODE_ENV: 'production' })).toBe(false);
    expect(skipsEmailCode({ ...on, EMAIL_PROVIDER: 'resend' })).toBe(false);
    // Calling production "staging" doesn't start at all.
    expect(() => loadEnv({ ...production, ENVIRONMENT: 'staging', DISABLE_NEW_DEVICE_EMAIL_CODE: 'true' })).toThrow('cannot run with NODE_ENV=production');
  });

  it('production is deployed as production, without the flag', () => {
    expect(config.vars).toMatchObject({ ENVIRONMENT: 'production', NODE_ENV: 'production', EMAIL_PROVIDER: 'resend' });
    expect(config.vars).not.toHaveProperty('DISABLE_NEW_DEVICE_EMAIL_CODE');
    expect(PASSTHROUGH).toEqual(expect.arrayContaining(['ENVIRONMENT', 'STAGING_DATABASE_HOST', 'DISABLE_NEW_DEVICE_EMAIL_CODE']));
  });
});

describe('what staging may run on', () => {
  it.each<[string, Vars, string]>([
    ["production's database", { DATABASE_URL: production.DATABASE_URL! }, 'needs a DATABASE_URL on STAGING_DATABASE_HOST'],
    ['a host slipped in as a parameter', { DATABASE_URL: `postgres://u:p@${HOST}/x?host=ep-live.neon.tech` }, 'needs a DATABASE_URL on STAGING_DATABASE_HOST'],
    ['no named database host', { STAGING_DATABASE_HOST: '' }, 'needs STAGING_DATABASE_HOST'],
    ['live Whop', { WHOP_ENV: 'production' }, 'needs WHOP_ENV=sandbox'],
    ["production's Whop business", { WHOP_ACCOUNT_ID: config.vars.WHOP_ACCOUNT_ID! }, "cannot use production's WHOP_ACCOUNT_ID"],
    ['real email', { EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_1', EMAIL_FROM: 'a@b.co' }, 'sends no email'],
    ['a Resend key', { RESEND_API_KEY: 're_1' }, 'sends no email'],
    ['alert emails', { ALERT_EMAIL: 'a@b.co' }, 'sends no email'],
  ])('not %s', (_, change, why) => {
    expect(() => loadEnv({ ...staging, ...change })).toThrow(why);
  });

  it("shares nothing of production's in its config", () => {
    const s = config.env.staging;
    expect(s.name).not.toBe(config.name);
    expect(s.routes.map((r) => r.pattern)).toEqual(['api-staging.ripwildcard.com']);
    for (const shared of ['kv_namespaces', 'send_email', 'services']) expect(s).not.toHaveProperty(shared);
    const live = config.ratelimits.map((r) => r.namespace_id);
    expect(s.ratelimits.filter((r) => live.includes(r.namespace_id))).toEqual([]);
    for (const key of ['APPLE_KEY_ID', 'GOOGLE_CLIENT_IDS', 'ALERT_EMAIL', 'DATABASE_URL']) expect(s.vars).not.toHaveProperty(key);
  });
});

describe('signing in', () => {
  const handle = createTestDb();
  const ctx: CoreContext = { db: handle.db, registry: buildRegistry({}), seedKey: randomBytes(32), alerts: { send() {} }, now: () => new Date() };
  const source = {
    STAGING_MEMBER_EMAIL: 'Member@staging.test',
    STAGING_MEMBER_PASSWORD: randomUUID(),
    STAGING_ADMIN_EMAIL: 'admin@staging.test',
    STAGING_ADMIN_PASSWORD: randomUUID(),
  };
  const logins = stagingLogins(source);
  const stagingEnv = loadEnv(staging);
  let ids: Awaited<ReturnType<typeof testIdentity>>;
  const codes: string[] = [];

  beforeAll(async () => {
    await truncateAll();
    await ensureSystemAccounts(handle.db);
    ids = await testIdentity();
    await seedStagingAccounts(ctx, stagingEnv, logins);
  });
  afterAll(() => handle.close());

  const appFor = (vars: Vars) =>
    buildApp({
      ctx,
      geo: headerGeoProvider,
      payments: fakePayments,
      email: { name: 'test', async sendLoginCode(to) { codes.push(to); }, async sendPasswordResetCode() {} },
      identity: ids.verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: false,
      skipEmailCode: skipsEmailCode(loadEnv(vars)),
      logger: false,
    });
  const start = async (vars: Vars, email: string, password: string) => {
    const app = await appFor(vars);
    try {
      const res = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password }, headers: { 'x-dev-region': 'US-NC' } });
      const body = res.json() as { ok?: boolean; token?: string; user?: { email: string } };
      const me = body.token ? await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${body.token}`, 'x-dev-region': 'US-NC' } }) : null;
      return { status: res.statusCode, body, me: me?.statusCode };
    } finally {
      await app.close();
    }
  };

  it('staging: the right password signs both accounts in, and no code is sent', async () => {
    codes.length = 0;
    for (const { email, password } of [logins.member, logins.admin]) {
      expect(await start(staging, email, password)).toMatchObject({ status: 200, me: 200, body: { user: { email } } });
    }
    expect(codes).toEqual([]);
  });

  it('staging: a wrong password or an unknown email signs nobody in, and both answer alike', async () => {
    for (const [email, password] of [[logins.member.email, 'not the password'], ['nobody@staging.test', 'not the password']] as const) {
      expect(await start(staging, email, password)).toEqual({ status: 200, body: { ok: true }, me: undefined });
    }
  });

  it('staging: a blocked account stays out', async () => {
    const email = 'blocked@staging.test';
    await handle.db.insert(schema.users).values({ email, passwordHash: await hashPassword('a good password'), blockedAt: new Date() });
    expect((await start(staging, email, 'a good password')).body).toMatchObject({ error: { code: 'ACCOUNT_BLOCKED' } });
  });

  it('production with the flag set: the right password still only sends a code', async () => {
    codes.length = 0;
    const { email, password } = logins.member;
    expect(await start({ ...production, DISABLE_NEW_DEVICE_EMAIL_CODE: 'true' }, email, password)).toEqual({ status: 200, body: { ok: true }, me: undefined });
    expect(codes).toEqual([email]);
  });

  it('seeding again changes the passwords, ends sessions and adds no money', async () => {
    const next = stagingLogins({ ...source, STAGING_MEMBER_PASSWORD: randomUUID() });
    await seedStagingAccounts(ctx, stagingEnv, next);
    const [member] = await handle.db.select().from(schema.users).where(eq(schema.users.email, 'member@staging.test'));
    const [admin] = await handle.db.select().from(schema.users).where(eq(schema.users.email, 'admin@staging.test'));
    expect([member!.role, admin!.role]).toEqual(['user', 'admin']);
    expect(await getUserCashBalance(handle.db, member!.id)).toBe(100_000n);
    const sessions = await handle.db.select().from(schema.sessions).where(eq(schema.sessions.userId, member!.id));
    expect(sessions.length > 0 && sessions.every((s) => s.revokedAt)).toBe(true);
    expect((await start(staging, member!.email, logins.member.password)).body).toEqual({ ok: true });
    expect((await start(staging, member!.email, next.member.password)).me).toBe(200);
  });

  it('accounts are made on staging only, from complete settings, and errors never show a password', async () => {
    await expect(seedStagingAccounts(ctx, loadEnv(production), logins)).rejects.toThrow('ENVIRONMENT=staging only');
    expect(() => stagingLogins({})).toThrow('STAGING_MEMBER_EMAIL');
    expect(() => stagingLogins({ ...source, STAGING_ADMIN_PASSWORD: 'short-secret' })).toThrow(/^STAGING_ADMIN_PASSWORD must be 16 to 128 characters$/);
    expect(() => stagingLogins({ ...source, STAGING_ADMIN_PASSWORD: source.STAGING_MEMBER_PASSWORD })).toThrow('must differ');
  });
});
