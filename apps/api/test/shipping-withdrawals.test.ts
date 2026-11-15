import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import {
  activatePack,
  addToPool,
  cancelShipment,
  checkLedgerInvariants,
  createPack,
  ensureSystemAccounts,
  intakeItem,
  markShipmentShipped,
  markWithdrawalPaid,
  rejectWithdrawal,
  type CoreContext,
} from '@rip/core';
import { buildApp } from '../src/app';
import { fakePayments, headerGeoProvider, type IdentityInfo, type KycResult, type PayoutsProvider } from '../src/providers';
import { whopSignedHeaders } from './whop-sign';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';

const handle = createTestDb();
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({ FRAGRANCE_BATCH_VERIFIER: 'fixture' }),
  seedKey: randomBytes(32),
  alerts: { send() {} },
  now: () => new Date(),
};
const WEBHOOK_SECRET = 'ws_test_secret_shipping';
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';
const admin = { type: 'system', name: 'test' } as const;

let closed: FastifyInstance; // withdrawals switched off (the default)
let open: FastifyInstance; // withdrawals switched on
let cheapPack: string; // every bottle under $100: $9.99 shipping
let dearPack: string; // every bottle $100+: free shipping

async function makePack(slug: string, values: number[]): Promise<string> {
  const ids: string[] = [];
  for (const [i, guide] of values.entries()) {
    const { item } = await intakeItem(ctx, admin, {
      categoryId: 'fragrances',
      title: `${slug} ${i}`,
      attributes: {
        brand: 'Test House', name: `${slug} ${i}`, concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100,
        family: 'woody', batchCode: `${slug.slice(0, 1).toUpperCase()}${String(i).padStart(5, '0')}`, productionYear: null, discontinued: false,
        guideValueCents: String(guide),
      },
      costBasisCents: BigInt(guide) / 2n,
    });
    ids.push(item.id);
  }
  const pack = await createPack(ctx, admin, {
    slug, name: slug, categoryId: 'fragrances', tier: 'starter', priceCents: 2500n,
    targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 10_000_000,
  });
  await addToPool(ctx, admin, pack.id, ids.map((itemId) => ({ itemId, weight: 1 })));
  await activatePack(ctx, admin, pack.id);
  return pack.id;
}

// Like Whop: the first check makes the user's account at the provider; with `selfieNext` it then
// needs the hosted ID + selfie step, otherwise it passes at once. Webhooks re-read `kycState`.
const kycCalls: IdentityInfo[] = [];
const kycState = new Map<string, KycResult['status']>();
const linked = new Set<string>();
let selfieNext = false;
const providerAccount = (userId: string) => `biz_t${userId.replaceAll('-', '').slice(0, 16)}`;
const testPayouts: PayoutsProvider = {
  name: 'test',
  async verifyIdentity(info) {
    kycCalls.push(info);
    await handle.db.update(schema.users).set({ payoutProviderAccountId: providerAccount(info.userId) }).where(eq(schema.users.id, info.userId));
    const status = selfieNext ? 'pending' : 'verified';
    kycState.set(info.userId, status);
    return status === 'pending' ? { status, url: 'https://verify.example/selfie' } : { status, url: null };
  },
  async identityStatus(userId) {
    return kycState.get(userId) ?? null;
  },
  async payoutAccountLinkUrl(userId) {
    return `https://bank-link.example/${userId}`;
  },
  async payoutAccount(userId) {
    return linked.has(userId) ? { token: 'bank_tok', label: 'Bank ••••1234', speed: 'standard' } : null;
  },
  async sendPayout({ withdrawalId }) {
    return { reference: `test:${withdrawalId}` };
  },
};

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  const base = {
    ctx,
    geo: headerGeoProvider,
    payments: fakePayments,
    email: { name: 'test', async sendLoginCode() {} },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    whopWebhookSecrets: [WEBHOOK_SECRET],
    logger: false,
  };
  closed = await buildApp(base);
  open = await buildApp({ ...base, withdrawalsEnabled: true, payouts: testPayouts });
  cheapPack = await makePack('cheap', [4500, 5000, 6000, 7000, 8000, 9000]);
  dearPack = await makePack('dear', [12000, 15000, 18000, 20000]);
});

afterAll(async () => {
  await closed.close();
  await open.close();
  await handle.close();
});

