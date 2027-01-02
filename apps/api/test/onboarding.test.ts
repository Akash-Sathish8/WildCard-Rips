import { randomBytes, randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { exportPKCS8, generateKeyPair } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, isDomainError, type Alert, type CoreContext } from '@rip/core';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app';
import { TERMS_VERSION, ageOn, parseDate } from '../src/profile';
import { normalizeUsername } from '../src/community';
import { EmailUnavailable, cloudflareClientIp, cloudflareGeoProvider, fakePayments, headerGeoProvider, resendEmailSender, SendPacer } from '../src/providers';
import { EMAILS_PER_NETWORK_MINUTE } from '../src/signin-limits';
import { loadEnv } from '../src/env';
import { buildRegistry } from '../src/registry';
import { AppleTokenError, appleTokenClient } from '../src/identity';
import { APPLE_WEB_AUD, fakeAppleTokens, testIdentity } from './identity-keys';

const handle = createTestDb();
const clock = { now: new Date('2026-11-06T15:00:00.000Z') };
const alerts: Alert[] = [];
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a) },
  now: () => clock.now,
};
const REGION = { 'x-dev-region': 'US-NC' };
let app: FastifyInstance;
let ids: Awaited<ReturnType<typeof testIdentity>>;
const appleTokens = fakeAppleTokens();

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.blockedRegions).values({ code: 'US-WA' });
  ids = await testIdentity();
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: fakePayments,
    email: { name: 'test', async sendLoginCode() {} },
    identity: ids.verifier,
    appleTokens: appleTokens.client,
    appleWebClientId: APPLE_WEB_AUD,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    emailAuthPerIp: 1000, // every test signs in from the same address
    logger: false,
  });
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

const eqEmail = (email: string) => eq(schema.users.email, email);
const auth = (token: string) => ({ authorization: `Bearer ${token}`, ...REGION });

const PASSWORD = 'correct horse battery';

const start = (email: string, password = PASSWORD) =>
  app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password }, headers: REGION });

/** Start, then enter the code it sent: the verify answer (the password is judged there). */
async function startAndVerify(email: string, password = PASSWORD) {
  const started = await start(email, password);
  expect(started.statusCode).toBe(200);
  return app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: started.json().devCode, password }, headers: REGION });
}

async function emailSignIn(email: string, password = PASSWORD) {
  const verify = await startAndVerify(email, password);
  expect(verify.statusCode).toBe(200);
  return verify.json() as { token: string; user: { id: string } };
}

async function appleSignIn(claims: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const { identityToken, rawNonce } = await ids.apple(claims);
  return app.inject({ method: 'POST', url: '/auth/apple', headers: REGION, payload: { identityToken, rawNonce, ...extra } });
}

describe('Email and password', () => {
  it('signs up with a password, then needs that password (judged after the code)', async () => {
    const email = `${randomUUID()}@test.local`;
    const short = await start(email, 'short');
    expect(short.statusCode).toBe(400);
    expect(short.json().error.code).toBe('VALIDATION');

    const first = await start(email);
    expect(first.json()).toEqual({ ok: true, devCode: expect.stringMatching(/^\d{6}$/) });
    // Nothing is created until the code proves the inbox.
    expect(await handle.db.select().from(schema.users).where(eqEmail(email))).toHaveLength(0);
    const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: first.json().devCode, password: PASSWORD }, headers: REGION });
    expect(verify.statusCode).toBe(200);
    const [row] = await handle.db.select().from(schema.users).where(eqEmail(email));
    expect(row!.passwordHash).toMatch(/^\$argon2id\$/);

    const wrong = await startAndVerify(email, 'not the password');
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().error.code).toBe('WRONG_PASSWORD');

    expect((await startAndVerify(email)).statusCode).toBe(200);
  });

  it('signs an Apple account in with a code, but never saves the password typed with it', async () => {
    const email = `${randomUUID()}@test.local`;
    const apple = await appleSignIn({ sub: `apple-${randomUUID()}`, email, email_verified: 'true' });
    const viaEmail = await emailSignIn(email, 'a brand new password');
    expect(viaEmail.user.id).toBe(apple.json().user.id);
    // Anyone can ask for its codes, so a code adds no password (Forgot password does): any password still gets one.
    const [row] = await handle.db.select({ passwordHash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.email, email));
    expect(row!.passwordHash).toBeNull();
    expect((await startAndVerify(email, 'some other password')).statusCode).toBe(200);
  });

  it('counts every code guess, even when they arrive at once', async () => {
    const email = `${randomUUID()}@test.local`;
    const started = await start(email);
    const code: string = started.json().devCode;
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    const verify = (c: string) => app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: c }, headers: REGION });
    const burst = await Promise.all(Array.from({ length: 20 }, () => verify(wrong)));
    expect(burst.every((r) => r.statusCode === 401)).toBe(true);
    const [row] = await handle.db.select().from(schema.emailLoginCodes).where(eq(schema.emailLoginCodes.email, email));
    expect(row!.attempts).toBe(5);
    expect((await verify(code)).statusCode).toBe(401); // the code is burned
  });

  it('limits password guesses per address', async () => {
    const email = `${randomUUID()}@test.local`;
    await emailSignIn(email);
    // A wrong password gets five codes per window. Past that a guess is answered the same and
    // issues nothing; the owner's right password has its own five, so guesses can't lock them out.
    for (let i = 0; i < 5; i++) expect((await start(email, `guess-${i}-wrong`)).json().devCode).toMatch(/^\d{6}$/);
    const dropped = await start(email, 'guess-5-wrong');
    expect([dropped.statusCode, dropped.json()]).toEqual([200, { ok: true }]);
    expect((await startAndVerify(email)).statusCode).toBe(200);
  });
});

