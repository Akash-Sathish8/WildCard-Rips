/**
 * Withdrawals to a bank linked with Plaid, against a fake Whop that keeps balances. Venmo was
 * taken out on 2026-12-20; the fake still lists it, as Whop does, and it is never picked.
 *
 * Whop doesn't take a Plaid bank as a recipient of ours (2026-12-15: "Recipient payout methods must use a
 * supported bank deposit method"), so it is saved on the player's own Whop sub-account (made by
 * Whop's ID check), and each withdrawal moves the money there (a transfer) before paying it out
 * from there. The fake holds Whop's real rules: per-account balances, a payout needs the money in
 * the account it is sent from, Idempotency-Key at most 255 bytes, real quote tokens (634
 * characters), the Venmo field's own pattern, idempotence keys on transfers, and
 * the 403 our key got before payout:transfer_funds was added.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { activatePack, addToPool, checkLedgerInvariants, createPack, ensureSystemAccounts, holdUser, intakeItem, rejectWithdrawal, setKycStatus, type CoreContext } from '@rip/core';
import { buildApp } from '../src/app';
import { moneyInSubAccount, payWithdrawal, reclaimWithdrawal, retryWithdrawalPayouts, TRANSFER_STARTED, type PayoutsProvider } from '../src/payouts';
import { forgetReminders } from '../src/reminders';
import { resetPayoutWatch, watchSentPayouts } from '../src/payout-watch';
import { creditMissedDeposits } from '../src/deposit-watch';
import { applyMissedReversals } from '../src/reversal-watch';
import { runDbVerifyTick } from '../src/jobs';
import { dbWhopKycStore, whopKyc } from '../src/kyc';
import { dbPayoutMethodStore, payoutNote, payoutWithdrawalId, whopPayouts, type WhopConfig } from '../src/whop';
import { whopSignedHeaders } from './whop-sign';
import { fakePayments, headerGeoProvider, noticeEmail } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';
import { withWhopContract } from './whop-contract';

const handle = createTestDb();
const alerts: { code: string; severity: string; message: string }[] = [];
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a as never) },
  now: () => new Date(),
};
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';
const SECRET = 'ws_test_whop_secret';
const admin = { type: 'system', name: 'test' } as const;
const quiet = { info() {}, error() {}, warn() {} } as never;
const auth = (token: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...REGION, ...extra });
const key = () => `k-${randomUUID()}`;

// ---------------------------------------------------------------------------
// The fake Whop
// ---------------------------------------------------------------------------

const OURS = 'biz_ours';
/** A real payout quote token is this long (634 characters, 2026-12-11). */
const quoteToken = () => `qt_${randomBytes(8).toString('hex')}${'k'.repeat(615)}`;
const quotes = new Set<string>();
/** As Whop lists them on a sub-account, 2026-12-15 (trimmed to the ones that matter, same fields). */
const SUB_METHODS = [
  { id: 'podst_std', name: 'Bank Transfer - Standard', delivery_type: 'bank_deposit', category: null, rail: null, supports_standard_delivery: true, supports_instant_delivery: false, supports_plaid: true, fee: (_a: number) => 2.5 },
  { id: 'podst_nextday', name: 'Bank Transfer - Next Day', delivery_type: 'bank_deposit', category: null, rail: null, supports_standard_delivery: true, supports_instant_delivery: false, supports_plaid: true, fee: (_a: number) => 2.5 },
  { id: 'podst_instant', name: 'Bank Transfer - Instant', delivery_type: 'bank_deposit', category: null, rail: null, supports_standard_delivery: false, supports_instant_delivery: true, supports_plaid: true, fee: null },
  { id: 'podst_paypal', name: 'PayPal', delivery_type: 'bank_deposit', category: null, rail: null, supports_standard_delivery: true, supports_instant_delivery: false, supports_plaid: false, fee: (a: number) => a * 0.05 + 2.5 },
  { id: 'podst_wire', name: 'Bank Wire', delivery_type: 'bank_deposit', category: null, rail: null, supports_standard_delivery: true, supports_instant_delivery: false, supports_plaid: true, fee: (_a: number) => 23 },
  { id: 'podst_venmo', name: 'Venmo', delivery_type: 'mobile_wallet', category: null, rail: null, supports_standard_delivery: true, supports_instant_delivery: true, supports_plaid: false, fee: (a: number) => a * 0.05 + 2.5 },
];
const VENMO_FIELDS = [
  { id: 'fld_bank_account_number', label: 'Venmo Email or Phone', type: 'bank_account_number', input_type: 'text', required: true, validation: '^([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}|\\+?[0-9\\s\\-().]{7,20})$', sensitive: true },
  { id: 'fld_bill_reference_number', label: 'Message To Receiver', type: 'bill_reference_number', input_type: 'text', required: false, validation: '^[\\w\\s.,]{0,140}$' },
];

type Transfer = { id: string; status: string; amount: { amount: string; currency: string } | null; fee: null; origin: { id: string }; destination: { id: string }; metadata: Record<string, unknown>; created_at: string; failure_code: string | null; failure_reason: string | null; idem: string; cents: number };
type Payout = { id: string; account: string; status: string; status_detail: string | null; amount: number; net_amount: number; metadata: Record<string, unknown>; notes: string | null; source: 'api' | 'dashboard'; created_at: string; estimated_arrival: string | null; failure: unknown };

const whop = {
  /** Settled USD per account, in cents. */
  balances: new Map<string, number>(),
  /** Saved payout methods: id → the account they're on and what kind. */
  methods: new Map<string, { account: string; supported: string; recipient: boolean }>(),
  transfers: new Map<string, Transfer>(),
  payouts: new Map<string, Payout>(),
  calls: [] as string[],
  /** Before 2026-12-15 our key had no payout:transfer_funds: every transfer was a 403. */
  transfersAllowed: true,
  /** Whop refuses transfers into sub-accounts outright (a 4xx, nothing made), whatever our balance. */
  refuseTransfersOut: false,
  /** Our balance is spent (another payout) between our reading it and the next transfer out of it. */
  spendBeforeTransfer: false,
  /** What GET /permissions says about payout:transfer_funds and payout:transfer:read. */
  transferPermission: true,
  /** How the next transfers settle: at once, still processing, or failed (Whop: final, nothing moved). */
  transferOutcome: 'succeeded' as 'succeeded' | 'processing' | 'failed',
  /** Money moved into a sub-account lands pending: not available to pay out until released. */
  pendingIn: new Map<string, number>(),
  holdArrivals: false,
  /** Transfers back to us answer 500 (Whop down for that call). */
  returnsDown: false,
  /** Transfers back to us are created `processing` (reviewed), as a real one was. */
  returnsProcessing: false,
  /** The next payout from a sub-account is refused for good (400). */
  refusePayout: false,
  /** How Whop's refusal of the payout is written; null: as its docs say. */
  refusalBody: null as unknown,
  /** The next POST /payouts never answers (a timeout after Whop took it). */
  payoutHangsUp: false,
  /** The next POST /transfers creates the transfer, then the answer is lost. */
  transferHangsUp: false,
  /** Whop's Plaid link tokens handed out, by account. */
  linkTokens: new Map<string, string>(),
  /** Awaited by each POST /payouts/methods before it answers: lets a test hold saves until all have started. */
  beforeMethodSaved: null as null | (() => Promise<void>),
};
const bal = (acct: string) => whop.balances.get(acct) ?? 0;
const err = (status: number, type: string, message: string, code?: string) => new Response(JSON.stringify({ error: { type, message, ...(code ? { code } : {}) } }), { status });
const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
const cents = (dollars: unknown) => {
  if (typeof dollars !== 'number' || !Number.isFinite(dollars) || Math.round(dollars * 100) !== dollars * 100) throw new Error(`not a dollar amount: ${String(dollars)}`);
  return Math.round(dollars * 100);
};
const checks = new Map<string, string>();
let nextCheck = 0;

const whopContract = withWhopContract((url, init) => answerWhop(url, init), { apiKey: 'whop_test', primaryAccountId: OURS });
const fakeWhop = whopContract.fetch;