async function signIn(app: FastifyInstance, email = `${randomUUID()}@test.local`): Promise<string> {
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: REGION });
  const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION });
  expect(verify.statusCode).toBe(200);
  const token: string = verify.json().token;
  const res = await app.inject({ method: 'PUT', url: '/me/eligibility', headers: auth(token), payload: { region: 'NC', acceptTerms: true } });
  expect(res.statusCode).toBe(200);
  return token;
}

/** Legal name, birthday and address: what the ID check is run against. */
async function completeProfile(app: FastifyInstance, token: string) {
  expect((await app.inject({ method: 'PUT', url: '/me/profile', headers: auth(token), payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } })).statusCode).toBe(200);
  expect((await app.inject({ method: 'PUT', url: '/me/address', headers: auth(token), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } })).statusCode).toBe(200);
}

const auth = (token: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...REGION, ...extra });
const key = () => `k-${randomUUID()}`;

async function deposit(app: FastifyInstance, token: string, cents: number) {
  const res = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: String(cents) } });
  expect(res.statusCode).toBe(200);
}

async function buy(app: FastifyInstance, token: string, packId: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(token, { 'idempotency-key': key() }), payload: {} });
  expect(res.statusCode).toBe(200);
  return res.json().pull.id;
}

async function setAddress(app: FastifyInstance, token: string, region: string, recipientName?: string) {
  const res = await app.inject({
    method: 'PUT',
    url: '/me/address',
    headers: auth(token),
    payload: { line1: '100 E Franklin St', city: 'Somewhere', region, postalCode: '27514', ...(recipientName ? { recipientName } : {}) },
  });
  expect(res.statusCode).toBe(200);
}

const ship = (app: FastifyInstance, token: string, pullId: string, idem = key(), body: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url: `/pulls/${pullId}/ship`, headers: auth(token, { 'idempotency-key': idem }), payload: body });