describe('Sign in with Apple', () => {
  it('creates an account on first sign-in and reuses it after', async () => {
    const sub = `apple-${randomUUID()}`;
    const first = await appleSignIn({ sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' }, { firstName: 'Ada', lastName: 'Lovelace' });
    expect(first.statusCode).toBe(200);
    expect(first.json().user).toMatchObject({
      email: `${sub}@privaterelay.appleid.com`,
      displayName: 'Ada Lovelace',
      legalName: null,
      dateOfBirth: null,
      address: null,
      onboardedAt: null,
    });
    expect(first.json().token).toMatch(/^[A-Za-z0-9_-]{20,}$/);

    // Apple may leave the email off later tokens; the subject alone finds the account.
    const again = await appleSignIn({ sub });
    expect(again.statusCode).toBe(200);
    expect(again.json().user.id).toBe(first.json().user.id);

    const me = await app.inject({ method: 'GET', url: '/me', headers: auth(again.json().token) });
    expect(me.json().user.id).toBe(first.json().user.id);
  });

  it("links to an existing account with the same email when the address is Apple's own", async () => {
    for (const domain of ['icloud.com', 'privaterelay.appleid.com']) {
      const email = `${randomUUID()}@${domain}`;
      const viaEmail = await emailSignIn(email);
      const viaApple = await appleSignIn({ sub: `apple-${randomUUID()}`, email, email_verified: true });
      expect(viaApple.json().user.id).toBe(viaEmail.user.id);
    }

    // Any other domain: an Apple ID made with it once doesn't mean the inbox is still theirs.
    const other = `${randomUUID()}@outlook.example`;
    await emailSignIn(other);
    const sub = `apple-${randomUUID()}`;
    const refused = await appleSignIn({ sub, email: other, email_verified: true });
    expect(refused.statusCode).toBe(401);
    expect(refused.json().error.message).toMatch(/already has an account/);
    expect(await handle.db.select().from(schema.authIdentities).where(eq(schema.authIdentities.subject, sub))).toHaveLength(0);

    // With no account yet, the same address signs up.
    expect((await appleSignIn({ sub: `apple-${randomUUID()}`, email: `${randomUUID()}@outlook.example`, email_verified: true })).statusCode).toBe(200);
  });

  it('rejects a bad nonce, wrong audience, expired token and a garbage token', async () => {
    const claims = { sub: 'apple-x', email: 'x@test.local', email_verified: 'true' };
    const replayed = await ids.apple(claims, { nonceFor: 'a-different-nonce-value' });
    const wrongNonce = await app.inject({ method: 'POST', url: '/auth/apple', headers: REGION, payload: replayed });
    expect(wrongNonce.statusCode).toBe(401);
    expect(wrongNonce.json().error.code).toBe('UNAUTHENTICATED');

    const otherApp = await ids.apple(claims, { aud: 'com.someone.else' });
    expect((await app.inject({ method: 'POST', url: '/auth/apple', headers: REGION, payload: otherApp })).statusCode).toBe(401);

    const expired = await ids.apple(claims, { expiresIn: Math.floor(Date.now() / 1000) - 3600 });
    expect((await app.inject({ method: 'POST', url: '/auth/apple', headers: REGION, payload: expired })).statusCode).toBe(401);

    const garbage = await app.inject({ method: 'POST', url: '/auth/apple', headers: REGION, payload: { identityToken: 'not.a.jwt', rawNonce: 'x'.repeat(32) } });
    expect(garbage.statusCode).toBe(401);
  });

  it('refuses new sign-ups from blocked regions', async () => {
    const { identityToken, rawNonce } = await ids.apple({ sub: `apple-${randomUUID()}`, email: `${randomUUID()}@test.local`, email_verified: 'true' });
    const res = await app.inject({ method: 'POST', url: '/auth/apple', headers: { 'x-dev-region': 'US-WA' }, payload: { identityToken, rawNonce } });
    expect(res.statusCode).toBe(451);
    expect(res.json().error.code).toBe('REGION_BLOCKED');
  });
});

describe('Google sign-in', () => {
  const googleSignIn = async (claims: Record<string, unknown>, overrides: { aud?: string; nonceFor?: string } = {}) =>
    app.inject({ method: 'POST', url: '/auth/google', headers: REGION, payload: await ids.google(claims, overrides) });

  it('creates an account from a verified Google email', async () => {
    const res = await googleSignIn({ sub: `g-${randomUUID()}`, email: `${randomUUID()}@gmail.com`, email_verified: true, given_name: 'Grace', family_name: 'Hopper' });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ displayName: 'Grace Hopper', onboardedAt: null });
  });

  it('refuses an unverified Google email', async () => {
    const res = await googleSignIn({ sub: `g-${randomUUID()}`, email: `${randomUUID()}@gmail.com`, email_verified: false });
    expect(res.statusCode).toBe(401);
  });

  it('refuses a token minted for another client', async () => {
    const res = await googleSignIn({ sub: 'g-1', email: 'g@gmail.com', email_verified: true }, { aud: 'someone-else.apps.googleusercontent.com' });
    expect(res.statusCode).toBe(401);
  });

  it('refuses a token whose nonce is not the one this sign-in made', async () => {
    const res = await googleSignIn({ sub: 'g-1', email: 'g@gmail.com', email_verified: true }, { nonceFor: 'another-sign-in' });
    expect(res.statusCode).toBe(401);
    const missing = await ids.google({ sub: 'g-1', email: 'g@gmail.com', email_verified: true, nonce: undefined });
    expect((await app.inject({ method: 'POST', url: '/auth/google', headers: REGION, payload: missing })).statusCode).toBe(401);
  });

  it('links to an existing account only for addresses Google is the authority for', async () => {
    // gmail.com: Google runs the inbox, so the email account and the Google sign-in are one user.
    const gmail = `${randomUUID()}@gmail.com`;
    const viaEmail = await emailSignIn(gmail);
    const linked = await googleSignIn({ sub: `g-${randomUUID()}`, email: gmail, email_verified: true });
    expect(linked.statusCode).toBe(200);
    expect(linked.json().user.id).toBe(viaEmail.user.id);

    // Workspace domain (`hd`): same.
    const work = `${randomUUID()}@corp.example`;
    const workUser = await emailSignIn(work);
    const workLinked = await googleSignIn({ sub: `g-${randomUUID()}`, email: work, email_verified: true, hd: 'corp.example' });
    expect(workLinked.json().user.id).toBe(workUser.user.id);

    // Any other domain: a Google account can carry the address without controlling the inbox.
    const other = `${randomUUID()}@outlook.example`;
    await emailSignIn(other);
    const sub = `g-${randomUUID()}`;
    const refused = await googleSignIn({ sub, email: other, email_verified: true });
    expect(refused.statusCode).toBe(401);
    expect(refused.json().error.message).toMatch(/already has an account/);
    expect(await handle.db.select().from(schema.authIdentities).where(eq(schema.authIdentities.subject, sub))).toHaveLength(0);

    // With no existing account, the same kind of address still signs up.
    const fresh = await googleSignIn({ sub: `g-${randomUUID()}`, email: `${randomUUID()}@outlook.example`, email_verified: true });
    expect(fresh.statusCode).toBe(200);
  });

  it('is off when no client id is configured', async () => {
    const off = await testIdentity({ google: false });
    const { idToken, rawNonce } = await off.google({ sub: 'g-1', email: 'g@gmail.com', email_verified: true });
    await expect(off.verifier.verifyGoogle(idToken, rawNonce)).rejects.toSatisfy((e) => isDomainError(e, 'INVALID_STATE'));
  });
});