const answerWhop = (async (url: string, init: RequestInit) => {
  const method = init.method ?? 'GET';
  const p = url.replace(/^https:\/\/sandbox-api\.whop\.com\/api\/v1/, '');
  const q = new URL(`https://x${p}`).searchParams;
  const path = p.split('?')[0]!;
  const body = init.body ? JSON.parse(init.body as string) : undefined;
  whop.calls.push(`${method} ${path}`);
  const idem = (init.headers as Record<string, string> | undefined)?.['idempotency-key'];
  if (idem !== undefined && (Buffer.byteLength(idem) < 1 || Buffer.byteLength(idem) > 255)) return err(400, 'bad_request', 'Idempotency-Key must be 1-255 non-blank bytes');

  // The ID check (kyc.ts): a sub-account per player, then a verification on it.
  if (method === 'POST' && path === '/accounts') {
    const id = `biz_${String(body.external_id).slice(-8)}`;
    if (!whop.balances.has(id)) whop.balances.set(id, 0);
    return json({ id });
  }
  if (method === 'POST' && path === '/verifications') {
    const id = `idpf_${++nextCheck}`;
    checks.set(id, 'pending');
    return json({ id, status: 'pending', session_url: `https://in.sumsub.com/websdk/p/${id}` });
  }
  const v = /^\/verifications\/(idpf_\d+)$/.exec(path);
  if (method === 'GET' && v) return json({ id: v[1], status: checks.get(v[1]!) });

  // What our key may do (GET /permissions), as Whop answers it.
  if (method === 'GET' && path === '/permissions') {
    const actions = (q.get('actions') ?? '').split(',');
    return json({ data: actions.map((action) => ({ action, granted: action.startsWith('payout:transfer') ? whop.transferPermission : true })) });
  }
  const acct = /^\/accounts\/(biz_[A-Za-z0-9]+)$/.exec(path);
  if (method === 'GET' && acct) {
    if (!whop.balances.has(acct[1]!)) return err(404, 'not_found', 'Account not found');
    return json({ id: acct[1], balances: [{ symbol: 'USD', breakdown: { available: (bal(acct[1]!) / 100).toFixed(2) } }] });
  }

  if (method === 'GET' && path === '/payouts/supported_methods') {
    const account = q.get('account_id')!;
    const one = q.get('supported_payout_method_id');
    const amount = q.get('amount') ? Number(q.get('amount')) : null;
    if (account === OURS) {
      // Ours: what a typed-in bank is saved under (a recipient). Not used by the flows here.
      return json({ data: [{ id: 'podst_ach', name: 'Bank Transfer - Standard', delivery_type: 'bank_deposit', supports_standard_delivery: true, required_fields: null }] });
    }
    if (!whop.balances.has(account)) return err(404, 'not_found', 'Account not found');
    const shaped = SUB_METHODS.filter((m) => !one || m.id === one).map(({ fee, ...m }) => ({
      ...m,
      // Fields only for the one method asked about; quotes only with an amount (floats, as Whop sends them).
      required_fields: one && m.id === 'podst_venmo' ? VENMO_FIELDS : null,
      quotes:
        amount === null
          ? null
          : [{ destination_currency: 'usd', currency: 'usd', amount, min_limit: 10, max_limit: m.id === 'podst_std' ? 1000000 : null, standard: fee && m.supports_standard_delivery ? { fee: Math.round(fee(amount) * 100) / 100 } : null, instant: null }],
    }));
    return json({ data: shaped, page_info: { has_next_page: false, end_cursor: null } });
  }

  // Whop's Plaid (what Whop's own withdraw element calls).
  if (method === 'POST' && path === '/payouts/plaid_link_tokens') {
    if (!whop.balances.has(body?.account_id) || body.country !== 'US') return err(400, 'bad_request', 'Invalid account');
    const t = `link-production-${randomUUID()}`;
    whop.linkTokens.set(body.account_id, t);
    return json({ link_token: t });
  }

  if (method === 'POST' && path === '/payouts/methods') {
    await whop.beforeMethodSaved?.();
    const sm = SUB_METHODS.find((m) => m.id === body.supported_payout_method_id);
    if (body.recipient) {
      // Exactly as Whop answered on 2026-12-15 for Venmo as a recipient of ours.
      if (sm && sm.delivery_type !== 'bank_deposit') return err(400, 'bad_request', 'Recipient payout methods must use a supported bank deposit method.');
      const id = `potk_r${randomBytes(4).toString('hex')}`;
      whop.methods.set(id, { account: OURS, supported: body.supported_payout_method_id, recipient: true });
      return json({ id, institution_name: 'Example Bank', account_reference: '****4321' });
    }
    if (!whop.balances.has(body.account_id) || body.account_id === OURS) return err(403, 'forbidden', 'Not your account');
    if (!sm || body.destination_currency !== 'usd' || typeof body.is_default !== 'boolean') return err(400, 'bad_request', 'Invalid payout method');
    if (body.plaid_public_token !== undefined) {
      if (!sm.supports_plaid) return err(400, 'bad_request', 'This payout method does not support Plaid');
      if (!/^public-production-/.test(body.plaid_public_token) || body.plaid_public_token === 'public-production-expired') return err(400, 'bad_request', 'Invalid Plaid token');
      const id = `potk_p${randomBytes(4).toString('hex')}`;
      whop.methods.set(id, { account: body.account_id, supported: sm.id, recipient: false });
      return json({ id, institution_name: 'Second Bank', account_reference: '****1234' });
    }
    // Field values, checked against the field's own pattern as Whop does.
    for (const f of sm.id === 'podst_venmo' ? VENMO_FIELDS : []) {
      const val = body.fields?.[f.id];
      if (f.required && !val) return err(422, 'invalid_request', `${f.label} is required`);
      if (val && !new RegExp(f.validation).test(val)) return err(422, 'invalid_request', `${f.label} is invalid`);
    }
    const id = `potk_v${randomBytes(4).toString('hex')}`;
    whop.methods.set(id, { account: body.account_id, supported: sm.id, recipient: false });
    return json({ id, institution_name: null, account_reference: null });
  }

  // Transfers between balances.
  if (method === 'POST' && path === '/transfers') {
    if (!whop.transfersAllowed) return err(403, 'forbidden', 'You do not have permission to perform this action (payout:transfer_funds)');
    if (whop.returnsDown && body.destination_id === OURS) return err(500, 'api_error', 'Something went wrong');
    if (body.type !== 'balance' || body.currency !== 'usd' || typeof body.idempotence_key !== 'string') return err(400, 'bad_request', 'Invalid transfer');
    const existing = [...whop.transfers.values()].find((t) => t.idem === body.idempotence_key);
    if (existing) return json(existing);
    // Whop documents no error code for a balance short of a transfer (a 400), so this fake sends
    // none: only the words say why. A payout has one (below).
    if (whop.refuseTransfersOut && body.destination_id !== OURS) return err(400, 'invalid_request', 'Insufficient balance');
    if (whop.spendBeforeTransfer && body.origin_id === OURS) {
      whop.spendBeforeTransfer = false;
      whop.balances.set(OURS, 0);
    }
    const c = cents(body.amount);
    if (!whop.balances.has(body.origin_id) || !whop.balances.has(body.destination_id)) return err(404, 'not_found', 'Account not found');
    if (bal(body.origin_id) < c) return err(400, 'invalid_request', 'Insufficient balance');
    const t: Transfer = {
      id: `ctt_${randomBytes(6).toString('hex')}`,
      status: whop.returnsProcessing && body.destination_id === OURS ? 'processing' : whop.transferOutcome,
      amount: null,
      fee: null,
      origin: { id: body.origin_id },
      destination: { id: body.destination_id },
      metadata: body.metadata ?? {},
      created_at: new Date().toISOString(),
      failure_code: null,
      failure_reason: null,
      idem: body.idempotence_key,
      cents: c,
    };
    whop.transfers.set(t.id, t);
    if (t.status === 'succeeded') settleTransfer(t);
    if (t.status === 'failed') Object.assign(t, { failure_code: 'review_denied', failure_reason: 'Denied in review' });
    if (whop.transferHangsUp) {
      whop.transferHangsUp = false;
      throw new TypeError('fetch failed');
    }
    return json(t);
  }
  const tr = /^\/transfers\/(ctt_[a-f0-9]+)$/.exec(path);
  if (method === 'GET' && tr) return whop.transfers.has(tr[1]!) ? json(whop.transfers.get(tr[1]!)) : err(404, 'not_found', 'Transfer not found');
  if (method === 'GET' && path === '/transfers') {
    if (!whop.transfersAllowed) return err(403, 'forbidden', 'You do not have permission to perform this action (payout:transfer:read)');
    const list = [...whop.transfers.values()]
      .filter((t) => (!q.get('origin_id') || t.origin.id === q.get('origin_id')) && (!q.get('destination_id') || t.destination.id === q.get('destination_id')) && (!q.get('created_after') || t.created_at > q.get('created_after')!))
      .reverse();
    return json({ data: list, page_info: { has_next_page: false, end_cursor: null } });
  }

  // Payouts.
  if (method === 'POST' && path === '/payouts/quotes') {
    const m = whop.methods.get(body.payout_method_id);
    if (!m || m.account !== body.account_id) return err(404, 'not_found', 'Payout method not found');
    if (body.speed !== 'standard') return err(400, 'bad_request', 'This payout method does not support the requested speed.', 'payout_method_speed_unsupported');
    if (m.account !== OURS && body.platform_covers_fees !== false) return err(400, 'bad_request', 'platform_covers_fees must be sent for this account');
    const quote_token = quoteToken();
    quotes.add(quote_token);
    return json({ quote_token, fee: { amount: '2.50', currency: 'usd' } });
  }
  if (method === 'POST' && path === '/payouts') {
    const m = whop.methods.get(body.payout_method_id);
    if (!quotes.has(body.quote_token)) return err(400, 'invalid_request', 'Invalid payout quote', 'invalid_payout_quote');
    if (!m || m.account !== body.account_id) return err(404, 'not_found', 'Payout method not found');
    if (m.account !== OURS && body.platform_covers_fees !== false) return err(400, 'bad_request', 'platform_covers_fees must match the quote');
    // Real Whop: metadata on a payout from a sub-account is a
    // 400 with no code, though its docs list the field. From our own account it is taken.
    if (m.account !== OURS && body.metadata !== undefined) return err(400, 'bad_request', 'Metadata is not supported on this payout.');
    if (body.notes !== undefined && body.notes !== null && (typeof body.notes !== 'string' || body.notes.length > 255)) return err(400, 'bad_request', 'Notes must be at most 255 characters');
    const c = cents(body.amount);
    if (c < 1000) return err(400, 'invalid_request', 'Amount is below the minimum of $10.00 for this payout method', 'amount_below_minimum');
    if (whop.refusePayout) {
      whop.refusePayout = false;
      if (whop.refusalBody !== null) return new Response(JSON.stringify(whop.refusalBody), { status: 400 });
      return err(400, 'invalid_request', 'This payout method is no longer valid', 'payout_method_invalid');
    }
    if (bal(body.account_id) < c) return err(400, 'bad_request', `The amount is over your available balance of $${(bal(body.account_id) / 100).toFixed(2)}`, 'withdrawal_amount_over_available');
    whop.balances.set(body.account_id, bal(body.account_id) - c);
    const fee = SUB_METHODS.find((s) => s.id === m.supported)?.fee?.(c / 100) ?? 2.5;
    const po: Payout = { id: `wdrl_${randomBytes(7).toString('hex')}`, account: body.account_id, status: 'requested', status_detail: 'awaiting_provider_acceptance', amount: c / 100, net_amount: Math.round((c / 100 - fee) * 100) / 100, metadata: body.metadata ?? {}, notes: body.notes ?? null, source: 'api', created_at: new Date().toISOString(), estimated_arrival: null, failure: null };
    whop.payouts.set(po.id, po);
    if (whop.payoutHangsUp) {
      whop.payoutHangsUp = false;
      throw new TypeError('fetch failed');
    }
    return json(po);
  }
  if (method === 'GET' && path === '/payouts') {
    const list = [...whop.payouts.values()].filter((po) => po.account === q.get('account_id') && (!q.get('created_after') || po.created_at >= q.get('created_after')!)).reverse();
    return json({ data: list, page_info: { has_next_page: false, end_cursor: null } });
  }
  const po = /^\/payouts\/(wdrl_[a-f0-9]+)$/.exec(path);
  if (method === 'GET' && po) return whop.payouts.has(po[1]!) ? json(whop.payouts.get(po[1]!)) : err(404, 'not_found', 'Payout not found');
  return err(404, 'not_found', `fake Whop has no ${method} ${p}`);
}) as unknown as typeof fetch;

function settleTransfer(t: Transfer) {
  t.status = 'succeeded';
  t.amount = { amount: (t.cents / 100).toFixed(2), currency: 'usd' };
  whop.balances.set(t.origin.id, bal(t.origin.id) - t.cents);
  if (whop.holdArrivals && t.destination.id !== OURS) whop.pendingIn.set(t.destination.id, (whop.pendingIn.get(t.destination.id) ?? 0) + t.cents);
  else whop.balances.set(t.destination.id, bal(t.destination.id) + t.cents);
}
/** Whop settles what was pending in a sub-account. */
function releasePending(acct: string) {
  whop.balances.set(acct, bal(acct) + (whop.pendingIn.get(acct) ?? 0));
  whop.pendingIn.delete(acct);
}

// ---------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------

const cfg: WhopConfig = { env: 'sandbox', apiKey: 'whop_test', accountId: OURS, returnUrls: { app: 'wildcardrips://wallet/return', web: 'https://app.test/wallet/return' }, fetch: fakeWhop };
const notices: { to: string; kind: string; destination?: string; readyAt?: Date }[] = [];
let app: FastifyInstance;
let off: FastifyInstance; // PAYOUT_LINKING off
let base: Parameters<typeof buildApp>[0];
let pack: string;

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  base = {
    ctx,
    geo: headerGeoProvider,
    payments: fakePayments,
    email: { name: 'test', async sendLoginCode() {}, async sendNotice(to: string, n: { kind: string; destination?: string; readyAt?: Date }) { notices.push({ to, ...n }); } },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    logger: false,
    withdrawalsEnabled: true,
    whopWebhookSecrets: [SECRET] as string[],
    payouts: whopPayouts(cfg, dbPayoutMethodStore(ctx)),
    kyc: whopKyc(cfg, dbWhopKycStore(ctx), { alerts: ctx.alerts }),
  };
  app = await buildApp({ ...base, payoutLinking: true });
  off = await buildApp({ ...base });
  const ids: string[] = [];
  for (const [i, guide] of [2000, 2100, 2200, 2400].entries()) { // $20 to $24 at $25: no pack may pay 100% or more
    const { item } = await intakeItem(ctx, admin, {
      categoryId: 'fragrances',
      title: `own ${i}`,
      attributes: { brand: 'Test House', name: `own ${i}`, concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100, family: 'woody', discontinued: false, guideValueCents: String(guide) },
      costBasisCents: BigInt(guide) / 2n,
    });
    ids.push(item.id);
  }
  const p = await createPack(ctx, admin, { slug: 'own', name: 'own', categoryId: 'fragrances', tier: 'starter', priceCents: 2500n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999 });
  await addToPool(ctx, admin, p.id, ids.map((itemId) => ({ itemId, weight: 1 })));
  await activatePack(ctx, admin, p.id);
  pack = p.id;
});

afterAll(async () => {
  await app.close();
  await off.close();
  await handle.close();
});

beforeEach(async () => {
  whop.balances.set(OURS, 1_000_000);
  Object.assign(whop, { holdArrivals: false, refuseTransfersOut: false, spendBeforeTransfer: false, transfersAllowed: true, transferOutcome: 'succeeded', returnsDown: false, returnsProcessing: false, refusePayout: false, refusalBody: null, payoutHangsUp: false, transferHangsUp: false, beforeMethodSaved: null });
  vi.useRealTimers();
  alerts.length = 0;
  await resetPayoutWatch(handle.db);
  // What an earlier test left unpaid is not this one's to send.
  await handle.db.update(schema.withdrawals).set({ payoutClaimedUntil: new Date(Date.now() + 365 * 86_400_000) }).where(eq(schema.withdrawals.status, 'requested'));
});

async function signIn(email = `${randomUUID()}@test.local`): Promise<string> {
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: REGION });
  const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION });
  const token: string = verify.json().token;
  expect((await app.inject({ method: 'PUT', url: '/me/eligibility', headers: auth(token), payload: { region: 'NC', acceptTerms: true } })).statusCode).toBe(200);
  return token;
}

