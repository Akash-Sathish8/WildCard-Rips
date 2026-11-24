import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, type Alert, type CoreContext } from '@rip/core';
import { buildApp, type AppDeps } from '../src/app';
import { loadEnv } from '../src/env';
import { coinflowKycUpdate, fakeKyc, kycProviderFor, manualKyc, type IdentityInfo, type KycProvider } from '../src/kyc';
import { manualPayouts } from '../src/manual-payouts';
import { fakePayments, headerGeoProvider } from '../src/providers';
import { cardholder } from '../src/routes';
import { buildRegistry } from '../src/registry';
import type { CoinflowConfig } from '../src/coinflow';
import { testIdentity } from './identity-keys';

// The ID check is its own provider (KYC_PROVIDER), apart from payouts; the first deposit collects
// the legal name, birthday and home address.

const handle = createTestDb();
const alerts: Alert[] = [];
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({ FRAGRANCE_BATCH_VERIFIER: 'fixture' }),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a) },
  now: () => new Date('2026-11-21T15:00:00.000Z'),
};
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';
const DETAILS = { legalFirstName: 'Ada', legalLastName: 'Lovelace', dateOfBirth: '1990-04-12' };
const HOME = { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' };

/** Coinflow's KYC endpoints, answered locally: SSN 0000 needs the hosted ID page, anything else passes. */
const coinflowCalls: { method: string; url: string; body: unknown }[] = [];
const coinflowFetch = (async (url: string, init: RequestInit = {}) => {
  const body = init.body ? JSON.parse(init.body as string) : undefined;
  coinflowCalls.push({ method: init.method ?? 'GET', url, body });
  if (url.endsWith('/withdraw/kyc')) {
    const ssn = (body as { info: { ssn: string } }).info.ssn;
    return ssn === '0000'
      ? new Response(JSON.stringify({ verification: { status: 'pending' }, verificationLink: 'https://verify.coinflow/abc' }), { status: 451 })
      : new Response(JSON.stringify({ verification: { status: 'approved' } }), { status: 200 });
  }
  return new Response(JSON.stringify({ withdrawer: { verification: { status: 'pending' } } }), { status: 200 });
}) as typeof fetch;
const coinflowCfg: CoinflowConfig = {
  env: 'sandbox',
  apiKey: 'cf_test_key',
  merchantId: 'wildcard',
  returnUrls: { app: 'wildcardrips://coinflow/return', web: 'https://app.example.com/wallet/return' },
  fetch: coinflowFetch,
};

const apps: FastifyInstance[] = [];
async function appWith(kyc: KycProvider | undefined, extra: Partial<AppDeps> = {}): Promise<FastifyInstance> {
  const app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: fakePayments,
    withdrawalsEnabled: true,
    payouts: manualPayouts({ supportEmail: 'support@test.local' }),
    kyc,
    email: { name: 'test', async sendLoginCode() {} },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    logger: false,
    ...extra,
  });
  apps.push(app);
  return app;
}

let app: FastifyInstance;

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.blockedRegions).values({ code: 'US-WA' });
  app = await appWith(undefined);
});

afterAll(async () => {
  for (const a of apps) await a.close();
  await handle.close();
});

/** A new account through today's sign-up: state and Terms only. */
async function signUp(on: FastifyInstance = app) {
  const email = `${randomUUID()}@test.local`;
  const start = await on.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: REGION });
  const verify = await on.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION });
  const token: string = verify.json().token;
  const headers = { authorization: `Bearer ${token}`, ...REGION };
  expect((await on.inject({ method: 'PUT', url: '/me/eligibility', headers, payload: { region: 'NC', acceptTerms: true } })).statusCode).toBe(200);
  const userId: string = (await on.inject({ method: 'GET', url: '/me', headers })).json().user.id;
  return { headers, userId };
}

async function addDetails(on: FastifyInstance, headers: Record<string, string>) {
  expect((await on.inject({ method: 'PUT', url: '/me/profile', headers, payload: DETAILS })).statusCode).toBe(200);
  expect((await on.inject({ method: 'PUT', url: '/me/address', headers, payload: HOME })).statusCode).toBe(200);
}