describe('Onboarding profile and address', () => {
  it('walks a new account through profile, address and completion', async () => {
    const { token } = await emailSignIn(`${randomUUID()}@test.local`);
    const h = auth(token);

    const early = await app.inject({ method: 'POST', url: '/me/onboarding/complete', headers: h });
    expect(early.statusCode).toBe(403);
    expect(early.json().error.code).toBe('ONBOARDING_REQUIRED');

    const profile = await app.inject({ method: 'PUT', url: '/me/profile', headers: h, payload: { legalFirstName: '  Maya ', legalLastName: 'Okafor', dateOfBirth: '1999-03-14' } });
    expect(profile.statusCode).toBe(200);
    expect(profile.json().user).toMatchObject({ legalName: { first: 'Maya', last: 'Okafor' }, dateOfBirth: '1999-03-14', onboardedAt: null });

    const address = await app.inject({
      method: 'PUT', url: '/me/address', headers: h,
      payload: { line1: '100 E Franklin St', line2: 'Apt 4', city: 'Chapel Hill', region: 'nc', postalCode: '27514-1234' },
    });
    expect(address.statusCode).toBe(200);
    expect(address.json().user.address).toEqual({
      // No recipient sent: the legal name given just before.
      recipientName: 'Maya Okafor', line1: '100 E Franklin St', line2: 'Apt 4', city: 'Chapel Hill', region: 'NC', postalCode: '27514-1234', country: 'US', verified: false,
    });

    // Saving again replaces the one home address.
    const moved = await app.inject({ method: 'PUT', url: '/me/address', headers: h, payload: { line1: '9 Main St', city: 'Durham', region: 'NC', postalCode: '27701' } });
    expect(moved.json().user.address).toMatchObject({ line1: '9 Main St', line2: null, city: 'Durham' });

    const done = await app.inject({ method: 'POST', url: '/me/onboarding/complete', headers: h });
    expect(done.statusCode).toBe(200);
    expect(done.json().user.onboardedAt).toBe(clock.now.toISOString());

    const me = await app.inject({ method: 'GET', url: '/me', headers: h });
    expect(me.json().user).toMatchObject({ onboardedAt: clock.now.toISOString(), address: { city: 'Durham' }, legalName: { first: 'Maya' } });
  });

  it('enforces 18+ with the exact birthday boundary', async () => {
    const { token } = await emailSignIn(`${randomUUID()}@test.local`);
    const put = (dateOfBirth: string) =>
      app.inject({ method: 'PUT', url: '/me/profile', headers: auth(token), payload: { legalFirstName: 'Kid', legalLastName: 'Test', dateOfBirth } });

    const dayShort = await put('2008-11-07'); // turns 18 tomorrow
    expect(dayShort.statusCode).toBe(403);
    expect(dayShort.json().error.code).toBe('AGE_RESTRICTED');

    expect((await put('2008-11-06')).statusCode).toBe(200); // 18 today
    expect((await put('2001-02-30')).json().error.code).toBe('VALIDATION');
    expect((await put('2030-01-01')).json().error.code).toBe('VALIDATION');
    expect((await put('11/06/2000')).statusCode).toBe(400);
  });

  it('validates addresses and refuses blocked states', async () => {
    const { token } = await emailSignIn(`${randomUUID()}@test.local`);
    const put = (payload: Record<string, unknown>) =>
      app.inject({ method: 'PUT', url: '/me/address', headers: auth(token), payload: { line1: '1 Pike St', city: 'Seattle', region: 'NC', postalCode: '27514', ...payload } });

    expect((await put({ postalCode: '2751' })).statusCode).toBe(400);
    expect((await put({ region: 'XX' })).statusCode).toBe(400);
    expect((await put({ line1: '   ' })).statusCode).toBe(400);

    const wa = await put({ region: 'WA', postalCode: '98101' });
    expect(wa.statusCode).toBe(451);
    expect(wa.json().error).toMatchObject({ code: 'REGION_BLOCKED', details: { region: 'US-WA' } });
  });

  it('blocks deposits and purchases until the profile is on file', async () => {
    const { token } = await emailSignIn(`${randomUUID()}@test.local`);
    const dep = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: { ...auth(token), 'idempotency-key': 'dep-onb-0001' }, payload: { amountCents: '1000' } });
    expect(dep.statusCode).toBe(403);
    expect(dep.json().error.code).toBe('ONBOARDING_REQUIRED');

    const buy = await app.inject({ method: 'POST', url: `/packs/${randomUUID()}/purchase`, headers: { ...auth(token), 'idempotency-key': 'buy-onb-0001' }, payload: {} });
    expect(buy.json().error.code).toBe('ONBOARDING_REQUIRED');
 
    // Name and birthday alone aren't enough: the address's state feeds the region gate.
    await app.inject({ method: 'PUT', url: '/me/profile', headers: auth(token), payload: { legalFirstName: 'No', legalLastName: 'Address', dateOfBirth: '1990-04-12' } });
    const noAddress = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: { ...auth(token), 'idempotency-key': 'dep-onb-0002' }, payload: { amountCents: '1000' } });
    expect(noAddress.json().error.code).toBe('ONBOARDING_REQUIRED');
  });

  it('locks the legal name and birthday once identity is verified', async () => {
    const { token, user } = await emailSignIn(`${randomUUID()}@test.local`);
    await handle.db.update(schema.users).set({ kycStatus: 'verified' }).where(eq(schema.users.id, user.id));
    const res = await app.inject({ method: 'PUT', url: '/me/profile', headers: auth(token), payload: { legalFirstName: 'New', legalLastName: 'Name', dateOfBirth: '1990-01-01' } });
    expect(res.statusCode).toBe(409);
  });
});

describe('Sign-up: home state and 18+ / Terms', () => {
  const eligibility = (token: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'PUT', url: '/me/eligibility', headers: auth(token), payload });

  it('records the state, Terms version and time, then unlocks money routes and completion', async () => {
    const { token, user } = await emailSignIn(`${randomUUID()}@test.local`);

    const unticked = await eligibility(token, { region: 'NC', acceptTerms: false });
    expect(unticked.statusCode).toBe(400);
    expect((await eligibility(token, { region: 'XX', acceptTerms: true })).statusCode).toBe(400);

    const ok = await eligibility(token, { region: 'nc', acceptTerms: true });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user).toMatchObject({ homeRegion: 'NC', termsAcceptedAt: clock.now.toISOString(), legalName: null, address: null, username: null });
    const [row] = await handle.db.select().from(schema.users).where(eq(schema.users.id, user.id));
    expect(row).toMatchObject({ termsVersion: TERMS_VERSION, homeRegion: 'NC' });
    const [audit] = await handle.db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, user.id));
    expect(audit).toMatchObject({ action: 'terms.accepted', after: { termsVersion: TERMS_VERSION, homeRegion: 'NC', adult: true } });

    // No name, birthday or street address needed to finish sign-up: the first deposit asks for them.
    const dep = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: { ...auth(token), 'idempotency-key': 'dep-elig-0001' }, payload: { amountCents: '1000' } });
    expect(dep.statusCode).toBe(409);
    expect(dep.json().error).toMatchObject({ code: 'IDENTITY_DETAILS_REQUIRED', details: { missing: ['name', 'birthday', 'address'] } });
    const done = await app.inject({ method: 'POST', url: '/me/onboarding/complete', headers: auth(token) });
    expect(done.statusCode).toBe(200);
    expect(done.json().user.onboardedAt).toBe(clock.now.toISOString());
  });

  it('asks again when the Terms change: no buying or adding funds until accepted', async () => {
    const { token, user } = await emailSignIn(`${randomUUID()}@test.local`);
    await eligibility(token, { region: 'NC', acceptTerms: true });
    expect((await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().user.termsCurrent).toBe(true);

    // Accepted an older version (or none, for the oldest accounts).
    await handle.db.update(schema.users).set({ termsVersion: '2026-01-01' }).where(eq(schema.users.id, user.id));
    expect((await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().user.termsCurrent).toBe(false);
    const dep = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: { ...auth(token), 'idempotency-key': 'dep-terms-0001' }, payload: { amountCents: '1000' } });
    expect(dep.statusCode).toBe(403);
    expect(dep.json().error).toMatchObject({ code: 'TERMS_REQUIRED', details: { termsVersion: TERMS_VERSION } });
    const buy = await app.inject({ method: 'POST', url: `/packs/${randomUUID()}/purchase`, headers: { ...auth(token), 'idempotency-key': 'buy-terms-0001' }, payload: {} });
    expect(buy.json().error.code).toBe('TERMS_REQUIRED');

    const accept = await app.inject({ method: 'POST', url: '/me/terms', headers: auth(token) });
    expect(accept.statusCode).toBe(200);
    expect(accept.json().user).toMatchObject({ termsCurrent: true, termsAcceptedAt: clock.now.toISOString() });
    const [row] = await handle.db.select().from(schema.users).where(eq(schema.users.id, user.id));
    expect(row!.termsVersion).toBe(TERMS_VERSION);
    const audits = await handle.db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, user.id));
    expect(audits.some((a) => a.action === 'terms.accepted' && (a.before as { termsVersion?: string } | null)?.termsVersion === '2026-01-01')).toBe(true);
    const after = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: { ...auth(token), 'idempotency-key': 'dep-terms-0002' }, payload: { amountCents: '1000' } });
    expect(after.json().error?.code).not.toBe('TERMS_REQUIRED');
  });

  it('refuses blocked states, and the declared state joins the region gate', async () => {
    const { token } = await emailSignIn(`${randomUUID()}@test.local`);
    const wa = await eligibility(token, { region: 'WA', acceptTerms: true });
    expect(wa.statusCode).toBe(451);
    expect(wa.json().error).toMatchObject({ code: 'REGION_BLOCKED', details: { region: 'US-WA' } });

    // Declared NC, then WA gets blocked later: deposits from an NC IP are refused for the declared state.
    const { token: t2, user } = await emailSignIn(`${randomUUID()}@test.local`);
    await eligibility(t2, { region: 'NC', acceptTerms: true });
    await handle.db.update(schema.users).set({ homeRegion: 'WA' }).where(eq(schema.users.id, user.id));
    const dep = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: { ...auth(t2), 'idempotency-key': 'dep-elig-0002' }, payload: { amountCents: '1000' } });
    expect(dep.statusCode).toBe(451);
    expect(dep.json().error.details.region).toBe('US-WA');
  });

  it('still lets accounts from the old sign-up (name, birthday, address) use money routes once they accept the Terms', async () => {
    const { token } = await emailSignIn(`${randomUUID()}@test.local`);
    await app.inject({ method: 'PUT', url: '/me/profile', headers: auth(token), payload: { legalFirstName: 'Old', legalLastName: 'Flow', dateOfBirth: '1990-04-12' } });
    await app.inject({ method: 'PUT', url: '/me/address', headers: auth(token), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } });
    const asked = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: { ...auth(token), 'idempotency-key': 'dep-elig-0003a' }, payload: { amountCents: '1000' } });
    expect(asked.json().error.code).toBe('TERMS_REQUIRED');
    await app.inject({ method: 'POST', url: '/me/terms', headers: auth(token) });
    const dep = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: { ...auth(token), 'idempotency-key': 'dep-elig-0003' }, payload: { amountCents: '1000' } });
    expect(dep.statusCode).toBe(200);
  });
});