/** A player with $25 played and sold back, and Whop's ID check passed (their sub-account made and verified). */
async function verifiedPlayer(): Promise<{ token: string; email: string; userId: string; sub: string }> {
  const email = `${randomUUID()}@test.local`;
  const token = await signIn(email);
  expect((await app.inject({ method: 'PUT', url: '/me/profile', headers: auth(token), payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } })).statusCode).toBe(200);
  expect((await app.inject({ method: 'PUT', url: '/me/address', headers: auth(token), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } })).statusCode).toBe(200);
  expect((await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: '2500' } })).statusCode).toBe(200);
  const bought = await app.inject({ method: 'POST', url: `/packs/${pack}/purchase`, headers: auth(token, { 'idempotency-key': key() }), payload: {} });
  expect(bought.statusCode).toBe(200);
  expect((await app.inject({ method: 'POST', url: `/pulls/${bought.json().pull.id}/sell`, headers: auth(token, { 'idempotency-key': key() }), payload: {} })).statusCode).toBe(200);
  await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token), payload: {} });
  const u = await rowOfUser(token);
  checks.set(u.kycReference!, 'approved');
  const body = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'identity_profile.updated', account_id: 'biz_x', data: { id: u.kycReference } });
  expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, SECRET), payload: body })).statusCode).toBe(200);
  const after = await rowOfUser(token);
  expect(after.kycStatus).toBe('verified');
  return { token, email, userId: after.id, sub: after.whopAccountId! };
}
async function rowOfUser(token: string) {
  const id: string = (await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().user.id;
  return (await handle.db.select().from(schema.users).where(eq(schema.users.id, id)))[0]!;
}
const rowOf = async (id: string) => (await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, id)))[0]!;
const wallet = async (token: string) => (await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json();
const balanceOf = async (token: string) => BigInt((await wallet(token)).balanceCents);
const withdraw = (token: string, amountCents: string) => app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents } });

async function linkPlaid(token: string, sub: string) {
  const t = await app.inject({ method: 'POST', url: '/me/payout-account/plaid/token', headers: auth(token), payload: {} });
  expect(t.statusCode, t.body).toBe(200);
  expect(t.json().linkToken).toBe(whop.linkTokens.get(sub));
  const saved = await app.inject({ method: 'PUT', url: '/me/payout-account/plaid', headers: auth(token), payload: { publicToken: `public-production-${randomUUID()}` } });
  expect(saved.statusCode, saved.body).toBe(200);
  return saved.json();
}
const BANK = { routingNumber: '021000021', accountNumber: '000123454321', accountType: 'checking' };
const saveBank = (token: string) => app.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: BANK });
const savePlaid = (token: string, publicToken = `public-production-${randomUUID()}`) => app.inject({ method: 'PUT', url: '/me/payout-account/plaid', headers: auth(token), payload: { publicToken } });
/** Holds every save at Whop until `n` of them are there: each has then read "no destination yet". */
function holdSavesUntil(n: number) {
  let waiting = 0;
  let open!: () => void;
  const all = new Promise<void>((r) => (open = r));
  whop.beforeMethodSaved = () => {
    if (++waiting >= n) open();
    return all;
  };
}
/** Lets a sender that crashed mid-send be retried now (its claim would expire in ten minutes). */
const unclaim = (id: string) => handle.db.update(schema.withdrawals).set({ payoutClaimedUntil: null }).where(eq(schema.withdrawals.id, id));
const transfersOfSub = (sub: string) => [...whop.transfers.values()].filter((t) => t.destination.id === sub);
const transfersOf = (withdrawalId: string) => [...whop.transfers.values()].filter((t) => t.metadata.withdrawal_id === withdrawalId);
// Whop echoes notes on every read: what a payout from a sub-account is known by (it refuses metadata there).
const payoutsOf = (withdrawalId: string) => [...whop.payouts.values()].filter((p) => p.metadata.withdrawal_id === withdrawalId || p.notes === `Wildcard withdrawal ${withdrawalId}`);
const ledgerOk = async () => expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });

// ---------------------------------------------------------------------------

