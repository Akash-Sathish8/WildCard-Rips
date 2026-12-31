/**
 * Every Apple Pay / Google Pay charge is written down before Whop is asked, so a page that reloaded (or
 * a server that died) mid-charge can still say how it stands, and nobody is charged twice meanwhile.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { schema } from '@rip/db';
import { eq } from 'drizzle-orm';
import { CHARGE_ANSWER_MS, beginCharge, checkLedgerInvariants, ensureSystemAccounts, type Alert, type CoreContext, type PaymentsProvider } from '@rip/core';
import { buildApp } from '../src/app';
import { CHARGE_STUCK_MS, creditMissedDeposits } from '../src/deposit-watch';
import { headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { whopPayments } from '../src/whop';
import { testIdentity } from './identity-keys';
import { withWhopContract } from './whop-contract';
import { whopSignedHeaders } from './whop-sign';

const handle = createTestDb();
let clockSkewMs = 0;
const alerts: string[] = [];
const sent: Alert[] = [];
let emailDown = false;
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: {
    send: (a) => {
      if (emailDown) throw new Error('email is down');
      alerts.push(a.code);
      sent.push(a);
    },
  },
  now: () => new Date(Date.now() + clockSkewMs),
};
const SECRET = 'ws_test_webhook_secret_for_tests';
const REGION = { 'x-dev-region': 'US-NC' };
const DECLINE_WORDS = 'Your card ending 4242 was declined.';

interface Payment {
  id: string;
  status: string;
  metadata: Record<string, string>;
  price: number;
}
/** Every charge that reached Whop, as Whop has it. */
let atWhop: Payment[] = [];
/** How Whop answers the next charges: a payment in this status, an HTTP refusal, or no answer at all. */
let answer: { status: string } | { http: number; body?: string } | 'never' = { status: 'pending' };
/** Whop's list of payments is down (a 500). */
let listDown = false;
/** Whop takes this long over a charge: until it is let go. */
let hold: Promise<void> | null = null;

const money = (n: number) => ({ amount: n.toFixed(2), currency: 'usd' });
const asWhop = (p: Payment) => ({
  id: p.id,
  account_id: 'biz_ours',
  status: p.status,
  currency: 'usd',
  created_at: new Date(Date.now() - 12 * 60_000).toISOString(),
  paid_at: p.status === 'paid' ? new Date(Date.now() - 11 * 60_000).toISOString() : null,
  metadata: p.metadata,
  subtotal: money(p.price),
  total: money(p.price * 1.0725),
  refunded_amount: money(0),
  client_secret: 'secret_1',
  failure_message: p.status === 'failed' ? DECLINE_WORDS : null,
});

const whopFetch = withWhopContract(
  async (url, init) => {
    const path = url.replace('https://sandbox-api.whop.com/api/v1', '');
    const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
    const body = init.body ? (JSON.parse(init.body as string) as { variant: { initial_price: number }; metadata: Record<string, string> }) : null;
    if (path === '/checkout_configurations') return json({ id: 'ch_1', purchase_url: 'https://whop.com/checkout/ch_1' });
    if (path === '/payment_quotes') return json({ id: `pq_${randomUUID()}`, total: money(body!.variant.initial_price * 1.0725) });
    if (path === '/payments') {
      const now = answer;
      const p: Payment = { id: `pay_${randomBytes(7).toString('hex')}A1`, status: typeof now === 'object' && 'status' in now ? now.status : 'pending', metadata: body!.metadata, price: body!.variant.initial_price };
      atWhop.push(p);
      if (hold) await hold;
      if (now === 'never') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      if ('http' in now && now.body !== undefined) return new Response(now.body, { status: now.http });
      if ('http' in now) return json({ error: { type: 'invalid_request', message: DECLINE_WORDS } }, now.http);
      return json(asWhop(p));
    }
    if (path.startsWith('/payments?') && listDown) return json({ error: { type: 'api_error', message: 'Something went wrong' } }, 500);
    if (path.startsWith('/payments?')) return json({ data: atWhop.filter((p) => p.status === 'paid').map(asWhop), page_info: { has_next_page: false, end_cursor: null } });
    const one = atWhop.find((p) => path === `/payments/${p.id}`);
    return one ? json(asWhop(one)) : json({ error: { type: 'not_found', message: 'Not found' } }, 404);
  },
  { apiKey: 'whop_test', primaryAccountId: 'biz_ours' },
).fetch;

