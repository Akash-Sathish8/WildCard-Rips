import { describe, expect, it } from 'vitest';
import type { Payer } from '@rip/core';
import { centsFromDecimal, whopPayments, whopPayouts, WHOP_API_VERSION, type PayoutAccountStore, type WhopConfig } from '../src/whop';
import type { IdentityInfo } from '../src/providers';

type Req = { method: string; url: string; headers: Record<string, string>; body: unknown };

/** Records every request and answers from `respond` (path → JSON, or a Response). */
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
  returnUrl: 'https://app.example.com/wallet/return',
  fetch: doFetch,
  ...over,
});

const payer: Payer = { email: 'a@b.co', firstName: 'Ann', lastName: 'Bee', address: null, ip: '203.0.113.5' };
const path = (r: Req) => r.url.replace(/^https:\/\/(sandbox-)?api\.whop\.com\/api\/v1/, '');

describe('Whop checkout', () => {
  it('makes one checkout configuration per deposit, cards and wallets only', async () => {
    const { requests, doFetch } = fakeFetch(() => ({ id: 'ch_123', purchase_url: 'https://whop.com/checkout/ch_123' }));
    const res = await whopPayments(cfg(doFetch)).createPayment({ depositId: 'dep-1', userId: 'user-1', amount: 2550n, payer });
    expect(res).toEqual({ providerRef: null, checkoutId: 'ch_123', checkoutUrl: 'https://whop.com/checkout/ch_123', settled: false });
    const [r] = requests;
    expect(r!.method).toBe('POST');
    expect(r!.url).toBe('https://sandbox-api.whop.com/api/v1/checkout_configurations');
    expect(r!.headers).toMatchObject({ authorization: 'Bearer whop_test_key', 'idempotency-key': 'deposit:dep-1', 'api-version-date': WHOP_API_VERSION });
    expect(r!.body).toMatchObject({
      account_id: 'biz_ours',
      mode: 'payment',
      metadata: { depositId: 'dep-1', userId: 'user-1' },
      redirect_url: 'https://app.example.com/wallet/return',
      payment_method_configuration: { enabled: ['card', 'apple_pay', 'google_pay'], include_platform_defaults: false },
      variant: { billing_type: 'one_time', currency: 'usd', initial_price: 25.5 },
    });
  });

  it('uses the production host in production and surfaces Whop errors', async () => {
    const { requests, doFetch } = fakeFetch(() => new Response(JSON.stringify({ error: { message: 'bad price' } }), { status: 400 }));
    await expect(whopPayments(cfg(doFetch, { env: 'production' })).createPayment({ depositId: 'd', userId: 'u', amount: 1000n, payer })).rejects.toThrow(/Whop error 400: bad price/);
    expect(requests[0]!.url).toBe('https://api.whop.com/api/v1/checkout_configurations');
  });

  it('refunds once: skips a payment that already has refunds', async () => {
    let refundedAmount = '0.00';
    const { requests, doFetch } = fakeFetch((r) => (r.method === 'GET' ? { id: 'pay_1', refunded_amount: { amount: refundedAmount, currency: 'usd' } } : { id: 'pay_1' }));
    const payments = whopPayments(cfg(doFetch));
    await payments.refundPayment!('pay_1', 'dep-1');
    expect(requests.map((r) => `${r.method} ${path(r)}`)).toEqual(['GET /payments/pay_1', 'POST /payments/pay_1/refund']);
    expect(requests[1]!.headers['idempotency-key']).toBe('refund:pay_1');
    refundedAmount = '25.00';
    await payments.refundPayment!('pay_1', 'dep-1');
    expect(requests.map((r) => r.method)).toEqual(['GET', 'POST', 'GET']);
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

describe('Whop withdrawals', () => {
  const memoryStore = (): PayoutAccountStore & { map: Map<string, string> } => {
    const map = new Map<string, string>();
    return { map, async get(u) { return map.get(u) ?? null; }, async set(u, a) { map.set(u, a); } };
  };
  const info: IdentityInfo = {
    userId: 'user-1',
    email: 'a@b.co',
    firstName: 'Ann',
    lastName: 'Bee',
    dateOfBirth: '1990-04-12',
    address: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514', country: 'US' },
  };

  it('makes the subaccount once, then starts the hosted ID check prefilled', async () => {
    const store = memoryStore();
    const { requests, doFetch } = fakeFetch((r) => {
      if (path(r) === '/accounts') return { id: 'biz_user1' };
      if (r.method === 'GET') return { data: [] };
      return { id: 'idpf_1', kind: 'individual', status: 'pending', session_url: 'https://whop.com/verify/idpf_1' };
    });
    const payouts = whopPayouts(cfg(doFetch), store);
    expect(await payouts.verifyIdentity(info)).toEqual({ status: 'pending', url: 'https://whop.com/verify/idpf_1' });
    expect(store.map.get('user-1')).toBe('biz_user1');
    expect(requests.map((r) => `${r.method} ${path(r)}`)).toEqual([
      'POST /accounts',
      'GET /verifications?account_id=biz_user1&order=updated_at&direction=desc',
      'POST /verifications?account_id=biz_user1',
    ]);
    expect(requests[0]!.headers['idempotency-key']).toBe('account:user-1');
    expect(requests[0]!.body).toMatchObject({ email: 'a@b.co', external_id: 'user-1', country: 'US' });
    expect(requests[2]!.body).toMatchObject({
      kind: 'individual',
      first_name: 'Ann',
      last_name: 'Bee',
      date_of_birth: '1990-04-12',
      address: { line1: '1 Franklin St', city: 'Chapel Hill', state: 'NC', postal_code: '27514', country: 'US' },
    });

    // Second time: no new account, and an approved check needs nothing more.
    requests.length = 0;
    const approved = fakeFetch(() => ({ data: [{ id: 'idpf_1', kind: 'individual', status: 'approved' }] }));
    const again = whopPayouts(cfg(approved.doFetch), store);
    expect(await again.verifyIdentity(info)).toEqual({ status: 'verified', url: null });
    expect(approved.requests.map((r) => `${r.method} ${path(r)}`)).toEqual(['GET /verifications?account_id=biz_user1&order=updated_at&direction=desc']);
    expect(await again.identityStatus!('user-1')).toBe('verified');
    expect(await again.identityStatus!('someone-else')).toBeNull();
  });

  it('links the payout portal and picks the default usable payout method', async () => {
    const store = memoryStore();
    await store.set('user-1', 'biz_user1');
    const { requests, doFetch } = fakeFetch((r) => {
      if (path(r) === '/account_links') return { url: 'https://whop.com/payouts/portal?x=1' };
      return {
        data: [
          { id: 'potk_card', type: 'whop_card', is_default: false, status: 'active' },
          { id: 'potk_old', type: 'external', is_default: false, status: 'broken', institution_name: 'Old Bank' },
          { id: 'potk_chase', type: 'external', is_default: true, status: 'created', institution_name: 'Chase', account_reference: '••••1234' },
        ],
      };
    });
    const payouts = whopPayouts(cfg(doFetch), store);
    expect(await payouts.payoutAccountLinkUrl('user-1')).toBe('https://whop.com/payouts/portal?x=1');
    expect(requests[0]!.body).toEqual({ account_id: 'biz_user1', use_case: 'payouts_portal', return_url: 'https://app.example.com/wallet/return', refresh_url: 'https://app.example.com/wallet/return' });
    expect(await payouts.payoutAccount('user-1')).toEqual({ token: 'potk_chase', label: 'Chase ••••1234', speed: 'standard' });
    expect(path(requests[1]!)).toBe('/payouts/methods?account_id=biz_user1');
    expect(await payouts.payoutAccount('nobody')).toBeNull();
  });

  it('pays out: transfer to the subaccount, then quote and payout, all keyed by withdrawal', async () => {
    const store = memoryStore();
    await store.set('user-1', 'biz_user1');
    const { requests, doFetch } = fakeFetch((r) => {
      if (path(r) === '/transfers') return { id: 'xfer_1', failed_at: null };
      if (path(r) === '/payouts/quotes') return { quote_token: 'qt_1', expires_at: '2026-11-15T16:00:00Z' };
      return { id: 'wdrl_1', status: 'requested' };
    });
    const payouts = whopPayouts(cfg(doFetch), store);
    const res = await payouts.sendPayout({ withdrawalId: 'w-1', userId: 'user-1', amount: 1000n, account: { token: 'potk_chase', label: 'Chase', speed: 'standard' } });
    expect(res).toEqual({ reference: 'whop:wdrl_1' });
    expect(requests.map((r) => `${r.method} ${path(r)}`)).toEqual(['POST /transfers', 'POST /payouts/quotes', 'POST /payouts']);
    expect(requests[0]!.headers['idempotency-key']).toBe('withdrawal:w-1');
    expect(requests[0]!.body).toMatchObject({ type: 'balance', amount: 10, currency: 'usd', origin_id: 'biz_ours', destination_id: 'biz_user1', idempotence_key: 'withdrawal:w-1', metadata: { withdrawalId: 'w-1' } });
    expect(requests[1]!.body).toMatchObject({ account_id: 'biz_user1', payout_method_id: 'potk_chase', amount: 10, currency: 'usd', speed: 'standard', platform_covers_fees: false });
    expect(requests[2]!.headers['idempotency-key']).toBe('withdrawal:w-1:payout');
    expect(requests[2]!.body).toMatchObject({ quote_token: 'qt_1', payout_method_id: 'potk_chase', amount: 10, platform_covers_fees: false, metadata: { withdrawalId: 'w-1', userId: 'user-1' } });
  });

  it('stops when the transfer fails or the user has no subaccount', async () => {
    const store = memoryStore();
    await store.set('user-1', 'biz_user1');
    const { requests, doFetch } = fakeFetch(() => ({ id: 'xfer_1', failed_at: '2026-11-15T15:00:00Z', failure_reason: 'insufficient balance' }));
    const payouts = whopPayouts(cfg(doFetch), store);
    const account = { token: 'potk_chase', label: 'Chase', speed: 'standard' as const };
    await expect(payouts.sendPayout({ withdrawalId: 'w-1', userId: 'user-1', amount: 1000n, account })).rejects.toThrow(/insufficient balance/);
    expect(requests).toHaveLength(1);
    await expect(payouts.sendPayout({ withdrawalId: 'w-2', userId: 'nobody', amount: 1000n, account })).rejects.toThrow(/no Whop payout account/);
  });
});
