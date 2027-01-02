import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, type Alert, type CoreContext } from '@rip/core';
import { buildApp, type AppDeps } from '../src/app';
import { loadEnv } from '../src/env';
import { dbWhopKycStore, fakeKyc, kycProviderFor, manualKyc, recordKycResult, whopKyc, type IdentityInfo, type KycProvider } from '../src/kyc';
import { dropStaleIdentityCheck } from '../src/profile';
import { manualPayouts } from '../src/payouts';
import { fakePayments, headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';

// The ID check is its own provider (KYC_PROVIDER), apart from payouts; the first deposit collects
// the legal name, birthday and home address.

const handle = createTestDb();
const alerts: Alert[] = [];
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a) },
  now: () => new Date('2026-11-21T15:00:00.000Z'),
};
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';
const DETAILS = { legalFirstName: 'Ada', legalLastName: 'Lovelace', dateOfBirth: '1990-04-12' };
const HOME = { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' };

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

});

describe('KYC providers', () => {
  const info: IdentityInfo = {
    userId: randomUUID(),
    email: 'a@b.co',
    firstName: 'Ada',
    lastName: 'Lovelace',
    dateOfBirth: '1990-04-12',
    address: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514', country: 'US' },
  };

  it('picks the provider KYC_PROVIDER names', () => {
    const deps = { alerts: ctx.alerts };
    expect(kycProviderFor('fake', deps)).toBe(fakeKyc);
    expect(kycProviderFor('manual', deps)).toMatchObject({ name: 'manual', rejectionIsFinal: true });
    const whop = { env: 'sandbox' as const, apiKey: 'k', accountId: 'biz_ours', returnUrls: { app: 'a://r', web: 'https://w/r' } };
    expect(kycProviderFor('whop', { ...deps, whop, ctx })).toMatchObject({ name: 'whop', rejectionIsFinal: true });
    expect(() => kycProviderFor('whop', deps)).toThrow(/WHOP_API_KEY/);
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

  it("whop: Whop wanting a document gives the player Whop's page and tells ops; a rejection tells ops once", async () => {
    // Whop's verification as its docs shape it: session_url while the player has something to do
    // on Whop's page (pending, action_required), none once rejected (the URL is gone).
    const check: { status: string; session_url?: string; requested_information?: { id: string; requirement: string }[] } = { status: 'pending' };
    const doFetch = (async (url: string, init: RequestInit) => {
      const path = `${init.method ?? 'GET'} ${url.replace(/^https:\/\/sandbox-api\.whop\.com\/api\/v1/, '')}`;
      const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
      if (path === 'POST /accounts') return json({ id: `biz_${randomUUID().slice(0, 8)}` });
      if (path.startsWith('POST /verifications?account_id=') || path.startsWith('GET /verifications/idpf_k')) {
        return json({ id: 'idpf_k1', ...check, ...(check.status === 'rejected' ? { session_url: null } : {}) });
      }
      return new Response(JSON.stringify({ error: { message: `no ${path}` } }), { status: 404 });
    }) as unknown as typeof fetch;
    const whop = { env: 'sandbox' as const, apiKey: 'k', accountId: 'biz_ours', returnUrls: { app: 'a://r', web: 'https://w/r' }, fetch: doFetch };
    const kyc = whopKyc(whop, dbWhopKycStore(ctx), { alerts: ctx.alerts });
    const whopApp = await appWith(kyc);
    const { headers, userId } = await signUp(whopApp);
    await addDetails(whopApp, headers);
    const session = () => whopApp.inject({ method: 'POST', url: '/me/identity/session', headers, payload: {} }).then((r) => r.json());

    check.session_url = 'https://verify.whop.com/session/idpf_k1';
    alerts.length = 0;
    expect(await session()).toEqual({ status: 'pending', verificationUrl: 'https://verify.whop.com/session/idpf_k1' });

    // Whop wants a document: the player gets Whop's page to send it; ops hear who and which check.
    Object.assign(check, { status: 'action_required', requested_information: [{ id: 'inrqi_1', requirement: 'proof_of_address' }] });
    expect(await session()).toEqual({ status: 'pending', verificationUrl: 'https://verify.whop.com/session/idpf_k1' });
    expect(await kycOf(userId)).toBe('pending');
    expect(alerts).toEqual([expect.objectContaining({ severity: 'warning', code: 'KYC_ACTION_REQUIRED', data: expect.objectContaining({ userId, verificationId: 'idpf_k1', requested: ['proof_of_address'] }) })]);
    expect(alerts[0]!.message).toContain(userId);
    expect(alerts[0]!.message).toContain('idpf_k1');
    // Asked again (the player taps again, a webhook, another container): not told twice that day.
    await session();
    await kyc.refresh!(userId);
    expect(alerts).toHaveLength(1);

    // Rejected: the player is told to contact support, and ops hear once, whoever reads it first.
    Object.assign(check, { status: 'rejected', requested_information: [] });
    expect((await whopApp.inject({ method: 'GET', url: '/wallet', headers })).json().kycStatus).toBe('rejected');
    await kyc.refresh!(userId);
    expect(await session()).toEqual({ status: 'rejected', verificationUrl: null });
    expect(alerts.map((a) => a.code)).toEqual(['KYC_ACTION_REQUIRED', 'KYC_REJECTED']);
    expect(alerts[1]).toMatchObject({ severity: 'warning', data: { userId, verificationId: 'idpf_k1' } });
    expect(alerts[1]!.message).toContain(userId);
    expect(alerts[1]!.message).toContain('idpf_k1');
  });

});

describe('Identity details while an ID check is under way', () => {
  const MOVED = { line1: '456 SW Other Ave', city: 'Durham', region: 'NC', postalCode: '27701' };
  const me = async (on: FastifyInstance, headers: Record<string, string>) => (await on.inject({ method: 'GET', url: '/me', headers })).json().user;

  it('refuses a new legal name, birthday or address while the check is pending', async () => {
    const manualApp = await appWith(manualKyc({ alerts: ctx.alerts }));
    const { headers, userId } = await signUp(manualApp);
    await addDetails(manualApp, headers);
    expect((await manualApp.inject({ method: 'POST', url: '/me/identity/session', headers, payload: {} })).json().status).toBe('pending');

    for (const payload of [{ ...DETAILS, legalFirstName: 'Adda' }, { ...DETAILS, dateOfBirth: '1991-04-12' }]) {
      const res = await manualApp.inject({ method: 'PUT', url: '/me/profile', headers, payload });
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toMatchObject({ code: 'INVALID_STATE' });
    }
    const moved = await manualApp.inject({ method: 'PUT', url: '/me/address', headers, payload: MOVED });
    expect(moved.statusCode).toBe(409);
    expect(moved.json().error).toMatchObject({ code: 'INVALID_STATE' });
    expect(await me(manualApp, headers)).toMatchObject({ legalName: { first: 'Ada', last: 'Lovelace' }, dateOfBirth: '1990-04-12', address: { line1: HOME.line1 } });

    // Re-saving the same place, or naming who parcels go to, doesn't move it.
    expect((await manualApp.inject({ method: 'PUT', url: '/me/address', headers, payload: { ...HOME, recipientName: 'Ada L' } })).statusCode).toBe(200);
    expect(await kycOf(userId)).toBe('pending');
  });

  it('still takes a first address while pending, and any change once nothing is under way', async () => {
    const { headers, userId } = await signUp();
    expect((await app.inject({ method: 'PUT', url: '/me/profile', headers, payload: DETAILS })).statusCode).toBe(200);
    await handle.db.update(schema.users).set({ kycStatus: 'pending' }).where(eq(schema.users.id, userId));
    expect((await app.inject({ method: 'PUT', url: '/me/address', headers, payload: HOME })).statusCode).toBe(200);

    await handle.db.update(schema.users).set({ kycStatus: 'none' }).where(eq(schema.users.id, userId));
    expect((await app.inject({ method: 'PUT', url: '/me/profile', headers, payload: { ...DETAILS, legalFirstName: 'Adda' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: '/me/address', headers, payload: MOVED })).statusCode).toBe(200);
  });

  it("drops a Whop check started with details that changed meanwhile, so its result can't verify the account", async () => {
    let change: (() => Promise<unknown>) | null = null;
    const sentNames: string[] = [];
    let n = 0;
    const doFetch = (async (url: string, init: RequestInit) => {
      const path = `${init.method ?? 'GET'} ${url.replace(/^https:\/\/sandbox-api\.whop\.com\/api\/v1/, '')}`;
      const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
      if (path === 'POST /accounts') return json({ id: `biz_${randomUUID().slice(0, 8)}` });
      if (path.startsWith('POST /verifications?account_id=')) {
        sentNames.push(JSON.parse(String(init.body)).first_name);
        // The player saves a new name while Whop is starting the check.
        if (change) await change();
        change = null;
        return json({ id: `idpf_s${++n}`, status: 'pending', session_url: `https://verify.whop.com/session/idpf_s${n}` });
      }
      if (path.startsWith('GET /verifications/')) return json({ id: path.split('/').pop(), status: 'approved' });
      return new Response(JSON.stringify({ error: { message: `no ${path}` } }), { status: 404 });
    }) as unknown as typeof fetch;
    const whop = { env: 'sandbox' as const, apiKey: 'k', accountId: 'biz_ours', returnUrls: { app: 'a://r', web: 'https://w/r' }, fetch: doFetch };
    const kyc = whopKyc(whop, dbWhopKycStore(ctx), { alerts: ctx.alerts });
    const whopApp = await appWith(kyc);
    const { headers, userId } = await signUp(whopApp);
    await addDetails(whopApp, headers);

    change = () => whopApp.inject({ method: 'PUT', url: '/me/profile', headers, payload: { ...DETAILS, legalFirstName: 'Adda' } });
    const raced = await whopApp.inject({ method: 'POST', url: '/me/identity/session', headers, payload: {} });
    expect(raced.statusCode).toBe(409);
    expect(raced.json().error).toMatchObject({ code: 'INVALID_STATE' });
    expect(await kycOf(userId)).toBe('none');
    // The old check is forgotten: Whop approving it (webhook, the player coming back) finds no one.
    expect(await kyc.userForReference!('idpf_s1')).toBeNull();
    expect(await kyc.refresh!(userId)).toBeNull();

    // Asked again: a new check, with the details on the account now.
    expect((await whopApp.inject({ method: 'POST', url: '/me/identity/session', headers, payload: {} })).json()).toMatchObject({ status: 'pending' });
    expect(sentNames).toEqual(['Ada', 'Adda']);
    expect(await kyc.userForReference!('idpf_s2')).toBe(userId);
  });

  it("only records a Whop result while its check is still the player's, and drops only the check it started", async () => {
    let onRead: (() => Promise<unknown>) | null = null;
    let n = 0;
    const doFetch = (async (url: string, init: RequestInit) => {
      const path = `${init.method ?? 'GET'} ${url.replace(/^https:\/\/sandbox-api\.whop\.com\/api\/v1/, '')}`;
      const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
      if (path === 'POST /accounts') return json({ id: `biz_${randomUUID().slice(0, 8)}` });
      if (path.startsWith('POST /verifications?account_id=')) return json({ id: `idpf_r${++n}`, status: 'pending', session_url: 'https://verify.whop.com/s' });
      if (path.startsWith('GET /verifications/')) {
        if (onRead) await onRead();
        onRead = null;
        return json({ id: path.split('/').pop(), status: 'approved' });
      }
      return new Response(JSON.stringify({ error: { message: `no ${path}` } }), { status: 404 });
    }) as unknown as typeof fetch;
    const whop = { env: 'sandbox' as const, apiKey: 'k', accountId: 'biz_ours', returnUrls: { app: 'a://r', web: 'https://w/r' }, fetch: doFetch };
    const kyc = whopKyc(whop, dbWhopKycStore(ctx), { alerts: ctx.alerts });
    const whopApp = await appWith(kyc);
    const { headers, userId } = await signUp(whopApp);
    await addDetails(whopApp, headers);
    expect((await whopApp.inject({ method: 'POST', url: '/me/identity/session', headers, payload: {} })).json().status).toBe('pending');
    const sent = { firstName: 'Ada', lastName: 'Lovelace', dateOfBirth: '1990-04-12', address: { ...HOME, country: 'US' } };

    // The same place written differently is not a change; an older check's cleanup leaves this one alone.
    const shouted = { ...sent, address: { ...sent.address, line1: ' 1 FRANKLIN  st', city: 'chapel hill' } };
    expect(await dropStaleIdentityCheck(ctx, userId, shouted, 'idpf_r1')).toBe(false);
    expect(await dropStaleIdentityCheck(ctx, userId, { ...sent, firstName: 'Adda' }, 'idpf_r0')).toBe(false);
    expect(await kycOf(userId)).toBe('pending');
    expect(await kyc.userForReference!('idpf_r1')).toBe(userId);

    // Whop approves it, but the check is dropped while its approval is being read (a webhook): it isn't recorded.
    onRead = () => dropStaleIdentityCheck(ctx, userId, { ...sent, firstName: 'Adda' }, 'idpf_r1');
    const approved = await kyc.refresh!(userId);
    expect(approved).toMatchObject({ status: 'verified', reference: 'idpf_r1' });
    expect(await recordKycResult(ctx, kyc, userId, approved!)).toBe(false);
    expect(await kycOf(userId)).toBe('none');
  });
});

describe('KYC_PROVIDER setting', () => {
  const base = { DATABASE_URL: 'postgres://u:p@db.example.com/wildcard', SESSION_SECRET: 'x'.repeat(48), SEED_ENCRYPTION_KEY: 'k' };
  const whopKeys = { WHOP_API_KEY: 'whop-api-key', WHOP_ACCOUNT_ID: 'biz_test123', WHOP_WEBHOOK_SECRET: 'ws_secret' };

  it('defaults to fake with fake payouts, manual otherwise, and can be set on its own', () => {
    expect(loadEnv(base).KYC_PROVIDER).toBe('fake');
    expect(loadEnv({ ...base, PAYOUTS_PROVIDER: 'manual', SUPPORT_EMAIL: 's@b.co' }).KYC_PROVIDER).toBe('manual');
    expect(loadEnv({ ...base, PAYOUTS_PROVIDER: 'manual', SUPPORT_EMAIL: 's@b.co', KYC_PROVIDER: '' }).KYC_PROVIDER).toBe('manual');
    expect(loadEnv({ ...base, PAYOUTS_PROVIDER: 'whop', ...whopKeys }).KYC_PROVIDER).toBe('manual');
    expect(loadEnv({ ...base, PAYOUTS_PROVIDER: 'whop', ...whopKeys, KYC_PROVIDER: 'fake' }).KYC_PROVIDER).toBe('fake');
    expect(() => loadEnv({ ...base, KYC_PROVIDER: 'acme' })).toThrow(/KYC_PROVIDER/);
    expect(() => loadEnv({ ...base, KYC_PROVIDER: 'coinflow' })).toThrow(/KYC_PROVIDER/);
    expect(() => loadEnv({ ...base, PAYOUTS_PROVIDER: 'whop' })).toThrow(/WHOP_API_KEY/);
    // Whop's ID check: same Whop keys, refused without them.
    expect(loadEnv({ ...base, PAYOUTS_PROVIDER: 'whop', ...whopKeys, KYC_PROVIDER: 'whop' }).KYC_PROVIDER).toBe('whop');
    expect(() => loadEnv({ ...base, KYC_PROVIDER: 'whop' })).toThrow(/WHOP_API_KEY/);
  });

  it('refuses the fake ID check in production while withdrawals are on', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      JOB_SECRET: 'j'.repeat(32),
      ALERT_EMAIL: 'ops@b.co',
      WHOP_ENV: 'production',
      APPLE_TEAM_ID: 'T',
      APPLE_KEY_ID: 'K',
      APPLE_PRIVATE_KEY: 'pem',
      GEOIP_PROVIDER: 'cloudflare',
      ORIGIN_SECRET: 's'.repeat(32),
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're',
      EMAIL_FROM: 'a@b.co',
      PAYMENTS_PROVIDER: 'whop',
      WHOP_API_KEY: 'whop-api-key',
      WHOP_ACCOUNT_ID: 'biz_test123',
      WHOP_WEBHOOK_SECRET: 'ws_secret',
      WEB_ORIGINS: 'https://app.example.com',
      WHOP_RETURN_URL_WEB: 'https://app.example.com/wallet/return',
      PAYOUTS_PROVIDER: 'manual',
      SUPPORT_EMAIL: 's@b.co',
      WITHDRAWALS_ENABLED: 'true',
    };
    expect(loadEnv(prod).KYC_PROVIDER).toBe('manual');
    expect(() => loadEnv({ ...prod, KYC_PROVIDER: 'fake' })).toThrow(/KYC_PROVIDER/);
    expect(loadEnv({ ...prod, KYC_PROVIDER: 'fake', WITHDRAWALS_ENABLED: 'false' }).KYC_PROVIDER).toBe('fake');
  });
});