let app: FastifyInstance;
let whop: PaymentsProvider;
beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  whop = whopPayments({ env: 'sandbox', apiKey: 'whop_test', accountId: 'biz_ours', returnUrls: { app: 'wildcardrips://wallet/return', web: 'https://app.test/wallet/return' }, fetch: whopFetch });
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: whop,
    paymentProviders: [whop],
    whopWebhookSecrets: [SECRET],
    email: { name: 'test', async sendLoginCode() {} },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    logger: false,
  });
});
afterEach(() => {
  atWhop = [];
  answer = { status: 'pending' };
  hold = null;
  clockSkewMs = 0;
  alerts.length = 0;
  sent.length = 0;
  emailDown = false;
  listDown = false;
});
afterAll(async () => {
  expect(await checkLedgerInvariants(handle.db)).toEqual({ cacheMismatches: [], overdrawnUsers: [], totalSum: 0n, unbalancedTransactions: [] });
  await app.close();
  await handle.close();
});

async function newPlayer() {
  const email = `${randomUUID()}@test.local`;
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: 'correct horse battery' }, headers: REGION });
  const token: string = (await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION })).json().token;
  const headers = { authorization: `Bearer ${token}`, ...REGION };
  await app.inject({ method: 'PUT', url: '/me/eligibility', headers, payload: { region: 'NC', acceptTerms: true } });
  await app.inject({ method: 'PUT', url: '/me/profile', headers, payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } });
  await app.inject({ method: 'PUT', url: '/me/address', headers, payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } });
  const key = `dep-${randomUUID()}`;
  const open = async () => (await app.inject({ method: 'POST', url: '/wallet/deposit', headers: { ...headers, 'idempotency-key': key }, payload: { amountCents: '2500' } })).json();
  const id: string = (await open()).deposit.id;
  return {
    id,
    headers,
    /** The same deposit asked for again (its checkout, while it can be paid). */
    open,
    async pay(chargeId?: string) {
      const quoteId = (await app.inject({ method: 'POST', url: `/wallet/deposits/${id}/apple-pay/quote`, headers })).json().quoteId as string;
      return app.inject({ method: 'POST', url: `/wallet/deposits/${id}/apple-pay`, headers, payload: { quoteId, confirmationToken: `ctok_${randomBytes(8).toString('hex')}`, chargeId } });
    },
    look: async () => (await app.inject({ method: 'GET', url: `/wallet/deposits/${id}`, headers })).json(),
  };
}
type Player = Awaited<ReturnType<typeof newPlayer>>;
const chargeOf = async (p: Player) => (await p.look()).charge;

async function webhook(type: 'payment.succeeded' | 'payment.failed', data: Record<string, unknown>) {
  const body = JSON.stringify({ id: `evt_${randomUUID()}`, type, data });
  expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, SECRET), payload: body })).statusCode).toBe(200);
}
const quiet = { info() {}, error() {}, warn() {} } as never;

/** Another charge of this deposit is turned away without Whop hearing of it, and no checkout is offered either. */
async function refusesAnother(p: Player) {
  const before = atWhop.length;
  const again = await p.pay(randomUUID());
  expect(again.statusCode).toBe(502);
  // The code every app reads as "maybe charged": never an invitation to pay again.
  expect(again.json().error.code).toBe('PAYMENT_UNCONFIRMED');
  expect(atWhop).toHaveLength(before);
  expect(await p.open()).toMatchObject({ deposit: { id: p.id, status: 'pending' }, checkoutUrl: null, checkoutId: null });
}