describe('Usernames', () => {
  it('checks the format and blocks reserved and offensive names', () => {
    expect(normalizeUsername('  @Scent_Hunter.92 ')).toBe('scent_hunter.92');
    for (const bad of ['ab', 'a'.repeat(21), 'has space', '.dot', 'dot.', 'two..dots', 'emoji🙂']) {
      expect(() => normalizeUsername(bad)).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
    }
    for (const bad of ['admin', 'Wild.Card', 'support_', 'fuckboy', 'sh1tlord', 'n1gga', 'sex', 'c.u.m']) {
      expect(() => normalizeUsername(bad)).toThrow(expect.objectContaining({ code: 'USERNAME_NOT_ALLOWED' }));
    }
    // Digits read as letters can't dodge the reserved names either.
    for (const bad of ['supp0rt', 'adm1n', '4dm1n', 'm0d', 'w1ld.c4rd', '5ecur17y']) {
      expect(() => normalizeUsername(bad)).toThrow(expect.objectContaining({ code: 'USERNAME_NOT_ALLOWED' }));
    }
    // Ordinary words that contain a short blocked word are fine.
    for (const ok of ['support99', 'admin_fan', 'grapefruit', 'spicy_oud', 'analyst', 'essex.boy', 'cucumber', 'dickens_fan']) {
      expect(normalizeUsername(ok)).toBe(ok);
    }
  });

  it('is unique ignoring case, can be changed, and is freed when the account is deleted', async () => {
    const a = await emailSignIn(`${randomUUID()}@test.local`);
    const b = await emailSignIn(`${randomUUID()}@test.local`);
    const name = `oud_${randomUUID().slice(0, 6)}`;
    const put = (token: string, username: string) => app.inject({ method: 'PUT', url: '/me/username', headers: auth(token), payload: { username } });

    expect((await put(a.token, name)).json().user.username).toBe(name);
    const taken = await put(b.token, name.toUpperCase());
    expect(taken.statusCode).toBe(409);
    expect(taken.json().error.code).toBe('USERNAME_TAKEN');
    expect((await put(a.token, name)).statusCode).toBe(200); // same name again is a no-op
    expect((await put(b.token, 'admin')).statusCode).toBe(422);
    const lookalike = await put(b.token, 'supp0rt');
    expect(lookalike.statusCode).toBe(422);
    expect(lookalike.json().error.code).toBe('USERNAME_NOT_ALLOWED');

    // Public needs a username first.
    const early = await app.inject({ method: 'PUT', url: '/me/collection/visibility', headers: auth(b.token), payload: { public: true } });
    expect(early.statusCode).toBe(409);

    await app.inject({ method: 'DELETE', url: '/me', headers: auth(a.token) });
    expect((await put(b.token, name)).statusCode).toBe(200);
  });
});

describe('age math', () => {
  it('counts whole years and handles leap-day birthdays', () => {
    const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
    expect(ageOn(parseDate('2000-11-06')!, at('2018-11-06'))).toBe(18);
    expect(ageOn(parseDate('2000-11-07')!, at('2018-11-06'))).toBe(17);
    expect(ageOn(parseDate('2000-02-29')!, at('2018-02-28'))).toBe(17);
    expect(ageOn(parseDate('2000-02-29')!, at('2018-03-01'))).toBe(18);
    expect(parseDate('2001-02-29')).toBeNull();
    expect(parseDate('2000-02-29')).toEqual({ y: 2000, m: 2, d: 29 });
  });
});