describe('Withdrawals to a bank linked with Plaid', () => {
  it('offers Plaid first, then the typed-in bank, never Venmo, only with the switch on and a sub-account Whop verified', async () => {
    const { token } = await verifiedPlayer();
    expect((await wallet(token)).payoutOptions).toEqual(['plaid', 'bank']);
    expect((await app.inject({ method: 'GET', url: '/me/payout-account', headers: auth(token) })).json()).toMatchObject({ account: null, options: ['plaid', 'bank'] });
    // Switched off: the typed-in bank only, and the new routes refuse before anything reaches Whop.
    expect((await off.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().payoutOptions).toEqual(['bank']);
    whop.calls.length = 0;
    const refused = await off.inject({ method: 'POST', url: '/me/payout-account/plaid/token', headers: auth(token), payload: {} });
    expect(refused.json().error.code).toBe('FEATURE_DISABLED');
    expect(whop.calls).toEqual([]);

    // Whop says our key may not move money between balances yet: not offered (asked once, then cached).
    whop.transferPermission = false;
    const noTransfers = await buildApp({ ...base, payoutLinking: true, payouts: whopPayouts(cfg, dbPayoutMethodStore(ctx)) });
    try {
      expect((await noTransfers.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().payoutOptions).toEqual(['bank']);
      expect((await noTransfers.inject({ method: 'POST', url: '/me/payout-account/plaid/token', headers: auth(token), payload: {} })).json().error.code).toBe('FEATURE_DISABLED');
    } finally {
      whop.transferPermission = true;
      await noTransfers.close();
    }

    // An ID checked by hand (no Whop verification, so no sub-account Whop will pay out of): bank only.
    const manual = await signIn();
    const u = await rowOfUser(manual);
    await setKycStatus(ctx, u.id, 'verified', 'test', { manual: true });
    expect((await wallet(manual)).payoutOptions).toEqual(['bank']);
    expect((await app.inject({ method: 'POST', url: '/me/payout-account/plaid/token', headers: auth(manual), payload: {} })).json().error.code).toBe('FEATURE_DISABLED');
  });

  it('links a bank with Plaid and pays it from the sub-account: our balance → the sub-account → the bank, the fee on the player', async () => {
    const { token, sub } = await verifiedPlayer();
    expect(await linkPlaid(token, sub)).toEqual({ account: { label: 'Second Bank ••1234', kind: 'bank' } });
    // Saved on the sub-account under Whop's standard bank transfer: never the wire, never instant.
    const user = await rowOfUser(token);
    expect(user).toMatchObject({ payoutOwnKind: 'bank', payoutOwnLabel: 'Second Bank ••1234', payoutOwnSupportedId: 'podst_std', payoutProviderAccountId: null });
    expect(whop.methods.get(user.payoutOwnMethodId!)).toEqual({ account: sub, supported: 'podst_std', recipient: false });
    expect((await wallet(token)).payoutAccount).toEqual({ label: 'Second Bank ••1234', kind: 'bank' });

    const quote = await app.inject({ method: 'GET', url: '/wallet/withdrawals/quote?amountCents=2000', headers: auth(token) });
    expect(quote.json().quote).toEqual({ amountCents: '2000', feeCents: '250', receiveCents: '1750' });

    const ours = bal(OURS);
    const before = await balanceOf(token);
    const res = await withdraw(token, '2000');
    expect(res.statusCode, res.body).toBe(200);
    const w = res.json().withdrawal;
    expect(w).toMatchObject({ status: 'paid', destination: 'Second Bank ••1234' });
    expect(await balanceOf(token)).toBe(before - 2000n);
    // One transfer in, one payout out, nothing left behind in the sub-account.
    const [t] = transfersOf(w.id);
    expect(transfersOf(w.id)).toHaveLength(1);
    expect(t).toMatchObject({ status: 'succeeded', origin: { id: OURS }, destination: { id: sub }, metadata: { withdrawal_id: w.id, leg: 'out' } });
    expect(payoutsOf(w.id)).toEqual([expect.objectContaining({ account: sub, amount: 20, net_amount: 17.5 })]);
    expect(bal(OURS)).toBe(ours - 2000);
    expect(bal(sub)).toBe(0);
    expect(await rowOf(w.id)).toMatchObject({ payoutMethod: 'whop_own', payoutSource: sub, payoutTransferId: t!.id, payoutReturnTransferId: null, payoutLabel: 'Second Bank ••1234', reference: payoutsOf(w.id)[0]!.id });
    await ledgerOk();
  });

  it('has no Venmo: it cannot be added, and one saved before 2026-12-20 is no destination', async () => {
    const { token, sub } = await verifiedPlayer();
    whop.calls.length = 0;
    const add = await app.inject({ method: 'PUT', url: '/me/payout-account/venmo', headers: auth(token), payload: { handle: '9195550100' } });
    expect(add.statusCode).toBe(404);
    expect(whop.calls).toEqual([]);
    // A Venmo saved before it was taken out: not shown, and nothing is sent to it.
    const id = (await rowOfUser(token)).id;
    await handle.db
      .update(schema.users)
      .set({ payoutOwnMethodId: 'potk_vold', payoutOwnKind: 'venmo', payoutOwnLabel: 'Venmo ••0100', payoutOwnSupportedId: 'podst_venmo' })
      .where(eq(schema.users.id, id));
    expect((await wallet(token)).payoutAccount).toBeNull();
    const before = await balanceOf(token);
    const res = await withdraw(token, '2000');
    expect(res.json().error.code).toBe('PAYOUT_ACCOUNT_REQUIRED');
    expect(await balanceOf(token)).toBe(before);
    expect(transfersOfSub(sub)).toEqual([]);
    // Linking a bank replaces it.
    await linkPlaid(token, sub);
    expect(await rowOfUser(token)).toMatchObject({ payoutOwnKind: 'bank', payoutOwnLabel: 'Second Bank ••1234' });
  });

  it('one destination at a time: each replaces the other, and a change emails the player', async () => {
    const { token, email, sub } = await verifiedPlayer();
    const typed = await app.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: { routingNumber: '021000021', accountNumber: '000123454321', accountType: 'checking' } });
    // The first destination is usable at once: no readyAt.
    expect(typed.json()).toEqual({ account: { label: 'Example Bank ••4321', kind: 'bank' } });
    const changed = () => notices.filter((n) => n.to === email && n.kind === 'payout_destination_changed');
    // The first one is emailed too: someone in the account adding a bank is news.
    expect(changed().map((n) => n.destination)).toEqual(['Example Bank ••4321']);
    await linkPlaid(token, sub);
    expect(await rowOfUser(token)).toMatchObject({ payoutProviderAccountId: null, payoutOwnKind: 'bank' });
    await app.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: { routingNumber: '021000021', accountNumber: '000123454321', accountType: 'checking' } });
    expect(await rowOfUser(token)).toMatchObject({ payoutOwnMethodId: null, payoutOwnKind: null, payoutProviderAccountId: expect.stringMatching(/^potk_r/) });
    expect(changed().map((n) => n.destination)).toEqual(['Example Bank ••4321', 'Second Bank ••1234', 'Example Bank ••4321']);
    // The email says when a replaced one can be used (48 hours on); the first one, at once.
    const readies = changed().map((n) => n.readyAt);
    expect(readies[0]).toBeUndefined();
    for (const r of readies.slice(1)) expect(r!.getTime() - Date.now()).toBeGreaterThan(47 * 60 * 60_000);
    expect(noticeEmail({ kind: 'payout_destination_changed', destination: 'Second Bank ••1234', readyAt: readies[1] }).text).toMatch(/will go to:\n\nSecond Bank ••1234\n\nfrom \w{3}, \w{3} \d{1,2}, \d{1,2}:\d{2} [AP]M ET\. If this wasn't you, write to support@ripwildcard\.com before then\./);
    // A destination that replaced another waits 48 hours, and says until when (an account taken over
    // can't swap in a bank and cash out before the player reads the email).
    const { account } = (await app.inject({ method: 'GET', url: '/me/payout-account', headers: auth(token) })).json();
    const readyAt = Date.parse(account.readyAt);
    expect(readyAt - Date.now()).toBeGreaterThan(47.9 * 3_600_000);
    const early = await withdraw(token, '1000');
    expect(early.json().error).toMatchObject({ code: 'INVALID_STATE', message: "A new bank can be used 48 hours after it's added.", details: { readyAt: account.readyAt } });
    const id = (await rowOfUser(token)).id;
    await handle.db.update(schema.users).set({ payoutChangedAt: new Date(Date.now() - 49 * 3_600_000) }).where(eq(schema.users.id, id));
    expect((await app.inject({ method: 'GET', url: '/me/payout-account', headers: auth(token) })).json().account.readyAt).toBeUndefined();
    // The typed-in bank still goes out from our balance, as a recipient of ours.
    const res = await withdraw(token, '1000');
    expect(await rowOf(res.json().withdrawal.id)).toMatchObject({ status: 'paid', payoutMethod: 'whop_bank', payoutTransferId: null });
    expect(transfersOf(res.json().withdrawal.id)).toEqual([]);
  });

  it('a bank typed or linked on another account\'s page is not saved to this one', async () => {
    const [a, b] = [await verifiedPlayer(), await verifiedPlayer()];
    const account = async (token: string) => (await app.inject({ method: 'GET', url: '/me/payout-account', headers: auth(token) })).json().account;
    const put = (kind: string, payload: object) => app.inject({ method: 'PUT', url: `/me/payout-account/${kind}`, headers: auth(b.token), payload });
    for (const res of [await put('bank', { ...BANK, userId: a.userId }), await put('plaid', { publicToken: `public-production-${randomUUID()}`, userId: a.userId })]) {
      expect(res.statusCode).toBe(409);
      expect(res.json().error.details).toEqual({ accountChanged: true });
    }
    expect([await account(a.token), await account(b.token)]).toEqual([null, null]);
    expect((await put('bank', { ...BANK, userId: b.userId })).statusCode).toBe(200);
    expect(await account(b.token)).toMatchObject({ kind: 'bank' });
  });

  it('a withdrawal racing a change of destination sees the new destination\'s wait, never the new destination without it', async () => {
    const { token, sub } = await verifiedPlayer();
    expect((await saveBank(token)).statusCode).toBe(200);
    // While this withdrawal reads the destination, someone in the account links another bank.
    let raced = false;
    const inner = base.payouts!;
    const racing = Object.assign(Object.create(inner), {
      async payoutAccount(userId: string) {
        if (!raced) {
          raced = true;
          await linkPlaid(token, sub);
        }
        return inner.payoutAccount(userId);
      },
    });
    const raceApp = await buildApp({ ...base, payoutLinking: true, payouts: racing });
    try {
      const res = await raceApp.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': `wd-${randomUUID()}` }), payload: { amountCents: '1000' } });
      expect(raced).toBe(true);
      expect(res.json().error).toMatchObject({ code: 'INVALID_STATE', message: "A new bank can be used 48 hours after it's added." });
    } finally {
      await raceApp.close();
    }
    await ledgerOk();
  });

  it.each([
    ['another linked', savePlaid],
    ['one typed in', saveBank],
  ] as const)('a linked bank read before %s was saved isn\'t paid', async (_, save) => {
    const { token, sub, userId } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const inner = base.payouts!;
    const racing = Object.assign(Object.create(inner), {
      async payoutAccount(id: string) {
        const read = await inner.payoutAccount(id);
        expect((await save(token)).statusCode).toBe(200);
        // Not what the 48 hours catch: the old id itself.
        await handle.db.update(schema.users).set({ payoutChangedAt: null }).where(eq(schema.users.id, userId));
        return read;
      },
    });
    const raceApp = await buildApp({ ...base, payoutLinking: true, payouts: racing });
    try {
      const res = await raceApp.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: '1000' } });
      expect(res.json().error).toMatchObject({ code: 'INVALID_STATE', details: { bankChanged: true } });
    } finally {
      await raceApp.close();
    }
    expect(transfersOfSub(sub)).toEqual([]);
  });

  it('an older account with a linked and a typed-in bank still pays the linked one', async () => {
    const { token, sub, userId } = await verifiedPlayer();
    await linkPlaid(token, sub);
    await handle.db.update(schema.users).set({ payoutProviderAccountId: `potk_r${randomUUID()}|Old Bank` }).where(eq(schema.users.id, userId));
    const res = await withdraw(token, '1000');
    expect(res.json().withdrawal, res.body).toMatchObject({ status: 'paid', destination: 'Second Bank ••1234' });
  });

  for (const [name, saves] of [
    ['two banks typed in', [saveBank, saveBank]],
    ['a typed-in bank and a Plaid link', [saveBank, savePlaid]],
    ['two Plaid links', [savePlaid, savePlaid]],
  ] as const) {
    it(`two first saves at once (${name}): one is the first, the other replaced it and waits 48 hours`, async () => {
      const { token, email } = await verifiedPlayer();
      holdSavesUntil(2);
      const answers = await Promise.all(saves.map((save) => save(token)));
      whop.beforeMethodSaved = null;
      for (const a of answers) expect(a.statusCode, a.body).toBe(200);
      // Exactly one was the first (usable at once); the one saved after it replaced it.
      const waits = answers.map((a) => a.json().account.readyAt as string | undefined).filter(Boolean);
      expect(waits).toHaveLength(1);
      expect(Date.parse(waits[0]!) - Date.now()).toBeGreaterThan(47.9 * 3_600_000);
      const row = await rowOfUser(token);
      expect(row.payoutChangedAt).not.toBeNull();
      expect(new Date(row.payoutChangedAt!.getTime() + 48 * 3_600_000).toISOString()).toBe(waits[0]);
      // Both are emailed; the replacement's says when it can be used.
      const mails = notices.filter((n) => n.to === email && n.kind === 'payout_destination_changed');
      expect(mails).toHaveLength(2);
      expect(mails.filter((n) => n.readyAt)).toHaveLength(1);
      // What is saved now can't be withdrawn to yet, and nothing left the balance.
      const before = await balanceOf(token);
      const early = await withdraw(token, '1000');
      expect(early.json().error).toMatchObject({ code: 'INVALID_STATE', message: "A new bank can be used 48 hours after it's added.", details: { readyAt: waits[0] } });
      expect(await balanceOf(token)).toBe(before);
      expect(transfersOfSub(row.whopAccountId!)).toEqual([]);
      expect(await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.userId, row.id))).toEqual([]);
      await ledgerOk();
    });
  }

  it('a save Whop refuses, at once with one that works: the one that works is the first, with no wait', async () => {
    const { token } = await verifiedPlayer();
    holdSavesUntil(2);
    const [bad, good] = await Promise.all([savePlaid(token, 'public-production-expired'), saveBank(token)]);
    whop.beforeMethodSaved = null;
    expect(bad.statusCode).toBe(400);
    expect(good.json()).toEqual({ account: { label: 'Example Bank ••4321', kind: 'bank' } });
    expect(await rowOfUser(token)).toMatchObject({ payoutChangedAt: null, payoutOwnMethodId: null, payoutProviderAccountId: expect.stringMatching(/^potk_r/) });
    const res = await withdraw(token, '1000');
    expect(res.statusCode, res.body).toBe(200);
    await ledgerOk();
  });

  it('a replacement Whop refuses, at once with one that works: the wait is the working one\'s, and the refused one leaves no trace', async () => {
    const { token } = await verifiedPlayer();
    expect((await saveBank(token)).statusCode).toBe(200);
    // Refused alone: the old destination stays usable (no wait was started).
    expect((await savePlaid(token, 'public-production-expired')).statusCode).toBe(400);
    expect((await rowOfUser(token)).payoutChangedAt).toBeNull();
    holdSavesUntil(2);
    const [bad, good] = await Promise.all([savePlaid(token, 'public-production-expired'), savePlaid(token)]);
    whop.beforeMethodSaved = null;
    expect(bad.statusCode).toBe(400);
    expect(good.statusCode, good.body).toBe(200);
    const row = await rowOfUser(token);
    expect(row).toMatchObject({ payoutOwnKind: 'bank', payoutProviderAccountId: null });
    expect(new Date(row.payoutChangedAt!.getTime() + 48 * 3_600_000).toISOString()).toBe(good.json().account.readyAt);
    expect((await withdraw(token, '1000')).json().error).toMatchObject({ code: 'INVALID_STATE' });
  });

  it('saving again (a retry) never moves the wait back', async () => {
    const { token } = await verifiedPlayer();
    expect((await saveBank(token)).statusCode).toBe(200);
    const first = (await savePlaid(token)).json().account.readyAt as string;
    const again = (await savePlaid(token)).json().account.readyAt as string;
    expect(Date.parse(again)).toBeGreaterThanOrEqual(Date.parse(first));
    // A change stamped by a server whose clock runs ahead is kept, not pulled back to this one's.
    const id = (await rowOfUser(token)).id;
    const ahead = new Date(Date.now() + 5 * 60_000);
    await handle.db.update(schema.users).set({ payoutChangedAt: ahead }).where(eq(schema.users.id, id));
    holdSavesUntil(2);
    const both = await Promise.all([saveBank(token), savePlaid(token)]);
    whop.beforeMethodSaved = null;
    for (const r of both) expect(Date.parse(r.json().account.readyAt)).toBe(ahead.getTime() + 48 * 3_600_000);
    expect((await rowOfUser(token)).payoutChangedAt).toEqual(ahead);
    expect((await withdraw(token, '1000')).json().error).toMatchObject({ code: 'INVALID_STATE' });
  });

  it('a bad Plaid token is the player\'s to retry; an expired one is refused in words', async () => {
    const { token } = await verifiedPlayer();
    expect((await app.inject({ method: 'PUT', url: '/me/payout-account/plaid', headers: auth(token), payload: { publicToken: 'nope' } })).statusCode).toBe(400);
    const expired = await app.inject({ method: 'PUT', url: '/me/payout-account/plaid', headers: auth(token), payload: { publicToken: 'public-production-expired' } });
    expect(expired.json().error).toMatchObject({ code: 'VALIDATION', message: "That bank couldn't be linked. Try again, or enter your account and routing number." });
    expect((await rowOfUser(token)).payoutOwnMethodId).toBeNull();
  });

  it('without the key\'s transfer permission nothing moves: the withdrawal waits, ops hear, and it goes once the key is fixed', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    whop.transfersAllowed = false;
    const ours = bal(OURS);
    const res = await withdraw(token, '1500');
    const id = res.json().withdrawal.id;
    expect(res.json().withdrawal.status).toBe('requested');
    expect(await rowOf(id)).toMatchObject({ status: 'requested', payoutTransferId: null });
    expect(bal(OURS)).toBe(ours);
    expect(alerts.map((a) => a.code)).toContain('WITHDRAWAL_PAYOUT_ERROR');
    whop.transfersAllowed = true;
    await unclaim(id);
    expect(await payWithdrawal(ctx, whopPayouts(cfg, dbPayoutMethodStore(ctx)), id, quiet)).toBe('paid');
    expect(bal(OURS)).toBe(ours - 1500);
    expect(bal(sub)).toBe(0);
  });

  it('never moves the money twice: an answer lost after the transfer, then one lost after the payout', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    const ours = bal(OURS);

    // Whop made the transfer, the answer never came: nothing recorded here yet.
    whop.transferHangsUp = true;
    const res = await withdraw(token, '1200');
    const id = res.json().withdrawal.id;
    // Marked before it was asked for: unrefundable until it's known whether Whop made it.
    expect(await rowOf(id)).toMatchObject({ status: 'requested', payoutTransferId: TRANSFER_STARTED });
    expect(moneyInSubAccount(await rowOf(id))).toBe(true);
    expect(transfersOf(id)).toHaveLength(1);
    expect(bal(sub)).toBe(1200);

    // The next try finds that transfer (by its metadata), records it, and then Whop takes the payout but the answer is lost.
    whop.payoutHangsUp = true;
    await unclaim(id);
    expect(await payWithdrawal(ctx, payouts, id, quiet)).toBe('retry');
    expect(await rowOf(id)).toMatchObject({ status: 'requested', payoutTransferId: transfersOf(id)[0]!.id });
    expect(transfersOf(id)).toHaveLength(1);
    expect(payoutsOf(id)).toHaveLength(1);

    // The one after finds the payout and records it: one transfer, one payout, paid once.
    await unclaim(id);
    expect(await payWithdrawal(ctx, payouts, id, quiet)).toBe('paid');
    expect(transfersOf(id)).toHaveLength(1);
    expect(payoutsOf(id)).toHaveLength(1);
    expect(await rowOf(id)).toMatchObject({ status: 'paid', reference: payoutsOf(id)[0]!.id });
    expect(bal(OURS)).toBe(ours - 1200);
    expect(bal(sub)).toBe(0);
    await ledgerOk();
  });

  it('a transfer whose answer was lost, then a hold: Whop is asked, the transfer recorded, and nothing refunded', async () => {
    const { token, userId, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    whop.transferHangsUp = true;
    const id = (await withdraw(token, '1000')).json().withdrawal.id;
    expect((await rowOf(id)).payoutTransferId).toBe(TRANSFER_STARTED);
    // A chargeback or ops hold lands before the next try.
    await holdUser(ctx, { type: 'system', name: 'test' }, userId, 'chargeback');
    await unclaim(id);
    alerts.length = 0;
    expect(await payWithdrawal(ctx, payouts, id, quiet)).toBe('skipped');
    // The player can reach that money at Whop: ops hear at once, with what to do.
    expect(alerts).toEqual([expect.objectContaining({ code: 'WITHDRAWAL_HELD_IN_SUB_ACCOUNT', severity: 'critical' })]);
    // The hold path asked Whop: the transfer is on the record, so the money can't be refunded too.
    expect(await rowOf(id)).toMatchObject({ status: 'requested', payoutTransferId: transfersOf(id)[0]!.id });
    expect(moneyInSubAccount(await rowOf(id))).toBe(true);
    expect(payoutsOf(id)).toEqual([]);

    // And when Whop made none (the request never reached it), the marker clears: refundable.
    const other = await verifiedPlayer();
    await linkPlaid(other.token, other.sub);
    const before = await balanceOf(other.token);
    whop.transfersAllowed = false; // refused outright, 403: nothing made
    const w2 = (await withdraw(other.token, '1000')).json().withdrawal.id;
    expect((await rowOf(w2)).payoutTransferId).toBeNull();
    await unclaim(w2);
    await rejectWithdrawal(ctx, { type: 'system', name: 'test' }, w2, 'test');
    expect(await balanceOf(other.token)).toBe(before);
  });

  it('wd:reclaim: a held withdrawal\'s money in the sub-account comes back to ours and to the player\'s balance, once, in one step (M11)', async () => {
    const { token, userId, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    const ours = bal(OURS);
    const before = await balanceOf(token);
    whop.transferHangsUp = true;
    const id = (await withdraw(token, '1000')).json().withdrawal.id;
    whop.transferHangsUp = false;
    await holdUser(ctx, { type: 'system', name: 'test' }, userId, 'chargeback');
    await unclaim(id);
    expect(await payWithdrawal(ctx, payouts, id, quiet)).toBe('skipped');
    expect(moneyInSubAccount(await rowOf(id))).toBe(true);
    releasePending(sub);
    expect(bal(sub)).toBe(1000);

    const admin = { type: 'system' as const, name: 'test' };
    const r = await reclaimWithdrawal(ctx, payouts, admin, id, 'held: chargeback');
    expect(r.transferId).toMatch(/^ctt_/);
    expect(await rowOf(id)).toMatchObject({ status: 'rejected', payoutReturnTransferId: r.transferId, payoutClaimedUntil: null });
    expect(transfersOf(id).map((t) => t.metadata.leg)).toEqual(['out', 'back']);
    expect(bal(sub)).toBe(0);
    expect(bal(OURS)).toBe(ours);
    expect(await balanceOf(token)).toBe(before);
    expect(payoutsOf(id)).toEqual([]);
    // Again: nothing left to bring back, nothing moves.
    await expect(reclaimWithdrawal(ctx, payouts, admin, id, 'again')).rejects.toThrow(/rejected/);
    expect(transfersOf(id)).toHaveLength(2);
    await ledgerOk();
  });

  it('payouts stopped (flag:set payouts \'*\' off): nothing leaves, the withdrawal waits, and it goes once they\'re on again', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    await ctx.db.insert(schema.featureFlags).values({ flag: 'payouts', region: '*', enabled: false });
    try {
      const id = (await withdraw(token, '1000')).json().withdrawal.id;
      expect(await rowOf(id)).toMatchObject({ status: 'requested', payoutTransferId: null });
      const later = { ...ctx, now: () => new Date(Date.now() + 40 * 60_000) };
      alerts.length = 0;
      expect(await retryWithdrawalPayouts(later, payouts, quiet)).toBe(0);
      expect(transfersOf(id)).toEqual([]);
      expect(payoutsOf(id)).toEqual([]);
      // Never silent: the late-withdrawal alert says why.
      expect(alerts.find((a) => a.code === 'WITHDRAWALS_NOT_PAID')?.message).toContain('payouts are stopped');
      await ctx.db.delete(schema.featureFlags).where(eq(schema.featureFlags.flag, 'payouts'));
      expect(await retryWithdrawalPayouts(later, payouts, quiet)).toBe(1);
      expect(await rowOf(id)).toMatchObject({ status: 'paid' });
    } finally {
      await ctx.db.delete(schema.featureFlags).where(eq(schema.featureFlags.flag, 'payouts'));
    }
  });

  it('a transfer Whop refused outright goes on the next try once the cause is gone (Whop repeats a 4xx for the same key for 24 hours)', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    whop.refuseTransfersOut = true;
    const id = (await withdraw(token, '1000')).json().withdrawal.id;
    expect(await rowOf(id)).toMatchObject({ status: 'requested', payoutTransferId: null });
    expect(transfersOf(id)).toEqual([]);
    whop.refuseTransfersOut = false;
    await unclaim(id);
    expect(await payWithdrawal(ctx, payouts, id, quiet)).toBe('paid');
    expect(transfersOf(id)).toHaveLength(1);
    // And again later: still the one transfer.
    await unclaim(id);
    expect(await payWithdrawal(ctx, payouts, id, quiet)).toBe('skipped');
    expect(transfersOf(id)).toHaveLength(1);
    await ledgerOk();
  });

  it('our balance spent before the transfer to the player\'s account: it waits for funds (the player sees it), never an error', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    await forgetReminders(handle.db, ['payouts_short_of_funds']);
    whop.spendBeforeTransfer = true;
    const res = await withdraw(token, '1000');
    expect(res.json().withdrawal).toMatchObject({ status: 'requested', waitingFor: 'funds' });
    const id = res.json().withdrawal.id;
    // Nothing moved, so nothing is in the sub-account: the marker is gone.
    expect(await rowOf(id)).toMatchObject({ status: 'requested', payoutTransferId: null, payoutWaitingFor: 'funds' });
    expect(transfersOf(id)).toEqual([]);
    const told = () => alerts.filter((a) => a.code !== 'WITHDRAWAL_REQUESTED').map((a) => `${a.severity} ${a.code}`);
    try {
      expect(told()).toEqual(['critical PAYOUTS_SHORT_OF_FUNDS']);
      // Still short on the next try: no second alert, no error.
      await unclaim(id);
      expect(await payWithdrawal(ctx, payouts, id, quiet)).toBe('retry');
      expect(told()).toEqual(['critical PAYOUTS_SHORT_OF_FUNDS']);
    } finally {
      // Topped up: it goes (and never holds up the withdrawals of the tests after this one).
      whop.balances.set(OURS, 1_000_000);
      await unclaim(id);
    }
    expect(await payWithdrawal(ctx, payouts, id, quiet)).toBe('paid');
    expect(await rowOf(id)).toMatchObject({ status: 'paid', payoutWaitingFor: null });
    expect(transfersOf(id)).toHaveLength(1);
    await ledgerOk();
  });

  it('one withdrawal to the player\'s own account at a time; a retry of the same request is not a second', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    whop.transfersAllowed = false;
    const idem = key();
    const first = await app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': idem }), payload: { amountCents: '1000' } });
    expect(first.json().withdrawal.status).toBe('requested');
    const again = await app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': idem }), payload: { amountCents: '1000' } });
    expect(again.json().withdrawal.id).toBe(first.json().withdrawal.id);
    const second = await withdraw(token, '1000');
    expect(second.json().error).toMatchObject({ code: 'INVALID_STATE', message: 'Your last withdrawal is still going out. Try again later.' });
  });

  it('one account looping on withdrawals or ID checks can\'t use up Whop for everyone', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const quotesBefore = whop.calls.filter((c) => c.startsWith('GET /payouts/supported_methods')).length;
    const answers: string[] = [];
    for (let i = 0; i < 31; i++) answers.push((await withdraw(token, '100000000')).json().error.code);
    expect(answers.slice(0, 30).every((c) => c === 'INSUFFICIENT_FUNDS')).toBe(true);
    expect(answers[30]).toBe('RATE_LIMITED');
    expect(whop.calls.filter((c) => c.startsWith('GET /payouts/supported_methods')).length - quotesBefore).toBeLessThanOrEqual(30);

    const fresh = await signIn();
    expect((await app.inject({ method: 'PUT', url: '/me/profile', headers: auth(fresh), payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: '/me/address', headers: auth(fresh), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } })).statusCode).toBe(200);
    const started: number[] = [];
    for (let i = 0; i < 21; i++) started.push((await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(fresh), payload: {} })).statusCode);
    expect(started.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(started[20]).toBe(429);
  });

  it('two withdrawals sent at the same moment: one goes, the other is told to wait (the check holds under the lock)', async () => {
    const { token, userId, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    whop.transfersAllowed = false;
    const [a, b] = await Promise.all([withdraw(token, '1000'), withdraw(token, '1000')]);
    const open = await handle.db
      .select({ id: schema.withdrawals.id })
      .from(schema.withdrawals)
      .where(and(eq(schema.withdrawals.userId, userId), eq(schema.withdrawals.status, 'requested')));
    expect(open).toHaveLength(1);
    const refused = [a, b].find((r) => r.statusCode !== 200)!;
    expect(refused.json().error).toMatchObject({ code: 'INVALID_STATE', message: 'Your last withdrawal is still going out. Try again later.' });
    await ledgerOk();
  });

  it('a transfer still processing waits; one Whop fails moved nothing, so the withdrawal is refunded', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));

    whop.transferOutcome = 'processing';
    const a = (await withdraw(token, '1000')).json().withdrawal.id;
    expect(await rowOf(a)).toMatchObject({ status: 'requested', payoutTransferId: transfersOf(a)[0]!.id });
    expect(payoutsOf(a)).toEqual([]);
    settleTransfer(transfersOf(a)[0]!);
    await unclaim(a);
    expect(await payWithdrawal(ctx, payouts, a, quiet)).toBe('paid');
    expect(transfersOf(a)).toHaveLength(1);

    whop.transferOutcome = 'failed';
    const before = await balanceOf(token);
    const res = await withdraw(token, '1000');
    expect(res.json().withdrawal.status).toBe('rejected');
    expect(await balanceOf(token)).toBe(before);
    expect(await rowOf(res.json().withdrawal.id)).toMatchObject({ status: 'rejected', payoutTransferId: null });
    expect(alerts.map((x) => x.code)).toContain('WITHDRAWAL_PAYOUT_REFUSED');
    expect(bal(sub)).toBe(0);
    await ledgerOk();
  });

  it('money that lands pending in the sub-account waits there, quietly, and goes once Whop settles it', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    whop.holdArrivals = true;
    const res = await withdraw(token, '1000');
    const id = res.json().withdrawal.id;
    expect(res.json().withdrawal.status).toBe('requested');
    // Not bounced back, not refunded, not alerted as an error: waiting (WITHDRAWALS_NOT_PAID after 30 minutes).
    expect(transfersOf(id).map((t) => t.metadata.leg)).toEqual(['out']);
    expect(payoutsOf(id)).toEqual([]);
    expect(alerts.map((a) => a.code)).not.toContain('WITHDRAWAL_PAYOUT_ERROR');
    releasePending(sub);
    await unclaim(id);
    expect(await payWithdrawal(ctx, payouts, id, quiet)).toBe('paid');
    expect(transfersOf(id)).toHaveLength(1);
    expect(bal(sub)).toBe(0);
  });

  it('a payout Whop refuses brings the money back from the sub-account before the player is refunded', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const ours = bal(OURS);
    const before = await balanceOf(token);
    whop.refusePayout = true;
    const res = await withdraw(token, '1500');
    const id = res.json().withdrawal.id;
    expect(res.json().withdrawal.status).toBe('rejected');
    expect(await balanceOf(token)).toBe(before);
    const legs = transfersOf(id).map((t) => [t.metadata.leg, t.origin.id, t.destination.id, t.status]);
    expect(legs).toEqual([
      ['out', OURS, sub, 'succeeded'],
      ['back', sub, OURS, 'succeeded'],
    ]);
    expect(bal(OURS)).toBe(ours);
    expect(bal(sub)).toBe(0);
    expect(await rowOf(id)).toMatchObject({ status: 'rejected', payoutReturnTransferId: transfersOf(id)[1]!.id });
    await ledgerOk();
  });

  it('an answer to the payout that isn\'t shaped as Whop documents, or says the sub-account is short, is never a refusal: nothing comes back, ops hear, and nothing is ever made twice', async () => {
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    for (const [n, body] of [{ error: { code: ['idempotency_key_mismatch'] } }, { error: { code: ['insufficient_balance'] } }, { error: { type: 'bad_request', code: 'withdrawal_amount_over_available', message: 'x' } }, { error: { code: { a: 1 } } }, { error: [{ code: 'x' }] }, { error: {} }, { error: { type: 42 } }, { error: { code: null } }, { error: { code: '' } }].entries()) {
      const { token, sub } = await verifiedPlayer();
      await linkPlaid(token, sub);
      const before = await balanceOf(token);
      whop.refusePayout = true;
      whop.refusalBody = body;
      const id = (await withdraw(token, '1000')).json().withdrawal.id;
      expect(await rowOf(id), JSON.stringify(body)).toMatchObject({ status: 'requested', payoutReturnTransferId: null });
      expect(await balanceOf(token)).toBe(before - 1000n);
      expect(transfersOf(id).map((t) => t.metadata.leg)).toEqual(['out']);
      // Short of funds, said as documented, is a wait; the rest are told.
      if (n !== 2) expect(alerts.find((a) => a.code === 'WITHDRAWAL_PAYOUT_ERROR' && JSON.stringify(a).includes(id))).toBeDefined();
      await unclaim(id);
      if (n !== 2) {
        // Unclear: the same send again, and Whop repeats its answer for a key it knows. Still open, nothing made or refunded.
        expect(await payWithdrawal(ctx, payouts, id, quiet), JSON.stringify(body)).toBe('retry');
        expect(payoutsOf(id)).toEqual([]);
        expect(await balanceOf(token)).toBe(before - 1000n);
        // A day later still nobody has said it wasn't made: it waits for a person (wd:unresolved).
        await unclaim(id);
        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 25 * 60 * 60_000 });
        expect(await payWithdrawal(ctx, payouts, id, quiet), JSON.stringify(body)).toBe('retry');
        vi.useRealTimers();
        expect(payoutsOf(id)).toEqual([]);
        expect(await balanceOf(token)).toBe(before - 1000n);
        expect(await rowOf(id)).toMatchObject({ status: 'requested' });
        continue;
      }
      expect(await payWithdrawal(ctx, payouts, id, quiet), JSON.stringify(body)).toBe('paid');
      expect(payoutsOf(id)).toHaveLength(1);
      expect(bal(sub)).toBe(0);
    }
    await ledgerOk();
  });

  it('when the money can\'t come back yet, the player is not refunded (it would be paid twice): ops hear, and the next try finishes it', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    const before = await balanceOf(token);
    whop.refusePayout = true;
    whop.returnsDown = true;
    const id = (await withdraw(token, '1500')).json().withdrawal.id;
    expect(await rowOf(id)).toMatchObject({ status: 'requested', payoutReturnTransferId: null });
    expect(moneyInSubAccount(await rowOf(id))).toBe(true);
    expect(await balanceOf(token)).toBe(before - 1500n);
    expect(bal(sub)).toBe(1500);
    expect(alerts.map((a) => a.code)).toContain('WITHDRAWAL_PAYOUT_ERROR');

    // Whop is back. The payout is refused again, the money comes back, then (only then) the refund.
    whop.returnsDown = false;
    whop.refusePayout = true;
    await unclaim(id);
    expect(await payWithdrawal(ctx, payouts, id, quiet)).toBe('rejected');
    expect(await balanceOf(token)).toBe(before);
    expect(bal(sub)).toBe(0);
    expect(transfersOf(id).map((t) => t.metadata.leg)).toEqual(['out', 'back']);
    await ledgerOk();
  });

  it('a payout the bank sends back: the money comes back from the sub-account first; a webhook alone never refunds it', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    const id = (await withdraw(token, '2000')).json().withdrawal.id;
    const payout = payoutsOf(id)[0]!;
    const before = await balanceOf(token);

    // Reversed: Whop puts the money back in the sub-account.
    Object.assign(payout, { status: 'reversed', failure: { code: 'account_closed', message: 'Account closed' } });
    // The webhook first: recorded, not refunded (it can't move money back).
    const body = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'payout.reversed', account_id: sub, data: payout });
    expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, SECRET), payload: body })).statusCode).toBe(200);
    expect(await rowOf(id)).toMatchObject({ status: 'paid' });
    expect(await balanceOf(token)).toBe(before);

    // Whop hasn't put it back in the sub-account yet: not refunded, and ops hear (critical, not every tick).
    const at = (minutes: number) => ({ ...ctx, now: () => new Date(Date.now() + minutes * 60_000) });
    await watchSentPayouts(at(1), payouts, quiet, { all: true });
    await watchSentPayouts(at(2), payouts, quiet, { all: true });
    expect(alerts.filter((a) => a.code === 'WITHDRAWAL_RETURN_STUCK').map((a) => a.severity)).toEqual(['critical']);
    expect(await rowOf(id)).toMatchObject({ status: 'paid', payoutReturnTransferId: null });
    expect(await balanceOf(token)).toBe(before);

    // It's back in the sub-account, and the transfer to ours is still processing: quiet, no refund yet.
    whop.balances.set(sub, bal(sub) + 2000);
    alerts.length = 0;
    whop.transferOutcome = 'processing';
    await watchSentPayouts(at(2.5), payouts, quiet, { all: true });
    expect(alerts.map((a) => a.code)).toEqual([]);
    expect(await rowOf(id)).toMatchObject({ status: 'paid', payoutReturnTransferId: null });
    settleTransfer(transfersOf(id).find((t) => t.metadata.leg === 'back')!);
    whop.transferOutcome = 'succeeded';
    // Settled: the tick records it and refunds the player.
    const ours = bal(OURS);
    expect(await watchSentPayouts(at(3), payouts, quiet, { all: true })).toMatchObject({ bounced: 1 });
    expect(await rowOf(id)).toMatchObject({ status: 'returned', payoutReturnTransferId: expect.stringMatching(/^ctt_/) });
    expect(await balanceOf(token)).toBe(before + 2000n);
    expect(bal(OURS)).toBe(ours);
    expect(bal(sub)).toBe(0);
    await ledgerOk();
  });

  it('a payout sent back more than 7 days after it arrived is still brought back and refunded', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    const id = (await withdraw(token, '2000')).json().withdrawal.id;
    const payout = payoutsOf(id)[0]!;
    const before = await balanceOf(token);
    // It arrived 8 days ago, and was last asked about then.
    const eightDays = new Date(Date.now() - 8 * 24 * 60 * 60_000);
    await ctx.db.update(schema.withdrawals).set({ payoutStatus: 'completed', payoutArrivedAt: eightDays, payoutCheckedAt: eightDays }).where(eq(schema.withdrawals.id, id));

    // Now the bank sends it back: the webhook records it; the tick (not asked to look at everything) acts.
    Object.assign(payout, { status: 'reversed', failure: { code: 'account_closed', message: 'Account closed' } });
    const body = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'payout.reversed', account_id: sub, data: payout });
    expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, SECRET), payload: body })).statusCode).toBe(200);
    whop.balances.set(sub, bal(sub) + 2000);
    const later = { ...ctx, now: () => new Date(Date.now() + 20 * 60_000) };
    expect(await watchSentPayouts(later, payouts, quiet)).toMatchObject({ bounced: 1 });
    expect(await rowOf(id)).toMatchObject({ status: 'returned' });
    expect(await balanceOf(token)).toBe(before + 2000n);
    await ledgerOk();
  });

  it('sent back more than 7 days after it arrived and no webhook came: the tick still finds it, brings the money back, then refunds, once', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    const id = (await withdraw(token, '2000')).json().withdrawal.id;
    const payout = payoutsOf(id)[0]!;
    const before = await balanceOf(token);
    const DAY = 24 * 60 * 60_000;
    await ctx.db.update(schema.withdrawals).set({ payoutStatus: 'completed', payoutArrivedAt: new Date(Date.now() - 12 * DAY), payoutCheckedAt: new Date(Date.now() - 5 * DAY) }).where(eq(schema.withdrawals.id, id));
    const at = (minutes: number) => ({ ...ctx, now: () => new Date(Date.now() + minutes * 60_000) });
    const backs = () => transfersOf(id).filter((t) => t.metadata.leg === 'back');

    // The bank sends it back; Whop tells nobody. The money isn't in the sub-account yet.
    Object.assign(payout, { status: 'reversed', failure: { code: 'account_closed', message: 'Account closed' } });
    alerts.length = 0;
    expect(await watchSentPayouts(at(1), payouts, quiet)).toMatchObject({ bounced: 0, failed: 0 });
    expect(await rowOf(id)).toMatchObject({ status: 'paid', payoutStatus: expect.stringMatching(/^reversed/), payoutReturnTransferId: null });
    expect(await balanceOf(token)).toBe(before);
    expect(alerts.map((a) => `${a.severity} ${a.code}`)).toEqual(['critical WITHDRAWAL_RETURN_STUCK']);

    // It's there now. The transfer back succeeds, then the database fails before the refund is booked.
    whop.balances.set(sub, bal(sub) + 2000);
    const ours = bal(OURS);
    let failing = true;
    const brokenDb = new Proxy(ctx.db, {
      get(target, prop, receiver) {
        if (failing && prop === 'transaction') return () => Promise.reject(new Error('connection lost'));
        const v = Reflect.get(target, prop, receiver) as unknown;
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    const report = await watchSentPayouts({ ...at(20), db: brokenDb }, payouts, quiet).catch((err: unknown) => err);
    failing = false;
    const mid = await rowOf(id);
    // Whichever step the database failed at, the player has not been credited and at most one transfer came back.
    expect(mid.status).toBe('paid');
    expect(await balanceOf(token)).toBe(before);
    expect(backs().length).toBeLessThanOrEqual(1);
    expect(report).not.toMatchObject({ bounced: 1 });
    // It waits its turn (15 minutes) like one Whop couldn't answer for, so it can't hold up the ones behind it.
    const asked: string[] = [];
    const listening = { ...payouts, name: payouts.name, payoutState: (ref: string) => (asked.push(ref), payouts.payoutState!(ref)) };
    await watchSentPayouts(at(25), listening as typeof payouts, quiet);
    expect(asked).not.toContain(mid.reference);
    expect((await rowOf(id)).status).toBe('paid');

    // Next ticks, two at once: the same transfer back is found (not made again), and the refund is booked once.
    const both = await Promise.all([watchSentPayouts(at(40), payouts, quiet), watchSentPayouts(at(40), payouts, quiet)]);
    expect(both[0].failed + both[1].failed).toBe(0);
    await watchSentPayouts(at(60), payouts, quiet, { all: true });
    expect(await rowOf(id)).toMatchObject({ status: 'returned', payoutReturnTransferId: expect.stringMatching(/^ctt_/) });
    expect(backs()).toHaveLength(1);
    expect(await balanceOf(token)).toBe(before + 2000n);
    expect(bal(sub)).toBe(0);
    expect(bal(OURS)).toBe(ours + 2000);
    expect(alerts.filter((a) => a.code === 'WITHDRAWAL_RETURNED')).toHaveLength(1);
    await ledgerOk();
  });

  it('a late return whose transfer back fails or hangs: no refund while Whop can\'t say where the money is', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    const id = (await withdraw(token, '2000')).json().withdrawal.id;
    const payout = payoutsOf(id)[0]!;
    const before = await balanceOf(token);
    const DAY = 24 * 60 * 60_000;
    await ctx.db.update(schema.withdrawals).set({ payoutStatus: 'completed', payoutArrivedAt: new Date(Date.now() - 40 * DAY), payoutCheckedAt: new Date(Date.now() - 2 * DAY) }).where(eq(schema.withdrawals.id, id));
    const at = (minutes: number) => ({ ...ctx, now: () => new Date(Date.now() + minutes * 60_000) });
    Object.assign(payout, { status: 'reversed', failure: { code: 'account_closed', message: 'Account closed' } });
    whop.balances.set(sub, bal(sub) + 2000);

    // The transfer back is asked for and the answer is lost: it may or may not have moved.
    whop.transferHangsUp = true;
    await watchSentPayouts(at(1), payouts, quiet);
    whop.transferHangsUp = false;
    expect(await rowOf(id)).toMatchObject({ status: 'paid', payoutReturnTransferId: null });
    expect(await balanceOf(token)).toBe(before);

    // Whop answers again: the transfer it made is found, never a second one, and the refund follows.
    await watchSentPayouts(at(30), payouts, quiet);
    await watchSentPayouts(at(60), payouts, quiet, { all: true });
    expect(await rowOf(id)).toMatchObject({ status: 'returned' });
    expect(transfersOf(id).filter((t) => t.metadata.leg === 'back')).toHaveLength(1);
    expect(await balanceOf(token)).toBe(before + 2000n);
    expect(bal(sub)).toBe(0);
    await ledgerOk();
  });

  it('the jobs tick pays one a hiccup left behind, from the sub-account', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    whop.transfersAllowed = false;
    const id = (await withdraw(token, '1000')).json().withdrawal.id;
    whop.transfersAllowed = true;
    await unclaim(id);
    const later = { ...ctx, now: () => new Date(Date.now() + 5 * 60_000) };
    expect(await retryWithdrawalPayouts(later, whopPayouts(cfg, dbPayoutMethodStore(ctx)), quiet)).toBe(1);
    expect(await rowOf(id)).toMatchObject({ status: 'paid', payoutMethod: 'whop_own' });
    expect(bal(sub)).toBe(0);
  });

  it('a payout from the sub-account carries no metadata (Whop refuses it there) and names the withdrawal in its notes', async () => {
    const { token, userId, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const id = (await withdraw(token, '1100')).json().withdrawal.id;
    expect(await rowOf(id)).toMatchObject({ status: 'paid' });
    const [po] = payoutsOf(id);
    expect(po).toMatchObject({ account: sub, metadata: {}, notes: `Wildcard withdrawal ${id}`, source: 'api' });
    expect(payoutWithdrawalId(po)).toBe(id);
    // The transfers keep their metadata: Whop takes it there (both legs, live, 2026-12-15).
    expect(transfersOf(id)[0]!.metadata).toMatchObject({ withdrawal_id: id, user_id: userId, leg: 'out' });
    await ledgerOk();
  });

  it('a refusal whose money comes back slowly keeps Whop\'s own code, not "refused earlier"', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    const before = await balanceOf(token);
    whop.refusePayout = true;
    whop.returnsProcessing = true;
    const id = (await withdraw(token, '1100')).json().withdrawal.id;
    // Refused; the transfer back is still in review: not refunded yet (it would be paid twice).
    expect(await rowOf(id)).toMatchObject({ status: 'requested' });
    expect(await balanceOf(token)).toBe(before - 1100n);
    const back = transfersOf(id).find((t) => t.metadata.leg === 'back')!;
    // The transfer back carries exactly what the live one did (nothing new for Whop to refuse).
    expect(back).toMatchObject({ status: 'processing' });
    expect(Object.keys(back.metadata).sort()).toEqual(['leg', 'user_id', 'withdrawal_id']);

    // Whop settles it; the next tick finds the transfer back and rejects with Whop's code.
    settleTransfer(back);
    whop.returnsProcessing = false;
    alerts.length = 0;
    await unclaim(id);
    expect(await payWithdrawal(ctx, payouts, id, quiet)).toBe('rejected');
    expect(await balanceOf(token)).toBe(before);
    expect(bal(sub)).toBe(0);
    const refused = alerts.find((a) => a.code === 'WITHDRAWAL_PAYOUT_REFUSED') as { data?: { reason?: string } } | undefined;
    expect(refused?.data?.reason).toContain('payout_method_invalid');
    const audit = await handle.db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, id));
    expect(audit.find((a) => a.action === 'withdrawal.rejected')?.reason).toContain('payout_method_invalid');
    expect(transfersOf(id).map((t) => t.metadata.leg)).toEqual(['out', 'back']);
    expect(payoutsOf(id)).toEqual([]);
    await ledgerOk();
  });

  it('a refusal recorded in the old way, in Whop\'s words, is told and rejected without them; the record stays', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const before = await balanceOf(token);
    whop.refusePayout = true;
    whop.returnsProcessing = true;
    const id = (await withdraw(token, '1100')).json().withdrawal.id;
    const old = 'Whop error 400: No account 604418827193 for Zephyrine';
    const [kept] = await handle.db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityId, id), eq(schema.auditLog.action, 'withdrawal.payout_refused')));
    await handle.db.insert(schema.auditLog).values({ actorType: kept!.actorType, action: kept!.action, entityType: kept!.entityType, entityId: id, reason: old });
    // That version kept no decision on the withdrawal.
    const { payoutSend } = await rowOf(id);
    await handle.db.update(schema.withdrawals).set({ payoutSend: { ...payoutSend!, refused: null } }).where(eq(schema.withdrawals.id, id));
    settleTransfer(transfersOf(id).find((t) => t.metadata.leg === 'back')!);
    whop.returnsProcessing = false;
    alerts.length = 0;
    await unclaim(id);
    expect(await payWithdrawal(ctx, whopPayouts(cfg, dbPayoutMethodStore(ctx)), id, quiet)).toBe('rejected');
    expect(await balanceOf(token)).toBe(before);
    expect(alerts.find((a) => a.code === 'WITHDRAWAL_PAYOUT_REFUSED')).toMatchObject({ data: { withdrawalId: id, reason: "Whop error 400 (a reason we don't list: see Whop's dashboard)" } });
    expect(JSON.stringify(alerts)).not.toMatch(/604418827193|Zephyrine/);
    const audit = await handle.db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, id));
    expect(audit.filter((a) => a.action === 'withdrawal.payout_refused').map((a) => a.reason)).toContain(old);
    expect(audit.find((a) => a.action === 'withdrawal.rejected')?.reason).not.toContain('Zephyrine');
    await ledgerOk();
  });

  it('a payout on the sub-account that names no withdrawal stops the send (it could be this one); one the player made on Whop does not', async () => {
    const { token, sub } = await verifiedPlayer();
    await linkPlaid(token, sub);
    const payouts = whopPayouts(cfg, dbPayoutMethodStore(ctx));
    whop.holdArrivals = true;
    const id = (await withdraw(token, '1000')).json().withdrawal.id;
    releasePending(sub);
    const before = await balanceOf(token);
    const stray = (source: 'api' | 'dashboard') => {
      const po = { id: `wdrl_${randomBytes(7).toString('hex')}`, account: sub, status: 'processing', status_detail: null, amount: 10, net_amount: 7.5, metadata: {}, notes: 'for Zephyrine, acct 604418827193' as string | null, source, created_at: new Date().toISOString(), estimated_arrival: null, failure: null };
      whop.payouts.set(po.id, po);
      return po.id;
    };

    // Made by a key, naming nothing (Whop dropped the note?): could be ours. Nothing sent, nothing refunded, ops hear.
    const unknown = stray('api');
    await unclaim(id);
    expect(await payWithdrawal(ctx, payouts, id, quiet)).not.toBe('paid');
    expect(await rowOf(id)).toMatchObject({ status: 'requested', reference: null });
    expect(payoutsOf(id)).toEqual([]);
    expect(await balanceOf(token)).toBe(before);
    expect(bal(sub)).toBe(1000);
    // Both ids to find it by, and not what its notes say.
    const told = JSON.stringify(alerts.filter((a) => a.code === 'WITHDRAWAL_PAYOUT_ERROR'));
    expect(told).toContain(unknown);
    expect(told).toContain(id);
    expect(told).not.toMatch(/Zephyrine|604418827193/);

    // Ops find it was the player's own (moved by hand on Whop): it goes once that payout is no longer in the way.
    whop.payouts.delete(unknown);
    stray('dashboard');
    await unclaim(id);
    expect(await payWithdrawal(ctx, payouts, id, quiet)).toBe('paid');
    expect(payoutsOf(id)).toHaveLength(1);
    expect(bal(sub)).toBe(0);
    await ledgerOk();
  });
});