const deposit = (on: FastifyInstance, headers: Record<string, string>, extra: Record<string, string> = {}) =>
  on.inject({ method: 'POST', url: '/wallet/deposit', headers: { ...headers, 'idempotency-key': `dep-${randomUUID()}`, ...extra }, payload: { amountCents: '2500' } });
const depositRows = (userId: string) => handle.db.select().from(schema.deposits).where(eq(schema.deposits.userId, userId));
const kycOf = async (userId: string) => (await handle.db.select({ k: schema.users.kycStatus }).from(schema.users).where(eq(schema.users.id, userId)))[0]!.k;

describe('First deposit collects the legal name, birthday and address', () => {
  it('asks for what is missing before any deposit exists, then goes through', async () => {
    const { headers, userId } = await signUp();
    const first = await deposit(app, headers);
    expect(first.statusCode).toBe(409);
    expect(first.json().error).toMatchObject({ code: 'IDENTITY_DETAILS_REQUIRED', details: { missing: ['name', 'birthday', 'address'] } });
    expect(await depositRows(userId)).toEqual([]);

    await app.inject({ method: 'PUT', url: '/me/profile', headers, payload: DETAILS });
    const key = { 'idempotency-key': `dep-${randomUUID()}` };
    const noAddress = await deposit(app, headers, key);
    expect(noAddress.json().error).toMatchObject({ code: 'IDENTITY_DETAILS_REQUIRED', details: { missing: ['address'] } });
    expect(await depositRows(userId)).toEqual([]);

    await app.inject({ method: 'PUT', url: '/me/address', headers, payload: HOME });
    // The app retries with the same key: nothing was stored for it while the details were missing.
    const ok = await deposit(app, headers, key);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().deposit.status).toBe('succeeded');
  });

  it("doesn't ask again once a deposit has gone through (older accounts are asked at the ID check)", async () => {
    const { headers, userId } = await signUp();
    await addDetails(app, headers);
    expect((await deposit(app, headers)).statusCode).toBe(200);
    // An account from before this rule: money in, details never collected.
    await handle.db.update(schema.users).set({ legalFirstName: null, legalLastName: null, claimedDateOfBirth: null }).where(eq(schema.users.id, userId));
    await handle.db.delete(schema.addresses).where(eq(schema.addresses.userId, userId));
    expect((await deposit(app, headers)).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/me/identity/session', headers, payload: {} })).json().error).toMatchObject({
      code: 'IDENTITY_DETAILS_REQUIRED',
      details: { missing: ['name', 'birthday', 'address'] },
    });
  });

  it('counts only deposits that went through', async () => {
    const { headers, userId } = await signUp();
    await addDetails(app, headers);
    expect((await deposit(app, headers)).statusCode).toBe(200);
    await handle.db.update(schema.deposits).set({ status: 'failed' }).where(and(eq(schema.deposits.userId, userId)));
    await handle.db.update(schema.users).set({ legalFirstName: null, legalLastName: null }).where(eq(schema.users.id, userId));
    expect((await deposit(app, headers)).json().error).toMatchObject({ code: 'IDENTITY_DETAILS_REQUIRED', details: { missing: ['name'] } });
  });

  it('tells a blocked region so, rather than asking for details', async () => {
    const { headers } = await signUp();
    const res = await deposit(app, { ...headers, 'x-dev-region': 'US-WA' });
    expect(res.statusCode).toBe(451);
  });

  it('charges the card in the legal name by default', () => {
    const user = { legalFirstName: 'Mary Ann', legalLastName: 'Van Buren' };
    expect(cardholder(undefined, user)).toEqual({ firstName: 'Mary Ann', lastName: 'Van Buren' });
    expect(cardholder('  mary ann   van buren ', user)).toEqual({ firstName: 'Mary Ann', lastName: 'Van Buren' });
    expect(cardholder('Pat Lee', user)).toEqual({ firstName: 'Pat', lastName: 'Lee' });
    expect(cardholder(undefined, { legalFirstName: null, legalLastName: null })).toEqual({ firstName: null, lastName: null });
  });
});