async function balance(app: FastifyInstance, token: string): Promise<string> {
  return (await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().balanceCents;
}

describe('Shipping', () => {
  it('asks for an address and a name, refuses air-only states, charges $9.99 under $100', async () => {
    const token = await signIn(closed);
    await deposit(closed, token, 5000);
    const pullId = await buy(closed, token, cheapPack);

    let quote = (await closed.inject({ method: 'GET', url: `/pulls/${pullId}/ship-quote`, headers: auth(token) })).json().quote;
    expect(quote).toMatchObject({ feeCents: '999', blockedReason: 'ADDRESS_REQUIRED', address: null });
    expect((await ship(closed, token, pullId)).json().error.code).toBe('ADDRESS_REQUIRED');

    // An address without a name still can't ship.
    await setAddress(closed, token, 'NC');
    expect((await ship(closed, token, pullId)).json().error.code).toBe('ADDRESS_REQUIRED');

    // Fragrance is ground-only: no Alaska.
    await setAddress(closed, token, 'AK', 'Pat Doe');
    quote = (await closed.inject({ method: 'GET', url: `/pulls/${pullId}/ship-quote`, headers: auth(token) })).json().quote;
    expect(quote.blockedReason).toBe('SHIP_REGION_BLOCKED');
    const ak = await ship(closed, token, pullId);
    expect(ak.statusCode).toBe(451);
    expect(ak.json().error.code).toBe('SHIP_REGION_BLOCKED');

    // A later edit without a name keeps the saved one.
    await setAddress(closed, token, 'NC');
    quote = (await closed.inject({ method: 'GET', url: `/pulls/${pullId}/ship-quote`, headers: auth(token) })).json().quote;
    expect(quote).toMatchObject({ feeCents: '999', blockedReason: null, address: { recipientName: 'Pat Doe', region: 'NC' } });

    // The fee the user saw must still hold.
    expect((await ship(closed, token, pullId, key(), { expectedFeeCents: '0' })).json().error.code).toBe('PRICE_CHANGED');

    const idem = key();
    const res = await ship(closed, token, pullId, idem, { expectedFeeCents: '999' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ shipment: { status: 'requested', feeCents: '999', address: { recipientName: 'Pat Doe' } }, pull: { status: 'ship_requested' }, balanceCents: '1501' });
    const again = await ship(closed, token, pullId, idem, { expectedFeeCents: '999' });
    expect(again.json().shipment.id).toBe(res.json().shipment.id);
    expect(await balance(closed, token)).toBe('1501');

    // It has left the collection and can't be sold back.
    const vault = (await closed.inject({ method: 'GET', url: '/vault', headers: auth(token) })).json();
    expect(JSON.stringify(vault)).not.toContain(pullId);
    const sell = await closed.inject({ method: 'POST', url: `/pulls/${pullId}/sell`, headers: auth(token, { 'idempotency-key': key() }), payload: {} });
    expect(sell.statusCode).toBe(409);
    expect((await ship(closed, token, pullId)).statusCode).toBe(409);

    const list = (await closed.inject({ method: 'GET', url: '/shipments', headers: auth(token) })).json().shipments;
    expect(list).toHaveLength(1);

    // Ops cancels before it leaves: fee back, bottle back.
    await cancelShipment(ctx, admin, res.json().shipment.id, 'test');
    expect(await balance(closed, token)).toBe('2500');
    const pull = (await closed.inject({ method: 'GET', url: `/pulls/${pullId}`, headers: auth(token) })).json();
    expect(pull.status).toBe('vaulted');

    // Ship again, then ops marks it shipped.
    const second = await ship(closed, token, pullId);
    expect(second.statusCode).toBe(200);
    const shipped = await markShipmentShipped(ctx, admin, second.json().shipment.id, 'UPS', '1Z999');
    expect(shipped).toMatchObject({ status: 'shipped', carrier: 'UPS', trackingNumber: '1Z999' });
    const after = (await closed.inject({ method: 'GET', url: '/shipments', headers: auth(token) })).json().shipments;
    expect(after[0]).toMatchObject({ status: 'shipped', trackingNumber: '1Z999' });
  });

  it('ships bottles worth $100+ free', async () => {
    const token = await signIn(closed);
    await deposit(closed, token, 2500);
    const pullId = await buy(closed, token, dearPack);
    await setAddress(closed, token, 'NC', 'Sam Doe');
    const res = await ship(closed, token, pullId);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ shipment: { feeCents: '0' }, balanceCents: '0' });
  });

  it('refuses when the balance can not cover the fee', async () => {
    const token = await signIn(closed);
    await deposit(closed, token, 2600);
    const pullId = await buy(closed, token, cheapPack);
    await setAddress(closed, token, 'NC', 'Lee Doe');
    const res = await ship(closed, token, pullId);
    expect(res.statusCode).toBe(402);
    expect(res.json().error).toMatchObject({ code: 'INSUFFICIENT_FUNDS', details: { priceCents: '999', availableCents: '100' } });
  });
});

