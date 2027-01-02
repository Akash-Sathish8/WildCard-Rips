import { createHash, createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Payer } from '@rip/core';
import { AlertHistory, trackAlerts } from '../src/metrics';
import { PayoutRefused, PayoutUnresolved, PayoutWaiting, type PayoutAccount } from '../src/payouts';
import { emailAlerts } from '../src/providers';
import { bankFields, centsFromDecimal, idempotencyHeader, readRefusal, verifyWhopWebhook, whopClient, WHOP_ALERT_KINDS_AT_MOST, WHOP_ALERTS_AT_MOST, WHOP_ALERTS_LIMIT, WHOP_CRITICAL_LIMIT, whopErrorAlerts, whopPayments, whopPayouts, whopPayoutState, WHOP_API_VERSION, type PayoutMethodStore, type WhopConfig, type WhopFailure } from '../src/whop';
import { whopSignedHeaders } from './whop-sign';

type Req = { method: string; url: string; headers: Record<string, string>; body: unknown };

/** Records every request and answers from `respond` (a JSON body, or a Response). */
function fakeFetch(respond: (r: Req) => unknown) {
  const requests: Req[] = [];
  const doFetch = (async (url: string, init: RequestInit) => {
    const r: Req = { method: init.method ?? 'GET', url, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined };
    requests.push(r);
    const out = respond(r);
    return out instanceof Response ? out : new Response(JSON.stringify(out ?? {}), { status: 200 });
  }) as unknown as typeof fetch;
  return { requests, doFetch };
}

const cfg = (doFetch: typeof fetch, over: Partial<WhopConfig> = {}): WhopConfig => ({
  env: 'sandbox',
  apiKey: 'whop_test_key',
  accountId: 'biz_ours',
  returnUrls: { app: 'wildcardrips://wallet/return', web: 'https://app.example.com/wallet/return' },
  fetch: doFetch,
  ...over,
});

/** The last page of one of Whop's lists. */
const lastPage = (data: unknown[] = []) => ({ data, page_info: { has_next_page: false, has_previous_page: false, start_cursor: null, end_cursor: null } });
const payer: Payer = { email: 'a@b.co', firstName: 'Ann', lastName: 'Bee', address: null, ip: '203.0.113.5' };
const path = (r: Req) => r.url.replace(/^https:\/\/(sandbox-)?api\.whop\.com\/api\/v1/, '');