describe('KYC providers', () => {
  const info: IdentityInfo = {
    userId: randomUUID(),
    email: 'a@b.co',
    firstName: 'Ada',
    lastName: 'Lovelace',
    dateOfBirth: '1990-04-12',
    address: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514', country: 'US' },
    ssnLast4: null,
  };

  it('picks the provider KYC_PROVIDER names', () => {
    const deps = { coinflow: coinflowCfg, alerts: ctx.alerts };
    expect(kycProviderFor('fake', deps)).toBe(fakeKyc);
    expect(kycProviderFor('manual', deps)).toMatchObject({ name: 'manual', rejectionIsFinal: true });
    expect(kycProviderFor('coinflow', deps)).toMatchObject({ name: 'coinflow', rejectionIsFinal: false });
    expect(() => kycProviderFor('coinflow', { coinflow: null, alerts: ctx.alerts })).toThrow(/Coinflow keys/);
  });

  it('fake verifies at once; manual alerts ops once an hour and waits', async () => {
    expect(await fakeKyc.start(info)).toEqual({ status: 'verified', url: null });
    const sent: Alert[] = [];
    let now = 10_000_000;
    const manual = manualKyc({ alerts: { send: (a) => void sent.push(a) }, now: () => now });
    expect(await manual.start(info)).toEqual({ status: 'pending', url: null });
    await manual.start(info);
    expect(sent.map((a) => a.code)).toEqual(['KYC_REVIEW_REQUESTED']);
    now += 3_600_001;
    await manual.start(info);
    expect(sent).toHaveLength(2);
  });

  it('maps Coinflow KYC webhooks to status changes', () => {
    const wallet = randomUUID();
    expect(coinflowKycUpdate({ eventType: 'KYC Success', data: { wallet } })).toEqual({ userId: wallet, status: 'verified' });
    expect(coinflowKycUpdate({ eventType: 'KYC Failure', data: { wallet } })).toEqual({ userId: wallet, status: 'rejected' });
    expect(coinflowKycUpdate({ eventType: 'KYC Created', data: { wallet } })).toEqual({ userId: wallet, status: 'pending' });
    expect(coinflowKycUpdate({ eventType: 'KYC Other', data: { wallet } })).toBeNull();
    expect(coinflowKycUpdate({ eventType: 'KYC Success', data: { wallet: 'not-a-uuid' } })).toBeNull();
  });
});

describe('ID check session per KYC provider', () => {
  it('fake (the default): verified at once; GET /wallet says kycMode fake', async () => {
    const { headers, userId } = await signUp();
    await addDetails(app, headers);
    expect((await app.inject({ method: 'GET', url: '/wallet', headers })).json()).toMatchObject({ payoutMode: 'manual', kycMode: 'fake' });
    expect((await app.inject({ method: 'POST', url: '/me/identity/session', headers, payload: {} })).json()).toEqual({ status: 'verified', verificationUrl: null });
    expect(await kycOf(userId)).toBe('verified');
  });

  it('manual: pending with an ops alert, and a rejection stands', async () => {
    const manualApp = await appWith(manualKyc({ alerts: ctx.alerts }));
    const { headers, userId } = await signUp(manualApp);
    await addDetails(manualApp, headers);
    expect((await manualApp.inject({ method: 'GET', url: '/wallet', headers })).json()).toMatchObject({ payoutMode: 'manual', kycMode: 'manual' });
    alerts.length = 0;
    expect((await manualApp.inject({ method: 'POST', url: '/me/identity/session', headers, payload: {} })).json()).toEqual({ status: 'pending', verificationUrl: null });
    expect(alerts.map((a) => a.code)).toEqual(['KYC_REVIEW_REQUESTED']);
    expect(await kycOf(userId)).toBe('pending');

    await handle.db.update(schema.users).set({ kycStatus: 'rejected' }).where(eq(schema.users.id, userId));
    expect((await manualApp.inject({ method: 'POST', url: '/me/identity/session', headers, payload: {} })).json()).toEqual({ status: 'rejected', verificationUrl: null });
    expect(await kycOf(userId)).toBe('rejected');
  });

  it('coinflow: sends the details and SSN digits to Coinflow, hands back its ID page, and may retry after a rejection', async () => {
    const coinflowApp = await appWith(kycProviderFor('coinflow', { coinflow: coinflowCfg, alerts: ctx.alerts }));
    const { headers, userId } = await signUp(coinflowApp);
    await addDetails(coinflowApp, headers);
    expect((await coinflowApp.inject({ method: 'GET', url: '/wallet', headers })).json()).toMatchObject({ payoutMode: 'manual', kycMode: 'coinflow' });

    coinflowCalls.length = 0;
    const started = await coinflowApp.inject({ method: 'POST', url: '/me/identity/session', headers, payload: { ssnLast4: '0000' } });
    expect(started.json()).toEqual({ status: 'pending', verificationUrl: 'https://verify.coinflow/abc' });
    expect(coinflowCalls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api-sandbox.coinflow.cash/api/withdraw/kyc',
      body: { info: { firstName: 'Ada', surName: 'Lovelace', dob: '19900412', zip: '27514', ssn: '0000' } },
    });
    expect(await kycOf(userId)).toBe('pending');
    const [audit] = await handle.db
      .select()
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.entityId, userId), eq(schema.auditLog.action, 'kyc.status')));
    expect(audit?.actorType).toBe('system:identity:coinflow');

    await handle.db.update(schema.users).set({ kycStatus: 'rejected' }).where(eq(schema.users.id, userId));
    const retry = await coinflowApp.inject({ method: 'POST', url: '/me/identity/session', headers, payload: { ssnLast4: '1234' } });
    expect(retry.json()).toEqual({ status: 'verified', verificationUrl: null });
  });
});