// Fix plan #5: a slow or stuck payout provider, or a long backlog, must not hold the jobs tick.
describe('Payout retries are bounded per tick', () => {
  const MIN = 60_000;
  const real = () => whopPayouts(cfg, dbPayoutMethodStore(ctx));
  /** The jobs tick's clock: five minutes on, so withdrawals just made are old enough to retry. */
  const at = (minutes: number): CoreContext => ({ ...ctx, now: () => new Date(Date.now() + minutes * MIN) });
  const claimedUntil = async (id: string) => (await rowOf(id)).payoutClaimedUntil;
  // What the tests above left for a later retry goes out first: each test here starts with no backlog.
  beforeEach(async () => {
    await retryWithdrawalPayouts(at(16), real(), quiet);
    expect(await retryWithdrawalPayouts(at(16), real(), quiet)).toBe(0);
  });

  /** `n` withdrawals of $10 by `n` players, oldest first, each left unpaid by `unpaidBy`. */
  async function backlog(n: number, unpaidBy: () => void): Promise<string[]> {
    const players = [];
    for (let i = 0; i < n; i++) {
      const p = await verifiedPlayer();
      await linkPlaid(p.token, p.sub);
      players.push(p);
    }
    unpaidBy();
    const ids: string[] = [];
    for (const [i, p] of players.entries()) {
      const res = await withdraw(p.token, '1000');
      expect(res.statusCode, res.body).toBe(200);
      const id: string = res.json().withdrawal.id;
      // A minute apart, so the order they were asked in is not left to the clock's resolution.
      await handle.db.update(schema.withdrawals).set({ createdAt: new Date(Date.now() - (n - i) * MIN), payoutClaimedUntil: null }).where(eq(schema.withdrawals.id, id));
      expect(await rowOf(id)).toMatchObject({ status: 'requested' });
      ids.push(id);
    }
    return ids;
  }

  /** Whop answering slowly: every send of one of `ids` takes `minutes` on the run's clock. */
  function slow(ids: string[], minutes: number) {
    const sends: string[] = [];
    const time = { ms: 0 };
    const inner = real();
    const provider: PayoutsProvider = {
      ...inner,
      async sendPayout(p) {
        if (!ids.includes(p.withdrawalId)) return inner.sendPayout(p);
        sends.push(p.withdrawalId);
        time.ms += minutes * MIN;
        return inner.sendPayout(p);
      },
    };
    return { provider, sends, limits: { budgetMs: 4 * MIN, clock: () => time.ms } };
  }

  it('a backlog against a slow Whop drains over several ticks, oldest first, each paid once', async () => {
    const ids = await backlog(5, () => (whop.transfersAllowed = false));
    whop.transfersAllowed = true;
    const { provider, sends, limits } = slow(ids, 3);
    const ours = bal(OURS);

    // 3 minutes a send, 4 minutes a tick: two go, and the run ends there instead of taking all 15.
    expect(await retryWithdrawalPayouts(at(5), provider, quiet, limits)).toBe(2);
    expect(sends).toEqual(ids.slice(0, 2));
    expect((await Promise.all(ids.map(rowOf))).map((w) => w.status)).toEqual(['paid', 'paid', 'requested', 'requested', 'requested']);
    // The ones not reached were not claimed, sent or changed.
    for (const id of ids.slice(2)) {
      expect(await claimedUntil(id)).toBeNull();
      expect(transfersOf(id)).toEqual([]);
    }

    expect(await retryWithdrawalPayouts(at(5), provider, quiet, limits)).toBe(2);
    expect(await retryWithdrawalPayouts(at(5), provider, quiet, limits)).toBe(1);
    expect(sends).toEqual(ids);
    // Drained: nothing left to do, and nothing done twice.
    expect(await retryWithdrawalPayouts(at(5), provider, quiet, limits)).toBe(0);
    expect(sends).toEqual(ids);
    for (const id of ids) {
      expect(await rowOf(id)).toMatchObject({ status: 'paid' });
      expect(transfersOf(id)).toHaveLength(1);
      expect(payoutsOf(id)).toHaveLength(1);
    }
    expect(bal(OURS)).toBe(ours - 5000);
    await ledgerOk();
  });

  it.each([
    ['a few minutes a send', 3],
    ['one send as long as the whole run', 4],
  ])('older withdrawals we can\'t cover don\'t keep a smaller one we can from being paid (%s)', async (_, minutes) => {
    await forgetReminders(handle.db, ['payouts_short_of_funds']);
    const players = [];
    for (let i = 0; i < 3; i++) {
      const p = await verifiedPlayer();
      await linkPlaid(p.token, p.sub);
      players.push(p);
    }
    whop.balances.set(OURS, 0);
    try {
      const ids: string[] = [];
      for (const [i, p] of players.entries()) {
        const res = await withdraw(p.token, i < 2 ? '2000' : '1000');
        expect(res.statusCode, res.body).toBe(200);
        const id: string = res.json().withdrawal.id;
        await handle.db.update(schema.withdrawals).set({ createdAt: new Date(Date.now() - (3 - i) * MIN), payoutClaimedUntil: null }).where(eq(schema.withdrawals.id, id));
        ids.push(id);
      }
      // $10 to pay with, and it stays that way: enough for the youngest only.
      whop.balances.set(OURS, 1000);
      const { provider, limits } = slow(ids, minutes);
      let paid = 0;
      let ticks = 0;
      for (; ticks < 6 && !paid; ticks++) {
        for (const id of ids) await unclaim(id);
        paid = await retryWithdrawalPayouts(at(5), provider, quiet, limits);
      }
      expect(paid).toBe(1);
      expect(ticks).toBeLessThanOrEqual(5);
      expect((await Promise.all(ids.map(rowOf))).map((w) => w.status)).toEqual(['requested', 'requested', 'paid']);
      expect(transfersOf(ids[2]!)).toHaveLength(1);
      expect(payoutsOf(ids[2]!)).toHaveLength(1);

      // The money comes in: the older two go out, each once.
      whop.balances.set(OURS, 4000);
      for (let i = 0; i < 4; i++) {
        for (const id of ids) await unclaim(id);
        await retryWithdrawalPayouts(at(5), provider, quiet, limits);
      }
      for (const id of ids) {
        expect(await rowOf(id)).toMatchObject({ status: 'paid' });
        expect(payoutsOf(id)).toHaveLength(1);
      }
      expect(bal(OURS)).toBe(0);
      await ledgerOk();
    } finally {
      whop.balances.set(OURS, 1_000_000);
    }
  });

  it('our balance short and Whop slow: money that comes in still pays the oldest first', async () => {
    await forgetReminders(handle.db, ['payouts_short_of_funds']);
    const ids = await backlog(3, () => whop.balances.set(OURS, 0));
    for (const id of ids) expect(await rowOf(id)).toMatchObject({ payoutWaitingFor: 'funds' });
    const { provider, sends, limits } = slow(ids, 3);
    try {
      // Cut after two: the youngest is first in line among those not tried.
      expect(await retryWithdrawalPayouts(at(5), provider, quiet, limits)).toBe(0);
      expect(sends).toEqual([ids[0], ids[1]]);

      // $10 comes in. The next tick offers it to the oldest, not to the one whose turn was cut.
      whop.balances.set(OURS, 1000);
      for (const id of ids) await unclaim(id);
      sends.length = 0;
      expect(await retryWithdrawalPayouts(at(5), provider, quiet, limits)).toBe(1);
      expect(sends).toEqual([ids[0], ids[1]]);
      expect((await Promise.all(ids.map(rowOf))).map((w) => w.status)).toEqual(['paid', 'requested', 'requested']);

      // Another $10: the second oldest.
      whop.balances.set(OURS, 1000);
      for (const id of ids) await unclaim(id);
      sends.length = 0;
      expect(await retryWithdrawalPayouts(at(5), provider, quiet, limits)).toBe(1);
      expect(sends).toEqual([ids[1], ids[2]]);
      expect((await Promise.all(ids.map(rowOf))).map((w) => w.status)).toEqual(['paid', 'paid', 'requested']);
    } finally {
      whop.balances.set(OURS, 1_000_000);
      for (const id of ids) await unclaim(id);
      await retryWithdrawalPayouts(at(5), real(), quiet);
    }
    for (const id of ids) {
      expect(await rowOf(id)).toMatchObject({ status: 'paid', payoutWaitingFor: null });
      expect(transfersOf(id)).toHaveLength(1);
      expect(payoutsOf(id)).toHaveLength(1);
    }
    await ledgerOk();
  });

  it('a send that never ends: the run stops waiting, the rest go next tick, and the takeover after the claim expires pays nothing twice', async () => {
    const ids = await backlog(2, () => (whop.transfersAllowed = false));
    whop.transfersAllowed = true;
    const [stuck, next] = ids as [string, string];
    const sends: string[] = [];
    let drop!: () => void;
    const dropped = new Promise<void>((r) => (drop = r));
    const inner = real();
    // Whop takes the transfer and the payout, and the answer never comes back.
    const provider: PayoutsProvider = {
      ...inner,
      async sendPayout(p) {
        sends.push(p.withdrawalId);
        const answer = await inner.sendPayout(p);
        if (p.withdrawalId !== stuck) return answer;
        await dropped;
        throw new Error('connection lost');
      },
    };
    // Long enough for a slow machine to reach the send that hangs.
    const limits = { sendDeadlineMs: 1000 };
    // Ops heard of the hiccup that left it unpaid; that is not what keeps this one quiet for an hour.
    await forgetReminders(handle.db, [`withdrawal_payout_error:${stuck}`]);
    alerts.length = 0;

    // The run gives up waiting and ends; before, it (and the whole jobs tick) waited for ever.
    expect(await retryWithdrawalPayouts(at(5), provider, quiet, limits)).toBe(0);
    expect(sends).toEqual([stuck]);
    expect(alerts.map((a) => a.code)).toContain('WITHDRAWAL_PAYOUT_ERROR');
    expect(await rowOf(stuck)).toMatchObject({ status: 'requested' });
    expect(await rowOf(next)).toMatchObject({ status: 'requested' });

    // Next tick, the first still out: it is not sent again, and the one behind it is paid.
    // The usual deadline: this send is healthy, however slow the machine is.
    expect(await retryWithdrawalPayouts(at(5), provider, quiet)).toBe(1);
    expect(sends).toEqual([stuck, next]);
    expect(await rowOf(next)).toMatchObject({ status: 'paid' });

    // The stuck send dies. Its claim stands (nobody knows what Whop did), so nothing resends it yet.
    drop();
    await new Promise((r) => setTimeout(r, 50));
    const claim = await claimedUntil(stuck);
    expect(claim!.getTime()).toBeGreaterThan(Date.now() + 5 * MIN);
    expect(await retryWithdrawalPayouts(at(5), inner, quiet)).toBe(0);
    expect(await rowOf(stuck)).toMatchObject({ status: 'requested' });

    // Claim expired: the takeover finds what Whop already did and records it. One transfer, one payout.
    expect(await retryWithdrawalPayouts(at(16), inner, quiet)).toBe(1);
    expect(await rowOf(stuck)).toMatchObject({ status: 'paid', reference: payoutsOf(stuck)[0]!.id });
    for (const id of ids) {
      expect(transfersOf(id)).toHaveLength(1);
      expect(payoutsOf(id)).toHaveLength(1);
    }
    await ledgerOk();
  });

  it('two runs at once (a tick that overlaps the last): the second does nothing', async () => {
    const [id] = (await backlog(1, () => (whop.transfersAllowed = false))) as [string];
    whop.transfersAllowed = true;
    const results = await Promise.all([retryWithdrawalPayouts(at(5), real(), quiet), retryWithdrawalPayouts(at(5), real(), quiet)]);
    expect(results.sort()).toEqual([0, 1]);
    expect(transfersOf(id)).toHaveLength(1);
    expect(payoutsOf(id)).toHaveLength(1);
    await ledgerOk();
  });

  it('the jobs tick: Whop payouts stuck, and the deposit watch, the reversal watch and the ledger check still run every tick', async () => {
    const [id] = (await backlog(1, () => (whop.transfersAllowed = false))) as [string];
    whop.transfersAllowed = true;
    const ran = { deposits: 0, reversals: 0, ledger: 0, payouts: 0 };
    let drop!: () => void;
    const dropped = new Promise<void>((r) => (drop = r));
    const inner = real();
    const stuckWhop: PayoutsProvider = { ...inner, sendPayout: () => dropped.then(() => { throw new Error('connection lost'); }) };
    const watched = {
      ...fakePayments,
      name: 'whop',
      paidPayments: async () => (ran.deposits++, []),
      reversals: async () => (ran.reversals++, []),
    };
    const day = { n: 0 };
    const SECRET_JOBS = 'j'.repeat(40);
    const jobsApp = await buildApp({
      ...base,
      jobs: {
        secret: SECRET_JOBS,
        // As server.ts wires it: the money watches and the ledger check in the tick, payouts beside it.
        tick: async () => {
          await creditMissedDeposits(ctx, watched, quiet);
          await applyMissedReversals(ctx, watched, quiet);
          // A new day each tick, so the once-a-day check is due every time here.
          const noon = new Date(Date.UTC(2031, 0, ++day.n, 12));
          await runDbVerifyTick({ ...ctx, now: () => noon }, async () => (ran.ledger++, { ok: true, problems: [], ms: 1 }));
        },
        lanes: { payouts: async () => void (ran.payouts++, await retryWithdrawalPayouts(at(5), stuckWhop, quiet)) },
      },
    });
    const cron = () => jobsApp.inject({ method: 'POST', url: '/internal/jobs/tick', headers: { 'x-job-secret': SECRET_JOBS } });
    const settle = () => new Promise((r) => setTimeout(r, 300));
    try {
      for (let n = 1; n <= 3; n++) {
        const res = await cron();
        expect(res.statusCode).toBe(202);
        await settle();
        expect(ran).toEqual({ deposits: n, reversals: n, ledger: n, payouts: 1 });
      }
    } finally {
      drop();
      await settle();
      await jobsApp.close();
    }
    // The payout that was stuck is taken over once its claim expires, and paid once.
    expect(await retryWithdrawalPayouts(at(16), inner, quiet)).toBe(1);
    expect(transfersOf(id)).toHaveLength(1);
    expect(payoutsOf(id)).toHaveLength(1);
    await ledgerOk();
  });
});