describe('Deleting an account', () => {
  it('wipes personal data, ends every session and frees the email', async () => {
    const email = `${randomUUID()}@test.local`;
    const first = await emailSignIn(email);
    const second = await emailSignIn(email);
    const h = auth(first.token);
    await app.inject({ method: 'PUT', url: '/me/profile', headers: h, payload: { legalFirstName: 'Ada', legalLastName: 'Lovelace', dateOfBirth: '1990-04-12' } });
    await app.inject({ method: 'PUT', url: '/me/address', headers: h, payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } });

    expect((await app.inject({ method: 'DELETE', url: '/me', headers: REGION })).statusCode).toBe(401);
    const res = await app.inject({ method: 'DELETE', url: '/me', headers: h });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, forfeitedCents: '0', forfeitedItems: 0 });

    // Both devices are signed out.
    expect((await app.inject({ method: 'GET', url: '/me', headers: h })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/me', headers: auth(second.token) })).statusCode).toBe(401);

    const [row] = await handle.db.select().from(schema.users).where(eq(schema.users.id, first.user.id));
    expect(row).toMatchObject({
      email: `deleted+${first.user.id}@deleted.invalid`,
      displayName: null,
      legalFirstName: null,
      legalLastName: null,
      claimedDateOfBirth: null,
      passwordHash: null,
    });
    expect(row!.deletedAt).not.toBeNull();
    expect(await handle.db.select().from(schema.addresses).where(eq(schema.addresses.userId, first.user.id))).toHaveLength(0);
    expect(await handle.db.select().from(schema.sessions).where(eq(schema.sessions.userId, first.user.id))).toHaveLength(0);
    expect(await handle.db.select().from(schema.emailLoginCodes).where(eq(schema.emailLoginCodes.email, email))).toHaveLength(0);

    // The same email starts over as a brand new account, with any password.
    const fresh = await emailSignIn(email, 'a different password');
    expect(fresh.user.id).not.toBe(first.user.id);
  });

  it('revokes the Apple token and lets the same Apple ID sign up fresh', async () => {
    const sub = `apple-${randomUUID()}`;
    const claims = { sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' };
    const signedIn = await appleSignIn(claims, { authorizationCode: `code-${sub}` });
    expect(signedIn.statusCode).toBe(200);
    expect(appleTokens.calls.exchanged).toContain(`code-${sub}`);
    // Stored encrypted, never as Apple issued it.
    const [identity] = await handle.db.select().from(schema.authIdentities).where(eq(schema.authIdentities.subject, sub));
    expect(identity!.refreshTokenEnc).toBeTruthy();
    expect(identity!.refreshTokenEnc).not.toContain('refresh-for');

    const res = await app.inject({ method: 'DELETE', url: '/me', headers: auth(signedIn.json().token) });
    expect(res.statusCode).toBe(200);
    expect(appleTokens.calls.revoked).toEqual([`refresh-for-code-${sub}`]);
    expect(await handle.db.select().from(schema.authIdentities).where(eq(schema.authIdentities.subject, sub))).toHaveLength(0);

    const again = await appleSignIn(claims);
    expect(again.statusCode).toBe(200);
    expect(again.json().user.id).not.toBe(signedIn.json().user.id);
    expect(again.json().user.onboardedAt).toBeNull();
  });

  it('signs in from the web with the Services ID, and revokes with it too', async () => {
    const sub = `apple-${randomUUID()}`;
    const claims = { sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' };
    // The same Apple ID on iOS first: the web sign-in reaches that account.
    const onIos = await appleSignIn(claims);
    const { identityToken, rawNonce } = await ids.apple(claims, { aud: APPLE_WEB_AUD });
    const redirectUri = 'https://ripwildcard.com/';
    const onWeb = await app.inject({
      method: 'POST',
      url: '/auth/apple',
      headers: REGION,
      payload: { identityToken, rawNonce, authorizationCode: `web-${sub}`, redirectUri },
    });
    expect(onWeb.statusCode).toBe(200);
    expect(onWeb.json().user.id).toBe(onIos.json().user.id);
    const i = appleTokens.calls.exchanged.indexOf(`web-${sub}`);
    expect(appleTokens.calls.exchangeClients[i]).toEqual({ clientId: APPLE_WEB_AUD, redirectUri });

    const res = await app.inject({ method: 'DELETE', url: '/me', headers: auth(onWeb.json().token) });
    expect(res.statusCode).toBe(200);
    const r = appleTokens.calls.revoked.indexOf(`refresh-for-web-${sub}`);
    expect(r).toBeGreaterThanOrEqual(0);
    expect(appleTokens.calls.revokeClients[r]).toBe(APPLE_WEB_AUD);
  });

  it('deletes the account when Apple will not revoke its token, and tells ops', async () => {
    alerts.length = 0;
    const sub = `apple-${randomUUID()}`;
    const res = await appleSignIn({ sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' }, { authorizationCode: 'unrevokable' });
    expect((await app.inject({ method: 'DELETE', url: '/me', headers: auth(res.json().token) })).statusCode).toBe(200);
    expect(alerts.map((a) => a.code)).toEqual(['APPLE_REVOKE_FAILED']);
  });

  it('still signs in when Apple refuses the authorization code, and tells ops once', async () => {
    alerts.length = 0;
    const sub = `apple-${randomUUID()}`;
    const res = await appleSignIn({ sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' }, { authorizationCode: 'bad-code' });
    expect(res.statusCode).toBe(200);
    await appleSignIn({ sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' }, { authorizationCode: 'bad-code' });
    expect(alerts.map((a) => `${a.severity} ${a.code}`)).toEqual(['warning APPLE_CODE_NOT_EXCHANGED']);
    const [identity] = await handle.db.select().from(schema.authIdentities).where(eq(schema.authIdentities.subject, sub));
    expect(identity!.refreshTokenEnc).toBeNull();
    // Anyone can send a bad code: it never hides our own key being refused.
    await appleSignIn({ sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' }, { authorizationCode: 'bad-client' });
    expect(alerts.map((a) => a.data?.reason)).toEqual(['invalid_grant', 'invalid_client']);
  });

  it('a failed exchange never fails the sign-in or repeats what the error said, even when it is not an Error', async () => {
    alerts.length = 0;
    clock.now = new Date(clock.now.getTime() + 7 * 60 * 60_000);
    for (const code of ['says-too-much', 'not-an-error']) {
      const sub = `apple-${randomUUID()}`;
      const res = await appleSignIn({ sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' }, { authorizationCode: code });
      expect(res.statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: '/me', headers: auth(res.json().token) })).statusCode).toBe(200);
    }
    expect(alerts.map((a) => [a.code, a.data?.reason])).toEqual([['APPLE_CODE_NOT_EXCHANGED', 'unknown']]);
    expect(JSON.stringify(alerts)).not.toContain('@');
  });

  it('a token our database will not save is its own alert, with nothing of the player or the token in it or the log', async () => {
    alerts.length = 0;
    const sub = `apple-${randomUUID()}`;
    const logged = [vi.spyOn(app.log, 'warn'), vi.spyOn(app.log, 'error')];
    // The write itself fails in Postgres, so the error is the real one (its message has the query's values).
    await handle.runtime.sql`ALTER TABLE auth_identities ADD CONSTRAINT no_tokens CHECK (refresh_token_enc IS NULL) NOT VALID`;
    let res;
    try {
      res = await appleSignIn({ sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' }, { authorizationCode: `code-${sub}` });
    } finally {
      await handle.runtime.sql`ALTER TABLE auth_identities DROP CONSTRAINT no_tokens`;
    }
    const lines = inspect(logged.map((l) => l.mock.calls), { depth: 9 });
    vi.restoreAllMocks();
    expect(res.statusCode).toBe(200);
    expect(alerts.map((a) => [a.code, a.data?.reason])).toEqual([['APPLE_TOKEN_NOT_SAVED', 'database']]);
    const said = JSON.stringify(alerts) + lines;
    expect(lines).toContain('APPLE_TOKEN_NOT_SAVED');
    expect(said).not.toContain(sub);
    expect(said).not.toContain('refresh_token_enc');
  });
});

describe("Apple's token endpoint", () => {
  const ask = async (answer: () => Promise<Response>, privateKey?: string) => {
    const { privateKey: key } = await generateKeyPair('ES256', { extractable: true });
    const client = appleTokenClient({ clientId: 'a', teamId: 't', keyId: 'k', privateKey: privateKey ?? (await exportPKCS8(key)), fetch: answer });
    return client.exchangeCode('code').then(
      (token) => token,
      (err: unknown) => (err instanceof AppleTokenError ? `${err.reason}: ${err.message}` : err),
    );
  };
  it("says why it failed in our words, never Apple's", async () => {
    const said = (reason: string) => `${reason}: Apple token call failed: ${reason}`;
    expect(await ask(async () => Response.json({ refresh_token: 'r' }))).toBe('r');
    expect(await ask(async () => Response.json({ error: 'invalid_client' }, { status: 400 }))).toBe(said('invalid_client'));
    expect(await ask(async () => Response.json({ error: 'no such user someone@example.com' }, { status: 400 }))).toBe(said('refused'));
    expect(await ask(async () => new Response('<html>', { status: 502 }))).toBe(said('server_error'));
    expect(await ask(async () => Response.json(null))).toBe(said('no_token'));
    expect(await ask(() => Promise.reject(new TypeError('fetch failed')))).toBe(said('no_answer'));
    expect(await ask(async () => Response.json({ refresh_token: 'r' }), 'not a key')).toBe(said('bad_key'));
  });
});

describe('Apple server-to-server notifications', () => {
  const notify = (payload: unknown) => app.inject({ method: 'POST', url: '/auth/apple/notifications', payload: payload as object });

  it('signs the user out everywhere when they stop using Apple ID with the app', async () => {
    const sub = `apple-${randomUUID()}`;
    const claims = { sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' };
    const signedIn = await appleSignIn(claims, { authorizationCode: `code-${sub}` });
    const h = auth(signedIn.json().token);
    expect((await app.inject({ method: 'GET', url: '/me', headers: h })).statusCode).toBe(200);

    // Other event types change nothing.
    expect((await notify(await ids.appleNotification({ type: 'email-disabled', sub }))).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/me', headers: h })).statusCode).toBe(200);

    expect((await notify(await ids.appleNotification({ type: 'consent-revoked', sub }))).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/me', headers: h })).statusCode).toBe(401);
    const [identity] = await handle.db.select().from(schema.authIdentities).where(eq(schema.authIdentities.subject, sub));
    expect(identity!.refreshTokenEnc).toBeNull();

    // Signing in with the same Apple ID again reaches the same account.
    const back = await appleSignIn(claims);
    expect(back.json().user.id).toBe(signedIn.json().user.id);
  });

  it('ignores notifications Apple did not sign for this app', async () => {
    const sub = `apple-${randomUUID()}`;
    const signedIn = await appleSignIn({ sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' });
    const h = auth(signedIn.json().token);

    expect((await notify(await ids.appleNotification({ type: 'consent-revoked', sub }, { aud: 'com.someone.else' }))).statusCode).toBe(401);
    expect((await notify({ payload: 'not.a.jwt' })).statusCode).toBe(401);
    expect((await notify({})).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/me', headers: h })).statusCode).toBe(200);
  });
});

describe('Production wiring', () => {
  const SECRET = 's'.repeat(40);
  const REVIEW = { email: 'review@wildcard.test', code: '135790' };
  const sent: string[] = [];
  let prod: FastifyInstance;

  beforeAll(async () => {
    prod = await buildApp({
      ctx,
      geo: cloudflareGeoProvider(SECRET),
      originSecret: SECRET,
      clientIp: cloudflareClientIp,
      reviewAccount: REVIEW,
      payments: fakePayments,
      email: { name: 'test', async sendLoginCode(to) { sent.push(to); } },
      identity: ids.verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: false,
      logger: false,
    });
  });
  afterAll(() => prod.close());

  const viaCloudflare = (extra: Record<string, string> = {}) => ({ 'x-origin-secret': SECRET, 'cf-ipcountry': 'US', 'cf-region-code': 'NC', 'cf-connecting-ip': '203.0.113.7', ...extra });

  it('limits email sign-in per IP across addresses', async () => {
    const from = viaCloudflare({ 'cf-connecting-ip': '198.51.100.9' });
    const startAs = (email: string) => prod.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: from });
    // Counted like any start, then refused as no email address (no password hashing).
    for (let i = 0; i < EMAILS_PER_NETWORK_MINUTE - 1; i++) expect((await startAs(`nobody${i}@x`)).statusCode).toBe(400);
    expect((await startAs(`${randomUUID()}@test.local`)).statusCode).toBe(200);
    const limited = await startAs(`${randomUUID()}@test.local`);
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error.code).toBe('RATE_LIMITED');
    // Another visitor is unaffected.
    expect((await prod.inject({ method: 'POST', url: '/auth/email/start', payload: { email: `${randomUUID()}@test.local`, password: PASSWORD }, headers: viaCloudflare({ 'cf-connecting-ip': '198.51.100.10' }) })).statusCode).toBe(200);
  });

  it('only answers requests that came through Cloudflare', async () => {
    expect((await prod.inject({ method: 'GET', url: '/packs' })).statusCode).toBe(403);
    expect((await prod.inject({ method: 'GET', url: '/packs', headers: { 'x-origin-secret': 'wrong' } })).statusCode).toBe(403);
    expect((await prod.inject({ method: 'GET', url: '/packs', headers: viaCloudflare() })).statusCode).toBe(200);
    // The host's health check reaches the container directly.
    expect((await prod.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
  });

  it("takes the region from Cloudflare's headers, never from the client's", async () => {
    const signUp = async (headers: Record<string, string>) => {
      const sub = `apple-${randomUUID()}`;
      const body = await ids.apple({ sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' });
      return prod.inject({ method: 'POST', url: '/auth/apple', headers, payload: body });
    };
    expect((await signUp(viaCloudflare())).statusCode).toBe(200);
    // Washington is blocked in this suite. The dev header can't talk its way past that.
    const blocked = await signUp(viaCloudflare({ 'cf-region-code': 'WA', 'x-dev-region': 'US-NC' }));
    expect(blocked.statusCode).toBe(451);

    const [session] = await handle.db.select().from(schema.sessions).where(eq(schema.sessions.ip, '203.0.113.7')).limit(1);
    expect(session).toBeDefined();
  });

  it('gives App Review a fixed code, with the password still required and no email sent', async () => {
    const start = (email: string, password: string) =>
      prod.inject({ method: 'POST', url: '/auth/email/start', headers: viaCloudflare(), payload: { email, password } });
    const verify = (email: string, code: string, password = PASSWORD) =>
      prod.inject({ method: 'POST', url: '/auth/email/verify', headers: viaCloudflare(), payload: { email, code, password } });

    const first = await start('Review@WildCard.test', PASSWORD);
    expect(first.json()).toEqual({ ok: true }); // no devCode in production
    expect(sent).not.toContain(REVIEW.email);
    expect((await verify(REVIEW.email, '000000')).statusCode).toBe(401);
    expect((await verify(REVIEW.email, REVIEW.code)).statusCode).toBe(200);
    expect((await start(REVIEW.email, 'not the password')).json()).toEqual({ ok: true });
    expect((await verify(REVIEW.email, REVIEW.code, 'not the password')).json().error.code).toBe('WRONG_PASSWORD');

    // Everyone else gets a random code by email.
    const other = `${randomUUID()}@test.local`;
    await start(other, PASSWORD);
    expect(sent).toContain(other);
    expect((await verify(other, REVIEW.code)).statusCode).toBe(401);
  });

  it('sends login codes through Resend', async () => {
    const requests: Array<{ url: string; init: RequestInit }> = [];
    const fake = (async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), init: init! });
      return new Response('{"id":"1"}', { status: 200 });
    }) as typeof fetch;
    await resendEmailSender('re_key', 'WildCard <login@wildcard.test>', fake).sendLoginCode('a@b.co', '123456');
    expect(requests[0]!.url).toBe('https://api.resend.com/emails');
    expect((requests[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer re_key');
    expect(JSON.parse(requests[0]!.init.body as string)).toMatchObject({ from: 'WildCard <login@wildcard.test>', to: ['a@b.co'], subject: '123456 is your Wildcard code' });
    // Resend refuses an Idempotency-Key over 256 characters: even the longest address (254) fits.
    const longest = `${'a'.repeat(64)}@${'b'.repeat(185)}.com`;
    await resendEmailSender('re_key', 'x@y.z', fake).sendLoginCode(longest, '123456');
    const key = (requests.at(-1)!.init.headers as Record<string, string>)['idempotency-key']!;
    expect(longest.length).toBe(254);
    expect(key.length).toBeLessThanOrEqual(256);
    expect(key).not.toContain(longest);

    const failing = (async () => new Response('nope', { status: 422 })) as typeof fetch;
    await expect(resendEmailSender('re_key', 'x@y.z', failing).sendLoginCode('a@b.co', '123456')).rejects.toThrow(/Resend error 422/);

    // A busy or unreachable Resend is tried once more; still failing, the sender says EMAIL_UNAVAILABLE.
    let calls = 0;
    const flaky = (async () => (++calls === 1 ? new Response('slow down', { status: 429 }) : new Response('{"id":"2"}', { status: 200 }))) as typeof fetch;
    await resendEmailSender('re_key', 'x@y.z', flaky, 0).sendLoginCode('a@b.co', '123456');
    expect(calls).toBe(2);
    const down = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    await expect(resendEmailSender('re_key', 'x@y.z', down, 0).sendLoginCode('a@b.co', '123456')).rejects.toMatchObject({ code: 'EMAIL_UNAVAILABLE' });
  });

  it('paces every call to Resend under its 10-a-second limit: a burst waits its turn, and past a few seconds says try again', async () => {
    let t = 0;
    const slept: number[] = [];
    const pacer = new SendPacer(8, () => t, async (ms) => void slept.push(ms));
    // 60 sign-ups in the same instant: the first goes now, the rest 125 ms apart, up to 6 s out.
    const turns = [];
    for (let i = 0; i < 60; i++) turns.push(await pacer.take(6_000));
    expect(turns.filter(Boolean)).toHaveLength(49);
    expect(slept.at(-1)).toBe(6_000);
    // A second later there is room again.
    t += 1_000;
    expect(await pacer.take(6_000)).toBe(true);

    // A sender whose turn won't come in time says EMAIL_UNAVAILABLE without calling Resend.
    let calls = 0;
    const ok = (async () => (calls++, new Response('{"id":"1"}', { status: 200 }))) as typeof fetch;
    const full = new SendPacer(1, () => 0, async () => {});
    await full.take(0);
    for (let i = 0; i < 6; i++) await full.take(6_000);
    await expect(resendEmailSender('re_key', 'x@y.z', ok, 0, full).sendLoginCode('a@b.co', '123456')).rejects.toMatchObject({ code: 'EMAIL_UNAVAILABLE' });
    expect(calls).toBe(0);
  });

  describe('a crowd signing up at once (more sign-in emails than our pace for Resend sends in a few seconds)', () => {
    // A pacer whose next turn is `secondsOut` away, on a clock the test moves; sleeping moves it.
    const jammed = (secondsOut: number) => {
      const at = { ms: 0 };
      const pacer = new SendPacer(1, () => at.ms, async (ms) => void (at.ms += ms));
      return pacer.take(0).then(async () => {
        for (let i = 1; i < secondsOut; i++) await pacer.take(secondsOut * 1000);
        at.ms = 0;
        return pacer;
      });
    };
    const crowded = async (secondsOut: number, resend: typeof fetch, inviteOnly = false) => {
      const told: { code: string }[] = [];
      const crowd = await buildApp({
        ctx: { ...ctx, alerts: { send: (a) => void told.push(a) } },
        geo: headerGeoProvider,
        payments: fakePayments,
        email: resendEmailSender('re_key', 'x@y.z', resend, 0, await jammed(secondsOut)),
        identity: ids.verifier,
        sessionSecret: 'x'.repeat(48),
        signup: { inviteOnly },
        exposeDevCodes: false,
        emailAuthPerIp: 1000,
        logger: false,
      });
      return { crowd, told };
    };
    const codesOut = (email: string) => handle.db.select().from(schema.emailLoginCodes).where(eq(schema.emailLoginCodes.email, email));
    const settled = () => new Promise((done) => setTimeout(done, 50));

    it('an email whose turn is under a minute off: the answer is OK at once, the code goes out in its turn, and it signs in', async () => {
      const sent: Array<{ to: string[]; subject: string }> = [];
      const resend = (async (_url: string | URL | Request, init?: RequestInit) => (sent.push(JSON.parse(init!.body as string)), new Response('{"id":"1"}', { status: 200 }))) as typeof fetch;
      const { crowd, told } = await crowded(30, resend);
      const email = `crowd-${randomUUID()}@b.co`;
      const res = await crowd.inject({ method: 'POST', url: '/auth/email/start', headers: REGION, payload: { email, password: PASSWORD } });
      expect([res.statusCode, res.json()]).toEqual([200, { ok: true }]);
      await settled();
      expect(sent.map((m) => m.to)).toEqual([[email]]);
      const code = /^(\d{6}) is your Wildcard code$/.exec(sent[0]!.subject)![1];
      const verified = await crowd.inject({ method: 'POST', url: '/auth/email/verify', headers: REGION, payload: { email, code } });
      expect(verified.statusCode).toBe(200);
      expect(verified.json().token).toBeTruthy();
      expect(told).toEqual([]);
      await crowd.close();
    });

    it('answers the same for an address that gets the other email (no account, no invite)', async () => {
      const sent: Array<{ to: string[]; subject: string }> = [];
      const resend = (async (_url: string | URL | Request, init?: RequestInit) => (sent.push(JSON.parse(init!.body as string)), new Response('{"id":"1"}', { status: 200 }))) as typeof fetch;
      const { crowd } = await crowded(30, resend, true);
      const email = `uninvited-${randomUUID()}@b.co`;
      const res = await crowd.inject({ method: 'POST', url: '/auth/email/start', headers: REGION, payload: { email, password: PASSWORD } });
      expect([res.statusCode, res.json()]).toEqual([200, { ok: true }]);
      await settled();
      expect(sent.map((m) => m.to)).toEqual([[email]]);
      expect(sent[0]!.subject).not.toMatch(/\d{6}/);
      await crowd.close();
    });

    it('a code Resend then refuses in its turn is taken back, and ops hear', async () => {
      let calls = 0;
      const resend = (async () => (calls++, new Response('down', { status: 500 }))) as typeof fetch;
      const { crowd, told } = await crowded(30, resend);
      const email = `crowd-refused-${randomUUID()}@b.co`;
      const res = await crowd.inject({ method: 'POST', url: '/auth/email/start', headers: REGION, payload: { email, password: PASSWORD } });
      expect(res.statusCode).toBe(200);
      // The refusal is handled after the answer: wait for its last step (ops hear), however slow the machine.
      await vi.waitFor(async () => expect([told.length, await codesOut(email)]).toEqual([1, []]), { timeout: 5000 });
      // Tried, and once more: then the code is gone (it reached nobody, so it is not one of the five).
      expect(calls).toBe(2);
      expect(await codesOut(email)).toEqual([]);
      expect(told.map((a) => a.code)).toEqual(['EMAIL_UNAVAILABLE']);
      await crowd.close();
    });

    it('past a minute of emails waiting, the player is still told to try again, Resend is not asked, and the code is taken back', async () => {
      let calls = 0;
      const resend = (async () => (calls++, new Response('{"id":"1"}', { status: 200 }))) as typeof fetch;
      const { crowd } = await crowded(90, resend);
      const email = `crowd-full-${randomUUID()}@b.co`;
      const res = await crowd.inject({ method: 'POST', url: '/auth/email/start', headers: REGION, payload: { email, password: PASSWORD } });
      expect([res.statusCode, res.json().error.code]).toEqual([503, 'EMAIL_UNAVAILABLE']);
      await settled();
      expect(calls).toBe(0);
      expect(await codesOut(email)).toEqual([]);
      await crowd.close();
    });

    it('an email Resend itself refuses is still told in the answer (an outage is not a crowd)', async () => {
      const resend = (async () => new Response('down', { status: 500 })) as typeof fetch;
      const quietPacer = await buildApp({
        ctx: { ...ctx, alerts: { send() {} } },
        geo: headerGeoProvider,
        payments: fakePayments,
        email: resendEmailSender('re_key', 'x@y.z', resend, 0, new SendPacer(8)),
        identity: ids.verifier,
        sessionSecret: 'x'.repeat(48),
        exposeDevCodes: false,
        emailAuthPerIp: 1000,
        logger: false,
      });
      const email = `outage-${randomUUID()}@b.co`;
      const res = await quietPacer.inject({ method: 'POST', url: '/auth/email/start', headers: REGION, payload: { email, password: PASSWORD } });
      expect([res.statusCode, res.json().error.code]).toEqual([503, 'EMAIL_UNAVAILABLE']);
      expect(await codesOut(email)).toEqual([]);
      await quietPacer.close();
    });
  });

  it('a code the email service never sent does not count toward the five an address gets', async () => {
    const down = await buildApp({
      ctx: { ...ctx, alerts: { send() {} } },
      geo: headerGeoProvider,
      payments: fakePayments,
      email: {
        name: 'down',
        async sendLoginCode() {
          throw new EmailUnavailable('Resend 429');
        },
      },
      identity: ids.verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: false,
      emailAuthPerIp: 1000,
      logger: false,
    });
    const email = `outage-${randomUUID()}@b.co`;
    // Eight taps on Send during an outage: every one says try again, none says too many codes.
    for (let i = 0; i < 8; i++) {
      const res = await down.inject({ method: 'POST', url: '/auth/email/start', headers: REGION, payload: { email, password: PASSWORD } });
      expect(res.json().error.code).toBe('EMAIL_UNAVAILABLE');
    }
    await down.close();
    // Once email is back, the first try works.
    expect((await app.inject({ method: 'POST', url: '/auth/email/start', headers: REGION, payload: { email, password: PASSWORD } })).statusCode).toBe(200);
  });

  it('answers 503 EMAIL_UNAVAILABLE (not 500) when the code email cannot be sent, and tells ops once', async () => {
    const told: { code: string; severity: string }[] = [];
    const down = await buildApp({
      ctx: { ...ctx, alerts: { send: (a) => void told.push(a) } },
      geo: headerGeoProvider,
      payments: fakePayments,
      email: {
        name: 'down',
        async sendLoginCode() {
          throw new EmailUnavailable('Resend unreachable');
        },
      },
      identity: ids.verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: false,
      emailAuthPerIp: 1000,
      logger: false,
    });
    const res = await down.inject({ method: 'POST', url: '/auth/email/start', headers: REGION, payload: { email: 'email-down@b.co', password: PASSWORD } });
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe('EMAIL_UNAVAILABLE');
    await down.inject({ method: 'POST', url: '/auth/email/start', headers: REGION, payload: { email: 'email-down-2@b.co', password: PASSWORD } });
    expect(told.map((a) => `${a.severity} ${a.code}`)).toEqual(['critical EMAIL_UNAVAILABLE']);
    await down.close();
  });

  it('Forgot password answers alike for any address, even when its email can not go out; ops hear', async () => {
    // An address with an account used to wait on the email (the send queue, Resend) or answer
    // "couldn't send", so anyone could time the answer to learn the address had an account.
    const told: { code: string; severity: string }[] = [];
    let release: () => void = () => undefined;
    const resendStuck = new Promise<void>((r) => (release = r));
    const down = await buildApp({
      ctx: { ...ctx, alerts: { send: (a) => void told.push(a) } },
      geo: headerGeoProvider,
      payments: fakePayments,
      email: {
        name: 'down',
        async sendLoginCode() {},
        async sendPasswordResetCode() {
          await resendStuck;
          throw new EmailUnavailable('Resend unreachable');
        },
      },
      identity: ids.verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: false,
      emailAuthPerIp: 1000,
      logger: false,
    });
    const member = `reset-member-${randomUUID()}@b.co`;
    await emailSignIn(member);
    const ask = (email: string) => down.inject({ method: 'POST', url: '/auth/password/reset/start', headers: REGION, payload: { email } });
    const known = await ask(member);
    const unknown = await ask(`reset-nobody-${randomUUID()}@b.co`);
    // Answered while the email is still stuck: same status, same body.
    expect([known.statusCode, known.body]).toEqual([200, '{"ok":true}']);
    expect([unknown.statusCode, unknown.body]).toEqual([200, '{"ok":true}']);
    expect(told).toEqual([]);
    release();
    // The send fails after the answer: ops hear, and the unsent code doesn't count toward the five.
    await expect.poll(() => told.map((a) => `${a.severity} ${a.code}`)).toEqual(['critical EMAIL_UNAVAILABLE']);
    await expect
      .poll(async () => (await handle.db.select().from(schema.emailLoginCodes).where(eq(schema.emailLoginCodes.email, member))).filter((c) => c.purpose === 'password_reset').length)
      .toBe(0);
    await down.close();
  });

  it.each(['development', 'test'])('keeps mail local and Whop in its sandbox in %s', (NODE_ENV) => {
    const base = { NODE_ENV, SESSION_SECRET: 'x'.repeat(48), SEED_ENCRYPTION_KEY: 'k' };
    const email = { RESEND_API_KEY: 'test-key', EMAIL_FROM: 'a@b.co' };
    const whop = { WHOP_API_KEY: 'whop-api-key', WHOP_ACCOUNT_ID: 'biz_test123', WHOP_WEBHOOK_SECRET: 'ws_secret' };
    expect(() => loadEnv({ ...base, ...email, EMAIL_PROVIDER: 'resend' })).toThrow(/Resend/);
    expect(() => loadEnv({ ...base, ...email, ALERT_EMAIL: 'ops@b.co' })).toThrow(/Resend/);
    expect(() => loadEnv({ ...base, ...whop, PAYMENTS_PROVIDER: 'whop', WHOP_ENV: 'production' })).toThrow(/WHOP_ENV/);
    // Webhooks and jobs can use the account even with deposits closed.
    expect(() => loadEnv({ ...base, ...whop, PAYMENTS_PROVIDER: 'none', WHOP_ENV: 'production' })).toThrow(/WHOP_ENV/);
    expect(loadEnv({ ...base, ...whop, PAYMENTS_PROVIDER: 'whop' }).WHOP_ENV).toBe('sandbox');
  });

  it('refuses to boot in production without real providers', () => {
    const base = { DATABASE_URL: 'postgres://u:p@db.example.com/wildcard', SESSION_SECRET: 'x'.repeat(48), SEED_ENCRYPTION_KEY: 'k', NODE_ENV: 'production', JOB_SECRET: 'j'.repeat(32), ALERT_EMAIL: 'ops@b.co', WHOP_ENV: 'production' };
    const apple = { APPLE_TEAM_ID: 'T', APPLE_KEY_ID: 'K', APPLE_PRIVATE_KEY: 'pem' };
    const geo = { GEOIP_PROVIDER: 'cloudflare', ORIGIN_SECRET: SECRET };
    const email = { EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're', EMAIL_FROM: 'a@b.co' };
    const whop = { PAYMENTS_PROVIDER: 'whop', WHOP_API_KEY: 'whop-api-key', WHOP_ACCOUNT_ID: 'biz_test123', WHOP_WEBHOOK_SECRET: 'ws_secret', WHOP_RETURN_URL_WEB: 'https://app.example.com/wallet/return' };
    expect(() => loadEnv({ ...base, ...apple, ...geo, ...email })).toThrow(/PAYMENTS_PROVIDER=fake/);
    // Production needs the managed Postgres, not a local one.
    expect(() => loadEnv({ ...base, ...apple, ...geo, ...email, ...whop, DATABASE_URL: 'postgres://localhost:5432/rip_dev' })).toThrow(/DATABASE_URL/);
    expect(() => loadEnv({ ...base, ...apple, ...email, ...whop })).toThrow(/GEOIP_PROVIDER=header/);
    expect(() => loadEnv({ ...base, ...apple, ...email, ...whop, GEOIP_PROVIDER: 'cloudflare' })).toThrow(/ORIGIN_SECRET/);
    expect(() => loadEnv({ ...base, ...apple, ...geo, ...whop })).toThrow(/EMAIL_PROVIDER=console/);
    expect(() => loadEnv({ ...base, ...geo, ...email, ...whop })).toThrow(/APPLE_TEAM_ID/);
    expect(() => loadEnv({ ...base, ...apple, ...geo, ...email, ...whop, REVIEW_ACCOUNT_EMAIL: 'r@b.co' })).toThrow(/REVIEW_ACCOUNT/);
    expect(() => loadEnv({ ...base, ...apple, ...geo, ...email, PAYMENTS_PROVIDER: 'whop' })).toThrow(/WHOP_API_KEY/);
    expect(() => loadEnv({ ...base, ...apple, ...geo, ...email, ...whop, WITHDRAWALS_ENABLED: 'true' })).toThrow(/PAYOUTS_PROVIDER/);
    // Nothing watching the money: refused.
    expect(() => loadEnv({ ...base, ...apple, ...geo, ...email, ...whop, JOB_SECRET: undefined })).toThrow(/JOB_SECRET/);
    expect(() => loadEnv({ ...base, ...apple, ...geo, ...email, ...whop, ALERT_EMAIL: undefined })).toThrow(/ALERT_EMAIL/);
    expect(() => loadEnv({ ...base, ...apple, ...geo, ...email, ...whop, WHOP_ENV: 'sandbox' })).toThrow(/WHOP_ENV/);
    // Railway provides PORT.
    expect(loadEnv({ ...base, ...apple, ...geo, ...email, ...whop, PORT: '8080' })).toMatchObject({ API_PORT: 8080, NODE_ENV: 'production' });
  });
});