describe('Whop checkout', () => {
  it('makes one checkout configuration per deposit, cards and wallets only, back to the right client', async () => {
    const { requests, doFetch } = fakeFetch(() => ({ id: 'ch_123', purchase_url: 'https://whop.com/checkout/ch_123' }));
    const payments = whopPayments(cfg(doFetch));
    const res = await payments.createPayment({ depositId: 'dep-1', userId: 'user-1', amount: 2550n, payer, client: 'web' });
    expect(res).toEqual({ providerRef: null, checkoutId: 'ch_123', checkoutUrl: 'https://whop.com/checkout/ch_123', settled: false });
    const [r] = requests;
    expect(r!.method).toBe('POST');
    expect(r!.url).toBe('https://sandbox-api.whop.com/api/v1/checkout_configurations');
    expect(r!.headers).toMatchObject({ authorization: 'Bearer whop_test_key', 'idempotency-key': 'deposit:dep-1', 'api-version-date': WHOP_API_VERSION });
    expect(r!.body).toMatchObject({
      account_id: 'biz_ours',
      mode: 'payment',
      metadata: { deposit_id: 'dep-1', user_id: 'user-1' },
      redirect_url: 'https://app.example.com/wallet/return',
      payment_method_configuration: { enabled: ['card', 'apple_pay', 'google_pay'], disabled: [], include_platform_defaults: false },
      // Tax-exclusive: the player pays the sales tax on top; the amount is what's credited.
      variant: { billing_type: 'one_time', release_method: 'buy_now', currency: 'usd', initial_price: 25.5, override_tax_type: 'exclusive' },
    });
    await payments.createPayment({ depositId: 'dep-2', userId: 'user-1', amount: 1000n, payer, client: 'app' });
    expect((requests[1]!.body as { redirect_url: string }).redirect_url).toBe('wildcardrips://wallet/return');
  });

  it('uses the production host in production and surfaces Whop errors', async () => {
    const { requests, doFetch } = fakeFetch(() => new Response(JSON.stringify({ error: { code: 'parameter_missing', message: 'bad price' } }), { status: 400 }));
    await expect(whopPayments(cfg(doFetch, { env: 'production' })).createPayment({ depositId: 'd', userId: 'u', amount: 1000n, payer })).rejects.toThrow(/^Whop error 400 \(parameter_missing, 9 characters not shown\)$/);
    expect(requests[0]!.url).toBe('https://api.whop.com/api/v1/checkout_configurations');
  });

  it('Apple Pay: quotes the deposit (tax on top) at home, then charges the token at that quote', async () => {
    const home: Payer = { ...payer, address: { line1: '1 Main St', city: 'Chapel Hill', region: 'NC', postalCode: '27514', country: 'US' } };
    const { requests, doFetch } = fakeFetch((r) =>
      path(r) === '/payment_quotes'
        ? { id: 'pq_1', total: { amount: '10.60', currency: 'usd' } }
        : { id: 'pay_1', status: 'pending', client_secret: 'pay_1_secret' },
    );
    const payments = whopPayments(cfg(doFetch));
    expect(await payments.quoteWallet!({ amount: 1000n, payer: home })).toEqual({ quoteId: 'pq_1', totalCents: 1060n, sheet: { accountId: 'biz_ours', environment: 'sandbox' } });
    const where = { name: 'Ann Bee', line1: '1 Main St', city: 'Chapel Hill', state: 'NC', postal_code: '27514', country: 'US' };
    const variant = { title: 'Wildcard balance', billing_type: 'one_time', currency: 'usd', initial_price: 10, override_tax_type: 'exclusive' };
    expect(requests[0]!.body).toMatchObject({ account_id: 'biz_ours', variant, shipping_address: where });

    const paid = await payments.payWallet!({ depositId: 'dep-1', chargeId: 'charge-1', userId: 'user-1', amount: 1000n, payer: home, quoteId: 'pq_1', confirmationToken: 'ctok_abc' });
    expect(paid).toEqual({ paymentId: 'pay_1', status: 'pending', clientSecret: 'pay_1_secret', declineReason: null });
    const r = requests[1]!;
    expect(path(r)).toBe('/payments');
    expect(r.headers['idempotency-key']).toBe('wallet:dep-1:ctok_abc');
    expect(r.body).toMatchObject({
      account_id: 'biz_ours',
      confirmation_token: 'ctok_abc',
      quote_id: 'pq_1',
      variant,
      shipping_address: where,
      email: 'a@b.co',
      metadata: { deposit_id: 'dep-1', user_id: 'user-1' },
      return_url: 'https://app.example.com/wallet/return',
    });
    // The quote and the charge name the same purchase, or Whop refuses the charge.
    expect((r.body as { variant: unknown }).variant).toEqual((requests[0]!.body as { variant: unknown }).variant);
  });

  it('Apple Pay needs the home address and a quote in dollars', async () => {
    const { doFetch } = fakeFetch(() => ({ id: 'pq_1', total: { amount: '10.00', currency: 'eur' } }));
    const payments = whopPayments(cfg(doFetch));
    await expect(payments.quoteWallet!({ amount: 1000n, payer })).rejects.toThrow(/address/);
    const home: Payer = { ...payer, address: { line1: '1 Main St', city: 'Chapel Hill', region: 'NC', postalCode: '27514', country: 'US' } };
    await expect(payments.quoteWallet!({ amount: 1000n, payer: home })).rejects.toThrow(/no usable quote/);
  });

  it('refunds what is left of a payment, and skips only one whose whole charge is already refunded', async () => {
    let shown: Record<string, unknown> = { refunded_amount: { amount: '0.00', currency: 'usd' } };
    const { requests, doFetch } = fakeFetch((r) => (r.method === 'GET' ? { id: 'pay_1', status: 'paid', ...shown } : { id: 'pay_1' }));
    const payments = whopPayments(cfg(doFetch));
    const sent = () => requests.filter((r) => r.method === 'POST').length;
    expect(await payments.refundPayment!('pay_1', 'dep-1')).toEqual({ kind: 'refund', refundId: 'pay_1:refund', amountCents: null });
    expect(requests.map((r) => `${r.method} ${path(r)}`)).toEqual(['GET /payments/pay_1', 'POST /payments/pay_1/refund']);
    expect(requests[1]!.headers['idempotency-key']).toBe('refund:pay_1');
    // Whop refunds the rest when no partial_amount is sent.
    expect(requests[1]!.body).toEqual({});
    expect(await payments.paymentStanding!('pay_1', 'dep-1')).toBe(true);
    // $25.00 of a $107.25 charge already back: the other $82.25 is sent, not skipped.
    shown = { total: { amount: '107.25', currency: 'usd' }, refunded_amount: { amount: '25.00', currency: 'usd' } };
    expect(await payments.refundPayment!('pay_1', 'dep-1')).toEqual({ kind: 'refund', refundId: 'pay_1:refund', amountCents: 8225n });
    expect(sent()).toBe(2);
    expect(await payments.paymentStanding!('pay_1', 'dep-1')).toBe(false);
    // The whole charge back, by its total: nothing sent.
    shown = { total: { amount: '107.25', currency: 'usd' }, refundable: false, refunded_amount: { amount: '107.25', currency: 'usd' } };
    expect(await payments.refundPayment!('pay_1', 'dep-1')).toBeNull();
    // Whop will take no refund and $82.25 is still out: that is not "already refunded".
    shown = { total: { amount: '107.25', currency: 'usd' }, refundable: false, refunded_amount: { amount: '25.00', currency: 'usd' } };
    await expect(payments.refundPayment!('pay_1', 'dep-1')).rejects.toThrow(/82\.25 of pay_1 is not refunded and Whop will not refund it/);
    shown = { refundable: false, refunded_amount: { amount: '25.00', currency: 'usd' } };
    await expect(payments.refundPayment!('pay_1', 'dep-1')).rejects.toThrow(/25\.00 of pay_1 refunded and not the charge/);
    // A refund that can't be sized, or one with no charge to measure it against: never "already refunded".
    shown = { refunded_amount: { amount: '25.00', currency: 'usd' } };
    await expect(payments.refundPayment!('pay_1', 'dep-1')).rejects.toThrow(/25\.00 of pay_1 refunded and not the charge/);
    shown = { total: { amount: '107.25', currency: 'usd' }, refunded_amount: { amount: 'some', currency: 'usd' } };
    await expect(payments.refundPayment!('pay_1', 'dep-1')).rejects.toThrow(/without a readable amount/);
    expect(sent()).toBe(2);
  });

  it('says exactly how much of a payment is refunded, and lists its refunds by the ids their webhooks carry (fix plan #2)', async () => {
    let refundedAmount: unknown = { amount: '0.00', currency: 'usd' };
    let total: unknown = null;
    const refundRow = (id: string, over: Record<string, unknown> = {}) => ({ id, account_id: 'biz_ours', payment_id: 'pay_1', status: 'succeeded', amount: { amount: '30.00', currency: 'usd' }, created_at: '2026-12-12T05:00:00.000Z', ...over });
    const { requests, doFetch } = fakeFetch((r) =>
      r.url.includes('/refunds?')
        ? {
            data: [refundRow('rf_1'), refundRow('rf_2', { amount: { amount: '12.34', currency: 'usd' } }), refundRow('rf_other', { payment_id: 'pay_2' }), refundRow('rf_pending', { status: 'pending' }), refundRow('rf_sub', { account_id: 'biz_player_sub' }), refundRow('rf_noamount', { amount: null })],
            page_info: { has_next_page: false },
          }
        : { id: 'pay_1', status: 'paid', created_at: '2026-12-12T04:06:00.000Z', paid_at: '2026-12-12T04:07:00.000Z', ...(total === null ? {} : { total }), ...(refundedAmount === undefined ? {} : { refunded_amount: refundedAmount }) },
    );
    const payments = whopPayments(cfg(doFetch));
    expect(await payments.paymentRefundedCents!('pay_1')).toBe(0n);
    refundedAmount = { amount: '30.00', currency: 'usd' };
    expect(await payments.paymentRefundedCents!('pay_1')).toBe(3000n);
    refundedAmount = undefined;
    expect(await payments.paymentRefundedCents!('pay_1')).toBe(0n);
    // A refund Whop names but we can't size is never read as "none".
    for (const odd of [{ amount: 'thirty', currency: 'usd' }, { currency: 'usd' }, { amount: '-1.00', currency: 'usd' }]) {
      refundedAmount = odd;
      expect(await payments.paymentRefundedCents!('pay_1')).toBeNull();
    }
    // The whole charge, tax on top (M16); one Whop shows no total for is never guessed.
    expect(await payments.paymentChargedCents!('pay_1')).toBeNull();
    total = { amount: '107.25', currency: 'usd' };
    expect(await payments.paymentChargedCents!('pay_1')).toBe(10_725n);
    requests.length = 0;
    expect(await payments.paymentRefunds!('pay_1')).toEqual([
      { id: 'rf_1', amountCents: 3000n },
      { id: 'rf_2', amountCents: 1234n },
      { id: 'rf_noamount', amountCents: null },
    ]);
    // Listed the way `reversals` lists them, from when the payment was made.
    expect(requests.map(path)).toEqual(['/payments/pay_1', '/refunds?account_id=biz_ours&created_after=2026-12-12T04%3A06%3A00.000Z&order=created_at&direction=desc&first=100']);
  });

  /** An account with `pages` full pages of refunds, newest first; this payment's two on page `at`. */
  const busyAccount = (pages: number, at: number) => {
    const row = (id: string, payment_id: string, amount: string) => ({ id, account_id: 'biz_ours', payment_id, status: 'succeeded', amount: { amount, currency: 'usd' }, created_at: '2026-12-12T05:00:00.000Z' });
    return fakeFetch((r) => {
      if (!r.url.includes('/refunds?')) return { id: 'pay_1', status: 'paid', created_at: '2026-12-12T04:06:00.000Z', refunded_amount: { amount: '25.00', currency: 'usd' } };
      const page = Number(new URL(r.url).searchParams.get('after') ?? 1);
      const others = Array.from({ length: page === at ? 98 : 100 }, (_, i) => row(`rf_${page}_${i}`, `pay_other_${page}_${i}`, '10.00'));
      return { data: [...others, ...(page === at ? [row('rf_a', 'pay_1', '20.00'), row('rf_b', 'pay_1', '5.00')] : [])], page_info: { has_next_page: page < pages, end_cursor: page < pages ? String(page + 1) : null } };
    });
  };

  it("other payments' refunds, however many, don't keep a payment's own from being found", async () => {
    for (const [at, reads] of [[1, 1], [30, 30]] as const) {
      const { requests, doFetch } = busyAccount(150, at);
      expect(await whopPayments(cfg(doFetch)).paymentRefunds!('pay_1')).toEqual([{ id: 'rf_a', amountCents: 2000n }, { id: 'rf_b', amountCents: 500n }]);
      expect(requests.filter((r) => r.url.includes('/refunds?'))).toHaveLength(reads);
    }
    // Further back than it looks: never "these are all of them".
    await expect(whopPayments(cfg(busyAccount(150, 120).doFetch)).paymentRefunds!('pay_1')).rejects.toThrow(/can't be ruled out/);
  });

  it('reads Whop decimal strings as exact cents', () => {
    expect(centsFromDecimal('25.00')).toBe(2500n);
    expect(centsFromDecimal('25.5')).toBe(2550n);
    expect(centsFromDecimal('25')).toBe(2500n);
    expect(centsFromDecimal('0.07')).toBe(7n);
    expect(centsFromDecimal(19.99)).toBe(1999n);
    expect(centsFromDecimal('25.001')).toBeNull();
    expect(centsFromDecimal('-5')).toBeNull();
    expect(centsFromDecimal(null)).toBeNull();
  });
});

describe("Whop payouts to a player's bank", () => {
  const BANK = { routingNumber: '021000021', accountNumber: '000123456789', accountType: 'checking' as const };
  const RECIPIENT = { firstName: 'Ann', lastName: 'Bee', email: 'a@b.co', address: { line1: '1 Main St', city: 'Durham', region: 'NC', postalCode: '27701', country: 'US' } };
  const FIELDS = [
    { id: 'fld_routing_number', type: 'routing_number', required: true },
    { id: 'fld_bank_account_number', type: 'bank_account_number', required: true },
    { id: 'fld_account_type', type: 'account_type', required: true, options: ['Checking', 'Savings'] },
    { id: 'fld_bank_account_name', type: 'bank_account_name', required: false },
  ];
  const memoryStore = (): PayoutMethodStore & { saved: Map<string, PayoutAccount> } => {
    const saved = new Map<string, PayoutAccount>();
    return { saved, get: async (u) => saved.get(u) ?? null, set: async (u, a) => (saved.set(u, a), null), setOwn: async (u, a) => (saved.set(u, a), null) };
  };

  it('saves the bank as a recipient payout method in the legal name, filling the fields Whop asks for', async () => {
    const { requests, doFetch } = fakeFetch((r) => {
      if (path(r).startsWith('/payouts/supported_methods?') && !r.url.includes('supported_payout_method_id')) {
        return { data: [{ id: 'podst_wire', category: 'bank_deposit', rail: 'wire' }, { id: 'podst_ach', category: 'bank_deposit', rail: 'ach' }] };
      }
      if (path(r).startsWith('/payouts/supported_methods?')) return { data: [{ id: 'podst_ach', required_fields: FIELDS }] };
      return { id: 'potk_abc', institution_name: 'JPMorgan Chase', account_reference: '****6789' };
    });
    const store = memoryStore();
    const payouts = whopPayouts(cfg(doFetch), store);
    expect(payouts.auto).toBe(true);
    expect(await payouts.saveBank!({ userId: 'user-1', bank: BANK, recipient: RECIPIENT })).toEqual({ account: { token: 'potk_abc', label: 'JPMorgan Chase ••6789', kind: 'bank' }, changedAt: null });
    expect(store.saved.get('user-1')).toEqual({ token: 'potk_abc', label: 'JPMorgan Chase ••6789', kind: 'bank' });
    expect(requests.map((r) => `${r.method} ${path(r).split('?')[0]}`)).toEqual(['GET /payouts/supported_methods', 'GET /payouts/supported_methods', 'POST /payouts/methods']);
    expect(requests[1]!.url).toContain('supported_payout_method_id=podst_ach');
    expect(requests[1]!.url).toContain('party_type=third_party');
    expect(requests[2]!.body).toMatchObject({
      account_id: 'biz_ours',
      supported_payout_method_id: 'podst_ach',
      fields: { fld_routing_number: '021000021', fld_bank_account_number: '000123456789', fld_account_type: 'Checking', fld_bank_account_name: 'Ann Bee' },
      recipient: { first_name: 'Ann', last_name: 'Bee', email: 'a@b.co', country: 'US', address: { line1: '1 Main St', city: 'Durham', state: 'NC', postal_code: '27701' } },
    });
    // The method list is asked once per process.
    await payouts.saveBank!({ userId: 'user-2', bank: BANK, recipient: RECIPIENT });
    expect(requests.filter((r) => path(r).startsWith('/payouts/supported_methods'))).toHaveLength(2);
  });

  it('turns Whop refusing the details into a message for the player', async () => {
    const { doFetch } = fakeFetch((r) =>
      path(r).startsWith('/payouts/supported_methods')
        ? { data: [{ id: 'podst_ach', category: 'bank_deposit', rail: 'ach', required_fields: FIELDS }] }
        : new Response(JSON.stringify({ error: { message: 'routing number is invalid' } }), { status: 422 }),
    );
    await expect(whopPayouts(cfg(doFetch), memoryStore()).saveBank!({ userId: 'u', bank: BANK, recipient: RECIPIENT })).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('refuses to save when Whop asks for a field the app does not collect', () => {
    expect(bankFields([...FIELDS, { id: 'fld_swift', type: 'swift_code', required: true }], BANK, 'Ann Bee').missing).toBe('fld_swift');
  });

  it('quotes the fee, then pays with the quote, once per withdrawal', async () => {
    let earlier: unknown[] = [];
    // As long as Whop's real quote tokens (634 characters, 2026-12-11).
    let quoteToken = `qt_1${'k'.repeat(630)}`;
    const { requests, doFetch } = fakeFetch((r) => {
      const p = path(r);
      if (p.startsWith('/payouts/quotes')) return { quote_token: quoteToken, fee: { amount: '2.50', currency: 'usd' }, net_amount: { amount: '22.50', currency: 'usd' } };
      if (r.method === 'GET' && p.startsWith('/payouts?')) return lastPage(earlier);
      return { id: 'wdrl_1', status: 'requested', amount: '25.0', metadata: { withdrawal_id: 'wd-1' } };
    });
    const payouts = whopPayouts(cfg(doFetch), memoryStore());
    const account = { token: 'potk_abc', label: 'Chase ••6789' };
    expect(await payouts.quote!({ amount: 2500n, account })).toEqual({ amountCents: 2500n, feeCents: 250n, receiveCents: 2250n });

    requests.length = 0;
    expect(await payouts.sendPayout({ withdrawalId: 'wd-1', userId: 'user-1', amount: 2500n, account })).toMatchObject({ reference: 'wdrl_1', state: { reference: 'wdrl_1', phase: 'on_its_way', status: 'requested' } });
    expect(requests.map((r) => `${r.method} ${path(r).split('?')[0]}`)).toEqual(['GET /payouts', 'GET /accounts/biz_ours', 'POST /payouts/quotes', 'POST /payouts']);
    expect(requests[0]!.url).toContain('created_after=');
    expect(requests[0]!.url).not.toContain('payout_method_id=');
    // One key per quote, and short: Whop answers 400 to an Idempotency-Key over 255 bytes, so the key
    // carries the token's hash, never the token (the token in the key left every withdrawal unpaid).
    const payoutKey = requests[3]!.headers['idempotency-key']!;
    expect(payoutKey).toBe(`withdrawal:wd-1:${createHash('sha256').update(quoteToken).digest('hex')}`);
    expect(Buffer.byteLength(payoutKey)).toBeLessThanOrEqual(255);
    for (const r of requests.filter((x) => x.method === 'POST')) expect(Buffer.byteLength(r.headers['idempotency-key']!)).toBeLessThanOrEqual(255);
    expect(requests[3]!.body).toMatchObject({ account_id: 'biz_ours', payout_method_id: 'potk_abc', amount: 25, currency: 'usd', quote_token: quoteToken, metadata: { withdrawal_id: 'wd-1', user_id: 'user-1' } });
    // The payout matches its quote: nothing the quote didn't carry (Whop refuses a payout that adds fields).
    expect(requests[3]!.body).not.toHaveProperty('statement_descriptor');
    expect(requests[2]!.body).not.toHaveProperty('statement_descriptor');

    // A new quote for the same withdrawal: a new key (the same key with a new token would be a 400).
    quoteToken = `qt_2${'k'.repeat(630)}`;
    requests.length = 0;
    await payouts.sendPayout({ withdrawalId: 'wd-1', userId: 'user-1', amount: 2500n, account });
    expect(requests[3]!.headers['idempotency-key']).not.toBe(payoutKey);
    expect(Buffer.byteLength(requests[3]!.headers['idempotency-key']!)).toBeLessThanOrEqual(255);

    // Retried after an unclear answer: the payout Whop already has is used, not a second one.
    earlier = [{ id: 'wdrl_1', status: 'processing', amount: '25.0', metadata: { withdrawal_id: 'wd-1' } }];
    requests.length = 0;
    expect(await payouts.sendPayout({ withdrawalId: 'wd-1', userId: 'user-1', amount: 2500n, account })).toMatchObject({ reference: 'wdrl_1', state: { phase: 'on_its_way', status: 'processing' } });
    expect(requests.map((r) => r.method)).toEqual(['GET']);
  });

  it('says whether a failure is for good (refused) or worth retrying', async () => {
    const account = { token: 'potk_abc', label: 'Bank' };
    const failing = (status: number) =>
      whopPayouts(cfg(fakeFetch((r) => (r.method === 'GET' ? lastPage() : new Response(JSON.stringify({ error: { type: 'bad_request', message: 'no' } }), { status }))).doFetch), memoryStore());
    await expect(failing(422).sendPayout({ withdrawalId: 'w', userId: 'u', amount: 1000n, account })).rejects.toBeInstanceOf(PayoutRefused);
    await expect(failing(503).sendPayout({ withdrawalId: 'w', userId: 'u', amount: 1000n, account })).rejects.not.toBeInstanceOf(PayoutRefused);
    await expect(failing(429).sendPayout({ withdrawalId: 'w', userId: 'u', amount: 1000n, account })).rejects.not.toBeInstanceOf(PayoutRefused);
    // Our own key refused: the withdrawal waits for ops, it isn't bounced back to the player.
    await expect(failing(401).sendPayout({ withdrawalId: 'w', userId: 'u', amount: 1000n, account })).rejects.not.toBeInstanceOf(PayoutRefused);
    await expect(failing(403).sendPayout({ withdrawalId: 'w', userId: 'u', amount: 1000n, account })).rejects.not.toBeInstanceOf(PayoutRefused);
  });

  it('never refuses on an idempotency answer or a failed lookup, and never pays when the lookup is unsure', async () => {
    const account = { token: 'potk_abc', label: 'Bank' };
    const mismatch = fakeFetch((r) => {
      const p = path(r);
      if (r.method === 'GET' && p.startsWith('/payouts?')) return lastPage();
      if (r.method === 'GET') return { balances: [{ symbol: 'USD', breakdown: { available: '100.00' } }] };
      if (p.startsWith('/payouts/quotes')) return { quote_token: 'qt_2' };
      return new Response(JSON.stringify({ error: { code: 'idempotency_key_mismatch', message: 'Keys for idempotent requests can only be used with the same parameters' } }), { status: 400 });
    });
    const err = await whopPayouts(cfg(mismatch.doFetch), memoryStore()).sendPayout({ withdrawalId: 'w', userId: 'u', amount: 1000n, account }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(PayoutRefused);
    expect(err).not.toBeInstanceOf(PayoutWaiting);

    const lookupDown = fakeFetch((r) => (r.method === 'GET' && path(r).startsWith('/payouts?') ? new Response(JSON.stringify({ error: { message: 'forbidden' } }), { status: 403 }) : { id: 'po_x', status: 'requested', quote_token: 'qt' }));
    await expect(whopPayouts(cfg(lookupDown.doFetch), memoryStore()).sendPayout({ withdrawalId: 'w', userId: 'u', amount: 1000n, account })).rejects.not.toBeInstanceOf(PayoutRefused);
    expect(lookupDown.requests.some((r) => r.method === 'POST')).toBe(false);

    const unsure = fakeFetch((r) => (r.method === 'GET' && path(r).startsWith('/payouts?') ? { data: [], page_info: { has_next_page: true } } : { id: 'po_x', status: 'requested', quote_token: 'qt' }));
    await expect(whopPayouts(cfg(unsure.doFetch), memoryStore()).sendPayout({ withdrawalId: 'w', userId: 'u', amount: 1000n, account })).rejects.not.toBeInstanceOf(PayoutRefused);
    expect(unsure.requests.some((r) => r.method === 'POST')).toBe(false);
  });

  it("waits, never refuses, while Whop's settled balance is short; tells it by the balance, never by Whop's words", async () => {
    const account = { token: 'potk_abc', label: 'Bank' };
    /** `balances`: what each read of our balance says, in order (the last one repeats). */
    const whopWith = (balances: string[], payoutAnswer: Response | null) => {
      let reads = 0;
      const f = fakeFetch((r) => {
        const p = path(r);
        if (r.method === 'GET' && p.startsWith('/payouts?')) return lastPage();
        if (r.method === 'GET' && p.startsWith('/accounts/')) return { balances: [{ symbol: 'USD', breakdown: { available: balances[Math.min(reads++, balances.length - 1)] } }] };
        if (p.startsWith('/payouts/quotes')) return { quote_token: 'qt_1' };
        return payoutAnswer ?? { id: 'wdrl_1', status: 'requested', amount: '10.0', metadata: { withdrawal_id: 'w' } };
      });
      return { payouts: whopPayouts(cfg(f.doFetch), memoryStore()), requests: f.requests };
    };
    const send = (w: ReturnType<typeof whopWith>) => w.payouts.sendPayout({ withdrawalId: 'w', userId: 'u', amount: 1000n, account }).catch((e: unknown) => e);
    /** A wait for funds (our balance short), with what Whop said was available. */
    const forFunds = (e: unknown, availableCents?: bigint) => {
      expect(e).toBeInstanceOf(PayoutWaiting);
      expect(e).toMatchObject({ waitingFor: 'funds', ...(availableCents === undefined ? {} : { availableCents }) });
    };
    const short = whopWith(['9.99'], null);
    forFunds(await send(short), 999n);
    expect(short.requests.some((r) => r.method === 'POST')).toBe(false);
    // A 400 with no code for it, while our balance has dropped short (another payout spent it), waits for funds.
    const noCode = () => new Response(JSON.stringify({ error: { type: 'invalid_request', message: 'Insufficient balance' } }), { status: 400 });
    forFunds(await send(whopWith(['50.00', '5.00'], noCode())), 500n);
    // Whop's code for it, exactly, decides on its own: here the balance read again still covers it. Near misses, and a limit, don't.
    const over = (code: string, message = 'x') => new Response(JSON.stringify({ error: { type: 'bad_request', code, message } }), { status: 400 });
    forFunds(await send(whopWith(['50.00'], over('withdrawal_amount_over_available'))));
    expect(await send(whopWith(['50.00'], over('payout_amount_above_method_maximum', 'withdrawal_amount_over_available')))).toBeInstanceOf(PayoutRefused);
    // Not a code Whop documents: it isn't known what was made.
    for (const code of ['withdrawal_amount_over_available_limit', 'WITHDRAWAL_AMOUNT_OVER_AVAILABLE', 'upstream_timeout']) {
      expect(await send(whopWith(['50.00'], over(code))), code).toBeInstanceOf(PayoutUnresolved);
    }
    const coded = new Response(JSON.stringify({ error: { type: 'invalid_request', code: 'insufficient_balance', message: 'x' } }), { status: 400 });
    forFunds(await send(whopWith(['50.00'], coded)));
    // Whop's code decides as it came, whatever may be shown of it: one with a value of ours in it,
    // and one that reads like the payout method we named.
    const answer = (code: unknown) => new Response(JSON.stringify({ error: { type: 'invalid_request', code, message: `${code} potk_abc` } }), { status: 400 });
    const unclear = await send(whopWith(['50.00'], answer('idempotency_key_mismatch:potk_abc')));
    expect(unclear).not.toBeInstanceOf(PayoutRefused);
    expect(unclear).not.toBeInstanceOf(PayoutWaiting);
    expect((unclear as Error).message).toMatch(/^Whop hasn't said whether the payout was made: Whop error 400 \(a code we don't list, invalid_request, \d+ characters not shown\)$/);
    // Shaped as Whop never documents: nothing odd is a refusal, or a no that lets a new send be made.
    const tried = (body: unknown) => send(whopWith(['50.00'], new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 400 })));
    expect(((await tried({ error: { code: ['idempotency_key_mismatch'] } })) as Error).message).toMatch(/^Whop hasn't said whether the payout was made/);
    const deep = `{"error":{"code":${'['.repeat(7_000)}${']'.repeat(7_000)}}}`;
    for (const odd of [{ error: { code: ['insufficient_balance'] } }, { error: { code: ['payout_method_invalid'] } }, { error: { code: { insufficient_balance: true } } }, { error: { code: 7 } }, { error: { code: false } }, { error: [{ code: 'x' }] }, { error: 'x' }, { error: null }, [], 'null', '<html>', '', deep]) {
      const e = await tried(odd);
      expect(e, JSON.stringify(odd).slice(0, 60)).toBeInstanceOf(Error);
      expect(e).not.toBeInstanceOf(PayoutRefused);
      expect(e).not.toBeInstanceOf(PayoutWaiting);
      expect((e as Error).message).toMatch(/^Whop hasn't said whether the payout was made: Whop error 400/);
    }
    // An error that names no code in text and no type we know as a no: open, not refunded.
    for (const vague of [{}, { message: 'x' }, { type: 42 }, { type: '' }, { type: 'api_error' }, { type: 'something_new' }, { type: ['bad_request'] }, { code: null }, { code: '' }, { code: ' ' }, { code: '', type: 'conflict' }]) {
      const e = await tried({ error: vague });
      expect(e, JSON.stringify(vague)).not.toBeInstanceOf(PayoutRefused);
      expect((e as Error).message, JSON.stringify(vague)).toMatch(/^Whop hasn't said whether the payout was made: Whop error 400/);
    }
    for (const type of ['bad_request', 'invalid_request', 'not_found', 'unprocessable_entity']) for (const code of [undefined, null, '']) {
      expect(await tried({ error: { type, code, message: 'x' } }), type).toBeInstanceOf(PayoutRefused);
    }
    // A code we don't list may mean anything, whatever type is beside it.
    for (const more of [{}, { type: 'bad_request' }]) expect(await tried({ error: { code: 'a_code_whop_adds_later', ...more } })).toBeInstanceOf(PayoutUnresolved);
    // A type alone counts only with the statuses it comes with.
    const as = (status: number, error: object) => send(whopWith(['50.00'], Response.json({ error }, { status })));
    for (const status of [400, 404, 422]) expect(await as(status, { type: 'not_found' }), String(status)).toBeInstanceOf(PayoutRefused);
    for (const status of [408, 409, 425, 429, 500, 503]) for (const error of [{ type: 'not_found' }, { type: 'bad_request', code: 'payout_method_invalid' }]) {
      const e = await as(status, error);
      expect(e, `${status} ${JSON.stringify(error)}`).toBeInstanceOf(PayoutUnresolved);
      expect(readRefusal(status, { error }).clear).toBe(false);
    }
    for (const status of [402, 405, 410, 418, 451]) {
      const e = await as(status, { type: 'not_found' });
      expect(e, String(status)).not.toBeInstanceOf(PayoutRefused);
      expect((e as Error).message).toMatch(/^Whop hasn't said whether the payout was made/);
      expect(await as(status, { code: 'payout_method_invalid' }), String(status)).toBeInstanceOf(PayoutRefused);
    }
    // As documented, with a code or with only a type: a refusal, as before.
    expect(await tried({ error: { type: 'invalid_request', code: 'payout_method_invalid', message: 'x' } })).toBeInstanceOf(PayoutRefused);
    expect(await tried({ error: { type: 'invalid_request', message: 'x' } })).toBeInstanceOf(PayoutRefused);
    const named = whopWith(['50.00'], answer('insufficient_funds')).payouts.sendPayout({ withdrawalId: 'w', userId: 'u', amount: 1000n, account: { ...account, token: 'insufficient_funds' } });
    forFunds(await named.catch((e: unknown) => e));
    // The same words with our balance still covering it are a refusal like any other 400: never read as a wait.
    expect(await send(whopWith(['50.00'], noCode()))).toBeInstanceOf(PayoutRefused);
    expect(await whopWith(['10.00'], null).payouts.sendPayout({ withdrawalId: 'w', userId: 'u', amount: 1000n, account })).toMatchObject({ reference: 'wdrl_1' });
  });

  it('looks through every page of payouts for an earlier one, and refuses to send when it cannot see them all', async () => {
    const account = { token: 'potk_abc', label: 'Bank' };
    // The earlier payout is on the second page: found, nothing sent.
    const paged = fakeFetch((r) => {
      const p = path(r);
      if (r.method === 'GET' && p.startsWith('/payouts?') && !p.includes('after=cur_1')) return { data: [{ id: 'wdrl_other', status: 'completed', metadata: { withdrawal_id: 'someone-else' } }], page_info: { has_next_page: true, end_cursor: 'cur_1' } };
      if (r.method === 'GET' && p.startsWith('/payouts?')) return { data: [{ id: 'wdrl_mine', status: 'processing', amount: '10.0', metadata: { withdrawal_id: 'w' } }], page_info: { has_next_page: false } };
      return new Response('{}', { status: 500 });
    });
    expect(await whopPayouts(cfg(paged.doFetch), memoryStore()).sendPayout({ withdrawalId: 'w', userId: 'u', amount: 1000n, account })).toMatchObject({ reference: 'wdrl_mine' });
    expect(paged.requests.some((r) => r.method === 'POST')).toBe(false);
    expect(await whopPayouts(cfg(paged.doFetch), memoryStore()).findPayout!({ withdrawalId: 'w', amount: 1000n })).toMatchObject({ reference: 'wdrl_mine', phase: 'on_its_way' });
    expect(await whopPayouts(cfg(paged.doFetch), memoryStore()).findPayout!({ withdrawalId: 'nobody', amount: 1000n })).toBeNull();

    // "More" with no cursor: can't rule it out, so nothing is sent and the lookup throws.
    const noCursor = fakeFetch((r) => (r.method === 'GET' ? { data: [], page_info: { has_next_page: true } } : { id: 'wdrl_x', status: 'requested' }));
    await expect(whopPayouts(cfg(noCursor.doFetch), memoryStore()).findPayout!({ withdrawalId: 'w', amount: 1000n })).rejects.toThrow(/cannot rule out/);
  });

  it("reads a payout as Whop reports it: where it is, when it lands, and what came back", async () => {
    // A payout in transit, in the shape Whop answers.
    const inTransit = {
      id: 'wdrl_Example0000001',
      status: 'processing',
      status_detail: 'in_transit',
      amount: 20,
      fee_amount: 2.7,
      net_amount: 17.3,
      estimated_arrival: '2026-12-15T16:59:05+02:00',
      estimated_arrival_end: '2026-12-19T16:59:05+02:00',
      delayed: false,
      trace_code: null,
      failure: null,
      metadata: { withdrawal_id: '00000000-0000-4000-8000-000000000001' },
    };
    const f = fakeFetch((r) => (path(r) === '/payouts/wdrl_Example0000001' ? inTransit : new Response(JSON.stringify({ error: { message: 'not found' } }), { status: 404 })));
    const payouts = whopPayouts(cfg(f.doFetch), memoryStore());
    expect(await payouts.payoutState!('wdrl_Example0000001')).toEqual({
      reference: 'wdrl_Example0000001',
      phase: 'on_its_way',
      status: 'processing (in_transit)',
      expectedAt: new Date('2026-12-15T14:59:05.000Z'),
      expectedBy: new Date('2026-12-19T14:59:05.000Z'),
      delayed: false,
      traceCode: null,
      receiveCents: 1730n,
      failure: null,
      withdrawalId: '00000000-0000-4000-8000-000000000001',
      amountCents: 2000n,
      currency: null,
      createdAt: null,
    });
    // A reference that isn't a Whop payout (recorded by hand) is never asked about.
    f.requests.length = 0;
    expect(await payouts.payoutState!('ACH-12345')).toBeNull();
    expect(f.requests).toHaveLength(0);
    // Every Whop status means something; one it adds later is 'unknown', never a guess.
    for (const [status, phase] of [['requested', 'on_its_way'], ['in_review', 'on_its_way'], ['completed', 'arrived'], ['reversed', 'bounced'], ['canceled', 'bounced'], ['failed', 'bounced'], ['denied', 'bounced'], ['on_hold_forever', 'unknown']] as const) {
      expect(whopPayoutState({ id: 'wdrl_1', status })?.phase).toBe(phase);
    }
    expect(whopPayoutState({ id: 'wdrl_1', status: 'failed', failure: { code: 'account_closed', message: 'The account is closed' } })?.failure).toBe('account_closed');
    expect(whopPayoutState({ id: 'wdrl_1' })).toBeNull();
  });
});

describe('Whop idempotency keys', () => {
  it('never sends a key over 255 bytes: a long one is cut and ends in its hash, the same every time', async () => {
    expect(idempotencyHeader('deposit:dep-1')).toBe('deposit:dep-1');
    expect(idempotencyHeader('k'.repeat(255))).toBe('k'.repeat(255));
    const long = `withdrawal:wd-1:${'t'.repeat(634)}`;
    const sent = idempotencyHeader(long);
    expect(Buffer.byteLength(sent)).toBeLessThanOrEqual(255);
    expect(sent.startsWith('withdrawal:wd-1:')).toBe(true);
    expect(idempotencyHeader(long)).toBe(sent);
    expect(idempotencyHeader(`${long}x`)).not.toBe(sent);
    // Bytes, not characters: 200 two-byte characters are 400 bytes.
    expect(Buffer.byteLength(idempotencyHeader('é'.repeat(200)))).toBeLessThanOrEqual(255);

    // Through the client, whatever a caller builds its key from (here a wallet token of any length).
    const { requests, doFetch } = fakeFetch(() => ({ id: 'pay_1', status: 'paid' }));
    await whopPayments(cfg(doFetch)).payWallet!({
      depositId: 'dep-1',
      chargeId: 'charge-1',
      userId: 'user-1',
      amount: 1000n,
      payer: { ...payer, address: { line1: '1 Main St', city: 'Durham', region: 'NC', postalCode: '27701', country: 'US' } },
      quoteId: 'pq_1',
      confirmationToken: `ctok_${'c'.repeat(600)}`,
    });
    expect(Buffer.byteLength(requests[0]!.headers['idempotency-key']!)).toBeLessThanOrEqual(255);
    expect(requests[0]!.headers['idempotency-key']!.startsWith('wallet:dep-1:ctok_')).toBe(true);
  });
});

describe('reading a refusal', () => {
  it('a type on its own says no only with the statuses it comes with; invalid_parameters is one, as in Whop\'s API overview', () => {
    const body = { error: { type: 'invalid_parameters', message: 'initial_price must be greater than 0' } };
    for (const status of [400, 404, 422]) expect(readRefusal(status, body), String(status)).toEqual({ codes: [], clear: true });
    for (const status of [402, 409, 425, 429, 500]) expect(readRefusal(status, body), String(status)).toEqual({ codes: [], clear: false });
  });
});

describe("Whop's one payment, read back", () => {
  const one = (over: Record<string, unknown>) => ({ id: 'pay_1', status: 'paid', currency: 'usd', paid_at: '2026-12-12T04:07:00.000Z', metadata: { deposit_id: 'dep-1' }, subtotal: { amount: '20.00', currency: 'usd' }, refunded_amount: { amount: '0.00', currency: 'usd' }, ...over });
  it('is ours only when Whop shows it on our business: none naming no account, or another, counts as paid to us', async () => {
    const read = (over: Record<string, unknown>) => whopPayments(cfg(fakeFetch(() => one(over)).doFetch)).paidPayment!('pay_1');
    expect(await read({ account_id: 'biz_ours' })).toMatchObject({ paymentId: 'pay_1', depositId: 'dep-1', amountCents: 2000n });
    expect(await read({})).toBeNull();
    expect(await read({ account_id: null })).toBeNull();
    expect(await read({ account_id: 'biz_sub' })).toBeNull();
  });
});

describe("Whop's list of paid payments", () => {
  it('reads every page, newest first, with what the webhook would have said', async () => {
    // As a real payment lists (seen live): settlement_time_at is when Whop settles it.
    const row = (n: number, over: Record<string, unknown> = {}) => ({ id: `pay_${n}`, status: 'paid', currency: 'usd', paid_at: '2026-12-12T04:07:00.000Z', settlement_time_at: '2026-12-16T00:00:00.000Z', metadata: { deposit_id: `dep-${n}` }, subtotal: { amount: '20.00', currency: 'usd' }, refunded_amount: { amount: '0.00', currency: 'usd' }, ...over });
    const { requests, doFetch } = fakeFetch((r) =>
      r.url.includes('after=cur_2')
        ? { data: [row(3, { refunded_amount: { amount: '5.00', currency: 'usd' } }), row(4, { status: 'open' }), row(5, { metadata: null, paid_at: null, settlement_time_at: null, created_at: '2026-12-11T00:00:00.000Z' })], page_info: { has_next_page: false } }
        : { data: [row(1, { metadata: { deposit_id: 'dep-1', charge_id: 'charge-1' } }), row(2)], page_info: { has_next_page: true, end_cursor: 'cur_2' } },
    );
    const since = new Date('2026-12-10T00:00:00.000Z');
    const paid = await whopPayments(cfg(doFetch)).paidPayments!(since);
    expect(requests.map(path)).toEqual([
      '/payments?account_id=biz_ours&statuses%5B%5D=paid&created_after=2026-12-10T00%3A00%3A00.000Z&order=created_at&direction=desc&first=100',
      '/payments?account_id=biz_ours&statuses%5B%5D=paid&created_after=2026-12-10T00%3A00%3A00.000Z&order=created_at&direction=desc&first=100&after=cur_2',
    ]);
    expect(paid).toEqual([
      { paymentId: 'pay_1', depositId: 'dep-1', chargeId: 'charge-1', amountCents: 2000n, currency: 'usd', paidAt: new Date('2026-12-12T04:07:00.000Z'), settlesAt: new Date('2026-12-16T00:00:00.000Z'), refunded: false, refundedCents: 0n },
      { paymentId: 'pay_2', depositId: 'dep-2', chargeId: null, amountCents: 2000n, currency: 'usd', paidAt: new Date('2026-12-12T04:07:00.000Z'), settlesAt: new Date('2026-12-16T00:00:00.000Z'), refunded: false, refundedCents: 0n },
      { paymentId: 'pay_3', depositId: 'dep-3', chargeId: null, amountCents: 2000n, currency: 'usd', paidAt: new Date('2026-12-12T04:07:00.000Z'), settlesAt: new Date('2026-12-16T00:00:00.000Z'), refunded: true, refundedCents: 500n },
      // Not paid: left out. No paid time: its creation time. No metadata: no deposit. No settlement time: null.
      { paymentId: 'pay_5', depositId: null, chargeId: null, amountCents: 2000n, currency: 'usd', paidAt: new Date('2026-12-11T00:00:00.000Z'), settlesAt: null, refunded: false, refundedCents: 0n },
    ]);
  });
  /** Whop's list as the real one answers: the window asked for, newest created first, 100 a page at most, by cursor. */
  const listOf = (rows: { id: string; created_at: string }[]) => {
    let pages = 0;
    const fake = fakeFetch((r) => {
      const q = new URL(r.url).searchParams;
      const first = Number(q.get('first') ?? 20);
      if (q.get('order') !== 'created_at' || q.get('direction') !== 'desc' || first > 100) return new Response(JSON.stringify({ error: { message: 'bad list query' } }), { status: 400 });
      const since = Date.parse(q.get('created_after')!);
      const until = q.has('created_before') ? Date.parse(q.get('created_before')!) : Infinity;
      const inWindow = rows.filter((x) => Date.parse(x.created_at) > since && Date.parse(x.created_at) < until).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      const from = q.has('after') ? Number(q.get('after')!.slice(4)) : 0;
      pages++;
      const more = from + first < inWindow.length;
      return { data: inWindow.slice(from, from + first).map((x) => ({ ...x, status: 'paid', paid_at: x.created_at, metadata: { deposit_id: `dep-${x.id}` }, subtotal: { amount: '20.00', currency: 'usd' } })), page_info: { has_next_page: more, end_cursor: more ? `cur_${from + first}` : null } };
    });
    return { ...fake, pages: () => pages };
  };
  const since = new Date('2026-12-10T00:00:00.000Z');
  const createdAt = (ms: number) => new Date(since.getTime() + 1000 + ms).toISOString();

  it('reads a window of more than 2,000 payments through to the oldest, each once', async () => {
    // 5,500 in two days, one every 30 seconds: before, the newest 2,000 were read and the rest dropped without a word.
    const rows = Array.from({ length: 5500 }, (_, i) => ({ id: `pay_${i}`, created_at: createdAt(i * 30_000) }));
    const whop = listOf(rows);
    const paid = await whopPayments(cfg(whop.doFetch)).paidPayments!(since);
    expect(paid).toHaveLength(5500);
    expect(new Set(paid.map((p) => p.paymentId)).size).toBe(5500);
    expect(paid[0]!.paymentId).toBe('pay_5499');
    expect(paid.at(-1)!.paymentId).toBe('pay_0');
    // Carried on by time after every 20 pages: created_before moves back, and never past `since`.
    const befores = [...new Set(whop.requests.map((r) => new URL(r.url).searchParams.get('created_before')))];
    expect(befores).toHaveLength(3);
    expect(befores[0]).toBeNull();
    expect(Date.parse(befores[2]!)).toBeLessThan(Date.parse(befores[1]!));
    expect(whop.pages()).toBeLessThanOrEqual(58);
  });

  it('loses none of the payments created in the same instant as the one a carry-on starts from', async () => {
    // Rows 1,990 to 2,029 (newest first) share one creation time: the 2,000th row falls among them.
    const rows = Array.from({ length: 2500 }, (_, i) => ({ id: `pay_${i}`, created_at: createdAt(i >= 470 && i < 510 ? 470 * 30_000 : i * 30_000) }));
    const paid = await whopPayments(cfg(listOf(rows).doFetch)).paidPayments!(since);
    expect(paid).toHaveLength(2500);
    expect(new Set(paid.map((p) => p.paymentId)).size).toBe(2500);
  });

  it('throws rather than answer with part of the list', async () => {
    // More than 2,000 payments at one instant: time can't carry the list on.
    const same = Array.from({ length: 2100 }, (_, i) => ({ id: `pay_${i}`, created_at: createdAt(0) }));
    await expect(whopPayments(cfg(listOf(same).doFetch)).paidPayments!(since)).rejects.toThrow(/more than 2000 paid payments at one moment/);
    // Whop says there is another page and gives no way to it.
    const noCursor = fakeFetch(() => ({ data: [{ id: 'pay_1', status: 'paid', created_at: createdAt(0) }], page_info: { has_next_page: true } }));
    await expect(whopPayments(cfg(noCursor.doFetch)).paidPayments!(since)).rejects.toThrow(/gave no cursor/);
  });
});

describe('Whop refusals reach a person', () => {
  it('reports every refused or unanswered call, whatever the caller makes of it, with ids out of the path', async () => {
    const failures: WhopFailure[] = [];
    const onError = (f: WhopFailure) => void failures.push(f);
    // Refused: the caller turns it into its own error; the report carries Whop's status and codes.
    const refused = fakeFetch(() => new Response(JSON.stringify({ error: { type: 'bad_request', code: 'invalid_key', message: 'Idempotency-Key must be 1-255 non-blank bytes' } }), { status: 400 }));
    await expect(whopPayments(cfg(refused.doFetch, { onError })).createPayment({ depositId: 'd', userId: 'u', amount: 1000n, payer })).rejects.toThrow(/Whop error 400/);
    expect(failures).toEqual([{ method: 'POST', path: '/checkout_configurations', status: 400, type: 'bad_request', code: 'invalid_key', about: [], hidden: 0, message: 'Whop error 400: Idempotency-Key must be 1-255 non-blank bytes (invalid_key, bad_request)' }]);
    // A refund that fails names the payment in its path: reported as the kind of call, not the id.
    failures.length = 0;
    const down = fakeFetch(() => new Response('<html>bad gateway</html>', { status: 502 }));
    await expect(whopPayments(cfg(down.doFetch, { onError })).refundPayment!('pay_9XyZ12abCD', 'dep-1')).rejects.toThrow();
    expect(failures[0]).toMatchObject({ method: 'GET', path: '/payments/:id', status: 502 });
    // No answer at all (a timeout, a dropped connection): status 0.
    failures.length = 0;
    const dead = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    await expect(whopPayments(cfg(dead, { onError })).createPayment({ depositId: 'd', userId: 'u', amount: 1000n, payer })).rejects.toThrow("Whop didn't answer (TypeError)");
    expect(failures).toEqual([{ method: 'POST', path: '/checkout_configurations', status: 0, type: null, code: null, message: 'TypeError' }]);
    // A reporter that throws changes nothing for the caller.
    const ok = fakeFetch(() => new Response(JSON.stringify({ error: { message: 'no' } }), { status: 422 }));
    const broken = () => {
      throw new Error('reporter broke');
    };
    await expect(whopPayments(cfg(ok.doFetch, { onError: broken })).createPayment({ depositId: 'd', userId: 'u', amount: 1000n, payer })).rejects.toThrow(/^Whop error 422 \(2 characters not shown\)$/);
  });

  it('emails ops once per kind of refusal, again after six hours, and critical when our key is refused', async () => {
    const sent: { severity: string; code: string; message: string }[] = [];
    let now = 1_000_000;
    const sentAll = () => new Promise((r) => setTimeout(r, 0));
    const tell = whopErrorAlerts({ send: (a) => void sent.push(a) }, () => now);
    const refusal = (over: Partial<WhopFailure> = {}): WhopFailure => ({ method: 'POST', path: '/payouts', status: 400, type: 'bad_request', code: null, message: 'Whop error 400: Idempotency-Key must be 1-255 non-blank bytes', ...over });
    // The night of 2026-12-11: the same refusal every ten minutes. One email, with Whop's words.
    for (let i = 0; i < 30; i++) {
      tell(refusal());
      await sentAll();
      now += 10 * 60_000;
    }
    expect(sent.map((a) => `${a.severity} ${a.code}`)).toEqual(['warning WHOP_REFUSED']);
    expect(sent[0]!.message).toBe('Whop answered 400 to POST /payouts: Whop error 400: Idempotency-Key must be 1-255 non-blank bytes');
    // Still refusing six hours on: said again.
    now += 60 * 60_000;
    await sentAll();
    tell(refusal());
    await sentAll();
    expect(sent).toHaveLength(2);
    // The same refusal of another request is the same kind; a new refusal is a new email.
    tell(refusal({ path: '/payments', status: 402, message: 'Whop error 402 (card_declined, 41 characters not shown)' }));
    tell(refusal({ path: '/payments', status: 402, message: 'Whop error 402 (card_declined, 39 characters not shown)' }));
    await sentAll();
    expect(sent).toHaveLength(3);
    // Our key lost a permission: nobody can pay or be paid, so critical. Whop down or silent: said too.
    tell(refusal({ status: 403, message: 'Whop error 403 (about payout:withdraw_funds)' }));
    tell(refusal({ status: 503, message: 'Whop error 503' }));
    tell(refusal({ status: 0, message: 'TimeoutError' }));
    await sentAll();
    expect(sent.slice(3).map((a) => `${a.severity} ${a.code}`)).toEqual(['critical WHOP_REFUSED', 'warning WHOP_ERROR', 'warning WHOP_NO_ANSWER']);
  });

  it('keeps telling when the alert itself fails to send', async () => {
    const tell = whopErrorAlerts({
      send: () => {
        throw new Error('email down');
      },
    });
    expect(() => tell({ method: 'GET', path: '/accounts/:id', status: 500, type: null, code: null, message: 'Whop error 500: x' })).not.toThrow();
  });

  describe('the outbox', () => {
    const HOUR = 60 * 60_000;
    /** Whop answering what each test says, through whopClient, to a sink whose email can be down. Time is the test's. */
    function world() {
      const w = { up: true, tries: 0, sent: [] as { code: string; severity: string; message: string; data?: unknown }[] };
      let answer: { error: unknown; status: number } = { error: {}, status: 400 };
      const tell = whopErrorAlerts({ send: (a) => { w.tries++; if (!w.up) throw new Error('email down'); w.sent.push(a); } });
      const call = whopClient({ ...cfg((async () => Response.json({ error: answer.error }, { status: answer.status })) as unknown as typeof fetch), onError: tell });
      const refuse = async (error: unknown, path = '/payouts', status = 400) => {
        answer = { error, status };
        await expect(call('POST', path)).rejects.toThrow();
        await vi.advanceTimersByTimeAsync(0);
      };
      return Object.assign(w, { refuse, summaries: () => w.sent.filter((a) => a.code === 'WHOP_REFUSED_MANY') });
    }
    const letters = (n: number) => [...String(n)].map((d) => 'abcdefghij'[Number(d)]).join('');
    beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.UTC(2026, 11, 30, 12) }));
    afterEach(() => void vi.useRealTimers());

    it('past the cap: one summary every six hours with counts, and a new kind still gets its own', async () => {
      const w = world();
      const variants = async () => { for (let n = 1000; n < 1501; n++) await w.refuse({ type: 'bad_request', message: `Problem ${letters(n)}` }); };
      await variants();
      await variants();
      expect(w.sent).toHaveLength(WHOP_ALERTS_AT_MOST + 1);
      expect(w.summaries()).toHaveLength(1);
      // Another code, listed or not, another type, another call, our key refused: each its own, once.
      for (const [error, path, as] of [[{ type: 'bad_request', code: 'payout_method_invalid' }], [{ type: 'bad_request', code: 'never_seen_1' }], [{ type: 'bad_request', code: 'never_seen_2' }], [{ type: 'never_seen' }], [{ type: 'bad_request', message: 'x' }, '/transfers'], [{ type: 'forbidden', message: 'x' }, '/payouts', 403]] as [object, string?, number?][]) {
        const before = w.sent.length;
        await w.refuse(error, path, as);
        expect(w.sent.length, JSON.stringify(error)).toBe(before + 1);
        await w.refuse(error, path, as);
        expect(w.sent.length).toBe(before + 1);
      }
      expect(w.sent.at(-1)!.severity).toBe('critical');
      // Codes made up as they go are bounded too, and one we list still gets through.
      for (let n = 0; n < 300; n++) await w.refuse({ type: 'bad_request', code: `made_up_${n}` });
      // (and the summary, and the critical one, which has its own room.)
      expect(w.sent).toHaveLength(WHOP_ALERT_KINDS_AT_MOST + 2);
      await w.refuse({ type: 'bad_request', code: 'new_payout_method_hold' });
      expect(w.sent.at(-1)!.message).toContain('new_payout_method_hold');
      expect(w.summaries()).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(1);
      // Six hours on, with nothing new said: every one held back since. Each run of 501 held back all
      // but the 50 told; the first summary took one; the 5 new kinds of warning left room for 20 made up.
      const total = 2 * (501 - WHOP_ALERTS_AT_MOST) - 1 + 300 - (WHOP_ALERT_KINDS_AT_MOST - WHOP_ALERTS_AT_MOST - 5);
      await vi.advanceTimersByTimeAsync(6 * HOUR);
      expect(w.summaries()).toHaveLength(2);
      expect(w.summaries()[1]!.data).toEqual({ total, calls: { 'POST /payouts 400': total } });
      expect(vi.getTimerCount()).toBe(0);
    });

    it('email down: a bounded outbox, at most one try of each sort a round on one timer, and all of it goes once email works, counts too', async () => {
      const w = world();
      w.up = false;
      // Every id its own, none with a digit or a capital; then codes and types made up as they go; then every status.
      for (let n = 1000; n < 1501; n++) await w.refuse({ type: 'bad_request', message: 'x' }, `/payments/pay_${letters(n)}/refund`);
      for (let n = 0; n < 513; n++) await w.refuse({ type: `type_${n}`, code: `code_${n}` });
      for (let status = 402; status < 600; status++) await w.refuse({ type: 'bad_request' }, '/transfers', status);
      // Two failed: email is down. The 403 is critical, so tried at once all the same.
      expect(w.tries).toBe(3);
      expect(vi.getTimerCount()).toBe(1);
      // Down for a day: a round each ten minutes (the critical one, the summary, a warning), and still one timer.
      await vi.advanceTimersByTimeAsync(24 * HOUR);
      expect(w.tries).toBeGreaterThan(3 * 140);
      expect(w.tries).toBeLessThan(3 * 150);
      expect(vi.getTimerCount()).toBe(1);
      expect(w.sent).toEqual([]);
      // Back, with nothing more refused: everything goes, once, and every refusal is in it.
      w.up = true;
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(w.sent).toHaveLength(WHOP_ALERTS_LIMIT + 2);
      expect(w.sent[0]!.message).toContain('Whop answered 403 to POST /transfers');
      expect(w.sent.filter((a) => a.message.includes('POST /payments/:id/refund'))).toHaveLength(1);
      expect((w.summaries()[0]!.data as { total: number }).total).toBe(513 + 197 + 1 - WHOP_ALERTS_LIMIT);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('a summary that did not go out is sent with its counts once email works, with no other refusal', async () => {
      const w = world();
      for (let n = 1000; n < 1000 + WHOP_ALERTS_AT_MOST; n++) await w.refuse({ type: 'bad_request', message: letters(n) });
      expect(w.sent).toHaveLength(WHOP_ALERTS_AT_MOST);
      w.up = false;
      for (let n = 2000; n < 2901; n++) await w.refuse({ type: 'bad_request', message: letters(n) });
      await vi.advanceTimersByTimeAsync(3 * HOUR);
      expect(w.summaries()).toEqual([]);
      w.up = true;
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(w.summaries().map((a) => (a.data as { total: number }).total)).toEqual([901]);
      expect(vi.getTimerCount()).toBe(0);
    });

    describe('through the real email sink', () => {
      /** Resend answering `answer(subject)`: null takes the email. */
      function real() {
        const w = { asked: [] as string[], emails: [] as { subject: string; text: string }[], logged: [] as string[], history: new AlertHistory(), answer: (_subject: string): Response | Promise<Response> | null => null };
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation((line: string) => void w.logged.push(line));
        const resend = (async (_url: string, init: RequestInit) => {
          const { subject, text } = JSON.parse(String(init.body));
          w.asked.push(subject);
          const no = await w.answer(subject);
          if (no) return no;
          w.emails.push({ subject, text });
          return new Response('{}');
        }) as unknown as typeof fetch;
        const tell = whopErrorAlerts(trackAlerts(emailAlerts('key', 'from@x', 'ops@x', resend), w.history));
        const settle = () => vi.advanceTimersByTimeAsync(0);
        const fail = async (over: Partial<WhopFailure>) => { tell({ method: 'POST', path: '/payouts', status: 400, type: 'bad_request', code: null, message: 'Whop error', ...over }); await settle(); };
        return Object.assign(w, { fail, settle, emailed: (part: string) => w.emails.filter((e) => e.subject.includes(part)) });
      }
      const down = () => new Response('{"name":"internal_server_error"}', { status: 500 });
      const refusedForGood = () => new Response('{"name":"validation_error"}', { status: 422 });
      const MINUTE = 60_000;
      afterEach(() => void vi.restoreAllMocks());

      it('one send at a time; the same refusal is not told twice, and one that never goes holds up no other', async () => {
        const w = real();
        let first!: () => void;
        const slow = new Promise<void>((r) => (first = r));
        w.answer = async (s) => { await slow; return s.includes('/payouts') ? refusedForGood() : (null as never); };
        await w.fail({});
        await w.fail({});
        await w.fail({ path: '/transfers' });
        expect(w.asked).toHaveLength(1);
        first();
        await w.settle();
        expect(w.emails.map((e) => e.subject)).toEqual([expect.stringContaining('POST /transfers')]);
        await w.fail({ path: '/transfers' });
        await w.fail({});
        // A later one doesn't wait for it either.
        await vi.advanceTimersByTimeAsync(HOUR);
        await w.fail({ path: '/payments' });
        expect(w.emails).toHaveLength(2);
        expect(vi.getTimerCount()).toBe(1);
      });

      it('the process ending while email is down loses no alert: each was logged and counted as it came, once', async () => {
        const w = real();
        w.answer = () => new Promise(() => {}); // the first never gets its answer, and the process ends here
        await w.fail({});
        await w.fail({ status: 403, type: 'forbidden', message: 'Whop error 403 (forbidden)' });
        expect(w.asked).toHaveLength(1);
        expect(w.logged).toEqual([expect.stringContaining('[alert:warning] WHOP_REFUSED: Whop answered 400'), expect.stringContaining('[alert:critical] WHOP_REFUSED: Whop answered 403')]);
        expect(w.history.summary()).toMatchObject({ total: 2, critical: 1, warning: 1 });
        // Another, failing and then sent: still once each.
        const x = real();
        x.answer = down;
        await x.fail({});
        await x.fail({ status: 403 });
        await vi.advanceTimersByTimeAsync(HOUR);
        x.answer = () => null;
        await vi.advanceTimersByTimeAsync(10 * MINUTE);
        expect(x.emails).toHaveLength(2);
        expect(x.logged).toHaveLength(2);
        expect(x.history.summary()).toMatchObject({ total: 2, critical: 1, warning: 1 });
      });

      it('a refusal that joins a summary already waiting is logged as it comes, the first of each call and status, and no retry logs it again', async () => {
        const w = real();
        for (let n = 0; n < WHOP_ALERTS_LIMIT; n++) await w.fail({ path: `/p${n}` });
        expect(w.emails).toHaveLength(WHOP_ALERTS_LIMIT);
        w.answer = down;
        await w.fail({});
        const account = { method: 'GET', path: '/accounts/:id', status: 500 };
        const logged = () => w.logged.filter((l) => l.includes('GET /accounts/:id: ')).length;
        await w.fail(account);
        expect(logged()).toBe(1);
        // The same call again, while the summary waits and while it is on its way; then its retries.
        await w.fail({ ...account, message: 'another' });
        let answer!: () => void;
        w.answer = () => new Promise((r) => (answer = () => r(refusedForGood())));
        await vi.advanceTimersByTimeAsync(MINUTE);
        await w.fail({ ...account, message: 'a third' });
        w.answer = down;
        answer();
        await vi.advanceTimersByTimeAsync(45 * MINUTE);
        expect(logged()).toBe(1);
        // Another status of it is new. The process may end here: all of it is in the log.
        await w.fail({ ...account, status: 503 });
        expect(logged()).toBe(2);
        expect(w.logged.filter((l) => l.includes('WHOP_REFUSED_MANY'))).toHaveLength(1);
        expect(w.logged).toHaveLength(WHOP_ALERTS_LIMIT + 1 + 1 + 2);
        w.answer = () => null;
        await vi.advanceTimersByTimeAsync(10 * MINUTE);
        expect(w.emailed('WHOP_REFUSED_MANY')[0]!.text).toContain('"total": 5');
        expect(w.logged).toHaveLength(WHOP_ALERTS_LIMIT + 1 + 1 + 2);
      });

      it('an email refused for good keeps neither the summary nor the others back', async () => {
        const w = real();
        w.answer = (s) => (s.includes('GET /accounts') ? refusedForGood() : null);
        await w.fail({ method: 'GET', path: '/accounts/:id' });
        for (let n = 0; n < 150; n++) await w.fail({ code: `made_up_${n}`, message: `Whop error ${letters(n)}` });
        expect(w.emailed('WHOP_REFUSED_MANY')).toHaveLength(1);
        expect(w.emailed('POST /payouts')).toHaveLength(WHOP_ALERTS_LIMIT - 1 + 1);
        // The next one too, on time, though that email is still refused.
        await vi.advanceTimersByTimeAsync(6 * HOUR + 10 * MINUTE);
        expect(w.emailed('WHOP_REFUSED_MANY')).toHaveLength(2);
        expect(w.emailed('GET /accounts')).toEqual([]);
        // A summary refused for good holds up no other either.
        w.answer = (s) => (s.includes('WHOP_REFUSED_MANY') ? refusedForGood() : null);
        await vi.advanceTimersByTimeAsync(10 * MINUTE);
        expect(w.emailed('GET /accounts')).toHaveLength(1);
      });

      it('critical refusals have their own room, go first, are tried at once though email was down, and are named when only counted', async () => {
        const w = real();
        w.answer = down;
        for (let n = 0; n < 150; n++) await w.fail({ code: `made_up_${n}`, message: `Whop error ${letters(n)}` });
        // Email is back, and nobody knows yet: a new critical one goes now, not in the next round.
        w.answer = () => null;
        const before = w.asked.length;
        await w.fail({ status: 403, path: '/transfers', type: 'forbidden' });
        expect(w.emails[0]!.subject).toContain('403 to POST /transfers');
        expect(w.asked.length).toBe(before + 1);
        await vi.advanceTimersByTimeAsync(MINUTE);
        expect(w.emails).toHaveLength(1 + 1 + WHOP_ALERTS_LIMIT);
        // Down again, with a critical one and a warning waiting: the critical one is first when it is back.
        await vi.advanceTimersByTimeAsync(7 * HOUR);
        w.emails.length = 0;
        w.answer = down;
        await w.fail({ path: '/payments' });
        await w.fail({ status: 401, path: '/payments', type: 'unauthorized' });
        w.answer = () => null;
        await vi.advanceTimersByTimeAsync(MINUTE);
        expect(w.emails.map((e) => /(\d+) to/.exec(e.subject)![1])).toEqual(['401', '400']);
        // More kinds of critical than there is room for: every one of the rest is named, and logged.
        await vi.advanceTimersByTimeAsync(7 * HOUR);
        w.emails.length = w.logged.length = 0;
        const codes = ['insufficient_scope', 'invalid_api_key', 'recipient_payout_requires_platform', 'restricted_api_key', 'suspended_api_key'];
        for (const path of ['/payouts', '/payments', '/refunds', '/disputes', '/transfers']) for (const code of codes) await w.fail({ status: 403, path, type: 'forbidden', code });
        const own = w.emails.filter((e) => e.subject.includes('WHOP_REFUSED:'));
        expect(own).toHaveLength(WHOP_CRITICAL_LIMIT);
        expect(w.logged.filter((l) => l.includes('403 to'))).toHaveLength(25);
        await vi.advanceTimersByTimeAsync(6 * HOUR);
        const summaries = w.emailed('WHOP_REFUSED_MANY');
        expect(summaries.every((e) => e.subject.startsWith('[Wildcard critical]'))).toBe(true);
        for (const code of codes) expect(summaries.some((e) => e.text.includes(`POST /transfers 403 (${code}, forbidden)`)), code).toBe(true);
        expect(w.logged.filter((l) => l.includes('WHOP_REFUSED_MANY'))).toHaveLength(summaries.length);
      });

      it('six hours are counted from when it was told, not from when it happened', async () => {
        const w = real();
        w.answer = down;
        const all = async () => { for (let n = 0; n < WHOP_ALERTS_LIMIT; n++) await w.fail({ path: `/p${n}` }); };
        await all();
        await vi.advanceTimersByTimeAsync(7 * HOUR);
        w.answer = () => null;
        await vi.advanceTimersByTimeAsync(10 * MINUTE);
        expect(w.emails).toHaveLength(WHOP_ALERTS_LIMIT);
        await all();
        await vi.advanceTimersByTimeAsync(5 * HOUR);
        await all();
        expect(w.emails).toHaveLength(WHOP_ALERTS_LIMIT);
        await vi.advanceTimersByTimeAsync(HOUR);
        await all();
        expect(w.emails).toHaveLength(2 * WHOP_ALERTS_LIMIT);
      });
    });
  });
});

describe('Whop webhook signatures', () => {
  const body = JSON.stringify({ type: 'payment.succeeded', data: { id: 'pay_1' } });
  const now = Math.floor(Date.now() / 1000);
  const headersOf = (h: Record<string, string>) => ({ id: h['webhook-id'], timestamp: h['webhook-timestamp'], signature: h['webhook-signature'] });

  it('accepts the ws_ secret as Whop shows it, and either secret while one rotates', () => {
    const h = headersOf(whopSignedHeaders(body, 'ws_current', now));
    expect(verifyWhopWebhook(body, h, ['ws_current'], now)).toBe(true);
    expect(verifyWhopWebhook(body, h, ['ws_next', 'ws_current'], now)).toBe(true);
    expect(verifyWhopWebhook(body, h, ['ws_other'], now)).toBe(false);
  });

  it('accepts a standard whsec_ secret and several signatures in one header', () => {
    const key = Buffer.from('a standard webhook key').toString('base64');
    const id = 'msg_1';
    const sig = createHmac('sha256', Buffer.from(key, 'base64')).update(`${id}.${now}.${body}`).digest('base64');
    expect(verifyWhopWebhook(body, { id, timestamp: String(now), signature: `v1,bm9wZQ== v1,${sig}` }, [`whsec_${key}`], now)).toBe(true);
  });

  it('refuses a changed body, an old or future timestamp, and missing headers', () => {
    const h = headersOf(whopSignedHeaders(body, 'ws_current', now));
    expect(verifyWhopWebhook(`${body} `, h, ['ws_current'], now)).toBe(false);
    expect(verifyWhopWebhook(body, h, ['ws_current'], now + 301)).toBe(false);
    expect(verifyWhopWebhook(body, h, ['ws_current'], now - 301)).toBe(false);
    expect(verifyWhopWebhook(body, { ...h, signature: undefined }, ['ws_current'], now)).toBe(false);
    expect(verifyWhopWebhook(body, { ...h, signature: h.signature!.replace('v1,', 'v2,') }, ['ws_current'], now)).toBe(false);
  });
});