describe('payoutWithdrawalId', () => {
  const id = randomUUID();
  it('reads metadata (our account) or our note (a sub-account), nothing else', () => {
    expect(payoutNote(id)).toBe(`Wildcard withdrawal ${id}`);
    expect(payoutNote(id).length).toBeLessThanOrEqual(255);
    expect(payoutWithdrawalId({ metadata: { withdrawal_id: id } })).toBe(id);
    expect(payoutWithdrawalId({ metadata: {}, notes: payoutNote(id) })).toBe(id);
    expect(payoutWithdrawalId({ notes: ` ${payoutNote(id.toUpperCase())} ` })).toBe(id);
    expect(payoutWithdrawalId({ notes: `${payoutNote(id)}: returned` })).toBeNull();
    expect(payoutWithdrawalId({ notes: 'Wildcard withdrawal 1a9de6e4' })).toBeNull();
    expect(payoutWithdrawalId({ notes: null, metadata: null })).toBeNull();
    expect(payoutWithdrawalId(null)).toBeNull();
  });
});

describe('GET /wallet does not wait for Whop', () => {
  // Whop takes the request and doesn't answer until release(): what a 20-second timeout looks like.
  const slowWhop = () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const asked: string[] = [];
    const slow = (async (url: string, init: RequestInit) => {
      asked.push(`${init.method ?? 'GET'} ${new URL(url).pathname.replace(/^\/api\/v1/, '')}`);
      await held;
      return fakeWhop(url, init);
    }) as unknown as typeof fetch;
    return { cfg: { ...cfg, fetch: slow }, release, asked };
  };
  const slowApp = (slow: WhopConfig) =>
    buildApp({ ...base, payoutLinking: true, walletProviderWaitMs: 50, payouts: whopPayouts(slow, dbPayoutMethodStore(ctx)), kyc: whopKyc(slow, dbWhopKycStore(ctx), { alerts: ctx.alerts }) });
  /** The wallet as answered within 1.5 seconds, or null: still waiting. */
  const walletSoon = (on: FastifyInstance, token: string) =>
    Promise.race([
      on.inject({ method: 'GET', url: '/wallet', headers: auth(token) }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1_500)),
    ]);
  const until = async (ok: () => Promise<boolean>) => {
    for (let i = 0; i < 100 && !(await ok()); i++) await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await ok()).toBe(true);
  };

  it('a verified player gets their wallet while Whop is slow to say whether Plaid is on; Plaid shows once Whop has answered', async () => {
    const { token } = await verifiedPlayer();
    const before = await wallet(token);
    const slow = slowWhop();
    const on = await slowApp(slow.cfg);
    try {
      const res = await walletSoon(on, token);
      expect(res).not.toBeNull();
      expect(res!.statusCode).toBe(200);
      expect(slow.asked).toContain('GET /permissions');
      // Everything from our database is there and unchanged; only Plaid waits for Whop's answer.
      expect(res!.json()).toEqual({ ...before, payoutOptions: ['bank'] });
      slow.release();
      await until(async () => (await on.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().payoutOptions.length === 2);
      expect((await on.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json()).toEqual(before);
    } finally {
      slow.release();
      await on.close();
    }
  });

  it("a player whose ID check is pending gets their wallet while Whop is slow; Whop's answer is recorded when it comes", async () => {
    const token = await signIn();
    expect((await app.inject({ method: 'PUT', url: '/me/profile', headers: auth(token), payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: '/me/address', headers: auth(token), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token), payload: {} })).json().status).toBe('pending');
    const u = await rowOfUser(token);
    checks.set(u.kycReference!, 'approved'); // Whop passed the check; its webhook hasn't come.
    const slow = slowWhop();
    const on = await slowApp(slow.cfg);
    try {
      const res = await walletSoon(on, token);
      expect(res).not.toBeNull();
      expect(res!.statusCode).toBe(200);
      expect(slow.asked).toEqual([`GET /verifications/${u.kycReference}`]);
      expect(res!.json()).toMatchObject({ kycStatus: 'pending', balanceCents: '0', payoutAccount: null, payoutOptions: ['bank'] });
      slow.release();
      await until(async () => (await rowOfUser(token)).kycStatus === 'verified');
      expect((await on.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().kycStatus).toBe('verified');
    } finally {
      slow.release();
      await on.close();
    }
  });

  it('a Whop that answers in time is still waited for: the pending check shows as passed on the first read', async () => {
    const token = await signIn();
    expect((await app.inject({ method: 'PUT', url: '/me/profile', headers: auth(token), payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: '/me/address', headers: auth(token), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token), payload: {} })).json().status).toBe('pending');
    checks.set((await rowOfUser(token)).kycReference!, 'approved');
    expect(await wallet(token)).toMatchObject({ kycStatus: 'verified', payoutOptions: ['plaid', 'bank'] });
  });
});