describe('a wallet charge is written down before Whop is asked', () => {
  it('no charge yet: says so, and the checkout is there', async () => {
    const p = await newPlayer();
    expect(await chargeOf(p)).toBeNull();
    expect(await p.open()).toMatchObject({ checkoutId: 'ch_1' });
  });

  for (const [how, reply, reason] of [
    ['refused', { http: 400 }, 'declined'],
    ['answered as failed', { status: 'failed' }, 'declined'],
    ['turned away as too busy (by type)', { http: 429, body: '{"error":{"type":"rate_limit"}}' }, 'busy'],
    ['turned away as too busy (by code)', { http: 429, body: '{"error":{"type":"invalid_request","code":"rate_limit_exceeded"}}' }, 'busy'],
    ['turned away as too many', { http: 429, body: '{"error":{"type":"too_many_requests"}}' }, 'busy'],
  ] as const) {
    it(`${how}: declined, with our own reason only, and the deposit can be paid again`, async () => {
      const p = await newPlayer();
      const [first, second] = [randomUUID(), randomUUID()];
      answer = reply;
      const told = await p.pay(first);
      if (reason === 'busy') expect([told.statusCode, told.json().error.code]).toEqual([503, 'BUSY']);
      expect(await chargeOf(p)).toEqual({ id: first, status: 'declined', reason });
      const [row] = await handle.db.select().from(schema.depositCharges).where(eq(schema.depositCharges.depositId, p.id));
      // Not in the ids: a random one can hold these digits.
      expect(JSON.stringify(row).replace(/[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}/g, '')).not.toMatch(/ctok_|\b4242\b/);
      expect(await p.open()).toMatchObject({ checkoutId: 'ch_1' });

      answer = { status: 'paid' };
      expect((await p.pay(second)).json()).toMatchObject({ status: 'paid' });
      expect(atWhop.map((c) => c.metadata.charge_id)).toEqual([first, second]);
      // The latest one is what's told.
      expect(await chargeOf(p)).toEqual({ id: second, status: 'paid', reason: null });
      // Taken, not credited yet: still nothing else may charge.
      await refusesAnother(p);
    });
  }

  it('Whop still deciding: in flight until its webhook says declined, then it can be paid again', async () => {
    const p = await newPlayer();
    const id = randomUUID();
    expect((await p.pay(id)).json()).toEqual({ status: 'pending', clientSecret: 'secret_1' });
    expect(await chargeOf(p)).toEqual({ id, status: 'in_flight', reason: null });
    await refusesAnother(p);
    await webhook('payment.failed', { ...asWhop(atWhop[0]!), status: 'failed' });
    expect(await chargeOf(p)).toEqual({ id, status: 'declined', reason: 'declined' });
    expect((await p.pay(randomUUID())).statusCode).toBe(200);
    expect(atWhop).toHaveLength(2);
  });

  it('no answer: unknown, and only what Whop reports of that charge settles it', async () => {
    const p = await newPlayer();
    const id = randomUUID();
    answer = 'never';
    expect((await p.pay(id)).json().error.code).toBe('PAYMENT_UNCONFIRMED');
    expect(await chargeOf(p)).toEqual({ id, status: 'unknown', reason: null });
    await refusesAnother(p);
    // Another payment of the same deposit failing (a card at the checkout) says nothing about this one.
    await webhook('payment.failed', { id: 'pay_card1', account_id: 'biz_ours', status: 'failed', metadata: { deposit_id: p.id } });
    await webhook('payment.failed', { id: 'pay_card2', account_id: 'biz_ours', status: 'failed', metadata: { deposit_id: p.id, charge_id: 'not-ours' } });
    expect(await chargeOf(p)).toMatchObject({ status: 'unknown' });
    await refusesAnother(p);
    atWhop[0]!.status = 'paid';
    await webhook('payment.succeeded', asWhop(atWhop[0]!));
    expect(await p.look()).toMatchObject({ deposit: { status: 'succeeded' }, charge: { id, status: 'paid' }, balanceCents: '2500' });
    // A decline turning up late undoes nothing.
    await webhook('payment.failed', { ...asWhop(atWhop[0]!), status: 'failed' });
    expect(await chargeOf(p)).toMatchObject({ status: 'paid' });
  });

  for (const [what, http, body] of [
    ['an empty error', 400, '{"error":{}}'],
    ["a code that isn't text", 402, '{"error":{"type":"invalid_request","code":["card_declined"]}}'],
    ["a blank code and a type we don't know", 422, '{"error":{"type":"something_new","code":" "}}'],
    ["a type that doesn't come with that status", 402, '{"error":{"type":"invalid_request"}}'],
    ['a code, though an earlier request is still running', 409, '{"error":{"type":"conflict","code":"idempotency_request_in_progress"}}'],
    ['a code, though it was only too early', 425, '{"error":{"type":"invalid_request","code":"too_early"}}'],
    ["a proxy's page", 429, '<html><body>Too Many Requests</body></html>'],
    ["a type that isn't Whop's own word for it", 429, '{"error":{"type":"rate_limit_error"}}'],
    ['an empty body', 400, ''],
    ['a page of HTML', 403, '<html><body>Payment declined</body></html>'],
  ] as const) {
    it(`a ${http} with ${what} is not a decline: unknown, ops hear, no other charge goes out, and the deposit watch credits it`, async () => {
      const p = await newPlayer();
      const id = randomUUID();
      answer = { http, body };
      expect((await p.pay(id)).json().error.code).toBe('PAYMENT_UNCONFIRMED');
      expect(await chargeOf(p)).toEqual({ id, status: 'unknown', reason: null });
      expect(alerts).toContain('DEPOSIT_WALLET_PAY_FAILED');
      expect(await handle.db.select().from(schema.paymentDeclines).where(eq(schema.paymentDeclines.depositId, p.id))).toEqual([]);
      await refusesAnother(p);
      // Whop had taken it after all.
      atWhop[0]!.status = 'paid';
      expect(await creditMissedDeposits(ctx, whop, quiet)).toMatchObject({ credited: 1 });
      expect(await p.look()).toMatchObject({ deposit: { status: 'succeeded' }, charge: { id, status: 'paid' }, balanceCents: '2500' });
    });
  }

  for (const [http, error] of [
    [402, { code: 'card_declined' }],
    [400, { type: 'bad_request', message: DECLINE_WORDS }],
    [400, { type: 'invalid_parameters', message: DECLINE_WORDS }],
    [422, { type: 'invalid_request', code: '', message: DECLINE_WORDS }],
  ] as const) {
    it(`a refusal that says no is a decline at once: ${http} ${JSON.stringify(error)}`, async () => {
      const p = await newPlayer();
      answer = { http, body: JSON.stringify({ error }) };
      const res = await p.pay(randomUUID());
      expect([res.statusCode, res.json().error.code]).toEqual([402, 'PAYMENT_DECLINED']);
      expect(await chargeOf(p)).toMatchObject({ status: 'declined', reason: 'declined' });
      expect(alerts).not.toContain('DEPOSIT_WALLET_PAY_FAILED');
      expect((await handle.db.select().from(schema.paymentDeclines).where(eq(schema.paymentDeclines.depositId, p.id))).length).toBe(1);
    });
  }

  it('two charges sent together: one reaches Whop, the other is told to wait', async () => {
    const p = await newPlayer();
    let go = () => {};
    hold = new Promise((r) => (go = r));
    const both = Promise.all([p.pay(randomUUID()), p.pay(randomUUID())]);
    await expect.poll(() => atWhop.length).toBe(1);
    // Longer than the second one needs to get there, if it could.
    await new Promise((r) => setTimeout(r, 300));
    go();
    expect((await both).map((r) => r.statusCode).sort()).toEqual([200, 502]);
    expect(atWhop).toHaveLength(1);
  });

  it('the server died before Whop was asked: unknown, nothing guessed, and no other charge goes out', async () => {
    const p = await newPlayer();
    const id = await beginCharge(ctx, { depositId: p.id });
    expect(await chargeOf(p)).toEqual({ id, status: 'in_flight', reason: null });
    clockSkewMs = CHARGE_ANSWER_MS;
    expect(await chargeOf(p)).toEqual({ id, status: 'unknown', reason: null });
    await creditMissedDeposits(ctx, whop, quiet);
    expect(await chargeOf(p)).toMatchObject({ status: 'unknown' });
    await refusesAnother(p);
    expect(atWhop).toEqual([]);
  });

  it('the server died before Whop answered: unknown, until the deposit watch finds the payment and credits it', async () => {
    const p = await newPlayer();
    const id = randomUUID();
    let go = () => {};
    hold = new Promise((r) => (go = r));
    const lost = p.pay(id);
    await expect.poll(() => atWhop.length).toBe(1);
    expect(await chargeOf(p)).toEqual({ id, status: 'in_flight', reason: null });
    clockSkewMs = CHARGE_ANSWER_MS;
    expect(await chargeOf(p)).toMatchObject({ id, status: 'unknown' });
    await refusesAnother(p);
    atWhop[0]!.status = 'paid';
    expect(await creditMissedDeposits(ctx, whop, quiet)).toMatchObject({ credited: 1 });
    expect(await p.look()).toMatchObject({ deposit: { status: 'succeeded' }, charge: { id, status: 'paid' }, balanceCents: '2500' });
    answer = 'never';
    go();
    await lost;
    expect(await chargeOf(p)).toMatchObject({ status: 'paid' });
  });

  it('a charge that never settles is told to ops once, after half an hour, with what to do and nothing private', async () => {
    // Whatever earlier tests left open is told first.
    clockSkewMs = CHARGE_STUCK_MS + 60_000;
    await creditMissedDeposits(ctx, whop, quiet);
    clockSkewMs = 0;
    sent.length = 0;
    const told = () => sent.filter((a) => a.code === 'DEPOSIT_CHARGE_UNSETTLED');

    const [crashed, silent, declined, paid] = [await newPlayer(), await newPlayer(), await newPlayer(), await newPlayer()];
    const first = await beginCharge(ctx, { depositId: crashed.id });
    const second = randomUUID();
    answer = 'never';
    await silent.pay(second);
    answer = { http: 400 };
    await declined.pay(randomUUID());
    answer = { status: 'paid' };
    await paid.pay(randomUUID());

    clockSkewMs = CHARGE_STUCK_MS - 60_000;
    await creditMissedDeposits(ctx, whop, quiet);
    expect(told()).toEqual([]);

    clockSkewMs = CHARGE_STUCK_MS + 60_000;
    // Looking only tells nobody; an email that never went out is tried again; Whop being down doesn't hide it.
    await creditMissedDeposits(ctx, whop, quiet, { dryRun: true });
    emailDown = true;
    await creditMissedDeposits(ctx, whop, quiet);
    emailDown = false;
    expect(told()).toEqual([]);
    listDown = true;
    await expect(creditMissedDeposits(ctx, whop, quiet)).rejects.toThrow();
    listDown = false;
    expect(told()).toHaveLength(1);
    const [alert] = told();
    const minutes = expect.any(Number) as number;
    expect(alert!.data).toEqual({ charges: [{ depositId: crashed.id, chargeId: first, minutes }, { depositId: silent.id, chargeId: second, minutes }] });
    expect(alert!.message).toContain(`deposit ${crashed.id}, charge ${first}, 31 minutes old`);
    expect(alert!.message).toContain('ops deposit:check');
    expect(alert!.message).toContain('ops deposit:credit');
    expect(JSON.stringify(alert)).not.toMatch(/ctok_|@|Franklin/);

    // Quiet from then on, a day later too; a new one is still told, alone.
    clockSkewMs = 24 * 60 * 60_000;
    await creditMissedDeposits(ctx, whop, quiet);
    expect(told()).toHaveLength(1);
    const third = await beginCharge(ctx, { depositId: (await newPlayer()).id });
    clockSkewMs += CHARGE_STUCK_MS;
    await creditMissedDeposits(ctx, whop, quiet);
    expect(told()).toHaveLength(2);
    expect((told()[1]!.data as { charges: { chargeId: string }[] }).charges.map((c) => c.chargeId)).toEqual([third]);
  });

  it("a charge whose end can't be written changes nothing for the player, and is never read as declined", async () => {
    const p = await newPlayer();
    const { sql } = handle.runtime;
    await sql.unsafe(`CREATE FUNCTION no_ends() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'down'; END $$ LANGUAGE plpgsql;
      CREATE TRIGGER no_ends BEFORE UPDATE ON deposit_charges FOR EACH ROW EXECUTE FUNCTION no_ends()`);
    try {
      answer = { status: 'paid' };
      const res = await p.pay(randomUUID());
      expect([res.statusCode, res.json().status]).toEqual([200, 'paid']);
      clockSkewMs = CHARGE_ANSWER_MS;
      expect(await chargeOf(p)).toMatchObject({ status: 'unknown' });
    } finally {
      await sql.unsafe('DROP TRIGGER no_ends ON deposit_charges; DROP FUNCTION no_ends()');
    }
  });

  it("only its owner sees it, and nobody can charge under another's charge", async () => {
    const [p, other] = [await newPlayer(), await newPlayer()];
    const id = randomUUID();
    await p.pay(id);
    const theirs = await app.inject({ method: 'GET', url: `/wallet/deposits/${p.id}`, headers: other.headers });
    expect(theirs.statusCode).toBe(404);
    expect(theirs.body).not.toContain(id);
    expect((await other.pay(id)).json().error.code).toBe('VALIDATION');
    expect(atWhop).toHaveLength(1);
    expect(await chargeOf(other)).toBeNull();
    expect(await chargeOf(p)).toMatchObject({ id, status: 'in_flight' });
  });

  it('an app that names no charge still has it written down', async () => {
    const p = await newPlayer();
    expect((await p.pay()).statusCode).toBe(200);
    expect(await chargeOf(p)).toEqual({ id: atWhop[0]!.metadata.charge_id, status: 'in_flight', reason: null });
  });
});