describe('Withdrawals', () => {
  it('stay closed while the switch is off', async () => {
    const token = await signIn(closed);
    await deposit(closed, token, 2000);
    const wallet = (await closed.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json();
    expect(wallet).toMatchObject({ withdrawalsEnabled: false, withdrawableCents: '0', unplayedCents: '2000', kycStatus: 'none' });
    const res = await closed.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: '1000' } });
    expect(res.json().error.code).toBe('FEATURE_DISABLED');
    expect((await closed.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token) })).json().error.code).toBe('FEATURE_DISABLED');
  });

  it('need an ID check and only pay out money that has been played', async () => {
    const token = await signIn(open);
    await completeProfile(open, token);
    await deposit(open, token, 5000);
    const withdraw = (cents: string, idem = key()) =>
      open.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': idem }), payload: { amountCents: cents } });

    expect((await withdraw('1000')).json().error.code).toBe('KYC_REQUIRED');
    // No bank linking before the ID check.
    expect((await open.inject({ method: 'POST', url: '/me/payout-account/link', headers: auth(token) })).json().error.code).toBe('KYC_REQUIRED');
    const id = await open.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token) });
    expect(id.json()).toMatchObject({ status: 'verified', verificationUrl: null });
    // The check is prefilled with what sign-up collected.
    expect(kycCalls.at(-1)).toMatchObject({ firstName: 'Test', lastName: 'User', dateOfBirth: '1990-04-12', address: { region: 'NC', country: 'US' } });

    // Then a bank account or debit card, linked on the provider's page.
    const userId: string = (await open.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().user.id;
    expect((await withdraw('1000')).json().error.code).toBe('PAYOUT_ACCOUNT_REQUIRED');
    expect((await open.inject({ method: 'GET', url: '/me/payout-account', headers: auth(token) })).json()).toEqual({ account: null });
    const link = await open.inject({ method: 'POST', url: '/me/payout-account/link', headers: auth(token) });
    expect(link.json()).toEqual({ url: `https://bank-link.example/${userId}` });
    linked.add(userId);
    expect((await open.inject({ method: 'GET', url: '/me/payout-account', headers: auth(token) })).json()).toEqual({ account: { label: 'Bank ••••1234' } });

    // Deposited money hasn't been played yet.
    let w = (await open.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json();
    expect(w).toMatchObject({ withdrawalsEnabled: true, balanceCents: '5000', unplayedCents: '5000', withdrawableCents: '0', kycStatus: 'verified' });
    expect((await withdraw('1000')).json().error.code).toBe('INSUFFICIENT_FUNDS');

    // Playing $25 leaves $25 still to play; selling the pull back makes the sale withdrawable.
    const pullId = await buy(open, token, cheapPack);
    w = (await open.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json();
    expect(w).toMatchObject({ balanceCents: '2500', unplayedCents: '2500', withdrawableCents: '0' });
    const sold = await open.inject({ method: 'POST', url: `/pulls/${pullId}/sell`, headers: auth(token, { 'idempotency-key': key() }), payload: {} });
    expect(sold.statusCode).toBe(200);
    const soldFor = BigInt(sold.json().soldForCents);
    w = (await open.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json();
    expect(BigInt(w.withdrawableCents)).toBe(soldFor);

    expect((await withdraw('999')).json().error.code).toBe('VALIDATION');
    expect((await withdraw((soldFor + 1n).toString())).json().error.code).toBe('INSUFFICIENT_FUNDS');

    const idem = key();
    const ok = await withdraw('1000', idem);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().withdrawal).toMatchObject({ status: 'requested', amountCents: '1000' });
    expect((await withdraw('1000', idem)).json().withdrawal.id).toBe(ok.json().withdrawal.id);
    expect(BigInt(ok.json().balanceCents)).toBe(2500n + soldFor - 1000n);

    const paid = await markWithdrawalPaid(ctx, admin, ok.json().withdrawal.id, 'ach-123');
    expect(paid.status).toBe('paid');

    const second = await withdraw('1000');
    await rejectWithdrawal(ctx, admin, second.json().withdrawal.id, 'test');
    expect(BigInt(await balance(open, token))).toBe(2500n + soldFor - 1000n);

    const report = await checkLedgerInvariants(handle.db);
    expect(report).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('sends the user to finish the ID check when it needs more, and records the result from the webhook', async () => {
    const token = await signIn(open);
    await completeProfile(open, token);
    const userId: string = (await open.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().user.id;
    const kyc = async () => (await handle.db.select({ k: schema.users.kycStatus }).from(schema.users).where(eq(schema.users.id, userId)))[0]!.k;
    selfieNext = true;
    const started = await open.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token) });
    selfieNext = false;
    expect(started.json()).toEqual({ status: 'pending', verificationUrl: 'https://verify.example/selfie' });
    expect(await kyc()).toBe('pending');

    // Whop's events name the user's subaccount; the status is read back from the provider.
    const send = (type: string, secret = WEBHOOK_SECRET) => {
      const body = JSON.stringify({ id: `msg_${key()}`, type, api_version: 'v1', account_id: providerAccount(userId), data: { id: 'idpf_test' } });
      return open.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, secret), payload: body });
    };
    expect((await send('identity_profile.updated', 'ws_wrong_secret')).statusCode).toBe(401);
    kycState.set(userId, 'rejected');
    expect((await send('identity_profile.updated')).statusCode).toBe(200);
    expect(await kyc()).toBe('rejected');
    await send('verification.succeeded');
    expect(await kyc()).toBe('verified');
  });
});

describe('Blocked accounts', () => {
  it('lose their session and can not sign back in', async () => {
    const email = `${randomUUID()}@test.local`;
    const token = await signIn(closed, email);
    await handle.db.update(schema.users).set({ blockedAt: new Date() }).where(eq(schema.users.email, email));
    expect((await closed.inject({ method: 'GET', url: '/me', headers: auth(token) })).statusCode).toBe(401);
    const start = await closed.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: REGION });
    const verify = await closed.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION });
    expect(verify.statusCode).toBe(403);
    expect(verify.json().error.code).toBe('ACCOUNT_BLOCKED');
  });
});