describe('KYC_PROVIDER setting', () => {
  const base = { DB_MODE: 'd1', D1_GATEWAY_SECRET: 'g'.repeat(40), DEPLOY_VERSION_TS: '1', SESSION_SECRET: 'x'.repeat(48), SEED_ENCRYPTION_KEY: 'k' };
  const coinflowKeys = { COINFLOW_API_KEY: 'cf-api-key', COINFLOW_MERCHANT_ID: 'wildcard', COINFLOW_WEBHOOK_KEY: 'cf-webhook-key' };

  it('defaults to PAYOUTS_PROVIDER and can be set on its own', () => {
    expect(loadEnv(base).KYC_PROVIDER).toBe('fake');
    expect(loadEnv({ ...base, PAYOUTS_PROVIDER: 'manual', SUPPORT_EMAIL: 's@b.co' }).KYC_PROVIDER).toBe('manual');
    expect(loadEnv({ ...base, PAYOUTS_PROVIDER: 'manual', SUPPORT_EMAIL: 's@b.co', KYC_PROVIDER: '' }).KYC_PROVIDER).toBe('manual');
    expect(loadEnv({ ...base, PAYOUTS_PROVIDER: 'manual', SUPPORT_EMAIL: 's@b.co', KYC_PROVIDER: 'coinflow', ...coinflowKeys }).KYC_PROVIDER).toBe('coinflow');
    expect(() => loadEnv({ ...base, KYC_PROVIDER: 'acme' })).toThrow(/KYC_PROVIDER/);
    expect(() => loadEnv({ ...base, KYC_PROVIDER: 'coinflow' })).toThrow(/COINFLOW_API_KEY/);
  });

  it('refuses the fake ID check in production while withdrawals are on', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      APPLE_TEAM_ID: 'T',
      APPLE_KEY_ID: 'K',
      APPLE_PRIVATE_KEY: 'pem',
      GEOIP_PROVIDER: 'cloudflare',
      ORIGIN_SECRET: 's'.repeat(32),
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're',
      EMAIL_FROM: 'a@b.co',
      PAYMENTS_PROVIDER: 'nmi',
      NMI_SECURITY_KEY: 'nmi-security',
      NMI_TOKENIZATION_KEY: 'nmi-tokenize',
      NMI_WEBHOOK_SIGNING_KEY: 'nmi-webhook',
      PAYOUTS_PROVIDER: 'manual',
      SUPPORT_EMAIL: 's@b.co',
      WITHDRAWALS_ENABLED: 'true',
    };
    expect(loadEnv(prod).KYC_PROVIDER).toBe('manual');
    expect(() => loadEnv({ ...prod, KYC_PROVIDER: 'fake' })).toThrow(/KYC_PROVIDER/);
    expect(loadEnv({ ...prod, KYC_PROVIDER: 'fake', WITHDRAWALS_ENABLED: 'false' }).KYC_PROVIDER).toBe('fake');
  });
});
